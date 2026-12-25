//! The helper process. It writes a `Line` a second to its standard output, one
//! for every blink, and one at the end that says why it stops.
//! Pictures only ever exist in memory.

use super::{
    Line, Reason, View,
    blinks::Detector,
    capture::{Camera, End},
    face::{Eyes, Picture},
};
use std::{
    io::{self, Read, Write},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

/// With fewer pictures a second than about 10, blinks are missed. One less,
/// because a camera with exactly 10 has only 9 in some seconds.
const FEWEST_PICTURES: u32 = 9;

/// A camera without a picture for this long has stopped working, say after the
/// computer slept.
const LONGEST_WAIT: Duration = Duration::from_secs(5);
/// Without a face for this long, another camera may see it: the one of a closed
/// laptop doesn't.
const OTHER_CAMERA_AFTER: Duration = Duration::from_secs(30);

/// Blink writes these to our input when the camera view opens and closes.
pub const SHOW: u8 = b'+';
pub const HIDE: u8 = b'-';
static VIEWED: AtomicBool = AtomicBool::new(false);

struct Counter {
    eyes: Eyes,
    detector: Detector,
    // Since the last line:
    pictures: u32,
    faces: u32,
    /// The last picture shows no face, and is too dark for one.
    dark: bool,
    /// Blinks since the start.
    counted: u32,
    /// Of the last picture, for the camera view.
    openness: Option<f32>,
}

impl Counter {
    fn load(models: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        Ok(Self { eyes: Eyes::load(models)?, detector: Detector::default(), pictures: 0, faces: 0, dark: false, counted: 0, openness: None })
    }

    /// Returns when a blink began if one just ended, or if the eyes stay shut.
    fn see(&mut self, time: f64, picture: &Picture) -> Result<Option<f64>, End> {
        let look = self.eyes.look(picture, time).map_err(|e| End::Error(format!("model: {e}")))?;
        let blink = self.detector.see(time, look);
        self.openness = look.map(|look| look.openness);
        self.pictures += 1;
        self.faces += u32::from(look.is_some());
        self.dark = look.is_none() && picture.is_dark();
        self.counted += u32::from(blink.is_some());
        Ok(blink)
    }

    /// Writes the picture that was just seen, for the camera view.
    fn show(&self, time: f64, picture: &Picture) -> io::Result<()> {
        let (width, height, pixels) = picture.half();
        let place = |&(x, y): &(f32, f32)| (x / picture.width as f32, y / picture.height as f32);
        write(&Line::View(View {
            width,
            height,
            time,
            openness: self.openness,
            limit: self.detector.limit(),
            closed: self.detector.closed(),
            counted: self.counted,
            lids: self.eyes.lids.iter().map(place).collect(),
            mesh: self.eyes.mesh_points.clone(),
            light: self.eyes.eye_light.clone(),
        }))?;
        io::stdout().write_all(&pixels)?;
        io::stdout().flush()
    }

    /// What was seen since the last line, as the next one.
    fn line(&mut self, camera: usize) -> Line {
        let seen = self.faces as f32 / self.pictures.max(1) as f32;
        let slow = self.pictures < FEWEST_PICTURES;
        (self.pictures, self.faces) = (0, 0);
        Line::Second { seen, slow, shut: self.detector.shut(), dark: self.dark, camera }
    }
}

fn write(line: &Line) -> io::Result<()> {
    writeln!(io::stdout(), "{}", serde_json::to_string(line)?)
}

/// Starts with camera `first`, the one that saw you the last time.
pub fn run(models: &Path, first: usize) {
    // Blink closes our input to stop us, and so does its end. Before that, it says when to show pictures.
    std::thread::spawn(|| {
        for byte in io::stdin().lock().bytes().map_while(Result::ok) {
            VIEWED.store(byte == SHOW, Ordering::Relaxed);
        }
        std::process::exit(0);
    });
    let end = match count(models, first) {
        Ok(()) => return,
        Err(End::Taken) => Reason::Taken,
        Err(End::Busy) => Reason::Busy,
        Err(End::NoCamera) => Reason::NoCamera,
        Err(End::Error(e)) => {
            log::warn!("counting blinks stopped: {e}");
            Reason::Error
        }
    };
    let _ = write(&Line::End { end });
}

/// Counts until the camera or the reader of our lines is gone.
fn count(models: &Path, first: usize) -> Result<(), End> {
    // Before the camera, so that its light isn't on for longer than needed.
    let mut counter = Counter::load(models).map_err(|e| End::Error(format!("models: {e}")))?;
    counter.eyes.detailed = super::dev();
    let mut camera = Camera::open(first)?;
    let started = Instant::now();
    let mut report = started + Duration::from_secs(1);
    let (mut last_picture, mut last_face) = (started, started);
    let mut silent = 0; // cameras in a row that gave no picture
    loop {
        if let Some((time, picture)) = camera.next(report)? {
            (last_picture, silent) = (Instant::now(), 0);
            let blinked = counter.see(time, &picture)?.is_some();
            if blinked && write(&Line::Blink { blink: counter.counted }).is_err() {
                return Ok(());
            }
            if VIEWED.load(Ordering::Relaxed) && counter.show(time, &picture).is_err() {
                return Ok(());
            }
        }
        if counter.faces > 0 {
            last_face = Instant::now();
        }
        let broken = last_picture.elapsed() > LONGEST_WAIT;
        silent += usize::from(broken);
        if broken && silent >= camera.count {
            return Err(End::Error("no pictures from the camera".into()));
        }
        if broken || last_face.elapsed() > OTHER_CAMERA_AFTER {
            if camera.has_others() {
                let next = camera.number + 1;
                drop(camera); // two at once may be too much for the USB connection
                camera = Camera::open(next)?;
            }
            (last_picture, last_face) = (Instant::now(), Instant::now());
        }
        if Instant::now() >= report {
            if write(&counter.line(camera.number)).is_err() {
                return Ok(());
            }
            report += Duration::from_secs(1);
        }
    }
}

/// Checks against videos in which people labelled every blink: Eyeblink8 and
/// Talking Face. `BLINK_VIDEOS` is their folder, `BLINK_MODELS` that of the
/// models. `BLINK_FILTER` can change the pictures (ffmpeg's -vf), say to darken them. Run with `cargo test --release camera -- --ignored --nocapture`.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera::capture::Pace;
    use std::{
        collections::BTreeMap,
        fs,
        path::PathBuf,
        process::{Child, ChildStdout, Command, Stdio},
    };

    fn folder(variable: &str) -> PathBuf {
        std::env::var_os(variable).unwrap_or_else(|| panic!("{variable} is not set")).into()
    }

    /// The videos in a folder and its subfolders.
    fn videos(folder: &Path) -> Vec<PathBuf> {
        let mut found = Vec::new();
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                found.extend(videos(&path));
            } else if path.extension().is_some_and(|e| e == "avi") {
                found.push(path);
            }
        }
        found.sort();
        found
    }

    /// Plays a video as the pictures of a camera, at the camera's pace.
    struct Video {
        ffmpeg: Child,
        pictures: ChildStdout,
        width: usize,
        height: usize,
        data: Vec<u8>,
        times: std::iter::Enumerate<std::vec::IntoIter<f64>>,
        pace: Pace,
    }

    impl Video {
        fn open(file: &Path) -> Self {
            let (width, height) = if file.ends_with("talking.avi") { (720, 576) } else { (640, 480) };
            // Of each picture: its number and its time in seconds.
            let times: Vec<f64> = String::from_utf8_lossy(&fs::read(file.with_extension("txt")).unwrap())
                .lines()
                .filter_map(|line| line.split_whitespace().nth(1)?.parse().ok())
                .collect();
            let mut ffmpeg = Command::new("ffmpeg")
                .args(["-v", "error", "-threads", "1", "-i"])
                .arg(file)
                .args(std::env::var("BLINK_FILTER").iter().flat_map(|filter| ["-vf", filter]))
                .args(["-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "yuyv422", "-"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .spawn()
                .expect("ffmpeg is needed");
            let pictures = ffmpeg.stdout.take().unwrap();
            Self { ffmpeg, pictures, width, height, data: vec![0; width * height * 2], times: times.into_iter().enumerate(), pace: Pace::default() }
        }

        /// The next picture that the camera would take: number, time, picture.
        fn next(&mut self) -> Option<(usize, f64, Picture<'_>)> {
            loop {
                let (number, time) = self.times.next()?;
                self.pictures.read_exact(&mut self.data).ok()?;
                if self.pace.take(time) {
                    return Some((number, time, Picture { data: &self.data, width: self.width, height: self.height, stride: self.width * 2 }));
                }
            }
        }
    }

    impl Drop for Video {
        fn drop(&mut self) {
            let _ = self.ffmpeg.kill();
            let _ = self.ffmpeg.wait();
        }
    }

    /// The labelled blinks as (first picture, last picture), and the last picture with a label.
    fn labels(file: &Path) -> (Vec<(usize, usize)>, usize) {
        let text = fs::read(file.with_extension("tag")).unwrap();
        let text = String::from_utf8_lossy(&text);
        let (mut blinks, mut last) = (BTreeMap::new(), 0);
        for line in text.lines().skip_while(|line| !line.starts_with("#start")).skip(1).take_while(|line| !line.starts_with("#end")) {
            let mut fields = line.trim().split(':').map_while(|n| n.parse::<i64>().ok());
            let (Some(number), Some(blink)) = (fields.next(), fields.next()) else { continue };
            last = number as usize;
            if blink >= 0 {
                blinks.entry(blink).or_insert((last, last)).1 = last;
            }
        }
        (blinks.into_values().collect(), last)
    }

    /// (hits, false alarms, missed): a hit shares more than a fifth of the time
    /// that the label and the detection cover together.
    fn score(labels: &[(usize, usize)], mut found: Vec<(usize, usize)>) -> [usize; 3] {
        let shared = |a: (usize, usize), b: (usize, usize)| {
            let both = (a.1.min(b.1) + 1).saturating_sub(a.0.max(b.0));
            both as f32 / (a.1.max(b.1) + 1 - a.0.min(b.0)) as f32
        };
        let mut hits = 0;
        for &label in labels {
            let best = (0..found.len()).max_by(|&a, &b| shared(label, found[a]).total_cmp(&shared(label, found[b])));
            if let Some(best) = best.filter(|&i| shared(label, found[i]) > 0.2) {
                found.swap_remove(best);
                hits += 1;
            }
        }
        [hits, found.len(), labels.len() - hits]
    }

    fn check(file: &Path) -> [usize; 3] {
        let (blinks, last) = labels(file);
        let mut video = Video::open(file);
        let mut counter = Counter::load(&folder("BLINK_MODELS")).unwrap();
        let mut found = Vec::new();
        let mut numbers = BTreeMap::new();
        while let Some((number, time, picture)) = video.next().filter(|(number, ..)| *number <= last) {
            numbers.insert((time * 1000.0) as i64, number);
            if let Some(began) = counter.see(time, &picture).unwrap() {
                found.push((numbers[&((began * 1000.0) as i64)], number));
            }
        }
        let result = score(&blinks, found);
        println!("{} hits/false/missed {result:?}, face in {:.1}%", file.display(), 100.0 * f64::from(counter.faces) / f64::from(counter.pictures));
        result
    }

    #[test]
    #[ignore = "needs the labelled videos, the models and ffmpeg"]
    fn counts_the_labelled_blinks() {
        let videos = videos(&folder("BLINK_VIDEOS"));
        let (talking, eyeblink): (Vec<_>, Vec<_>) = videos.into_iter().partition(|v| v.ends_with("talking.avi"));
        for (name, videos) in [("Talking Face", talking), ("Eyeblink8", eyeblink)] {
            if videos.is_empty() {
                continue; // a folder with some of them only
            }
            let mut total = [0; 3];
            // Three at a time, to leave some of the computer.
            for videos in videos.chunks(3) {
                std::thread::scope(|scope| {
                    let checks: Vec<_> = videos.iter().map(|v| scope.spawn(|| check(v))).collect();
                    for result in checks.into_iter().map(|c| c.join().unwrap()) {
                        total = [0, 1, 2].map(|i| total[i] + result[i]);
                    }
                });
            }
            let [hits, wrong, missed] = total.map(|n| n as f32);
            let (precision, recall) = (hits / (hits + wrong), hits / (hits + missed));
            println!("{name}: {total:?}, precision {precision:.3}, recall {recall:.3}");
            assert!(precision >= 0.9 && recall >= 0.9);
        }
    }

    /// CPU and memory with a face always there: a video at its real speed.
    #[test]
    #[ignore = "needs a labelled video, the models and ffmpeg, and takes a minute"]
    fn cost_with_a_face() {
        let cpu_secs = || {
            let stat = fs::read_to_string("/proc/self/stat").unwrap();
            // User and system time in 1/100 s, counted from after the name.
            stat.rsplit(") ").next().unwrap().split(' ').skip(11).take(2).map(|n| n.parse::<f64>().unwrap() / 100.0).sum::<f64>()
        };
        let mut counter = Counter::load(&folder("BLINK_MODELS")).unwrap();
        let mut video = Video::open(&videos(&folder("BLINK_VIDEOS"))[0]);
        let (start, cpu) = (Instant::now(), cpu_secs());
        while let Some((_, time, picture)) = video.next().filter(|(_, time, _)| *time < 60.0) {
            std::thread::sleep(Duration::from_secs_f64(time).saturating_sub(start.elapsed()));
            counter.see(time, &picture).unwrap();
        }
        let share = 100.0 * (cpu_secs() - cpu) / start.elapsed().as_secs_f64();
        let memory = fs::read_to_string("/proc/self/smaps_rollup").unwrap();
        println!("{share:.1}% of a core, {}, face in {} of {}", memory.lines().find(|l| l.starts_with("Pss:")).unwrap(), counter.faces, counter.pictures);
    }
}
