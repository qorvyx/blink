//! Placeholder for Windows and macOS until their real versions are written.
//! The app runs, but without idle/lock detection.

use super::InputEvent;
use std::{
    future::Ready,
    sync::{Arc, atomic::AtomicBool},
    time::Duration,
};
use tauri::WebviewWindow;

pub fn prepare_env() {}

pub fn configure_overlay(_win: &WebviewWindow, _on_crash: impl Fn() + Send + 'static) {}

pub fn can_span_monitors() -> bool {
    cfg!(windows)
}

pub const CAN_UNLOAD_PAGE: bool = false;

pub fn unload_page(_win: &WebviewWindow) {}

pub fn spawn_idle_monitor(_idle: Arc<AtomicBool>, _timeout_ms: u32, _session_end: Duration, _on_event: impl Fn(InputEvent) + Send + 'static) -> bool {
    false
}

pub fn set_idle_timeout(_timeout_ms: u32) {}

pub fn input_pause() -> Option<Ready<()>> {
    None
}

pub async fn screen_locked() -> bool {
    false
}

pub async fn screen_kept_on() -> bool {
    false
}

pub async fn do_not_disturb() -> bool {
    false
}

pub async fn calls_supported() -> bool {
    false
}
