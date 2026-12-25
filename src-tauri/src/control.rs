//! Changing Blink's settings: one path shared by the tray and the settings
//! window, plus the settings window itself and its commands.
//!
//! Threads: every function that changes something runs on the main thread. The
//! tray's menu events arrive there, and the window's commands are deliberately
//! not `async`, so Tauri runs them there too. Changes are therefore never
//! interleaved, and the menu calls they lead to run directly instead of
//! waiting for the main thread. Even so, no settings or animations lock is held
//! while calling into the menu or a window.

use crate::{
    AppState, camera,
    overlay::{self, AnimationInfo, Pick},
    platform, quiet,
    scheduler::Command,
    settings::{LoadError, Settings, Smart},
    tray,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{sync::atomic::Ordering, time::Duration};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;

pub const LABEL: &str = "settings";
const CHANGED_EVENT: &str = "settings://changed";
/// On close, the page first sends its last change. If it doesn't answer (e.g.
/// it crashed), the window is closed after this long anyway.
const CLOSE_TIMEOUT: Duration = Duration::from_secs(3);
/// Held while the window is being opened.
static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
/// Longest wait, before opening the window, to find out what the system supports.
const SUPPORT_TIMEOUT: Duration = Duration::from_secs(2);

/// Longest text accepted for a string option (colors and choices are short).
const MAX_TEXT_CHARS: usize = 200;
/// Far beyond any real option; keeps absurd sizes out of the page's layout.
const MAX_NUMBER: f64 = 1_000_000.0;
const STILL_STARTING: &str = "Blink is still starting. Try again in a moment.";

// ---- Changing settings ----------------------------------------------------

pub fn send(app: &AppHandle, cmd: Command) {
    let _ = app.state::<AppState>().scheduler.send(cmd);
}

/// Changes the settings and saves them.
///
/// If the file can't be written, the change stays in memory: it is already
/// visible (tray ticks, reminders), taking it back would be more surprising,
/// and the next successful save writes everything. The failure is logged and
/// kept in `save_error`, which the settings window shows until a save works.
fn change(app: &AppHandle, edit: impl FnOnce(&mut Settings)) {
    let state = app.state::<AppState>();
    let result = {
        let mut s = state.settings.lock().unwrap();
        edit(&mut s);
        s.sanitize();
        s.save(&state.settings_path)
    };
    record_save(&state, result);
}

/// Logs a failed save and remembers it for the settings window; a successful
/// one clears the message.
pub fn record_save(state: &AppState, result: std::io::Result<()>) {
    if let Err(e) = &result {
        log::warn!("could not save settings: {e}");
    }
    *state.save_error.lock().unwrap() = result.err().map(|e| e.to_string());
}

/// Chooses one animation, which ends the rotation.
pub fn set_animation(app: &AppHandle, id: &str) {
    change(app, |s| {
        s.animation = id.to_string();
        s.rotate = false;
    });
    tray::show_animation(app);
    notify(app);
}

pub fn set_rotate(app: &AppHandle, on: bool) {
    change(app, |s| s.rotate = on);
    tray::show_animation(app);
    notify(app);
}

pub fn set_quiet_hours(app: &AppHandle, on: bool) {
    change(app, |s| s.quiet_hours = on);
    tray::show_quiet_hours(app);
    send(app, Command::SettingsChanged);
    notify(app);
}

/// Flips one switch of smart mode.
pub fn toggle_smart(app: &AppHandle, switch: fn(&mut Smart) -> &mut bool) {
    let before = smart(app);
    change(app, |s| {
        let on = switch(&mut s.smart);
        *on = !*on;
    });
    smart_changed(app, before);
    notify(app);
}

fn smart(app: &AppHandle) -> Smart {
    app.state::<AppState>().settings.lock().unwrap().smart
}

/// Brings the tray and the scheduler up to date if smart mode is no longer as `before`.
fn smart_changed(app: &AppHandle, before: Smart) {
    let now = smart(app);
    if now != before {
        tray::show_smart(app);
    }
    // Else a break could come at once, after hours of work with the switch off.
    if (now.break_reminder, now.break_every_secs) != (before.break_reminder, before.break_every_secs) {
        send(app, Command::RestartBreaks);
    }
    send(app, Command::SettingsChanged);
}

pub fn set_options(app: &AppHandle, id: &str, patch: &Map<String, Value>) {
    change(app, |s| s.apply_options(id, patch));
    tray::show_options(app);
    notify(app);
}

pub fn set_interval(app: &AppHandle, secs: u64) {
    change(app, |s| s.interval_secs = secs);
    tray::show_interval(app);
    send(app, Command::Reschedule);
    notify(app);
}

pub fn set_paused(app: &AppHandle, paused: bool) {
    app.state::<AppState>().paused.store(paused, Ordering::Relaxed);
    send(app, Command::SetPaused(paused));
    tray::show_paused(app);
    notify(app);
}

/// Pauses for a while; this replaces an open-ended "Pause reminders".
pub fn snooze(app: &AppHandle, time: Duration) {
    app.state::<AppState>().paused.store(false, Ordering::Relaxed);
    send(app, Command::Snooze(time));
    tray::show_paused(app);
    notify(app);
}

/// Whether Blink starts at login; false if that can't be read.
pub fn autostart_on(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

pub fn set_autostart(app: &AppHandle, on: bool) -> Result<(), String> {
    let al = app.autolaunch();
    let result = if on { al.enable() } else { al.disable() };
    // After a failure too: the tray and window must show what is really set.
    tray::show_autostart(app);
    notify(app);
    result.map_err(|e| format!("Could not change start at login: {e}"))
}

/// Re-reads the settings file and applies it like a fresh start would:
/// same animation sync as when the overlay page loads, tray rebuilt, new
/// countdown and idle timeout. Unlike startup, a broken file is left where
/// it is and the current settings stay in use, so a typo can be fixed and
/// reloaded again; a deleted file is written back from the current settings.
pub fn reload(app: &AppHandle) {
    let state = app.state::<AppState>();
    let mut fresh = match Settings::try_load(&state.settings_path) {
        Ok(s) => s,
        Err(LoadError::Read(e)) if e.kind() == std::io::ErrorKind::NotFound => {
            let result = state.settings.lock().unwrap().save(&state.settings_path);
            if result.is_ok() {
                log::warn!("{} was missing; wrote the current settings back", state.settings_path.display());
            }
            record_save(&state, result);
            notify(app);
            return;
        }
        Err(e) => {
            log::warn!(
                "not reloading {}: {e}; keeping the current settings (the file was not changed)",
                state.settings_path.display()
            );
            return;
        }
    };
    let animations = state.animations.lock().unwrap().clone();
    // Ok also clears an older failure: memory is about to match the file.
    let saved = overlay::sync_settings(&mut fresh, &animations, &state.settings_path);
    record_save(&state, saved);
    let idle_ms = fresh.idle_after_secs * 1000;
    *state.settings.lock().unwrap() = fresh;
    tray::show_interval(app);
    tray::show_quiet_hours(app);
    tray::show_smart(app);
    // Ticks the chosen animation or the rotation, and rebuilds its option menus.
    tray::set_animations(app, &animations);
    platform::set_idle_timeout(idle_ms);
    send(app, Command::Reschedule);
    send(app, Command::RestartBreaks);
    notify(app);
    log::info!("settings reloaded");
}

// ---- State for the settings window ----------------------------------------

/// Everything the settings window shows, except the list of animations, which
/// the page has itself.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// Grows with every change, so the page can drop one that arrives late.
    revision: u64,
    animation: String,
    rotate: bool,
    favorites: Vec<String>,
    animation_options: Map<String, Value>,
    interval_secs: u64,
    pause_when_idle: bool,
    idle_after_secs: u32,
    idle_supported: bool,
    quiet_hours: bool,
    quiet_from: String,
    quiet_to: String,
    wait_for_pause: bool,
    quiet_in_calls: bool,
    fresh_start: bool,
    long_sessions: bool,
    break_reminder: bool,
    break_every_secs: u64,
    break_secs: u64,
    count_blinks: bool,
    blinks_per_minute: u32,
    calls_supported: bool,
    camera_supported: bool,
    camera: camera::Status,
    camera_has_models: bool,
    /// Whether to offer the blink test in the camera view.
    dev: bool,
    paused: bool,
    autostart: bool,
    save_error: Option<String>,
}

fn snapshot(app: &AppHandle) -> Snapshot {
    let state = app.state::<AppState>();
    let s = state.settings.lock().unwrap().clone();
    Snapshot {
        revision: state.revision.load(Ordering::Relaxed),
        animation: s.animation,
        rotate: s.rotate,
        favorites: s.favorites,
        animation_options: s.animation_options,
        interval_secs: s.interval_secs,
        pause_when_idle: s.pause_when_idle,
        idle_after_secs: s.idle_after_secs,
        idle_supported: state.idle_supported,
        quiet_hours: s.quiet_hours,
        quiet_from: s.quiet_from,
        quiet_to: s.quiet_to,
        wait_for_pause: s.smart.wait_for_pause,
        quiet_in_calls: s.smart.quiet_in_calls,
        fresh_start: s.smart.fresh_start,
        long_sessions: s.smart.long_sessions,
        break_reminder: s.smart.break_reminder,
        break_every_secs: s.smart.break_every_secs,
        break_secs: s.smart.break_secs,
        count_blinks: s.smart.count_blinks,
        blinks_per_minute: s.smart.blinks_per_minute,
        calls_supported: state.calls_supported.load(Ordering::Relaxed),
        camera_supported: state.camera_supported(),
        camera: state.camera.status(),
        camera_has_models: camera::has_models(app),
        dev: camera::dev(),
        paused: state.paused.load(Ordering::Relaxed),
        autostart: autostart_on(app),
        save_error: state.save_error.lock().unwrap().clone(),
    }
}

/// Tells the settings window, if it is open, that something changed.
pub fn notify(app: &AppHandle) {
    app.state::<AppState>().revision.fetch_add(1, Ordering::Relaxed);
    if app.get_webview_window(LABEL).is_none() {
        return;
    }
    if let Err(e) = app.emit_to(LABEL, CHANGED_EVENT, snapshot(app)) {
        log::warn!("could not update the settings window: {e}");
    }
}

// ---- The window -----------------------------------------------------------

/// Opens the settings window, or brings it to the front if it is open.
/// It exists only while open, so it costs no memory the rest of the time.
pub fn open_window(app: &AppHandle) {
    let app = app.clone();
    // Not directly: creating a webview from an event handler or a sync command
    // can deadlock on some platforms (Windows), because it needs the main loop.
    tauri::async_runtime::spawn(async move {
        // One at a time: Tauri doesn't refuse a second window with the same
        // label while the first is still being created. The main thread never
        // takes this lock, so waiting for it here can't block the main loop.
        let _opening = OPENING.lock().await;
        if focus(&app) {
            return;
        }
        // Asked now and not at startup: at login, the desktop's own services
        // may start after Blink.
        let supported = tokio::time::timeout(SUPPORT_TIMEOUT, platform::calls_supported()).await.unwrap_or(false);
        app.state::<AppState>().calls_supported.store(supported, Ordering::Relaxed);
        if let Err(e) = create_window(&app) {
            log::error!("could not open the settings window: {e}");
        }
    });
}

fn focus(app: &AppHandle) -> bool {
    let Some(win) = app.get_webview_window(LABEL) else { return false };
    if let Err(e) = win.unminimize().and_then(|()| win.show()).and_then(|()| win.set_focus()) {
        log::warn!("could not focus the settings window: {e}");
    }
    true
}

fn create_window(app: &AppHandle) -> tauri::Result<()> {
    let win = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("settings.html".into()))
        .title("Blink settings")
        .inner_size(1000.0, 720.0)
        .min_inner_size(720.0, 520.0)
        .center()
        .build()?;
    let handle = win.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            settings_view_camera(handle.app_handle().clone(), false);
        }
        if let WindowEvent::CloseRequested { .. } = event {
            // Tauri leaves closing to the page because it listens for this
            // event; the page answers with settings_close. This handle belongs
            // to this very window, so a reopened one is never hit by mistake.
            let win = handle.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(CLOSE_TIMEOUT).await;
                let _ = win.destroy();
            });
        }
    });
    Ok(())
}

