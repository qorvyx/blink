//! The on-screen animation, on every monitor at once. One transparent,
//! click-through, never-focused window over all of them is created at startup
//! and kept hidden (unmapped) between reminders. Its page costs more memory than
//! all the rest of Blink, so the page is loaded only around a reminder: the
//! scheduler decides when (`load`, `unload`).

use crate::{AppState, control, platform, scheduler::Command, rotation::random_below, settings::Settings};
use serde_json::{Value, json};
use std::{sync::atomic::Ordering, time::Duration};
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, ipc::Channel};

pub const LABEL: &str = "overlay";
/// Hide the overlay even if the page never reports back (e.g. it crashed).
/// This is the time at speed 1; slower animations get proportionally more.
const WATCHDOG: Duration = Duration::from_secs(30);

/// Watchdog time for an animation with these options: scaled by its `speed`,
/// never less than `WATCHDOG`. Same rule as kit/scene.ts: a speed that is not
/// a finite number > 0 means 1, any other is clamped to 0.1–4.
fn watchdog_for(options: &Value) -> Duration {
    let speed = options
        .get("speed")
        .and_then(Value::as_f64)
        .filter(|s| s.is_finite() && *s > 0.0)
        .map_or(1.0, |s| s.clamp(0.1, 4.0));
    WATCHDOG.div_f64(speed).max(WATCHDOG)
}

/// Watchdog time for a break that is shown for `secs`.
fn break_watchdog(secs: u64) -> Duration {
    Duration::from_secs(secs + 15).max(WATCHDOG)
}

/// The overlay page's state.
pub enum Page {
    /// Not there: unloaded to save memory, or crashed.
    Unloaded,
    /// Loading; it hasn't called `overlay_ready` yet.
    Loading,
    /// Loaded and waiting for play requests on this channel.
    Ready(Channel<Value>),
}

/// Loads the page unless that's done or under way, creating the window the
/// first time. `Command::OverlayReady` follows once it can play.
pub fn load(app: &AppHandle) -> tauri::Result<()> {
    let state = app.state::<AppState>();
    {
        let mut page = state.overlay_page.lock().unwrap();
        if !matches!(*page, Page::Unloaded) {
            return Ok(());
        }
        *page = Page::Loading;
    }
    let result = match app.get_webview_window(LABEL) {
        Some(win) => win.reload(),
        None => create(app),
    };
    if result.is_err() {
        *state.overlay_page.lock().unwrap() = Page::Unloaded;
    }
    result
}

/// Unloads the page to free its memory, unless an animation is playing or the
/// platform can't.
pub fn unload(app: &AppHandle) {
    let state = app.state::<AppState>();
    if !platform::CAN_UNLOAD_PAGE {
        return;
    }
    {
        // No run can start in between: play() checks the page under this lock.
        let _guard = state.overlay_lock.lock().unwrap();
        let mut page = state.overlay_page.lock().unwrap();
        if state.overlay_busy.load(Ordering::Acquire) || matches!(*page, Page::Unloaded) {
            return;
        }
        *page = Page::Unloaded;
    }
    if let Some(win) = app.get_webview_window(LABEL) {
        platform::unload_page(&win);
        log::debug!("overlay unloaded");
    }
}

/// The page's process crashed: ends its run, if any. The next reminder loads
/// the page again.
fn page_crashed(app: &AppHandle) {
    log::warn!("the overlay page crashed");
    let state = app.state::<AppState>();
    *state.overlay_page.lock().unwrap() = Page::Unloaded;
    // No new run can start until the page is loaded again, so this is the
    // crashed one. Not ended here: this is the main thread (see `overlay_done`).
    let generation = state.overlay_generation.load(Ordering::Acquire);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if app.state::<AppState>().overlay_busy.load(Ordering::Acquire) {
            finish_run(&app, Some(generation));
        }
    });
}

fn create(app: &AppHandle) -> tauri::Result<()> {
    let win = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Blink")
        // Note: transparent() turns focus on, so the focus settings must follow it.
        .transparent(true)
        .focused(false)
        .focusable(false)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .visible(false)
        .build()?;
    // Click-through is set in show(): on Linux it needs a mapped window.
    let handle = app.clone();
    platform::configure_overlay(&win, move || page_crashed(&handle));
    Ok(())
}

/// An animation the overlay page knows, as it reports it on load.
/// The page is the single source of truth for which animations exist.
#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
pub struct AnimationInfo {
    pub id: String,
    pub name: String,
    /// Tray submenu to list it under, if any.
    #[serde(default)]
    pub group: Option<String>,
    pub defaults: serde_json::Map<String, serde_json::Value>,
    /// Quick-choice tray menus for this animation (e.g. Size, Eyes).
    #[serde(default)]
    pub menus: Vec<OptionMenu>,
}

