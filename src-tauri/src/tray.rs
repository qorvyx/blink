//! The tray icon: the app's only always-visible UI for now.

use crate::{
    AppState,
    overlay::{self, AnimationInfo, Preset},
    platform,
    scheduler::Command,
    settings::{LoadError, Settings},
};
use std::{sync::Mutex, time::Duration};
use tauri::{
    AppHandle, Manager, Wry,
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_opener::OpenerExt as _;

const INTERVALS: &[(u64, &str)] = &[
    (10, "10 seconds"),
    (20, "20 seconds"),
    (30, "30 seconds"),
    (60, "1 minute"),
    (120, "2 minutes"),
];

struct TrayItems {
    pause: CheckMenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    intervals: Vec<(u64, CheckMenuItem<Wry>)>,
    /// Filled when the overlay page reports its animations.
    animation_menu: Submenu<Wry>,
    animations: Mutex<Vec<(String, CheckMenuItem<Wry>)>>,
    /// Group submenus inside the Animation menu (e.g. "Eye icons").
    animation_groups: Mutex<Vec<Submenu<Wry>>>,
    /// The tray's menu, so per-animation submenus can be inserted/removed.
    menu: Menu<Wry>,
    /// The current animation's own menus (Size, Eyes, ...), rebuilt when it changes.
    option_menus: Mutex<Vec<OptionMenuUi>>,
}

struct OptionMenuUi {
    submenu: Submenu<Wry>,
    items: Vec<(Preset, CheckMenuItem<Wry>)>,
}

const ANIM_PREFIX: &str = "anim:";
/// Option menu item ids: "opt:<menu index>:<item index>".
const OPT_PREFIX: &str = "opt:";
/// Per-animation menus go right after the Animation menu.
const OPTION_MENUS_AT: usize = 6;

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let current = app.state::<AppState>().settings.lock().unwrap().interval_secs;

    let blink_now = MenuItem::with_id(app, "blink_now", "Blink now", true, None::<&str>)?;
    let skip = MenuItem::with_id(app, "skip", "Skip next reminder", true, None::<&str>)?;
    let pause = CheckMenuItem::with_id(app, "pause", "Pause reminders", true, false, None::<&str>)?;
    let snooze = MenuItem::with_id(app, "snooze", "Pause for 30 minutes", true, None::<&str>)?;

    let intervals: Vec<(u64, CheckMenuItem<Wry>)> = INTERVALS
        .iter()
        .map(|(secs, label)| {
            CheckMenuItem::with_id(app, format!("every_{secs}"), *label, true, *secs == current, None::<&str>)
                .map(|item| (*secs, item))
        })
        .collect::<tauri::Result<_>>()?;
    let interval_refs: Vec<&dyn tauri::menu::IsMenuItem<Wry>> =
        intervals.iter().map(|(_, i)| i as &dyn tauri::menu::IsMenuItem<Wry>).collect();
    let every = Submenu::with_items(app, "Remind every", true, &interval_refs)?;
    let animation_menu = Submenu::new(app, "Animation", true)?;

    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "Start at login", true, autostart_on, None::<&str>)?;
    let edit = MenuItem::with_id(app, "edit_settings", "Edit settings file", true, None::<&str>)?;
    let reload = MenuItem::with_id(app, "reload_settings", "Reload settings", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Blink", true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);

    let menu = Menu::with_items(
        app,
        &[&blink_now, &skip, &pause, &snooze, &sep()?, &animation_menu, &every, &sep()?, &autostart, &edit, &reload, &sep()?, &quit],
    )?;

    app.manage(TrayItems {
        pause,
        autostart,
        intervals,
        animation_menu,
        animations: Mutex::new(Vec::new()),
        animation_groups: Mutex::new(Vec::new()),
        menu: menu.clone(),
        option_menus: Mutex::new(Vec::new()),
    });

    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("bundle icon missing"))
        .tooltip(tooltip(current))
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(on_menu_event)
        .build(app)?;
    Ok(())
}