// ---- Commands for the settings window -------------------------------------
// `Err` means the request was refused and nothing changed. A change that was
// applied but couldn't be saved is `Ok`, with `saveError` set in the snapshot.

#[tauri::command]
pub fn settings_get(app: AppHandle) -> Snapshot {
    snapshot(&app)
}

/// A change to the general settings; fields left out stay as they are.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GeneralPatch {
    animation: Option<String>,
    rotate: Option<bool>,
    favorites: Option<Vec<String>>,
    interval_secs: Option<u64>,
    pause_when_idle: Option<bool>,
    idle_after_secs: Option<u32>,
    quiet_hours: Option<bool>,
    quiet_from: Option<String>,
    quiet_to: Option<String>,
    wait_for_pause: Option<bool>,
    quiet_in_calls: Option<bool>,
    fresh_start: Option<bool>,
    long_sessions: Option<bool>,
    break_reminder: Option<bool>,
    break_every_secs: Option<u64>,
    break_secs: Option<u64>,
    count_blinks: Option<bool>,
    blinks_per_minute: Option<u32>,
}

impl GeneralPatch {
    /// Refuses animations that don't exist and times that aren't "HH:MM".
    fn check(&self, animations: &[AnimationInfo]) -> Result<(), String> {
        for id in self.animation.iter().chain(self.favorites.iter().flatten()) {
            find_animation(animations, id)?;
        }
        if [&self.quiet_from, &self.quiet_to].into_iter().flatten().any(|t| quiet::parse(t).is_none()) {
            return Err("That is not a time like 22:00.".into());
        }
        Ok(())
    }

