//! The tray icon and its menu. Choices made here go through `control`, which
//! changes and saves the settings and calls the `show_*` functions below to
//! bring the menu up to date (also when the change came from the settings window).
//!
//! Everything here runs on the main thread (setup, menu events and sync
//! commands). That is why `TrayItems` locks may be held across menu calls:
//! those would otherwise wait for the main thread.

use crate::{
    AppState,
    camera::Status,
    control,
    overlay::{AnimationInfo, Pick, Preset},
    scheduler::Command,
    settings::Smart,
};
use std::{
    sync::{Mutex, atomic::Ordering},
    time::Duration,
};
use tauri::{
    AppHandle, Manager, Wry,
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
};
use tauri_plugin_opener::OpenerExt as _;

/// The intervals to choose from, in seconds.
const INTERVALS: &[u64] = &[10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600];

/// A switch of smart mode in the menu.
struct SmartSwitch {
    id: &'static str,
    label: &'static str,
    /// Its place in the settings.
    of: fn(&mut Smart) -> &mut bool,
    /// Whether it can work on this system.
    works: fn(&AppState) -> bool,
}

const SMART: &[SmartSwitch] = &[
    SmartSwitch { id: "smart_fresh", label: "Fresh countdown when I'm back", of: |s| &mut s.fresh_start, works: |s| s.idle_supported },
    SmartSwitch { id: "smart_long", label: "More often in long sessions", of: |s| &mut s.long_sessions, works: |s| s.idle_supported },
    SmartSwitch { id: "smart_break", label: "Remind me to take a break", of: |s| &mut s.break_reminder, works: |s| s.idle_supported },
    SmartSwitch { id: "smart_camera", label: "Count my blinks (camera)", of: |s| &mut s.count_blinks, works: AppState::camera_supported },
    SmartSwitch { id: "smart_pause", label: "Wait for a pause", of: |s| &mut s.wait_for_pause, works: |s| s.idle_supported },
    SmartSwitch { id: "smart_calls", label: "Quiet during calls and videos", of: |s| &mut s.quiet_in_calls, works: |_| true },
];

struct TrayItems {
    pause: CheckMenuItem<Wry>,
    quiet: CheckMenuItem<Wry>,
    /// In the order of `SMART`.
    smart: Vec<CheckMenuItem<Wry>>,
    autostart: CheckMenuItem<Wry>,
    /// "Remind every: 1 m", with the interval its title shows. Replaced
    /// when that changes: on Linux, a new title of a submenu never gets to the tray.
    every: Mutex<(u64, Submenu<Wry>)>,
    /// Says that the camera is on. In the menu only while it is.
    camera: CameraLine,
    /// The menus that come and go are inserted before this separator.
    look_end: PredefinedMenuItem<Wry>,
    /// Added once the overlay page has reported its animations. Never put an
    /// empty submenu in the menu to fill it later: KDE looks only once, when
    /// it first sees an item, whether that item opens a submenu.
    animation_menu: Mutex<Option<AnimationMenu>>,
    /// The tray's menu, so per-animation submenus can be inserted/removed.
    menu: Menu<Wry>,
    /// The current animation's own menus (Size, Eyes, ...), rebuilt when it changes.
    option_menus: Mutex<Vec<OptionMenuUi>>,
}

const CAMERA_LINE: &str = "camera_on";

struct CameraLine {
    text: MenuItem<Wry>,
    separator: PredefinedMenuItem<Wry>,
}

struct AnimationMenu {
    submenu: Submenu<Wry>,
    /// "Rotate favorites": ticked instead of any single animation.
    rotate: CheckMenuItem<Wry>,
    items: Vec<(String, CheckMenuItem<Wry>)>,
}

struct OptionMenuUi {
    submenu: Submenu<Wry>,
    items: Vec<(Preset, CheckMenuItem<Wry>)>,
}