#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
pub struct OptionMenu {
    pub title: String,
    pub items: Vec<Preset>,
}

/// A named set of option values, applied when picked in the tray.
#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
pub struct Preset {
    pub name: String,
    pub options: serde_json::Map<String, serde_json::Value>,
}

/// Called by the overlay page once its scripts are loaded: at startup, then
/// each time it's loaded for a reminder (and after a reload in development).
/// It plays what it receives on `on_play`.
#[tauri::command]
pub fn overlay_ready(app: AppHandle, animations: Vec<AnimationInfo>, on_play: Channel<Value>) {
    let state = app.state::<AppState>();
    // Only when the list is new: rebuilding the tray menu at each reminder
    // would disturb it while it's open.
    if *state.animations.lock().unwrap() != animations {
        let saved = sync_settings(&mut state.settings.lock().unwrap(), &animations, &state.settings_path);
        if saved.is_err() {
            // Only failures: Ok may mean there was nothing to save.
            control::record_save(&state, saved);
        }
        *state.animations.lock().unwrap() = animations.clone();
        crate::tray::set_animations(&app, &animations);
        // A settings window opened very early is still waiting for this list.
        control::notify(&app);
    }
    {
        let mut page = state.overlay_page.lock().unwrap();
        if matches!(*page, Page::Unloaded) {
            return; // given up on while it was loading
        }
        *page = Page::Ready(on_play);
    }
    log::debug!("overlay ready");
    control::send(&app, Command::OverlayReady);
}

/// Makes `settings` match the page's animations (see `Settings::sync_animations`)
/// and saves if anything changed. Does nothing before the page has reported
/// its list, so options are never dropped for lack of it. Returns why saving
/// failed, if it did; `settings` is changed either way.
pub fn sync_settings(settings: &mut Settings, animations: &[AnimationInfo], path: &std::path::Path) -> std::io::Result<()> {
    if animations.is_empty() {
        return Ok(());
    }
    let changed = settings.sync_animations(animations.iter().map(|a| (a.id.as_str(), &a.defaults)));
    if changed { settings.save(path) } else { Ok(()) }
}

/// Called by the overlay page when an animation has finished.
/// `error` is set if the animation failed, so page problems reach the log.
/// `generation` is the one sent with the play request; a report for an older
/// run (e.g. one the watchdog already gave up on) is ignored so it can't hide
/// a later reminder. Missing means an old page: treated as current.
// async: runs off the main thread, so finish_run() never holds its lock on
// the main thread while hiding the window (no deadlock with the watchdog).
#[tauri::command]
pub async fn overlay_done(app: AppHandle, elapsed_ms: f64, error: Option<String>, generation: Option<u64>) {
    if !finish_run(&app, generation) {
        log::debug!("ignoring overlay_done for old run {generation:?}");
        return;
    }
    match error {
        Some(e) => log::warn!("animation failed after {elapsed_ms:.0} ms: {e}"),
        None => log::debug!("animation finished in {elapsed_ms:.0} ms"),
    }
}

/// Ends the run with this generation (None = whatever is current): hides the
/// overlay and clears busy. Returns false, doing nothing, for an older run.
/// Checked and done under `overlay_lock`, so a run starting at the same moment
/// can't be hidden by a stale end.
fn finish_run(app: &AppHandle, generation: Option<u64>) -> bool {
    let state = app.state::<AppState>();
    let _guard = state.overlay_lock.lock().unwrap();
    if generation.is_some_and(|g| g != state.overlay_generation.load(Ordering::Acquire)) {
        return false;
    }
    finish(app);
    true
}

/// Hides the overlay if it shows a break; false if it doesn't.
pub fn end_break(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    {
        let _guard = state.overlay_lock.lock().unwrap();
        if !state.overlay_busy.load(Ordering::Acquire) || !state.break_on_screen.load(Ordering::Acquire) {
            return false;
        }
        log::debug!("break ended early");
        finish(app);
    }
    // Or the next animation would start with a flash of this break.
    unload(app);
    true
}

/// Which animation a request is for.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pick {
    /// The next favorite while rotating, else the chosen animation.
    Next,
    /// The chosen animation, even while rotating.
    Chosen,
    /// A break from the screen, which isn't one of the animations to choose.
    Break,
}

