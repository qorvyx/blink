//! The tray icon and its menu. Choices made here go through `control`, which
//! changes and saves the settings and calls the `show_*` functions below to
//! bring the menu up to date (also when the change came from the settings window).
//!
//! Everything here runs on the main thread (setup, menu events and sync
//! commands). That is why `TrayItems` locks may be held across menu calls:
//! those would otherwise wait for the main thread.

use crate::{
    AppState, control,
    overlay::{AnimationInfo, Preset},
    scheduler::Command,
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
    /// "Remind every": the menus that come and go are inserted before it.
    every: Submenu<Wry>,
    /// Added once the overlay page has reported its animations. Never put an
    /// empty submenu in the menu to fill it later: KDE looks only once, when
    /// it first sees an item, whether that item opens a submenu.
    animation_menu: Mutex<Option<Submenu<Wry>>>,
    animations: Mutex<AnimationItems>,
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

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let current = app.state::<AppState>().settings.lock().unwrap().interval_secs;

    let open_settings = MenuItem::with_id(app, "open_settings", "Open settings", true, None::<&str>)?;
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

    let autostart = CheckMenuItem::with_id(app, "autostart", "Start at login", true, control::autostart_on(app), None::<&str>)?;
    let edit = MenuItem::with_id(app, "edit_settings", "Edit settings file", true, None::<&str>)?;
    let reload = MenuItem::with_id(app, "reload_settings", "Reload settings", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Blink", true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);

    let menu = Menu::with_items(
        app,
        &[
            &open_settings, &sep()?,
            &blink_now, &skip, &pause, &snooze, &sep()?,
            &every, &sep()?,
            &autostart, &edit, &reload, &sep()?,
            &quit,
        ],
    )?;

    app.manage(TrayItems {
        pause,
        autostart,
        intervals,
        every,
        animation_menu: Mutex::new(None),
        animations: Mutex::new(Vec::new()),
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

/// Builds the Animation menu from the overlay page's list, replacing the old one.
pub fn set_animations(app: &AppHandle, list: &[AnimationInfo]) {
    let items = app.state::<TrayItems>();
    let current = app.state::<AppState>().settings.lock().unwrap().animation.clone();
    if let Some(old) = items.animation_menu.lock().unwrap().take() {
        let _ = items.menu.remove(&old);
    }
    match animation_menu(app, list, &current) {
        Ok((menu, entries)) => {
            if let Err(e) = items.menu.insert(&menu, before_every(&items)) {
                log::warn!("could not add the Animation menu: {e}");
            }
            *items.animations.lock().unwrap() = entries;
            *items.animation_menu.lock().unwrap() = Some(menu);
        }
        Err(e) => log::warn!("could not build the Animation menu: {e}"),
    }
    rebuild_option_menus(app, &items);
}

type AnimationItems = Vec<(String, CheckMenuItem<Wry>)>;

/// The filled Animation menu, with a submenu per group (e.g. "Eye icons") where its first animation is.
fn animation_menu(app: &AppHandle, list: &[AnimationInfo], current: &str) -> tauri::Result<(Submenu<Wry>, AnimationItems)> {
    let item = |a: &AnimationInfo| {
        CheckMenuItem::with_id(app, format!("{ANIM_PREFIX}{}", a.id), &a.name, true, a.id == current, None::<&str>)
    };
    let menu = Submenu::new(app, "Animation", true)?;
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
    Ok((menu, entries))
}

/// Where to insert a menu so it comes right before "Remind every".
fn before_every(items: &TrayItems) -> usize {
    let top_level = items.menu.items().unwrap_or_default();
    top_level.iter().position(|i| i.id() == items.every.id()).unwrap_or(0)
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
        if let Err(e) = items.menu.insert(&submenu, before_every(items)) {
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
    control::send(app, Command::BlinkNow);
}

/// Ticks the chosen animation and shows its option menus.
pub fn show_animation(app: &AppHandle) {
    let items = app.state::<TrayItems>();
    let current = app.state::<AppState>().settings.lock().unwrap().animation.clone();
    for (id, item) in items.animations.lock().unwrap().iter() {
        let _ = item.set_checked(*id == current);
    }
    rebuild_option_menus(app, &items);
}

fn tooltip(interval: u64) -> String {
    match (interval / 60, interval % 60) {
        (0, secs) => format!("Blink: reminding every {secs} s"),
        (mins, 0) => format!("Blink: reminding every {mins} min"),
        (mins, secs) => format!("Blink: reminding every {mins} min {secs} s"),
    }
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let items = app.state::<TrayItems>();
    match event.id().as_ref() {
        "open_settings" => control::open_window(app),
        "blink_now" => control::send(app, Command::BlinkNow),
        "skip" => control::send(app, Command::SkipNext),
        "pause" => {
            let paused = items.pause.is_checked().unwrap_or(false);
            control::set_paused(app, paused);
        }
        "snooze" => control::snooze(app, Duration::from_secs(30 * 60)),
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
            control::send(app, Command::BlinkNow);
        }
        id => {
            if let Some(secs) = id.strip_prefix("every_").and_then(|s| s.parse::<u64>().ok()) {
                control::set_interval(app, secs);
            }
        }
    }
}

/// Ticks the matching interval (none for a custom one) and updates the tooltip.
pub fn show_interval(app: &AppHandle) {
    let secs = app.state::<AppState>().settings.lock().unwrap().interval_secs;
    for (s, item) in &app.state::<TrayItems>().intervals {
        let _ = item.set_checked(*s == secs);
    }
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(tooltip(secs)));
    }
}

pub fn show_paused(app: &AppHandle) {
    let paused = app.state::<AppState>().paused.load(Ordering::Relaxed);
    let _ = app.state::<TrayItems>().pause.set_checked(paused);
}

/// Shows what is really set: a click flips the tick even if the change failed.
pub fn show_autostart(app: &AppHandle) {
    let _ = app.state::<TrayItems>().autostart.set_checked(control::autostart_on(app));
}