const ANIM_PREFIX: &str = "anim:";
/// Option menu item ids: "opt:<menu index>:<item index>".
const OPT_PREFIX: &str = "opt:";

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let settings = app.state::<AppState>().settings.lock().unwrap().clone();
    let current = settings.interval_secs;

    let open_settings = MenuItem::with_id(app, "open_settings", "Open settings", true, None::<&str>)?;
    let blink_now = MenuItem::with_id(app, "blink_now", "Blink now", true, None::<&str>)?;
    let skip = MenuItem::with_id(app, "skip", "Skip next reminder", true, None::<&str>)?;
    let pause = CheckMenuItem::with_id(app, "pause", "Pause reminders", true, false, None::<&str>)?;
    let snooze = MenuItem::with_id(app, "snooze", "Pause for 30 minutes", true, None::<&str>)?;
    let quiet = CheckMenuItem::with_id(app, "quiet", "Quiet hours", true, settings.quiet_hours, None::<&str>)?;
    let (smart_menu, smart) = smart_menu(app, settings.smart)?;

    let every = every_menu(app, current)?;

    let autostart = CheckMenuItem::with_id(app, "autostart", "Start at login", true, control::autostart_on(app), None::<&str>)?;
    let edit = MenuItem::with_id(app, "edit_settings", "Edit settings file", true, None::<&str>)?;
    let reload = MenuItem::with_id(app, "reload_settings", "Reload settings", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Blink", true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);
    let look_end = sep()?;
    let camera_text = MenuItem::with_id(app, CAMERA_LINE, "Camera on: counting blinks", false, None::<&str>)?;
    let camera = CameraLine { text: camera_text, separator: sep()? };

    let menu = Menu::with_items(
        app,
        &[
            &open_settings, &sep()?,
            &every, &blink_now, &skip, &pause, &snooze, &quiet, &smart_menu, &sep()?,
            // The animation's menus go here.
            &look_end,
            &autostart, &edit, &reload, &sep()?,
            &quit,
        ],
    )?;

    app.manage(TrayItems {
        pause,
        quiet,
        smart,
        autostart,
        every: Mutex::new((current, every)),
        camera,
        look_end,
        animation_menu: Mutex::new(None),
        menu: menu.clone(),
        option_menus: Mutex::new(Vec::new()),
    });

    TrayIconBuilder::with_id("main")
        // Its own picture, not the app's icon: changing the logo leaves the tray alone.
        .icon(tauri::include_image!("icons/tray.png"))
        .tooltip(tooltip(current))
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(on_menu_event)
        .build(app)?;
    Ok(())
}

/// "Remind every: 1 m", with the common intervals; none is ticked for another one.
fn every_menu(app: &AppHandle, secs: u64) -> tauri::Result<Submenu<Wry>> {
    let menu = Submenu::new(app, format!("Remind every: {}", duration(secs)), true)?;
    for &s in INTERVALS {
        menu.append(&CheckMenuItem::with_id(app, format!("every_{s}"), duration(s), true, s == secs, None::<&str>)?)?;
    }
    Ok(menu)
}

/// The filled "Smart mode" menu, and its items.
fn smart_menu(app: &AppHandle, mut smart: Smart) -> tauri::Result<(Submenu<Wry>, Vec<CheckMenuItem<Wry>>)> {
    let state = app.state::<AppState>();
    let menu = Submenu::new(app, "Smart mode", true)?;
    let mut items = Vec::new();
    for switch in SMART {
        let item = CheckMenuItem::with_id(app, switch.id, switch.label, (switch.works)(&state), *(switch.of)(&mut smart), None::<&str>)?;
        menu.append(&item)?;
        items.push(item);
    }
    Ok((menu, items))
}

/// Builds the Animation menu from the overlay page's list, replacing the old one.
pub fn set_animations(app: &AppHandle, list: &[AnimationInfo]) {
    let items = app.state::<TrayItems>();
    if let Some(old) = items.animation_menu.lock().unwrap().take() {
        let _ = items.menu.remove(&old.submenu);
    }
    match animation_menu(app, list) {
        Ok(menu) => {
            if let Err(e) = items.menu.insert(&menu.submenu, end_of_look(&items)) {
                log::warn!("could not add the Animation menu: {e}");
            }
            *items.animation_menu.lock().unwrap() = Some(menu);
        }
        Err(e) => log::warn!("could not build the Animation menu: {e}"),
    }
    rebuild_option_menus(app, &items);
}

/// The animation to tick; None while rotating.
fn single_animation(app: &AppHandle) -> Option<String> {
    let state = app.state::<AppState>();
    let s = state.settings.lock().unwrap();
    (!s.rotate).then(|| s.animation.clone())
}

/// The filled Animation menu, with a submenu per group (e.g. "Eye icons") where its first animation is.
fn animation_menu(app: &AppHandle, list: &[AnimationInfo]) -> tauri::Result<AnimationMenu> {
    let current = single_animation(app);
    let item = |a: &AnimationInfo| {
        CheckMenuItem::with_id(app, format!("{ANIM_PREFIX}{}", a.id), &a.name, true, current.as_ref() == Some(&a.id), None::<&str>)
    };
    let menu = Submenu::new(app, "Animation", true)?;
    let rotate = CheckMenuItem::with_id(app, "rotate", "Rotate favorites", true, current.is_none(), None::<&str>)?;
    menu.append_items(&[&rotate, &PredefinedMenuItem::separator(app)?])?;
    let mut entries = Vec::new();
    for (i, a) in list.iter().enumerate() {
        let Some(group) = &a.group else {
            let entry = item(a)?;
            menu.append(&entry)?;
            entries.push((a.id.clone(), entry));
            continue;
        };
        if list[..i].iter().any(|b| b.group.as_ref() == Some(group)) {
            continue; // added with the first of its group
        }
        let submenu = Submenu::new(app, group, true)?;
        for b in list[i..].iter().filter(|b| b.group.as_ref() == Some(group)) {
            let entry = item(b)?;
            submenu.append(&entry)?;
            entries.push((b.id.clone(), entry));
        }
        menu.append(&submenu)?;
    }
    Ok(AnimationMenu { submenu: menu, rotate, items: entries })
}