    fn apply(&self, s: &mut Settings) {
        if let Some(id) = &self.animation {
            s.animation = id.clone();
        }
        if let Some(on) = self.rotate {
            s.rotate = on;
        }
        if let Some(ids) = &self.favorites {
            s.favorites = ids.clone();
        }
        if let Some(secs) = self.interval_secs {
            s.interval_secs = secs;
        }
        if let Some(on) = self.pause_when_idle {
            s.pause_when_idle = on;
        }
        if let Some(secs) = self.idle_after_secs {
            s.idle_after_secs = secs;
        }
        if let Some(on) = self.quiet_hours {
            s.quiet_hours = on;
        }
        if let Some(time) = &self.quiet_from {
            s.quiet_from = time.clone();
        }
        if let Some(time) = &self.quiet_to {
            s.quiet_to = time.clone();
        }
        let smart = &mut s.smart;
        for (switch, on) in [
            (&mut smart.wait_for_pause, self.wait_for_pause),
            (&mut smart.quiet_in_calls, self.quiet_in_calls),
            (&mut smart.fresh_start, self.fresh_start),
            (&mut smart.long_sessions, self.long_sessions),
            (&mut smart.break_reminder, self.break_reminder),
            (&mut smart.count_blinks, self.count_blinks),
        ] {
            *switch = on.unwrap_or(*switch);
        }
        if let Some(secs) = self.break_every_secs {
            smart.break_every_secs = secs;
        }
        if let Some(secs) = self.break_secs {
            smart.break_secs = secs;
        }
        if let Some(blinks) = self.blinks_per_minute {
            smart.blinks_per_minute = blinks;
        }
    }
}