/// (Re)builds the Animation submenu from the overlay page's list.
pub fn set_animations(app: &AppHandle, list: &[AnimationInfo]) {
    let items = app.state::<TrayItems>();
    let current = app.state::<AppState>().settings.lock().unwrap().animation.clone();
    let mut entries = items.animations.lock().unwrap();
    let mut groups = items.animation_groups.lock().unwrap();
    for (_, item) in entries.drain(..) {
        let _ = items.animation_menu.remove(&item);
    }
    for group in groups.drain(..) {
        let _ = items.animation_menu.remove(&group);
    }
    let mut group_menus: Vec<(String, Submenu<Wry>)> = Vec::new();
    for a in list {
        let item = match CheckMenuItem::with_id(app, format!("{ANIM_PREFIX}{}", a.id), &a.name, true, a.id == current, None::<&str>) {
            Ok(item) => item,
            Err(e) => {
                log::warn!("could not add menu item for {}: {e}", a.id);
                continue;
            }
        };
        match &a.group {
            None => {
                let _ = items.animation_menu.append(&item);
            }
            Some(name) => {
                let existing = group_menus.iter().find(|(n, _)| n == name).map(|(_, m)| m.clone());
                let submenu = match existing {
                    Some(m) => m,
                    None => match Submenu::new(app, name, true) {
                        Ok(m) => {
                            let _ = items.animation_menu.append(&m);
                            group_menus.push((name.clone(), m.clone()));
                            m
                        }
                        Err(e) => {
                            log::warn!("could not add group {name}: {e}");
                            continue;
                        }
                    },
                };
                let _ = submenu.append(&item);
            }
        }
        entries.push((a.id.clone(), item));
    }
    groups.extend(group_menus.into_iter().map(|(_, m)| m));
    drop(entries);
    rebuild_option_menus(app, &items);
}

/// Rebuilds the current animation's own menus (Size, Eyes, ...) and ticks
/// the items that match the settings (none if a value was set by hand).
fn rebuild_option_menus(app: &AppHandle, items: &TrayItems) {
    let state = app.state::<AppState>();
    let menus = {
        let current = state.settings.lock().unwrap().animation.clone();
        let list = state.animations.lock().unwrap();
        list.iter().find(|a| a.id == current).map(|a| a.menus.clone()).unwrap_or_default()
    };
    let mut ui = items.option_menus.lock().unwrap();
    for old in ui.drain(..) {
        let _ = items.menu.remove(&old.submenu);
    }
    let settings = state.settings.lock().unwrap().clone();
    for m in menus {
        // Ids and position use the index this menu will have in `ui`, so they
        // stay aligned when an earlier menu failed to build.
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
        if let Err(e) = items.menu.insert(&submenu, OPTION_MENUS_AT + mi) {
            log::warn!("could not add {} menu: {e}", m.title);
            continue;
        }
        ui.push(OptionMenuUi { submenu, items: entries });
    }
}

fn refresh_option_checks(app: &AppHandle, items: &TrayItems) {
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
    let state = app.state::<AppState>();
    {
        let mut s = state.settings.lock().unwrap();
        s.apply_options(&preset.options);
        if let Err(e) = s.save(&state.settings_path) {
            log::warn!("could not save settings: {e}");
        }
    }
    refresh_option_checks(app, items);
    send(app, Command::BlinkNow);
}

fn apply_animation_ui(items: &TrayItems, id: &str) {
    for (a, item) in items.animations.lock().unwrap().iter() {
        let _ = item.set_checked(a == id);
    }
}

/// Switches animation, saves, and plays it once so the choice is visible.
fn set_animation(app: &AppHandle, items: &TrayItems, id: &str) {
    let state = app.state::<AppState>();
    {
        let mut s = state.settings.lock().unwrap();
        s.animation = id.to_string();
        if let Err(e) = s.save(&state.settings_path) {
            log::warn!("could not save settings: {e}");
        }
    }
    apply_animation_ui(items, id);
    rebuild_option_menus(app, items);
    send(app, Command::BlinkNow);
}

fn tooltip(interval: u64) -> String {
    format!("Blink: reminding every {interval} s")
}

