//! Runs the helper process while blinks should be counted: gets the models,
//! starts it, reads its lines, stops it, and tries again after a problem.

use super::{Line, Reason, Status, Wanted, gaps::Gaps, helper::{HIDE, SHOW}, models, models_folder};
use crate::{AppState, control, scheduler::Command as Tell, tray};
use std::{io, path::{Path, PathBuf}, process::Stdio, sync::Arc, time::Duration};
use tauri::{AppHandle, Manager as _, async_runtime::spawn_blocking};
use tokio::{
    io::{AsyncBufReadExt as _, AsyncReadExt as _, AsyncWriteExt as _, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::watch,
    time::{Instant, timeout},
};

/// Wait before the first try after a problem, and before all later ones.
const FIRST_RETRY: Duration = Duration::from_secs(60);
const LATER_RETRY: Duration = Duration::from_secs(5 * 60);
/// The helper writes a line a second. Without one for this long, it hangs.
const LONGEST_SILENCE: Duration = Duration::from_secs(10);
/// How long the helper may take to end by itself.
const STOP_TIMEOUT: Duration = Duration::from_secs(2);

/// Counting for this long means that it works: the next problem is a new one.
const WORKED: Duration = Duration::from_secs(2 * 60);

/// Whether something is so in most seconds. Single ones say nothing: the camera
/// is slow at the start, or when the computer is busy.
#[derive(Default)]
struct Mostly {
    /// The last ten seconds, one bit each.
    seconds: u32,
    so: bool,
}

impl Mostly {
    /// Takes the next second. It is so from 5 of 10 on, until there are only 2.
    fn second(&mut self, so: bool) -> bool {
        self.seconds = (self.seconds << 1 | u32::from(so)) & 0x3ff;
        self.so = self.seconds.count_ones() >= if self.so { 3 } else { 5 };
        self.so
    }
}

/// Why counting stopped although it is still wanted.
struct Problem {
    status: Status,
    /// It worked for a while before.
    worked: bool,
}

pub async fn run(app: AppHandle, program: PathBuf, mut wanted: watch::Receiver<Wanted>) {
    // The one that last saw your face: that of a closed laptop never does.
    let mut camera = 0;
    while wanted.wait_for(|wanted| wanted.any()).await.is_ok() {
        let mut retry = FIRST_RETRY;
        while let Some(problem) = count(&app, &program, &mut camera, &mut wanted).await {
            if problem.worked {
                retry = FIRST_RETRY;
            }
            log::info!("not counting blinks: {:?}; next try in {} s", problem.status, retry.as_secs());
            show(&app, problem.status);
            if timeout(retry, not_wanted(&mut wanted)).await.is_ok() {
                break;
            }
            retry = LATER_RETRY;
        }
        show(&app, Status::Off);
    }
}

/// Ends once counting isn't wanted any more.
async fn not_wanted(wanted: &mut watch::Receiver<Wanted>) {
    let _ = wanted.wait_for(|wanted| !wanted.any()).await;
}

/// Ends once the switch is off and the camera view is closed. A slow download goes on while you're away.
async fn switched_off(app: &AppHandle, wanted: &mut watch::Receiver<Wanted>) {
    // The scheduler decides again after every change of the settings.
    let state = app.state::<AppState>();
    while state.settings.lock().unwrap().smart.count_blinks || state.camera.viewed() {
        if wanted.changed().await.is_err() {
            return;
        }
    }
}

/// Counts blinks until that isn't wanted any more (None), or a problem.
async fn count(app: &AppHandle, program: &Path, camera: &mut usize, wanted: &mut watch::Receiver<Wanted>) -> Option<Problem> {
    let failed = |e| Some(Problem { status: Status::Failed(e), worked: false });
    let folder = match models_folder(app) {
        Ok(folder) => folder,
        Err(e) => return failed(format!("There is no folder for the face model ({e}).")),
    };
    let ready = tokio::select! {
        () = switched_off(app, wanted) => return None,
        ready = get_models(app, folder.clone()) => ready,
    };
    if let Err(e) = ready {
        return failed(e);
    }
    if !wanted.borrow().any() {
        return None;
    }

    show(app, Status::Starting);
    let (mut helper, lines) = match start(program, folder, *camera) {
        Ok(started) => started,
        Err(e) => return failed(format!("The blink counter could not be started ({e}).")),
    };
    let started = Instant::now();
    let status = tokio::select! {
        () = not_wanted(wanted) => None,
        status = follow(app, lines, camera) => Some(status),
        () = pass_on_view(app, helper.stdin.as_mut()) => None,
    };
    *app.state::<AppState>().camera.gaps.lock().unwrap() = Gaps::default();
    app.state::<AppState>().camera.take_view();
    stop(&mut helper).await;
    status.map(|status| Problem { status, worked: started.elapsed() >= WORKED })
}

/// Downloads the models unless they are there.
async fn get_models(app: &AppHandle, folder: PathBuf) -> Result<(), String> {
    let there = folder.clone();
    if spawn_blocking(move || models::complete(&there)).await.unwrap_or(false) {
        return Ok(());
    }
    show(app, Status::Downloading);
    // Gone when this function is dropped, which ends the download.
    let wanted = Arc::new(());
    let still_wanted = Arc::downgrade(&wanted);
    spawn_blocking(move || models::download(&folder, &still_wanted)).await.unwrap_or_else(|e| Err(e.to_string()))
}

fn start(program: &Path, models: PathBuf, camera: usize) -> io::Result<(Child, ChildStdout)> {
    let mut helper = Command::new(program)
        .arg("--count-blinks")
        .arg(models)
        .arg(camera.to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let lines = helper.stdout.take().ok_or(io::ErrorKind::BrokenPipe)?;
    log::debug!("the blink counter started");
    Ok((helper, lines))
}

/// Tells the helper when the camera view opens and closes. Never ends.
async fn pass_on_view(app: &AppHandle, input: Option<&mut ChildStdin>) {
    let mut wanted = app.state::<AppState>().camera.wanted.subscribe();
    if let Some(input) = input {
        loop {
            let on = wanted.borrow_and_update().view;
            // If the helper is gone, its last line says why.
            if input.write_all(&[if on { SHOW } else { HIDE }]).await.is_err() || wanted.wait_for(|wanted| wanted.view != on).await.is_err() {
                break;
            }
        }
    }
    std::future::pending().await
}

/// Passes on what the helper's lines say, and returns why they ended.
async fn follow(app: &AppHandle, lines: ChildStdout, used: &mut usize) -> Status {
    let mut lines = BufReader::new(lines).lines();
    let (mut slow_seconds, mut dark_seconds) = (Mostly::default(), Mostly::default());
    loop {
        let line = match timeout(LONGEST_SILENCE, lines.next_line()).await {
            Ok(Ok(Some(line))) => line,
            Ok(_) => return Status::Failed("The blink counter ended unexpectedly.".into()),
            Err(_) => return Status::Failed("The blink counter doesn't answer.".into()),
        };
        match serde_json::from_str(&line) {
            Ok(Line::Second { seen, slow, shut, dark, camera: number }) => {
                let camera = &app.state::<AppState>().camera;
                let face = seen >= FACE_THERE;
                if face {
                    *used = number;
                    *camera.face_seen.lock().unwrap() = Some(Instant::now());
                }
                let too_slow = slow_seconds.second(slow);
                let too_dark = dark_seconds.second(dark && !face);
                if camera.gaps.lock().unwrap().second(Instant::now(), face && !too_slow, shut) {
                    control::send(app, Tell::FaceAppeared);
                }
                show(app, match (too_dark, too_slow) {
                    (true, _) => Status::TooDark,
                    (false, true) => Status::TooSlow,
                    (false, false) => Status::Counting,
                });
            }
            // Too slow, it finds only some of them, and the interval decides.
            Ok(Line::Blink { .. }) if slow_seconds.so => {}
            Ok(Line::Blink { .. }) => {
                app.state::<AppState>().camera.gaps.lock().unwrap().blink(Instant::now());
                control::send(app, Tell::Blinked);
            }
            Ok(Line::End { end }) => return ended(end),
            Ok(Line::View(view)) => {
                let mut data = line.into_bytes();
                data.push(b'\n');
                let start = data.len();
                data.resize(start + view.width * view.height * 4, 0);
                match timeout(LONGEST_SILENCE, lines.get_mut().read_exact(&mut data[start..])).await {
                    Ok(Ok(_)) => {
                        let camera = &app.state::<AppState>().camera;
                        if camera.viewed() {
                            *camera.view.lock().unwrap() = data;
                        }
                    }
                    _ => return Status::Failed("The blink counter ended unexpectedly.".into()),
                }
            }
            Err(_) => return Status::Failed("The blink counter gave an answer Blink doesn't understand.".into()),
        }
    }
}

/// What the helper's reason for ending means.
fn ended(reason: Reason) -> Status {
    match reason {
        Reason::Taken | Reason::Busy => Status::CameraInUse,
        Reason::NoCamera => Status::NoCamera,
        Reason::Error => Status::Failed("The camera could not be used.".into()),
    }
}

/// Share of a second with a face from which you count as being there.
const FACE_THERE: f32 = 0.5;

/// Closing its input tells the helper to end.
async fn stop(helper: &mut Child) {
    drop(helper.stdin.take());
    if timeout(STOP_TIMEOUT, helper.wait()).await.is_err() {
        log::warn!("the blink counter didn't end by itself");
        let _ = helper.kill().await;
    }
    log::debug!("the blink counter ended");
}

/// Shows the status in the tray and the settings window, if it is a new one.
fn show(app: &AppHandle, status: Status) {
    {
        let state = app.state::<AppState>();
        let mut shown = state.camera.status.lock().unwrap();
        if *shown == status {
            return;
        }
        *shown = status;
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        tray::show_camera(&handle);
        control::notify(&handle);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera::View;

    #[test]
    fn single_seconds_say_nothing() {
        let mut mostly = Mostly::default();
        assert!(!(0..20).any(|n| mostly.second(n % 3 == 0)));
        let mut mostly = Mostly::default();
        let so: Vec<bool> = (0..20).map(|n| mostly.second(n < 10)).collect();
        assert_eq!((so.iter().position(|&so| so), so.iter().rposition(|&so| so)), (Some(4), Some(16)));
    }

    #[test]
    fn the_kinds_of_lines_are_told_apart() {
        let line = |text| serde_json::from_str::<Line>(text);
        assert!(matches!(line(r#"{"seen":0.93,"slow":false,"shut":true,"dark":false,"camera":1}"#), Ok(Line::Second { seen: 0.93, slow: false, shut: true, dark: false, camera: 1 })));
        assert!(matches!(line(r#"{"blink":7}"#), Ok(Line::Blink { blink: 7 })));
        assert!(matches!(line(r#"{"end":"no_camera"}"#), Ok(Line::End { end: Reason::NoCamera })));
        let view = r#"{"width":2,"height":1,"time":1.5,"openness":null,"limit":0.1,"closed":false,"counted":3,"lids":[],"mesh":[],"light":[0.5]}"#;
        assert!(matches!(line(view), Ok(Line::View(View { width: 2, openness: None, counted: 3, .. }))));
        assert!(line("{}").is_err() && line("hello").is_err());
    }
}
