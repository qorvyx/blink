//! Everything that differs per operating system lives here, behind the same
//! few functions. The rest of the app never checks which OS it runs on.
//!
//! | function            | Linux (this build)                       | Windows / macOS (later)       |
//! |---------------------|------------------------------------------|-------------------------------|
//! | prepare_env         | Wayland: run the overlay through XWayland | nothing                      |
//! | configure_overlay   | GTK: never accept focus                   | topmost / NSPanel level      |
//! | spawn_idle_monitor  | Wayland ext-idle-notify-v1                | GetLastInputInfo / IOKit HID |
//! | set_idle_timeout    | recreate the idle notification            | same as above                |
//! | screen_locked       | logind LockedHint over D-Bus              | WTS session / CGSession      |

use std::sync::{Arc, atomic::AtomicBool};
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

/// Extra OS-specific settings for the overlay window, applied once at startup.
pub fn configure_overlay(win: &WebviewWindow) {
    imp::configure_overlay(win);
}

/// Keeps `idle` true while there has been no keyboard/mouse input for
/// `timeout_ms`. Returns false if this platform/session can't tell.
pub fn spawn_idle_monitor(idle: Arc<AtomicBool>, timeout_ms: u32) -> bool {
    imp::spawn_idle_monitor(idle, timeout_ms)
}

/// Changes the running idle monitor's `timeout_ms` (no-op if none runs).
pub fn set_idle_timeout(timeout_ms: u32) {
    imp::set_idle_timeout(timeout_ms);
}

/// True while the session is locked. Errors count as "not locked".
pub async fn screen_locked() -> bool {
    imp::screen_locked().await
}
