//! Everything that differs per operating system lives here, behind the same
//! few functions. The rest of the app never checks which OS it runs on;
//! only the camera has its own files, see camera/mod.rs.
//!
//! | function            | Linux (this build)                       | Windows / macOS (later)       |
//! |---------------------|------------------------------------------|-------------------------------|
//! | prepare_env         | Wayland: run the overlay through XWayland | nothing                      |
//! | configure_overlay   | GTK: never accept focus                   | topmost / NSPanel level      |
//! | can_span_monitors   | on X11 and XWayland                       | Windows: yes; macOS: one window per monitor |
//! | unload_page         | end WebKit's web process                  | nothing yet (CAN_UNLOAD_PAGE) |
//! | spawn_idle_monitor  | Wayland ext-idle-notify-v1                | GetLastInputInfo / IOKit HID |
//! | set_idle_timeout    | recreate the idle notification            | same as above                |
//! | input_pause         | an idle notification that stays           | same as above                |
//! | screen_locked       | logind LockedHint over D-Bus              | WTS session / CGSession      |
//! | screen_kept_on      | idle notifications; KDE, GNOME over D-Bus | power requests / IOPMAssertions |
//! | do_not_disturb      | the notification service over D-Bus       | Focus assist / Focus         |
//! | calls_supported     | whether one of those two can tell         | yes                          |

use std::{
    future::Future,
    sync::{Arc, atomic::AtomicBool},
    time::Duration,
};
use tauri::WebviewWindow;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as imp;

#[cfg(not(target_os = "linux"))]
mod fallback;
#[cfg(not(target_os = "linux"))]
use fallback as imp;

/// Runs first thing in main(), before any windowing code or threads start.
pub fn prepare_env() {
    imp::prepare_env();
}

/// Extra OS-specific settings for the overlay window, applied when it's created.
/// `on_crash` runs on the main thread when the page's process ends unasked, on
/// platforms that can tell.
pub fn configure_overlay(win: &WebviewWindow, on_crash: impl Fn() + Send + 'static) {
    imp::configure_overlay(win, on_crash);
}

/// Whether one window can be put over all monitors here. If not, the overlay
/// covers only the main one.
pub fn can_span_monitors() -> bool {
    imp::can_span_monitors()
}

/// Whether `unload_page` works here. If not, the page stays loaded.
pub const CAN_UNLOAD_PAGE: bool = imp::CAN_UNLOAD_PAGE;

/// Frees the page's memory but keeps its (hidden) window; reloading the window
/// brings the page back.
pub fn unload_page(win: &WebviewWindow) {
    imp::unload_page(win);
}

/// What the idle monitor reports.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub enum InputEvent {
    /// Away: `idle` became true.
    Away,
    /// Back: `idle` became false again.
    Back,
    /// No input for `session_end`, even if a video is playing.
    Rested,
    /// Input again after `Rested`.
    Returned,
}

/// Keeps `idle` true while there has been no keyboard/mouse input for
/// `timeout_ms` (watching a video isn't being away), and calls `on_event` from
/// its own thread. Returns false if this platform/session can't tell.
pub fn spawn_idle_monitor(idle: Arc<AtomicBool>, timeout_ms: u32, session_end: Duration, on_event: impl Fn(InputEvent) + Send + 'static) -> bool {
    imp::spawn_idle_monitor(idle, timeout_ms, session_end, on_event)
}

/// Changes the running idle monitor's `timeout_ms` (no-op if none runs).
pub fn set_idle_timeout(timeout_ms: u32) {
    imp::set_idle_timeout(timeout_ms);
}

/// Ends once there has been no input for `smart::PAUSE`: at once if that is so
/// already, but the first call counts from now. Needs a time limit: it may never
/// end. None if this platform/session can't tell.
pub fn input_pause() -> Option<impl Future<Output = ()> + Send + 'static> {
    imp::input_pause()
}

/// True while an app keeps the screen on, as video calls and players do.
/// Errors count as "no".
pub async fn screen_kept_on() -> bool {
    imp::screen_kept_on().await
}

/// True while notifications are silenced. Errors count as "no".
pub async fn do_not_disturb() -> bool {
    imp::do_not_disturb().await
}

/// Whether `screen_kept_on` or `do_not_disturb` can tell anything here.
pub async fn calls_supported() -> bool {
    imp::calls_supported().await
}

/// True while the session is locked. Errors count as "not locked".
pub async fn screen_locked() -> bool {
    imp::screen_locked().await
}
