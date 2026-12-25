//! Reads pictures from the webcam with V4L2, Linux's camera interface. The
//! camera's own settings are never changed, and it is let go as soon as another
//! program opens it: only one can use it at a time, and a call goes first.

use super::face::Picture;
use std::{
    fs::File,
    io::{self, Read},
    os::{
        fd::{AsRawFd, FromRawFd, OwnedFd},
        unix::{ffi::OsStrExt, fs::OpenOptionsExt},
    },
    path::{Path, PathBuf},
    ptr,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Instant,
};

/// Why there are no more pictures.
#[derive(Debug)]
pub enum End {
    /// Another program opened the camera.
    Taken,
    /// Another program was already using it.
    Busy,
    NoCamera,
    Error(String),
}

impl From<io::Error> for End {
    fn from(e: io::Error) -> Self {
        match e.raw_os_error() {
            Some(libc::EBUSY) => Self::Busy,
            // Unplugged.
            Some(libc::ENODEV | libc::ENXIO | libc::ENOENT) => Self::NoCamera,
            _ => Self::Error(format!("camera: {e}")),
        }
    }
}

// ---- The parts of <linux/videodev2.h> used here ----------------------------

const CAPTURE: u32 = 1; // V4L2_BUF_TYPE_VIDEO_CAPTURE
const MMAP: u32 = 1; // V4L2_MEMORY_MMAP
const NOT_INTERLACED: u32 = 1; // V4L2_FIELD_NONE
const YUYV: u32 = u32::from_le_bytes(*b"YUYV");
const CAN_CAPTURE: u32 = 0x0400_0001; // V4L2_CAP_STREAMING | V4L2_CAP_VIDEO_CAPTURE
const DAMAGED: u32 = 0x40; // V4L2_BUF_FLAG_ERROR

#[repr(C)]
#[derive(Default)]
struct Capability {
    names: [[u8; 16]; 5],
    version: u32,
    capabilities: u32,
    device_caps: u32,
    reserved: [u32; 3],
}

#[repr(C)]
#[derive(Default)]
struct FormatInfo {
    index: u32,
    kind: u32,
    flags: u32,
    description: [u8; 32],
    pixel_format: u32,
    reserved: [u32; 4],
}

#[repr(C)]
#[derive(Default)]
struct Format {
    kind: u32,
    padding: u32,
    width: u32,
    height: u32,
    pixel_format: u32,
    field: u32,
    bytes_per_line: u32,
    size: u32,
    rest: [u64; 22],
}

#[repr(C)]
#[derive(Default)]
struct Rate {
    kind: u32,
    capability: u32,
    mode: u32,
    /// Seconds per picture, as a fraction.
    time: [u32; 2],
    rest: [[u32; 23]; 2],
}

#[repr(C)]
#[derive(Default)]
struct BufferRequest {
    count: u32,
    kind: u32,
    memory: u32,
    rest: [u32; 2],
}

#[repr(C)]
#[derive(Default)]
struct Buffer {
    index: u32,
    kind: u32,
    used: u32,
    flags: u32,
    field: u32,
    secs: i64,
    micros: i64,
    timecode: [u32; 4],
    sequence: u32,
    memory: u32,
    offset: u64,
    length: u32,
    rest: [u32; 2],
}

const READ: usize = 2;
const WRITE: usize = 1;
const BOTH: usize = 3;

/// Sends the camera request `number`. Its size is part of the request, so the
/// kernel refuses a struct of the wrong size.
fn request<T>(camera: &File, direction: usize, number: usize, data: &mut T) -> io::Result<()> {
    let code = direction << 30 | size_of::<T>() << 16 | usize::from(b'V') << 8 | number;
    // SAFETY: the kernel only accepts the code if it includes the size of what
    // it reads and writes, and `data` has that size. All fields are plain numbers.
    check(unsafe { libc::ioctl(camera.as_raw_fd(), code as _, ptr::from_mut(data)) }).map(drop)
}

fn check(result: libc::c_int) -> io::Result<libc::c_int> {
    if result < 0 { Err(io::Error::last_os_error()) } else { Ok(result) }
}