/// Where to insert a menu so it comes last in the part about the animation.
fn end_of_look(items: &TrayItems) -> usize {
    let top_level = items.menu.items().unwrap_or_default();
    top_level.iter().position(|i| i.id() == items.look_end.id()).unwrap_or(0)
}

/// Rebuilds the current animation's own menus (Size, Eyes, ...) and ticks
/// the items that match the settings (none if a value was set by hand). While
/// rotating there are none: they would be about an animation that isn't ticked.
fn rebuild_option_menus(app: &AppHandle, items: &TrayItems) {
    let state = app.state::<AppState>();
    let menus = {
        let current = single_animation(app);
        let list = state.animations.lock().unwrap();
        list.iter().find(|a| Some(&a.id) == current.as_ref()).map(|a| a.menus.clone()).unwrap_or_default()
    };
    let mut ui = items.option_menus.lock().unwrap();
    for old in ui.drain(..) {
        let _ = items.menu.remove(&old.submenu);
    }
    let settings = state.settings.lock().unwrap().clone();
    for m in menus {
        // Ids use the index this menu will have in `ui`, so they stay aligned
        // when an earlier menu failed to build.
        let mi = ui.len();
        let Ok(submenu) = Submenu::new(app, &m.title, true) else { continue };
        let mut entries = Vec::new();
        for (ii, preset) in m.items.into_iter().enumerate() {
            let checked = settings.has_options(&preset.options);
            match CheckMenuItem::with_id(app, format!("{OPT_PREFIX}{mi}:{ii}"), &preset.name, true, checked, None::<&str>) {
                Ok(item) => {
                    let _ = submenu.append(&item);
                    entries.push((preset, item));
                }
                Err(e) => log::warn!("could not add menu item {}: {e}", preset.name),
            }
        }
        if let Err(e) = items.menu.insert(&submenu, end_of_look(items)) {
            log::warn!("could not add {} menu: {e}", m.title);
            continue;
        }
        ui.push(OptionMenuUi { submenu, items: entries });
    }
}

/// Ticks the option menu items that match the settings.
pub fn show_options(app: &AppHandle) {
    let items = app.state::<TrayItems>();
    let settings = app.state::<AppState>().settings.lock().unwrap().clone();
    for m in items.option_menus.lock().unwrap().iter() {
        for (preset, item) in &m.items {
            let _ = item.set_checked(settings.has_options(&preset.options));
        }
    }
}

/// Applies a menu choice to the current animation, saves, and plays it once.
fn apply_choice(app: &AppHandle, items: &TrayItems, menu: usize, item: usize) {
    let preset = {
        let ui = items.option_menus.lock().unwrap();
        ui.get(menu).and_then(|m| m.items.get(item)).map(|(p, _)| p.clone())
    };
    let Some(preset) = preset else { return };
    let current = app.state::<AppState>().settings.lock().unwrap().animation.clone();
    control::set_options(app, &current, &preset.options);
    control::send(app, Command::BlinkNow(Pick::Chosen));
}

/// Ticks the chosen animation and shows its option menus, or ticks "Rotate favorites".
pub fn show_animation(app: &AppHandle) {
    let items = app.state::<TrayItems>();
    let current = single_animation(app);
    if let Some(menu) = items.animation_menu.lock().unwrap().as_ref() {
        let _ = menu.rotate.set_checked(current.is_none());
        for (id, item) in &menu.items {
            let _ = item.set_checked(Some(id) == current.as_ref());
        }
    }
    rebuild_option_menus(app, &items);
}

/// Short, to fit the menu: "30 s", "1 m", "2 m 30 s", "1 h".
fn duration(secs: u64) -> String {
    let parts = [(secs / 3600, "h"), (secs % 3600 / 60, "m"), (secs % 60, "s")];
    parts.iter().filter(|(n, _)| *n > 0).map(|(n, unit)| format!("{n} {unit}")).collect::<Vec<_>>().join(" ")
}