#[tauri::command]
pub fn settings_update(app: AppHandle, patch: GeneralPatch) -> Result<Snapshot, String> {
    let state = app.state::<AppState>();
    patch.check(&state.animations.lock().unwrap())?;
    let smart_before = smart(&app);
    change(&app, |s| patch.apply(s));
    smart_changed(&app, smart_before);
    if patch.animation.is_some() || patch.rotate.is_some() {
        tray::show_animation(&app);
    }
    if patch.interval_secs.is_some() {
        tray::show_interval(&app);
        send(&app, Command::Reschedule);
    }
    if patch.quiet_hours.is_some() {
        tray::show_quiet_hours(&app);
    }
    if patch.idle_after_secs.is_some() {
        let secs = state.settings.lock().unwrap().idle_after_secs;
        platform::set_idle_timeout(secs * 1000);
    }
    notify(&app);
    Ok(snapshot(&app))
}

#[tauri::command]
pub fn settings_set_options(app: AppHandle, animation: String, options: Map<String, Value>) -> Result<Snapshot, String> {
    let state = app.state::<AppState>();
    check_options(&find_animation(&state.animations.lock().unwrap(), &animation)?.defaults, &options)?;
    set_options(&app, &animation, &options);
    Ok(snapshot(&app))
}

#[tauri::command]
pub fn settings_reset_options(app: AppHandle, animation: String) -> Result<Snapshot, String> {
    let state = app.state::<AppState>();
    let defaults = find_animation(&state.animations.lock().unwrap(), &animation)?.defaults.clone();
    change(&app, |s| s.reset_options(&animation, &defaults));
    tray::show_options(&app);
    notify(&app);
    Ok(snapshot(&app))
}

