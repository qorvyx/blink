//! Linux. Milestone 1 runs the overlay through XWayland on Wayland sessions,
//! where "keep above" and click-through work on every compositor (including
//! GNOME, which has no layer-shell). A native layer-shell overlay for KDE,
//! Sway and Hyprland comes next, behind this same module.

use gtk::prelude::*;
use std::{
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri::WebviewWindow;
use tokio::sync::OnceCell;
use webkit2gtk::{WebProcessTerminationReason, WebViewExt};
use wayland_client::{
    Connection, Dispatch, QueueHandle,
    globals::{GlobalListContents, registry_queue_init},
    protocol::{wl_registry, wl_seat},
};
use wayland_protocols::ext::idle_notify::v1::client::{
    ext_idle_notification_v1::{self, ExtIdleNotificationV1},
    ext_idle_notifier_v1::ExtIdleNotifierV1,
};

pub fn prepare_env() {
    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    let chosen = std::env::var_os("GDK_BACKEND").is_some();
    if !wayland || chosen || std::env::var_os("BLINK_NATIVE_WAYLAND").is_some() {
        return;
    }
    if std::env::var_os("DISPLAY").is_some() {
        // Limits Blink's own GDK to X11 (must run before tao calls gtk::init in
        // Builder::build). Unlike setting GDK_BACKEND, this doesn't leak to
        // child processes such as the editor opened by "Edit settings file".
        gtk::gdk::set_allowed_backends("x11");
        log::info!("Wayland session: drawing the overlay through XWayland");
    } else {
        // Forcing x11 without an X server would make GTK fail to start.
        log::warn!("Wayland session without XWayland: native Wayland overlay, which may not stay above windows or let clicks through");
    }
}

/// Whether GDK draws through X11, set with the overlay window (GDK may only be
/// asked on the main thread). Wayland itself lets no window choose its place.
static ON_X11: AtomicBool = AtomicBool::new(false);

pub fn can_span_monitors() -> bool {
    ON_X11.load(Ordering::Relaxed)
}

pub fn configure_overlay(win: &WebviewWindow, on_crash: impl Fn() + Send + 'static) {
    let x11 = gtk::gdk::Display::default().is_some_and(|d| d.type_().name() == "GdkX11Display");
    ON_X11.store(x11, Ordering::Relaxed);
    match win.gtk_window() {
        Ok(gtk_win) => {
            gtk_win.set_accept_focus(false);
            gtk_win.set_focus_on_map(false);
            gtk_win.set_skip_pager_hint(true);
            gtk_win.set_skip_taskbar_hint(true);
            gtk_win.set_keep_above(true);
            // Window managers fit a normal window to one monitor when it opens.
            // This type may cover all of them; it still stays below full-screen apps.
            gtk_win.set_type_hint(gtk::gdk::WindowTypeHint::Notification);
        }
        Err(e) => log::warn!("could not configure overlay window: {e}"),
    }
    let watched = win.with_webview(move |view| {
        view.inner().connect_web_process_terminated(move |_, reason| {
            if reason != WebProcessTerminationReason::TerminatedByApi {
                on_crash();
            }
        });
    });
    if let Err(e) = watched {
        log::warn!("could not watch the overlay page: {e}");
    }
}

pub const CAN_UNLOAD_PAGE: bool = true;

/// Ends the web process, which holds nearly all of the page's memory. Destroying
/// the whole window instead would free no more, and WebKitGTK leaks a little
/// (about 25 KB) with every webview it creates.
pub fn unload_page(win: &WebviewWindow) {
    let ended = win.with_webview(|view| {
        view.inner().terminate_web_process();
        // A moment later, once WebKit and the X server are done with the last frame.
        gtk::glib::timeout_add_local_once(Duration::from_secs(1), free_shared_frames);
    });
    if let Err(e) = ended {
        log::warn!("could not unload the overlay page: {e}");
    }
}

/// Cairo sends frames to the X server through a pool of shared memory (up to
/// 64 MB for a full HD screen), and keeps it when no frames are left: it only
/// drops an empty pool when another shared surface is freed. So free a tiny one.
fn free_shared_frames() {
    let Some(display) = gtk::gdk::Display::default() else { return };
    // Cairo counts a frame as done only once the X server has answered.
    display.sync();
    let root = gtk::gdk::Window::default_root_window();
    drop(root.create_similar_image_surface(gtk::cairo::Format::ARgb32, 64, 64, 1));
}

// ---- Idle detection: Wayland ext-idle-notify-v1 -------------------------
// Uses its own Wayland connection (WAYLAND_DISPLAY), independent of the
// XWayland window. The compositor pushes "idled"/"resumed" events, so this
// thread sleeps until something actually changes.

struct IdleState {
    idle: Arc<AtomicBool>,
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for IdleState {
    fn event(_: &mut Self, _: &wl_registry::WlRegistry, _: wl_registry::Event, _: &GlobalListContents, _: &Connection, _: &QueueHandle<Self>) {}
}
impl Dispatch<wl_seat::WlSeat, ()> for IdleState {
    fn event(_: &mut Self, _: &wl_seat::WlSeat, _: wl_seat::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
}
impl Dispatch<ExtIdleNotifierV1, ()> for IdleState {
    fn event(_: &mut Self, _: &ExtIdleNotifierV1, _: <ExtIdleNotifierV1 as wayland_client::Proxy>::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
}
impl Dispatch<ExtIdleNotificationV1, ()> for IdleState {
    fn event(state: &mut Self, _: &ExtIdleNotificationV1, event: ext_idle_notification_v1::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {
        match event {
            ext_idle_notification_v1::Event::Idled => {
                log::info!("you seem to be away");
                state.idle.store(true, Ordering::Relaxed);
            }
            ext_idle_notification_v1::Event::Resumed => {
                log::info!("welcome back");
                state.idle.store(false, Ordering::Relaxed);
            }
            _ => {}
        }
    }
}

/// What's needed to replace the idle notification when the timeout changes.
/// Wayland proxies are thread-safe, so this is done from the caller's thread;
/// the monitor thread just keeps dispatching the queue.
struct IdleMonitor {
    conn: Connection,
    seat: wl_seat::WlSeat,
    notifier: ExtIdleNotifierV1,
    qh: QueueHandle<IdleState>,
    notification: ExtIdleNotificationV1,
    timeout_ms: u32,
    idle: Arc<AtomicBool>,
}

static IDLE_MONITOR: OnceLock<Mutex<IdleMonitor>> = OnceLock::new();

pub fn set_idle_timeout(timeout_ms: u32) {
    let Some(monitor) = IDLE_MONITOR.get() else { return };
    let mut m = monitor.lock().unwrap();
    if m.timeout_ms == timeout_ms {
        return;
    }
    m.notification.destroy();
    m.notification = m.notifier.get_idle_notification(timeout_ms, &m.seat, &m.qh, ());
    m.timeout_ms = timeout_ms;
    // A new notification starts "active"; it reports idled again once due.
    m.idle.store(false, Ordering::Relaxed);
    if let Err(e) = m.conn.flush() {
        log::warn!("could not change idle timeout: {e}");
    }
    log::info!("idle timeout is now {} s", timeout_ms / 1000);
}

pub fn spawn_idle_monitor(idle: Arc<AtomicBool>, timeout_ms: u32) -> bool {
    if IDLE_MONITOR.get().is_some() {
        set_idle_timeout(timeout_ms);
        return true;
    }
    let Ok(conn) = Connection::connect_to_env() else {
        log::info!("no Wayland connection; idle detection off");
        return false;
    };
    let Ok((globals, mut queue)) = registry_queue_init::<IdleState>(&conn) else {
        return false;
    };
    let qh = queue.handle();
    let (Ok(seat), Ok(notifier)) = (
        globals.bind::<wl_seat::WlSeat, _, _>(&qh, 1..=1, ()),
        globals.bind::<ExtIdleNotifierV1, _, _>(&qh, 1..=1, ()),
    ) else {
        log::info!("compositor has no idle-notify support; idle detection off");
        return false;
    };
    let notification = notifier.get_idle_notification(timeout_ms, &seat, &qh, ());
    let monitor = IdleMonitor { conn, seat, notifier, qh, notification, timeout_ms, idle: idle.clone() };
    if IDLE_MONITOR.set(Mutex::new(monitor)).is_err() {
        return true; // another call won the race; it runs the thread
    }

    std::thread::Builder::new()
        .name("idle-monitor".into())
        .spawn(move || {
            let mut state = IdleState { idle };
            loop {
                if let Err(e) = queue.blocking_dispatch(&mut state) {
                    log::warn!("idle detection stopped: {e}");
                    state.idle.store(false, Ordering::Relaxed);
                    break;
                }
            }
        })
        .is_ok()
}

// ---- Screen lock: logind over D-Bus --------------------------------------

// Only a working connection is cached; after a failure the next call retries.
static SYSTEM_BUS: OnceCell<zbus::Connection> = OnceCell::const_new();

pub async fn screen_locked() -> bool {
    let conn = match SYSTEM_BUS.get_or_try_init(zbus::Connection::system).await {
        Ok(conn) => conn,
        Err(e) => {
            log::debug!("no system bus ({e}); treating the screen as unlocked");
            return false;
        }
    };
    let locked = async {
        let proxy = zbus::Proxy::new(
            conn,
            "org.freedesktop.login1",
            "/org/freedesktop/login1/session/auto",
            "org.freedesktop.login1.Session",
        )
        .await?;
        proxy.get_property::<bool>("LockedHint").await
    };
    locked.await.unwrap_or(false)
}