/// The animation to play now, with its own options and watchdog time.
fn pick(state: &AppState, pick: Pick) -> (String, Value, Duration) {
    let s = state.settings.lock().unwrap().clone();
    if pick == Pick::Break {
        let secs = s.smart.break_shown().as_secs();
        return ("break".into(), json!({ "secs": secs }), break_watchdog(secs));
    }
    let next = if pick == Pick::Next && s.rotate {
        // Before the page has reported its animations, there are none to rotate through.
        let all: Vec<String> = state.animations.lock().unwrap().iter().map(|a| a.id.clone()).collect();
        let favorites: Vec<String> = s.favorites.iter().filter(|id| all.contains(id)).cloned().collect();
        let pool = if favorites.is_empty() { all } else { favorites };
        state.rotation.lock().unwrap().next(&pool, random_below)
    } else {
        None
    };
    let animation = next.unwrap_or_else(|| s.animation.clone());
    let options = s.options_for(&animation);
    let watchdog = watchdog_for(&options);
    (animation, options, watchdog)
}

/// What became of a request to play.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Played {
    Started,
    /// Something is on screen already.
    Busy,
    /// Nothing was done: the page must be loaded first.
    NotLoaded,
    /// See the log.
    Failed,
}

/// Plays an animation, unless one is on screen already.
pub fn play(app: &AppHandle, what: Pick) -> Played {
    let state = app.state::<AppState>();
    // New generation before show(), under the same lock as finish_run(): a
    // late overlay_done or watchdog from an older run then fails its
    // generation check and can't hide this run. Taken only after the busy
    // swap succeeded, so a request that finds the overlay busy never
    // invalidates the run that is really playing.
    let (channel, generation) = {
        let _guard = state.overlay_lock.lock().unwrap();
        let channel = match &*state.overlay_page.lock().unwrap() {
            Page::Ready(channel) => channel.clone(),
            _ => return Played::NotLoaded,
        };
        if state.overlay_busy.swap(true, Ordering::AcqRel) {
            return Played::Busy;
        }
        state.break_on_screen.store(what == Pick::Break, Ordering::Release);
        (channel, state.overlay_generation.fetch_add(1, Ordering::AcqRel) + 1)
    };
    let Some(win) = app.get_webview_window(LABEL) else {
        // Destroyed by something else: load() makes a new one.
        *state.overlay_page.lock().unwrap() = Page::Unloaded;
        state.overlay_busy.store(false, Ordering::Release);
        return Played::NotLoaded;
    };
    let screens = match show(&win) {
        Ok(screens) => screens,
        Err(e) => {
            log::error!("could not show overlay: {e}");
            // show() may have mapped the window before failing (e.g. click-through):
            // hide it, so a window that takes clicks never stays on screen.
            finish(app);
            return Played::Failed;
        }
    };

    let (animation, options, watchdog) = pick(&state, what);
    log::debug!("overlay shown on {} monitor(s), playing {animation}", screens.len());
    let payload = json!({ "animation": animation, "options": options, "generation": generation, "screens": screens });
    if let Err(e) = channel.send(payload) {
        log::error!("could not start animation: {e}");
        finish(app);
        return Played::Failed;
    }

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(watchdog).await;
        let busy = app.state::<AppState>().overlay_busy.load(Ordering::Acquire);
        if busy && finish_run(&app, Some(generation)) {
            log::warn!("animation did not finish in time; hid the overlay");
            // The page may be stuck: the next reminder gets a fresh one.
            unload(&app);
        }
    });
    Played::Started
}

/// A rectangle on the desktop, in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Rect {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

impl Rect {
    fn of(m: &Monitor) -> Self {
        let (at, size) = (m.position(), m.size());
        Rect { x: at.x, y: at.y, width: size.width as i32, height: size.height as i32 }
    }

    fn right(&self) -> i32 {
        self.x + self.width
    }

    fn bottom(&self) -> i32 {
        self.y + self.height
    }

    fn contains(&self, other: &Rect) -> bool {
        self.x <= other.x && self.y <= other.y && self.right() >= other.right() && self.bottom() >= other.bottom()
    }
}