fn tooltip(secs: u64) -> String {
    format!("Blink: reminding every {}", duration(secs))
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let items = app.state::<TrayItems>();
    match event.id().as_ref() {
        "open_settings" => control::open_window(app),
        "blink_now" => control::send(app, Command::BlinkNow(Pick::Next)),
        "skip" => control::send(app, Command::SkipNext),
        "pause" => {
            let paused = items.pause.is_checked().unwrap_or(false);
            control::set_paused(app, paused);
        }
        "snooze" => control::snooze(app, Duration::from_secs(30 * 60)),
        "quiet" => {
            let on = !app.state::<AppState>().settings.lock().unwrap().quiet_hours;
            control::set_quiet_hours(app, on);
        }
        // Stays on when clicked again: choosing an animation turns it off.
        "rotate" => {
            control::set_rotate(app, true);
            control::send(app, Command::BlinkNow(Pick::Next));
        }
        "autostart" => {
            let on = !control::autostart_on(app);
            if let Err(e) = control::set_autostart(app, on) {
                log::warn!("{e}");
            }
        }
        "edit_settings" => {
            let path = app.state::<AppState>().settings_path.clone();
            if let Err(e) = app.opener().open_path(path.to_string_lossy(), None::<&str>) {
                log::warn!("could not open settings file: {e}");
            }
        }
        "reload_settings" => control::reload(app),
        "quit" => app.exit(0),
        id if id.starts_with(OPT_PREFIX) => {
            let mut parts = id[OPT_PREFIX.len()..].split(':').map(|n| n.parse::<usize>());
            if let (Some(Ok(m)), Some(Ok(i))) = (parts.next(), parts.next()) {
                apply_choice(app, &items, m, i);
            }
        }
        id if id.starts_with(ANIM_PREFIX) => {
            control::set_animation(app, &id[ANIM_PREFIX.len()..]);
            control::send(app, Command::BlinkNow(Pick::Chosen));
        }
        id => {
            if let Some(switch) = SMART.iter().find(|s| s.id == id) {
                control::toggle_smart(app, switch.of);
            } else if let Some(secs) = id.strip_prefix("every_").and_then(|s| s.parse::<u64>().ok()) {
                control::set_interval(app, secs);
            }
        }
    }
}

/// Shows the interval in the menu and the tooltip.
pub fn show_interval(app: &AppHandle) {
    let secs = app.state::<AppState>().settings.lock().unwrap().interval_secs;
    let items = app.state::<TrayItems>();
    if let Err(e) = replace_every(app, &items, secs) {
        log::warn!("could not update the Remind every menu: {e}");
    }
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(tooltip(secs)));
    }
}

fn replace_every(app: &AppHandle, items: &TrayItems, secs: u64) -> tauri::Result<()> {
    let mut every = items.every.lock().unwrap();
    // Choosing the interval that is set already unticks its item: tick it again.
    if every.0 == secs {
        for item in every.1.items()? {
            if let Some(item) = item.as_check_menuitem() {
                item.set_checked(*item.id() == format!("every_{secs}"))?;
            }
        }
        return Ok(());
    }
    let new = every_menu(app, secs)?;
    let place = items.menu.items()?.iter().position(|i| i.id() == every.1.id()).unwrap_or(0);
    items.menu.insert(&new, place)?;
    items.menu.remove(&every.1)?;
    *every = (secs, new);
    Ok(())
}

pub fn show_paused(app: &AppHandle) {
    let paused = app.state::<AppState>().paused.load(Ordering::Relaxed);
    let _ = app.state::<TrayItems>().pause.set_checked(paused);
}

pub fn show_quiet_hours(app: &AppHandle) {
    let on = app.state::<AppState>().settings.lock().unwrap().quiet_hours;
    let _ = app.state::<TrayItems>().quiet.set_checked(on);
}

pub fn show_smart(app: &AppHandle) {
    let mut smart = app.state::<AppState>().settings.lock().unwrap().smart;
    for (switch, item) in SMART.iter().zip(&app.state::<TrayItems>().smart) {
        let _ = item.set_checked(*(switch.of)(&mut smart));
    }
}

/// Shows at the top of the menu whether the camera is on.
pub fn show_camera(app: &AppHandle) {
    let on = matches!(app.state::<AppState>().camera.status(), Status::Counting | Status::TooSlow | Status::TooDark);
    let items = app.state::<TrayItems>();
    let line = &items.camera;
    if items.menu.get(CAMERA_LINE).is_some() == on {
        return;
    }
    let result = if on {
        items.menu.insert_items(&[&line.text, &line.separator], 0)
    } else {
        items.menu.remove(&line.text).and_then(|()| items.menu.remove(&line.separator))
    };
    if let Err(e) = result {
        log::warn!("could not update the camera line: {e}");
    }
}

/// Shows what is really set: a click flips the tick even if the change failed.
pub fn show_autostart(app: &AppHandle) {
    let _ = app.state::<TrayItems>().autostart.set_checked(control::autostart_on(app));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durations_are_short() {
        let all = [5, 30, 60, 90, 150, 600, 3600].map(duration);
        assert_eq!(all, ["5 s", "30 s", "1 m", "1 m 30 s", "2 m 30 s", "10 m", "1 h"]);
    }
}
