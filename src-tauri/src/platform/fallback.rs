//! Placeholder for Windows and macOS until their real versions are written.
//! The app runs, but without idle/lock detection.

use std::sync::{Arc, atomic::AtomicBool};
use tauri::WebviewWindow;

pub fn prepare_env() {}

pub fn configure_overlay(_win: &WebviewWindow, _on_crash: impl Fn() + Send + 'static) {}

pub fn can_span_monitors() -> bool {
    cfg!(windows)
}

pub const CAN_UNLOAD_PAGE: bool = false;

pub fn unload_page(_win: &WebviewWindow) {}

pub fn spawn_idle_monitor(_idle: Arc<AtomicBool>, _timeout_ms: u32) -> bool {
    false
}

pub fn set_idle_timeout(_timeout_ms: u32) {}

pub async fn screen_locked() -> bool {
    false
}