/// Where a monitor is inside the overlay window, in parts of the window's size,
/// so the page needs no display scale.
#[derive(Debug, PartialEq, serde::Serialize)]
struct Screen {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

/// The rectangle around all monitors, and where each of them is in it. A
/// monitor inside another one (mirrored screens) is left out: the animation
/// would be drawn twice in the same place. None without monitors.
fn layout(monitors: &[Rect]) -> Option<(Rect, Vec<Screen>)> {
    let mut seen: Vec<Rect> = Vec::new();
    for m in monitors.iter().filter(|m| m.width > 0 && m.height > 0) {
        if !seen.iter().any(|s| s.contains(m)) {
            seen.retain(|s| !m.contains(s));
            seen.push(*m);
        }
    }
    let x = seen.iter().map(|m| m.x).min()?;
    let y = seen.iter().map(|m| m.y).min()?;
    let width = seen.iter().map(Rect::right).max()? - x;
    let height = seen.iter().map(Rect::bottom).max()? - y;
    let part = |of: i32, all: i32| f64::from(of) / f64::from(all);
    let screens = seen
        .iter()
        .map(|m| Screen { left: part(m.x - x, width), top: part(m.y - y, height), width: part(m.width, width), height: part(m.height, height) })
        .collect();
    Some((Rect { x, y, width, height }, screens))
}

/// Shows the window over all monitors and returns where they are in it.
fn show(win: &WebviewWindow) -> tauri::Result<Vec<Screen>> {
    let monitors = if platform::can_span_monitors() {
        win.available_monitors()?
    } else {
        // X11 may have no primary output: then the window's monitor.
        win.primary_monitor()?.or(win.current_monitor()?).into_iter().collect()
    };
    let screens = match layout(&monitors.iter().map(Rect::of).collect::<Vec<_>>()) {
        Some((all, screens)) => {
            win.set_position(PhysicalPosition::new(all.x, all.y))?;
            win.set_size(PhysicalSize::new(all.width as u32, all.height as u32))?;
            screens
        }
        // None known: the window as it is.
        None => vec![Screen { left: 0.0, top: 0.0, width: 1.0, height: 1.0 }],
    };
    win.show()?;
    // Must come after show(): Linux can only set the input shape on a mapped window.
    win.set_ignore_cursor_events(true)?;
    Ok(screens)
}

fn finish(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(LABEL)
        && let Err(e) = win.hide()
    {
        log::error!("could not hide overlay: {e}");
    }
    app.state::<AppState>().overlay_busy.store(false, Ordering::Release);
    control::send(app, Command::OverlayIdle);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_covers_every_monitor_once() {
        let rect = |x, y, width, height| Rect { x, y, width, height };
        let screen = |left, top, width, height| Screen { left, top, width, height };
        assert_eq!(layout(&[]), None);
        assert_eq!(layout(&[rect(0, 0, 1920, 1080)]), Some((rect(0, 0, 1920, 1080), vec![screen(0.0, 0.0, 1.0, 1.0)])));
        // A smaller monitor on the left, lower than the main one.
        assert_eq!(
            layout(&[rect(0, 0, 3000, 2000), rect(-1000, 1000, 1000, 1000)]),
            Some((rect(-1000, 0, 4000, 2000), vec![screen(0.25, 0.0, 0.75, 1.0), screen(0.0, 0.5, 0.25, 0.5)]))
        );
        // Mirrored, in either order: only the bigger one.
        for pair in [[rect(0, 0, 100, 100), rect(0, 0, 80, 60)], [rect(0, 0, 80, 60), rect(0, 0, 100, 100)], [rect(0, 0, 100, 100); 2]] {
            assert_eq!(layout(&pair), Some((rect(0, 0, 100, 100), vec![screen(0.0, 0.0, 1.0, 1.0)])));
        }
    }

    #[test]
    fn the_watchdog_outlasts_every_break() {
        assert_eq!([10, 20, 60].map(|secs| break_watchdog(secs).as_secs()), [30, 35, 75]);
    }

    #[test]
    fn watchdog_scales_with_slow_speed_only() {
        let secs = |o: Value| watchdog_for(&o).as_secs_f64().round();
        // Missing, non-number or not > 0: speed 1, like kit/scene.ts.
        assert_eq!(secs(json!({})), 30.0);
        assert_eq!(secs(json!({ "speed": "fast" })), 30.0);
        assert_eq!(secs(json!({ "speed": "slow" })), 30.0);
        assert_eq!(secs(json!({ "speed": null })), 30.0);
        assert_eq!(secs(json!({ "speed": 0 })), 30.0);
        assert_eq!(secs(json!({ "speed": -1 })), 30.0);
        assert_eq!(secs(json!({ "speed": 4 })), 30.0);
        assert_eq!(secs(json!({ "speed": 0.5 })), 60.0);
        assert_eq!(secs(json!({ "speed": 0.1 })), 300.0);
        assert_eq!(secs(json!({ "speed": 0.01 })), 300.0);
    }
}