#[tauri::command]
pub fn settings_set_paused(app: AppHandle, paused: bool) -> Snapshot {
    set_paused(&app, paused);
    snapshot(&app)
}

#[tauri::command]
pub fn settings_set_autostart(app: AppHandle, on: bool) -> Result<Snapshot, String> {
    set_autostart(&app, on)?;
    Ok(snapshot(&app))
}

#[tauri::command]
pub fn settings_blink_now(app: AppHandle) -> Result<(), String> {
    play_now(&app, Pick::Chosen)
}

/// Shows a break once, as a try-out: the next one comes when it would have.
#[tauri::command]
pub fn settings_break_now(app: AppHandle) -> Result<(), String> {
    play_now(&app, Pick::Break)
}

/// Opens or closes the camera view. Only while blinks are counted, or the first
/// look would download the face model before anybody agreed to that.
#[tauri::command]
pub fn settings_view_camera(app: AppHandle, on: bool) {
    let possible = smart(&app).count_blinks || camera::dev();
    app.state::<AppState>().camera.set_viewed(on && possible);
}

/// The newest picture for the camera view, after a line of JSON (`camera::View`).
/// Empty if there is no new one.
#[tauri::command]
pub fn settings_camera_picture(state: tauri::State<AppState>) -> tauri::ipc::Response {
    tauri::ipc::Response::new(state.camera.take_view())
}

/// Saves one part of the blink test (see src/settings/blink-test.ts): numbers
/// about the face, never pictures.
#[tauri::command]
pub fn settings_save_blink_test(app: AppHandle, run: u64, part: u32, data: String) -> Result<(), String> {
    if !camera::dev() {
        return Err("Only with BLINK_ENV=dev.".into());
    }
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?.join("blink-test");
    let file = folder.join(format!("{run}-{part}.json"));
    std::fs::create_dir_all(&folder).and_then(|()| std::fs::write(&file, data)).map_err(|e| e.to_string())
}

fn play_now(app: &AppHandle, what: Pick) -> Result<(), String> {
    if app.state::<AppState>().animations.lock().unwrap().is_empty() {
        return Err(STILL_STARTING.into());
    }
    send(app, Command::BlinkNow(what));
    Ok(())
}

/// Closes the calling window, once the page has sent its last change.
// async: destroying the webview from inside its own main-thread call is unsafe
// ground on some platforms; from here the request is queued instead.
#[tauri::command]
pub async fn settings_close(window: WebviewWindow) -> Result<(), String> {
    window.destroy().map_err(|e| e.to_string())
}

// ---- Validation -----------------------------------------------------------

fn find_animation<'a>(list: &'a [AnimationInfo], id: &str) -> Result<&'a AnimationInfo, String> {
    if list.is_empty() {
        return Err(STILL_STARTING.into());
    }
    list.iter().find(|a| a.id == id).ok_or_else(|| "That animation doesn't exist.".to_string())
}