/// A picture buffer shared with the camera driver.
struct Shared {
    start: *mut libc::c_void,
    length: usize,
}

impl Shared {
    fn new(camera: &File, buffer: &Buffer) -> io::Result<Self> {
        let length = buffer.length as usize;
        // SAFETY: a new mapping at a place the kernel chooses touches no other memory.
        let start = unsafe { libc::mmap(ptr::null_mut(), length, libc::PROT_READ, libc::MAP_SHARED, camera.as_raw_fd(), buffer.offset as _) };
        if start == libc::MAP_FAILED { Err(io::Error::last_os_error()) } else { Ok(Self { start, length }) }
    }

    fn bytes(&self) -> &[u8] {
        // SAFETY: the mapping has this length and lives as long as `self`. The
        // driver only writes to it between queueing and dequeueing, and
        // `Camera::wait` lends it out only outside of that.
        unsafe { std::slice::from_raw_parts(self.start.cast(), self.length) }
    }
}

impl Drop for Shared {
    fn drop(&mut self) {
        // SAFETY: made by mmap with this length, and no borrow outlives `self`.
        unsafe { libc::munmap(self.start, self.length) };
    }
}

/// Reports when a file is opened, by any program.
fn watch(path: &Path) -> io::Result<File> {
    let name = std::ffi::CString::new(path.as_os_str().as_bytes())?;
    // SAFETY: the new descriptor belongs to nothing else, and `name` is a
    // string that ends with a zero and outlives the call.
    unsafe {
        let watch = OwnedFd::from_raw_fd(check(libc::inotify_init1(libc::IN_CLOEXEC))?);
        check(libc::inotify_add_watch(watch.as_raw_fd(), name.as_ptr(), libc::IN_OPEN))?;
        Ok(watch.into())
    }
}

/// Lets others use the camera, even while we still have it open.
fn let_go(camera: &File) {
    let _ = request(camera, WRITE, 19, &mut CAPTURE.clone()); // VIDIOC_STREAMOFF
    // No buffers. A picture that is still being looked at stays in memory until it is unmapped.
    let _ = request(camera, BOTH, 8, &mut BufferRequest { kind: CAPTURE, memory: MMAP, ..Default::default() }); // VIDIOC_REQBUFS
}

/// Lets go of the camera when another program opens it, and then sets the
/// returned flag. In a thread of its own: the other program tries to start the
/// camera within milliseconds, and looking at a picture takes longer.
fn yield_to_others(camera: &File, mut opened: File) -> io::Result<Arc<AtomicBool>> {
    let taken = Arc::new(AtomicBool::new(false));
    let (camera, flag) = (camera.try_clone()?, taken.clone());
    thread::spawn(move || {
        let mut event = [0; size_of::<libc::inotify_event>()];
        let read = opened.read_exact(&mut event);
        let what = u32::from_ne_bytes([event[4], event[5], event[6], event[7]]);
        // Otherwise the device is gone, which `Camera::next` finds out by itself.
        if read.is_ok() && what & libc::IN_OPEN != 0 {
            flag.store(true, Ordering::Relaxed);
            let_go(&camera);
        }
    });
    Ok(taken)
}

/// Picks 15 pictures a second, whatever the camera's own rate is.
#[derive(Default)]
pub struct Pace {
    next: f64,
}

impl Pace {
    const STEP: f64 = 1.0 / 15.0;
    /// Pictures don't come at exact times.
    const EARLY: f64 = 0.01;

    pub fn take(&mut self, time: f64) -> bool {
        let take = time + Self::EARLY >= self.next;
        if take {
            self.next = (self.next + Self::STEP).max(time);
        }
        take
    }
}

pub struct Camera {
    /// Which of the usable cameras this is.
    pub number: usize,
    /// How many cameras there were when it was opened, and all devices then.
    pub count: usize,
    devices: Vec<PathBuf>,
    buffers: Vec<Shared>,
    file: File,
    taken: Arc<AtomicBool>,
    format: Format,
    pace: Pace,
    /// The buffer of the picture that `next` returned.
    lent: Option<Buffer>,
}

