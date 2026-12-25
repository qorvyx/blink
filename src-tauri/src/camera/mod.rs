//! Counts blinks with the webcam, so that a reminder comes when you haven't
//! blinked for too long. The camera is used by a helper process: Blink itself,
//! started as `blink --count-blinks <model folder> [<camera>]`. The memory of the models
//! is gone when it ends, and a crash in it doesn't end Blink.

mod gaps;

#[cfg(target_os = "linux")]
mod blinks;
#[cfg(target_os = "linux")]
mod capture;
#[cfg(target_os = "linux")]
mod face;
#[cfg(target_os = "linux")]
mod helper;
#[cfg(target_os = "linux")]
mod models;
#[cfg(target_os = "linux")]
mod supervisor;

#[cfg(target_os = "linux")]
use serde::Deserialize;
use serde::Serialize;
use std::sync::Mutex;
use gaps::Gaps;
use tauri::{AppHandle, Manager as _};
use tokio::{sync::watch, time::Instant};

/// Whether blinks can be counted on this system.
pub const SUPPORTED: bool = cfg!(target_os = "linux");

/// Whether to offer the blink test, which saves numbers about the face: only
/// for people who work on Blink. The helper inherits this.
pub fn dev() -> bool {
    std::env::var("BLINK_ENV").is_ok_and(|env| env == "dev")
}

/// What the helper writes, as JSON, one line each.
#[cfg(target_os = "linux")]
#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum Line {
    /// Once a second: the share of it in which there was a usable face, whether
    /// the camera gave too few pictures to find every blink, whether the eyes
    /// are kept shut, whether there is no face because it's too dark, and which
    /// camera it is.
    Second { seen: f32, slow: bool, shut: bool, dark: bool, #[serde(default)] camera: usize },
    /// Right after each blink, or once the eyes stay shut: how many since the start.
    Blink { blink: u32 },
    /// The last one.
    End { end: Reason },
    /// Only while the camera view is open: a picture and what was seen in it. After the line come
    /// the picture's pixels, 4 bytes each (red, green, blue, 255).
    View(View),
}

#[cfg(target_os = "linux")]
#[derive(Serialize, Deserialize)]
struct View {
    width: usize,
    height: usize,
    /// In seconds.
    time: f64,
    /// How far the eyes are open; None without a usable face.
    openness: Option<f32>,
    /// They count as closed below this, and while they are closed, as open again above it.
    limit: f32,
    closed: bool,
    /// Blinks since the helper started.
    counted: u32,
    /// Points on the eyelids; the picture goes from 0 to 1.
    lids: Vec<(f32, f32)>,
    /// Numbers for the blink test, see `Eyes`; empty without `dev`.
    mesh: Vec<f32>,
    light: Vec<f32>,
}

/// Why the helper ends.
#[cfg(target_os = "linux")]
#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Reason {
    /// Another program opened the camera.
    Taken,
    /// Another program was already using it.
    Busy,
    NoCamera,
    /// The details are in the log.
    Error,
}

/// What the settings window shows about the camera.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "state", content = "error")]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub enum Status {
    #[default]
    Off,
    Downloading,
    Starting,
    Counting,
    /// The camera is on, but too slow to count: most are in the dark.
    TooSlow,
    /// The camera is on, but sees no face because there is too little light.
    TooDark,
    CameraInUse,
    NoCamera,
    /// With a sentence that says what went wrong.
    Failed(String),
}

/// What the helper should run for.
#[derive(Clone, Copy, Default)]
struct Wanted {
    count: bool,
    /// The camera view is open.
    view: bool,
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl Wanted {
    fn any(self) -> bool {
        self.count || self.view
    }
}

/// What the scheduler, the tray and the settings window need of the camera.
#[derive(Default)]
pub struct BlinkCounter {
    wanted: watch::Sender<Wanted>,
    gaps: Mutex<Gaps>,
    status: Mutex<Status>,
    /// When your face was last seen. Kept when counting stops.
    face_seen: Mutex<Option<Instant>>,
    /// For the camera view: the newest `View` line with its picture, until it is taken.
    view: Mutex<Vec<u8>>,
}

impl BlinkCounter {
    /// Starts or stops counting. Doesn't wait for it.
    pub fn want(&self, on: bool) {
        self.wanted.send_modify(|wanted| wanted.count = on);
    }

    /// Since when you haven't blinked; None if that isn't certain.
    pub fn no_blink_since(&self) -> Option<Instant> {
        self.gaps.lock().unwrap().since(Instant::now())
    }

    /// The last blink since counting started.
    pub fn last_blink(&self) -> Option<Instant> {
        self.gaps.lock().unwrap().last_blink
    }

    /// Whether you keep your eyes shut.
    pub fn shut(&self) -> bool {
        self.gaps.lock().unwrap().shut(Instant::now())
    }

    /// When the camera last saw your face, if ever.
    pub fn face_seen(&self) -> Option<Instant> {
        *self.face_seen.lock().unwrap()
    }

    pub fn status(&self) -> Status {
        self.status.lock().unwrap().clone()
    }

    /// While the camera view is open, the camera is on whatever the settings
    /// say.
    pub fn set_viewed(&self, on: bool) {
        self.wanted.send_modify(|wanted| wanted.view = on);
        if !on {
            self.take_view();
        }
    }

    pub fn viewed(&self) -> bool {
        self.wanted.borrow().view
    }

    /// What to show in the camera view; empty if there is nothing new.
    pub fn take_view(&self) -> Vec<u8> {
        std::mem::take(&mut *self.view.lock().unwrap())
    }
}

#[cfg(target_os = "linux")]
fn models_folder(app: &AppHandle) -> tauri::Result<std::path::PathBuf> {
    Ok(app.path().app_data_dir()?.join(models::FOLDER))
}

/// Whether the models are on this computer already.
#[cfg(target_os = "linux")]
pub fn has_models(app: &AppHandle) -> bool {
    models_folder(app).is_ok_and(|folder| models::there(&folder))
}

#[cfg(not(target_os = "linux"))]
pub fn has_models(_app: &AppHandle) -> bool {
    false
}

/// Runs the helper if this process was started as one.
#[cfg(target_os = "linux")]
pub fn run_if_asked() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().is_none_or(|arg| arg != "--count-blinks") {
        return false;
    }
    let models = args.next().unwrap_or_default();
    let camera = args.next().and_then(|number| number.to_str()?.parse().ok()).unwrap_or(0);
    helper::run(models.as_ref(), camera);
    true
}

#[cfg(not(target_os = "linux"))]
pub fn run_if_asked() -> bool {
    false
}

/// Starts the task that runs the helper whenever counting is wanted.
#[cfg(target_os = "linux")]
pub fn spawn(app: AppHandle) {
    let wanted = app.state::<crate::AppState>().camera.wanted.subscribe();
    // Now: after an update, the path of the running program is no longer right.
    let program = std::env::current_exe().unwrap_or_else(|_| "blink".into());
    tauri::async_runtime::spawn(supervisor::run(app, program, wanted));
}

#[cfg(not(target_os = "linux"))]
pub fn spawn(_app: AppHandle) {}