/// Checks option values from the page against the animation's defaults: only
/// options that exist, with the same type, and of a reasonable size.
fn check_options(defaults: &Map<String, Value>, patch: &Map<String, Value>) -> Result<(), String> {
    for (key, value) in patch {
        // The key isn't repeated in the message: it is unchecked text.
        let default = defaults.get(key).ok_or("This animation doesn't have that option.")?;
        let ok = match (default, value) {
            (Value::Bool(_), Value::Bool(_)) => true,
            (Value::Number(_), Value::Number(n)) => n.as_f64().is_some_and(|n| n.is_finite() && n.abs() <= MAX_NUMBER),
            (Value::String(_), Value::String(s)) => s.chars().count() <= MAX_TEXT_CHARS && !s.chars().any(char::is_control),
            _ => false,
        };
        if !ok {
            return Err(format!("That value doesn't work for \"{key}\"."));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn map(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    fn check(patch: Value) -> Result<(), String> {
        let defaults = map(json!({ "size": 240, "speed": 1, "lookAround": true, "color": "#ffffff", "extra": [1] }));
        check_options(&defaults, &map(patch))
    }

    #[test]
    fn options_must_exist_and_keep_their_type() {
        assert!(check(json!({})).is_ok());
        assert!(check(json!({ "size": 300, "speed": 0.5, "lookAround": false, "color": "rgba(1, 2, 3, 0.4)" })).is_ok());
        assert!(check(json!({ "nope": 1 })).is_err());
        assert!(check(json!({ "size": "300" })).is_err());
        assert!(check(json!({ "size": null })).is_err()); // what JSON makes of NaN
        assert!(check(json!({ "lookAround": 1 })).is_err());
        assert!(check(json!({ "color": { "a": 1 } })).is_err());
        assert!(check(json!({ "extra": [2] })).is_err()); // only simple values are editable
        // One bad value refuses the whole change.
        assert!(check(json!({ "size": 300, "nope": 1 })).is_err());
    }

    #[test]
    fn numbers_and_text_are_bounded() {
        assert!(check(json!({ "size": 1e300 })).is_err());
        assert!(check(json!({ "size": -1e300 })).is_err());
        assert!(check(json!({ "color": "é".repeat(MAX_TEXT_CHARS) })).is_ok());
        assert!(check(json!({ "color": "x".repeat(MAX_TEXT_CHARS + 1) })).is_err());
        assert!(check(json!({ "color": "red\n" })).is_err());
    }

    #[test]
    fn unknown_animations_are_refused() {
        let cat = AnimationInfo { id: "cat".into(), name: "Cat".into(), group: None, defaults: Map::new(), menus: vec![] };
        assert!(find_animation(&[], "cat").unwrap_err().contains("starting"));
        assert!(find_animation(std::slice::from_ref(&cat), "cat").is_ok());
        assert!(find_animation(&[cat], "dog").is_err());
    }

    #[test]
    fn a_patch_with_an_unknown_favorite_or_a_bad_time_is_refused() {
        let cat = AnimationInfo { id: "cat".into(), name: "Cat".into(), group: None, defaults: Map::new(), menus: vec![] };
        let check = |v: Value| serde_json::from_value::<GeneralPatch>(v).unwrap().check(std::slice::from_ref(&cat));
        assert!(check(json!({ "rotate": true, "favorites": ["cat"], "quietFrom": "21:30", "quietTo": "07:00" })).is_ok());
        assert!(check(json!({ "favorites": [] })).is_ok());
        assert!(check(json!({ "favorites": ["cat", "dog"] })).is_err());
        assert!(check(json!({ "quietHours": true, "quietTo": "7:00" })).is_err());

        let mut s = Settings::default();
        serde_json::from_value::<GeneralPatch>(json!({ "rotate": true, "favorites": ["cat", "tv", "cat"], "quietHours": true, "quietTo": "07:00" }))
            .unwrap()
            .apply(&mut s);
        s.sanitize();
        assert!(s.rotate && s.quiet_hours);
        assert_eq!(s.favorites, ["cat", "tv"]);
        assert_eq!((s.quiet_from.as_str(), s.quiet_to.as_str()), ("22:00", "07:00"));
    }

    #[test]
    fn general_patch_changes_only_what_it_names_and_clamps() {
        let patch = |v: Value| serde_json::from_value::<GeneralPatch>(v);
        let mut s = Settings::default();
        patch(json!({ "intervalSecs": 1 })).unwrap().apply(&mut s);
        s.sanitize();
        assert_eq!((s.interval_secs, s.idle_after_secs, s.pause_when_idle), (5, 60, true));
        patch(json!({ "intervalSecs": 999_999, "idleAfterSecs": 1, "pauseWhenIdle": false })).unwrap().apply(&mut s);
        s.sanitize();
        assert_eq!((s.interval_secs, s.idle_after_secs, s.pause_when_idle), (3600, 10, false));
        assert_eq!(s.animation, "cat");
        let smart = json!({ "waitForPause": true, "breakReminder": true, "breakEverySecs": 60, "breakSecs": 100, "countBlinks": true, "blinksPerMinute": 99 });
        patch(smart).unwrap().apply(&mut s);
        patch(json!({ "breakReminder": false, "longSessions": true })).unwrap().apply(&mut s);
        s.sanitize();
        let expected = Smart { wait_for_pause: true, long_sessions: true, break_every_secs: 300, break_secs: 60, count_blinks: true, blinks_per_minute: 20, ..Smart::default() };
        assert_eq!(s.smart, expected);
        patch(json!({ "animation": "tv" })).unwrap().apply(&mut s);
        assert_eq!((s.animation.as_str(), s.interval_secs), ("tv", 3600));

        assert!(patch(json!({ "version": 9 })).is_err());
        assert!(patch(json!({ "intervalSecs": -5 })).is_err());
        assert!(patch(json!({ "intervalSecs": 20.5 })).is_err());
    }
}