impl Camera {
    /// Starts one of the cameras with a format that needs no decoding: the
    /// first for `number` 0, and so on in a circle. One that can't be used is
    /// passed over.
    pub fn open(number: usize) -> Result<Self, End> {
        let devices = devices()?;
        let mut cameras = devices.clone();
        cameras.retain(|path| open(path).is_ok_and(|file| has_yuyv(&file)));
        let count = cameras.len();
        let mut problem = None;
        for i in 0..count {
            let number = (number + i) % count;
            match Self::start(&cameras[number]) {
                Ok(mut camera) => {
                    (camera.number, camera.count, camera.devices) = (number, count, devices);
                    return Ok(camera);
                }
                Err(e) => problem = problem.or(Some(e)),
            }
        }
        Err(problem.unwrap_or(End::NoCamera))
    }

    fn start(path: &Path) -> Result<Self, End> {
        let mut opened = watch(path)?;
        let file = open(path)?;
        opened.read_exact(&mut [0; size_of::<libc::inotify_event>()])?; // that was us
        // Now nobody is missed: who opens it from here on is reported.
        if in_use(path) {
            return Err(End::Busy);
        }
        let mut format = Format { kind: CAPTURE, width: 640, height: 480, pixel_format: YUYV, field: NOT_INTERLACED, ..Default::default() };
        request(&file, BOTH, 5, &mut format)?; // VIDIOC_S_FMT
        // Not every camera can change its rate, and `Pace` copes with any.
        let _ = request(&file, BOTH, 22, &mut Rate { kind: CAPTURE, time: [1, 30], ..Default::default() }); // VIDIOC_S_PARM

        let mut wanted = BufferRequest { count: 4, kind: CAPTURE, memory: MMAP, ..Default::default() };
        request(&file, BOTH, 8, &mut wanted)?; // VIDIOC_REQBUFS
        let mut buffers = Vec::new();
        for index in 0..wanted.count {
            let mut buffer = Buffer { index, kind: CAPTURE, memory: MMAP, ..Default::default() };
            request(&file, BOTH, 9, &mut buffer)?; // VIDIOC_QUERYBUF
            buffers.push(Shared::new(&file, &buffer)?);
            request(&file, BOTH, 15, &mut buffer)?; // VIDIOC_QBUF
        }
        request(&file, WRITE, 18, &mut CAPTURE.clone())?; // VIDIOC_STREAMON
        let taken = yield_to_others(&file, opened)?;
        Ok(Self { number: 0, count: 0, devices: Vec::new(), buffers, file, taken, format, pace: Pace::default(), lent: None })
    }

    /// Whether another camera may be worth a try, maybe one plugged in since.
    pub fn has_others(&self) -> bool {
        self.count > 1 || devices().is_ok_and(|now| now != self.devices)
    }

    /// Waits for the next picture, with its time in seconds. None if there is
    /// none until `until`.
    pub fn next(&mut self, until: Instant) -> Result<Option<(f64, Picture<'_>)>, End> {
        let taken = self.taken.clone();
        let picture = self.wait(until);
        // Once it is let go, waiting for a picture fails.
        if taken.load(Ordering::Relaxed) { Err(End::Taken) } else { picture }
    }

    fn wait(&mut self, until: Instant) -> Result<Option<(f64, Picture<'_>)>, End> {
        let (width, height, stride) = (self.format.width as usize, self.format.height as usize, self.format.bytes_per_line as usize);
        loop {
            if let Some(mut buffer) = self.lent.take() {
                request(&self.file, BOTH, 15, &mut buffer)?; // VIDIOC_QBUF
            }
            let mut ready = libc::pollfd { fd: self.file.as_raw_fd(), events: libc::POLLIN, revents: 0 };
            let wait = until.saturating_duration_since(Instant::now()).as_millis() as libc::c_int;
            // SAFETY: `ready` is the one entry announced.
            match check(unsafe { libc::poll(&raw mut ready, 1, wait) }) {
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Ok(0) => return Ok(None),
                result => result?,
            };
            let mut buffer = Buffer { kind: CAPTURE, memory: MMAP, ..Default::default() };
            request(&self.file, BOTH, 17, &mut buffer)?; // VIDIOC_DQBUF
            let time = buffer.secs as f64 + buffer.micros as f64 / 1e6;
            let whole = buffer.flags & DAMAGED == 0 && buffer.used as usize >= stride * height;
            let index = buffer.index as usize;
            self.lent = Some(buffer);
            if whole && self.pace.take(time) {
                return Ok(Some((time, Picture { data: self.buffers[index].bytes(), width, height, stride })));
            }
        }
    }
}

