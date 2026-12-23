mod control;
mod overlay;
mod platform;
mod quiet;
mod rotation;
mod scheduler;
mod settings;
mod tray;

use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64},
    },
};
use tauri::{Manager, RunEvent};
use tokio::sync::mpsc::{self, UnboundedSender};

/// Shared state, owned by Tauri and reachable from any module via `app.state()`.
pub struct AppState {
    pub settings: Mutex<settings::Settings>,
    pub settings_path: PathBuf,
    pub scheduler: UnboundedSender<scheduler::Command>,
    /// True while the user is away (set by the platform idle monitor).
    pub idle: Arc<AtomicBool>,
    /// Animations reported by the overlay page.
    pub animations: Mutex<Vec<overlay::AnimationInfo>>,
    /// Which favorites have played, while rotating through them.
    pub rotation: Mutex<rotation::Rotation>,
    /// "Pause reminders" is on. The scheduler keeps its own copy; this one is
    /// what the tray and the settings window show. Not saved: a restart resumes.
    pub paused: AtomicBool,
    /// Whether this system can tell when you're away.
    pub idle_supported: bool,
    /// Why the last save failed, until one succeeds. See `control::change`.
    pub save_error: Mutex<Option<String>>,
    /// Counts the state snapshots sent to the settings window.
    pub revision: AtomicU64,
    /// Whether the overlay page is loaded. Never locked while calling into a
    /// window, because the main thread locks it too.
    pub overlay_page: Mutex<overlay::Page>,
    pub overlay_busy: AtomicBool,
    pub overlay_generation: AtomicU64,
    /// Held while a run starts (busy + new generation) and while a run is
    /// ended for a given generation, so a stale end can't hide a new run.
    pub overlay_lock: Mutex<()>,
}

pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("blink_lib=info")).init();
    platform::prepare_env();

    let app = tauri::Builder::default()
        // Must be first: a second launch just opens the settings window and exits.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // A launch that arrives before setup() has managed AppState is ignored.
            match app.try_state::<AppState>() {
                Some(_) => control::open_window(app),
                None => log::debug!("second launch before startup finished; ignored"),
            }
        }))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            // Every command must also be listed in build.rs, and allowed for
            // the one window that needs it in capabilities/.
            overlay::overlay_ready,
            overlay::overlay_done,
            control::settings_get,
            control::settings_update,
            control::settings_set_options,
            control::settings_reset_options,
            control::settings_set_paused,
            control::settings_set_autostart,
            control::settings_blink_now,
            control::settings_close,
        ])
        .setup(|app| {
            let settings_path = app.path().app_config_dir()?.join("settings.json");
            let settings = settings::Settings::load(&settings_path);
            log::info!("settings: {}", settings_path.display());

            // Always watch for idle when the platform can; whether it pauses
            // reminders is decided at reminder time from the current settings.
            let idle = Arc::new(AtomicBool::new(false));
            let idle_supported = platform::spawn_idle_monitor(idle.clone(), settings.idle_after_secs * 1000);

            let (tx, rx) = mpsc::unbounded_channel();
            app.manage(AppState {
                settings: Mutex::new(settings),
                settings_path,
                scheduler: tx,
                idle,
                animations: Mutex::new(Vec::new()),
                rotation: Mutex::default(),
                paused: AtomicBool::new(false),
                idle_supported,
                save_error: Mutex::new(None),
                revision: AtomicU64::new(0),
                overlay_page: Mutex::new(overlay::Page::Unloaded),
                overlay_busy: AtomicBool::new(false),
                overlay_generation: AtomicU64::new(0),
                overlay_lock: Mutex::new(()),
            });

            // Right away, although no reminder is due: the tray needs its list
            // of animations.
            overlay::load(app.handle())?;
            tray::create(app.handle())?;
            scheduler::spawn(app.handle().clone(), rx);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to start Blink");

    app.run(|_app, event| {
        // A tray app has no main window; only quit when asked to.
        if let RunEvent::ExitRequested { api, code: None, .. } = event {
            api.prevent_exit();
        }
    });
}