fn send(app: &AppHandle, cmd: Command) {
    let _ = app.state::<AppState>().scheduler.send(cmd);
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let items = app.state::<TrayItems>();
    match event.id().as_ref() {
        "blink_now" => send(app, Command::BlinkNow),
        "skip" => send(app, Command::SkipNext),
        "pause" => {
            let paused = items.pause.is_checked().unwrap_or(false);
            send(app, Command::SetPaused(paused));
        }
        "snooze" => {
            let _ = items.pause.set_checked(false);
            send(app, Command::Snooze(Duration::from_secs(30 * 60)));
        }
        "autostart" => {
            let al = app.autolaunch();
            let result = if al.is_enabled().unwrap_or(false) { al.disable() } else { al.enable() };
            if let Err(e) = result {
                log::warn!("could not change start-at-login: {e}");
            }
            // The click already flipped the tick; show what is really set.
            let _ = items.autostart.set_checked(al.is_enabled().unwrap_or(false));
        }
        "edit_settings" => {
            let path = app.state::<AppState>().settings_path.clone();
            if let Err(e) = app.opener().open_path(path.to_string_lossy(), None::<&str>) {
                log::warn!("could not open settings file: {e}");
            }
        }
        "reload_settings" => reload_settings(app, &items),
        "quit" => app.exit(0),
        id if id.starts_with(OPT_PREFIX) => {
            let mut parts = id[OPT_PREFIX.len()..].split(':').map(|n| n.parse::<usize>());
            if let (Some(Ok(m)), Some(Ok(i))) = (parts.next(), parts.next()) {
                apply_choice(app, &items, m, i);
            }
        }
        id if id.starts_with(ANIM_PREFIX) => set_animation(app, &items, &id[ANIM_PREFIX.len()..]),
        id => {
            if let Some(secs) = id.strip_prefix("every_").and_then(|s| s.parse::<u64>().ok()) {
                set_interval(app, &items, secs);
            }
        }
    }
}

/// Re-reads the settings file and applies it like a fresh start would:
/// same animation sync as when the overlay page loads, tray rebuilt, new
/// countdown and idle timeout. Unlike startup, a broken file is left where
/// it is and the current settings stay in use, so a typo can be fixed and
/// reloaded again; a deleted file is written back from the current settings.
fn reload_settings(app: &AppHandle, items: &TrayItems) {
    let state = app.state::<AppState>();
    let mut fresh = match Settings::try_load(&state.settings_path) {
        Ok(s) => s,
        Err(LoadError::Read(e)) if e.kind() == std::io::ErrorKind::NotFound => {
            let s = state.settings.lock().unwrap();
            match s.save(&state.settings_path) {
                Ok(()) => log::warn!("{} was missing; wrote the current settings back", state.settings_path.display()),
                Err(e) => log::warn!("{} is missing and could not be recreated: {e}", state.settings_path.display()),
            }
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
    overlay::sync_settings(&mut fresh, &animations, &state.settings_path);
    let (interval, idle_ms) = (fresh.interval_secs, fresh.idle_after_secs * 1000);
    *state.settings.lock().unwrap() = fresh;
    apply_interval_ui(app, items, interval);
    // Ticks the chosen animation and rebuilds its option menus.
    set_animations(app, &animations);
    platform::set_idle_timeout(idle_ms);
    send(app, Command::Reschedule);
    log::info!("settings reloaded");
}

fn set_interval(app: &AppHandle, items: &TrayItems, secs: u64) {
    let state = app.state::<AppState>();
    {
        let mut s = state.settings.lock().unwrap();
        s.interval_secs = secs;
        if let Err(e) = s.save(&state.settings_path) {
            log::warn!("could not save settings: {e}");
        }
    }
    apply_interval_ui(app, items, secs);
    send(app, Command::Reschedule);
}

fn apply_interval_ui(app: &AppHandle, items: &TrayItems, secs: u64) {
    for (s, item) in &items.intervals {
        let _ = item.set_checked(*s == secs);
    }
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(tooltip(secs)));
    }
}