impl Drop for Camera {
    fn drop(&mut self) {
        // Closing it isn't enough: `yield_to_others` has it open too.
        let_go(&self.file);
    }
}

/// /dev/video0, /dev/video1 and so on, in this order.
fn devices() -> io::Result<Vec<PathBuf>> {
    let mut numbers = Vec::new();
    for entry in std::fs::read_dir("/dev")? {
        let name = entry?.file_name();
        numbers.extend(name.to_str().and_then(|n| n.strip_prefix("video")?.parse::<u32>().ok()));
    }
    numbers.sort_unstable();
    Ok(numbers.into_iter().map(|n| format!("/dev/video{n}").into()).collect())
}

fn open(path: &Path) -> io::Result<File> {
    File::options().read(true).write(true).custom_flags(libc::O_NONBLOCK).open(path)
}

/// Whether another program has the camera open. It may use it any moment without
/// opening it again, and then it couldn't. PipeWire doesn't count: it keeps
/// cameras open for nothing, and opens them again to use them.
fn in_use(path: &Path) -> bool {
    let entries = std::fs::read_dir("/proc").into_iter().flatten().flatten();
    // Numbers only: "self" is there too.
    let processes = entries.filter_map(|entry| entry.file_name().to_str()?.parse::<u32>().ok());
    processes
        .filter(|process| *process != std::process::id())
        .map(|process| PathBuf::from(format!("/proc/{process}")))
        // Those of other users can't be read.
        .filter(|process| {
            let files = std::fs::read_dir(process.join("fd")).into_iter().flatten().flatten();
            files.filter_map(|file| std::fs::read_link(file.path()).ok()).any(|file| file == path)
        })
        .filter_map(|process| std::fs::read_to_string(process.join("comm")).ok())
        .any(|name| !["pipewire", "wireplumber"].contains(&name.trim()))
}

/// Whether this is a camera, and has pictures in the format YUYV. One webcam
/// often has several devices, and only the first gives pictures.
fn has_yuyv(camera: &File) -> bool {
    let mut device = Capability::default();
    let can_capture = request(camera, READ, 0, &mut device).is_ok() && device.device_caps & CAN_CAPTURE == CAN_CAPTURE; // VIDIOC_QUERYCAP
    can_capture
        && (0..)
            .map_while(|index| {
                let mut format = FormatInfo { index, kind: CAPTURE, ..Default::default() };
                request(camera, BOTH, 2, &mut format).ok().map(|()| format.pixel_format) // VIDIOC_ENUM_FMT
            })
            .any(|format| format == YUYV)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// How many pictures a second are taken at a camera's rate, with times that
    /// are up to 5 ms off.
    fn taken(rate: u32) -> usize {
        let mut pace = Pace::default();
        (0..rate * 10).filter(|n| pace.take(1000.0 + f64::from(*n) / f64::from(rate) + f64::from(n % 3) * 0.0025)).count() / 10
    }

    #[test]
    fn takes_15_pictures_a_second_if_there_are() {
        assert_eq!([60, 30, 15, 10].map(taken), [15, 15, 15, 10]);
        assert!((13..=15).contains(&taken(25)));
    }

    #[test]
    fn structs_have_the_size_the_kernel_expects() {
        let sizes = [size_of::<Capability>(), size_of::<FormatInfo>(), size_of::<Format>(), size_of::<Rate>(), size_of::<BufferRequest>(), size_of::<Buffer>()];
        assert_eq!(sizes, [104, 64, 208, 204, 20, 88]);
    }
}
