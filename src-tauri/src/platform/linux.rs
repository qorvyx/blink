//! Linux. Milestone 1 runs the overlay through XWayland on Wayland sessions,
//! where "keep above" and click-through work on every compositor (including
//! GNOME, which has no layer-shell). A native layer-shell overlay for KDE,
//! Sway and Hyprland comes next, behind this same module.

use super::InputEvent;
use gtk::prelude::*;
use std::{
    future::Future,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri::WebviewWindow;
use tokio::{
    sync::{Notify, OnceCell, watch},
    time::timeout,
};
use webkit2gtk::{WebProcessTerminationReason, WebViewExt};
use wayland_client::{
    Connection, Dispatch, Proxy, QueueHandle,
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
    on_event: Box<dyn Fn(InputEvent) + Send>,
}

/// What an idle notification is for.
enum Watch {
    /// "Away", after the time from the settings.
    Away,
    /// The end of a session at the computer.
    Session,
    /// A pause in typing and mouse movement, for `PAUSED`.
    Pause,
    /// Asked for by a `Once`.
    Once(Arc<Notify>),
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for IdleState {
    fn event(_: &mut Self, _: &wl_registry::WlRegistry, _: wl_registry::Event, _: &GlobalListContents, _: &Connection, _: &QueueHandle<Self>) {}
}
impl Dispatch<wl_seat::WlSeat, ()> for IdleState {
    fn event(_: &mut Self, _: &wl_seat::WlSeat, _: wl_seat::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
}
impl Dispatch<ExtIdleNotifierV1, ()> for IdleState {
    fn event(_: &mut Self, _: &ExtIdleNotifierV1, _: <ExtIdleNotifierV1 as Proxy>::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
}
impl Dispatch<ExtIdleNotificationV1, Watch> for IdleState {
    // Must not lock IDLE_MONITOR: whoever holds it may be waiting for the connection.
    fn event(state: &mut Self, _: &ExtIdleNotificationV1, event: ext_idle_notification_v1::Event, watch: &Watch, _: &Connection, _: &QueueHandle<Self>) {
        let idled = match event {
            ext_idle_notification_v1::Event::Idled => true,
            ext_idle_notification_v1::Event::Resumed => false,
            _ => return,
        };
        match watch {
            Watch::Away => {
                log::info!("{}", if idled { "you seem to be away" } else { "welcome back" });
                state.idle.store(idled, Ordering::Relaxed);
                (state.on_event)(if idled { InputEvent::Away } else { InputEvent::Back });
            }
            Watch::Session => (state.on_event)(if idled { InputEvent::Rested } else { InputEvent::Returned }),
            Watch::Pause => {
                if let Some(paused) = PAUSED.get() {
                    paused.send_replace(idled);
                }
            }
            Watch::Once(done) => {
                if idled {
                    done.notify_one();
                }
            }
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

impl IdleMonitor {
    /// Whether the compositor can report input alone. Its other notifications
    /// also wait for apps that keep the screen on.
    fn knows_input(&self) -> bool {
        self.notifier.version() >= 2
    }

    /// A notification about input alone, or the closest there is.
    fn input_notification(&self, timeout_ms: u32, watch: Watch) -> ExtIdleNotificationV1 {
        if self.knows_input() {
            self.notifier.get_input_idle_notification(timeout_ms, &self.seat, &self.qh, watch)
        } else {
            self.notifier.get_idle_notification(timeout_ms, &self.seat, &self.qh, watch)
        }
    }

    /// Sends a request for one notification, made by `create`.
    fn once(&self, create: impl FnOnce(Watch) -> ExtIdleNotificationV1) -> Once {
        let idled = Arc::new(Notify::new());
        let notification = create(Watch::Once(idled.clone()));
        if let Err(e) = self.conn.flush() {
            log::warn!("could not ask for an idle notification: {e}");
        }
        Once { notification, conn: self.conn.clone(), idled }
    }
}

/// An idle notification for one use. Dropping it removes it from the compositor.
struct Once {
    notification: ExtIdleNotificationV1,
    conn: Connection,
    idled: Arc<Notify>,
}

impl Once {
    /// Waits until it reports idle: forever if the compositor is gone, so
    /// callers need a limit.
    async fn idled(&self) {
        self.idled.notified().await;
    }
}

impl Drop for Once {
    fn drop(&mut self) {
        self.notification.destroy();
        let _ = self.conn.flush();
    }
}

/// Whether there is a pause in typing and mouse movement now. Watched from the
/// first time somebody asks.
static PAUSED: OnceLock<watch::Sender<bool>> = OnceLock::new();

static IDLE_MONITOR: OnceLock<Mutex<IdleMonitor>> = OnceLock::new();

pub fn set_idle_timeout(timeout_ms: u32) {
    let Some(monitor) = IDLE_MONITOR.get() else { return };
    let mut m = monitor.lock().unwrap();
    if m.timeout_ms == timeout_ms {
        return;
    }
    m.notification.destroy();
    m.notification = m.notifier.get_idle_notification(timeout_ms, &m.seat, &m.qh, Watch::Away);
    m.timeout_ms = timeout_ms;
    // A new notification starts "active"; it reports idled again once due.
    m.idle.store(false, Ordering::Relaxed);
    if let Err(e) = m.conn.flush() {
        log::warn!("could not change idle timeout: {e}");
    }
    log::info!("idle timeout is now {} s", timeout_ms / 1000);
}

pub fn spawn_idle_monitor(idle: Arc<AtomicBool>, timeout_ms: u32, session_end: Duration, on_event: impl Fn(InputEvent) + Send + 'static) -> bool {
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
        globals.bind::<ExtIdleNotifierV1, _, _>(&qh, 1..=2, ()),
    ) else {
        log::info!("compositor has no idle-notify support; idle detection off");
        return false;
    };
    let notification = notifier.get_idle_notification(timeout_ms, &seat, &qh, Watch::Away);
    let monitor = IdleMonitor { conn, seat, notifier, qh, notification, timeout_ms, idle: idle.clone() };
    // Never removed, so it needs no place in the monitor.
    monitor.input_notification(session_end.as_millis() as u32, Watch::Session);
    if IDLE_MONITOR.set(Mutex::new(monitor)).is_err() {
        return true; // another call won the race; it runs the thread
    }

    std::thread::Builder::new()
        .name("idle-monitor".into())
        .spawn(move || {
            let mut state = IdleState { idle, on_event: Box::new(on_event) };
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

pub fn input_pause() -> Option<impl Future<Output = ()> + Send + 'static> {
    let monitor = IDLE_MONITOR.get()?;
    let paused = PAUSED.get_or_init(|| {
        let m = monitor.lock().unwrap();
        m.input_notification(crate::smart::PAUSE.as_millis() as u32, Watch::Pause);
        if let Err(e) = m.conn.flush() {
            log::warn!("could not ask for pauses: {e}");
        }
        watch::Sender::new(false)
    });
    let mut paused = paused.subscribe();
    Some(async move {
        let _ = paused.wait_for(|paused| *paused).await;
    })
}

/// Whether an app keeps the screen on through the compositor. That holds back
/// the normal idle notification, but not the one about input alone.
async fn idle_inhibited() -> bool {
    let (input, normal) = {
        let Some(monitor) = IDLE_MONITOR.get() else { return false };
        let m = monitor.lock().unwrap();
        if !m.knows_input() {
            return false;
        }
        (
            m.once(|watch| m.input_notification(1, watch)),
            m.once(|watch| m.notifier.get_idle_notification(1, &m.seat, &m.qh, watch)),
        )
    };
    // Without even a millisecond between two inputs, there is no telling.
    if timeout(Duration::from_millis(500), input.idled()).await.is_err() {
        return false;
    }
    timeout(Duration::from_millis(100), normal.idled()).await.is_err()
}

// ---- D-Bus -----------------------------------------------------------------

/// A connection made when it's first needed. Only a working one is kept; after
/// a failure the next call tries again.
struct Bus {
    connection: OnceCell<zbus::Connection>,
    system: bool,
}

static SESSION_BUS: Bus = Bus { connection: OnceCell::const_new(), system: false };
static SYSTEM_BUS: Bus = Bus { connection: OnceCell::const_new(), system: true };

impl Bus {
    async fn get(&self) -> zbus::Result<&zbus::Connection> {
        let connect = || async { if self.system { zbus::Connection::system().await } else { zbus::Connection::session().await } };
        self.connection.get_or_try_init(connect).await
    }
}

/// Longest wait for a service. Each has its own limit, so one that hangs can't
/// hide the answer of another.
const ASK_TIMEOUT: Duration = Duration::from_secs(1);

/// Calls a method of a service, without starting the service if it isn't
/// running. None for any failure.
async fn ask<B, R>(bus: &Bus, service: &str, path: &str, interface: &str, method: &str, body: &B) -> Option<R>
where
    B: serde::Serialize + zbus::zvariant::DynamicType,
    R: for<'d> zbus::zvariant::DynamicDeserialize<'d>,
{
    let answer = async {
        let proxy = zbus::Proxy::new(bus.get().await?, service, path, interface).await?;
        proxy.call_with_flags(method, zbus::proxy::MethodFlags::NoAutoStart.into(), body).await
    };
    match timeout(ASK_TIMEOUT, answer).await {
        Ok(answer) => answer.ok().flatten(),
        Err(_) => {
            log::warn!("{service} didn't answer in time");
            None
        }
    }
}

/// Reads a yes-or-no property, given as (interface, name). One call, where
/// zbus's own `get_property` would subscribe to changes first.
async fn property(bus: &Bus, service: &str, path: &str, name: (&str, &str)) -> Option<bool> {
    let value = ask::<_, zbus::zvariant::OwnedValue>(bus, service, path, "org.freedesktop.DBus.Properties", "Get", &name);
    value.await.and_then(|v| bool::try_from(v).ok())
}

// ---- Calls, videos and Do Not Disturb: the desktop's services --------------

const KDE_POWER: &str = "org.kde.Solid.PowerManagement.PolicyAgent";
const GNOME_SESSION: &str = "org.gnome.SessionManager";
const NOTIFICATIONS: &str = "org.freedesktop.Notifications";

pub async fn screen_kept_on() -> bool {
    // 4: keeps the screen on. An app that only stops the computer from sleeping
    // (a download) uses 1.
    let kde = ask::<_, bool>(&SESSION_BUS, KDE_POWER, "/org/kde/Solid/PowerManagement/PolicyAgent", KDE_POWER, "HasInhibition", &4u32);
    // 8: keeps the session from counting as idle.
    let gnome = ask::<_, bool>(&SESSION_BUS, GNOME_SESSION, "/org/gnome/SessionManager", GNOME_SESSION, "IsInhibited", &8u32);
    let (compositor, kde, gnome) = tokio::join!(idle_inhibited(), kde, gnome);
    compositor || kde == Some(true) || gnome == Some(true)
}

/// KDE's Do Not Disturb; None if the notification service can't tell.
async fn notifications_inhibited() -> Option<bool> {
    property(&SESSION_BUS, NOTIFICATIONS, "/org/freedesktop/Notifications", (NOTIFICATIONS, "Inhibited")).await
}

/// GNOME's Do Not Disturb is a setting: no notification banners. Only asked on
/// GNOME, because the setting can exist elsewhere without meaning anything.
fn gnome_banners_off() -> bool {
    let gnome = std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| d.split(':').any(|d| d == "GNOME"));
    const SCHEMA: &str = "org.gnome.desktop.notifications";
    // Looked up first: GSettings ends the program if a schema is missing.
    let found = || gtk::gio::SettingsSchemaSource::default().and_then(|s| s.lookup(SCHEMA, true));
    gnome && found().is_some_and(|s| s.has_key("show-banners")) && !gtk::gio::Settings::new(SCHEMA).boolean("show-banners")
}

pub async fn do_not_disturb() -> bool {
    gnome_banners_off() || notifications_inhibited().await == Some(true)
}

pub async fn calls_supported() -> bool {
    if IDLE_MONITOR.get().is_some_and(|m| m.lock().unwrap().knows_input()) {
        return true;
    }
    let running = |service: &'static str| async move {
        let owned = ask::<_, bool>(&SESSION_BUS, "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "NameHasOwner", &service);
        owned.await == Some(true)
    };
    // Many notification services can't tell, so being there isn't enough.
    let (kde, gnome, notifications) = tokio::join!(running(KDE_POWER), running(GNOME_SESSION), notifications_inhibited());
    kde || gnome || notifications.is_some()
}

// ---- Screen lock: logind ---------------------------------------------------

pub async fn screen_locked() -> bool {
    let locked = property(
        &SYSTEM_BUS,
        "org.freedesktop.login1",
        "/org/freedesktop/login1/session/auto",
        ("org.freedesktop.login1.Session", "LockedHint"),
    );
    locked.await == Some(true)
}
