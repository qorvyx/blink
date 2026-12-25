//! Decides when to remind, and when the overlay page is worth its memory. One
//! async task sleeps until the next deadline (no polling) and wakes early only
//! for commands from the tray, the settings window and the overlay.

use crate::{
    AppState,
    overlay::{self, Pick, Played},
    platform::{self, InputEvent},
    quiet,
    settings::Smart,
    smart::{self, Session},
};
use std::{
    pin::Pin,
    sync::atomic::Ordering,
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Manager};
use tokio::{
    sync::mpsc::UnboundedReceiver,
    time::{Instant, sleep_until, timeout_at},
};

#[derive(Debug)]
pub enum Command {
    /// Show a reminder right away (does not change the schedule).
    BlinkNow(Pick),
    /// Don't show the next reminder: the one that waits for a pause or the page, or the
    /// break that is on screen, or else the next one that is due.
    SkipNext,
    SetPaused(bool),
    Snooze(Duration),
    /// Interval or other settings changed: start a fresh countdown (but never
    /// end an active snooze early).
    Reschedule,
    /// Break settings changed: count the time to the next one from now.
    RestartBreaks,
    /// Settings that are read before each wait may have changed.
    SettingsChanged,
    /// You left the computer or came back.
    Input(InputEvent),
    /// The camera sees your face again, or for the first time.
    FaceAppeared,
    Blinked,
    /// The overlay page has loaded and can play.
    OverlayReady,
    /// An animation ended.
    OverlayIdle,
}

/// How long the overlay page stays loaded after it was last needed, so that
/// trying out animations from the tray doesn't load it again each time.
const LINGER: Duration = Duration::from_secs(5);
/// The page stays loaded if the next reminder is nearer than this: for so short
/// a time, the memory isn't worth the CPU time of loading it again.
const KEEP_IF_WITHIN: Duration = Duration::from_secs(15);
/// The same while the camera watches: the next reminder may come any second.
const LINGER_WATCHED: Duration = Duration::from_secs(30);
/// While blinks are counted, see this often whether a pause rule says not to...
const RULES_EVERY: Duration = Duration::from_secs(60);
/// ...and this often while one does.
const RULES_RETRY: Duration = Duration::from_secs(10);
/// After this many reminders in a row without a blink, the camera can't be
/// seeing your blinks: nobody goes without for so long.
const DOUBT_AFTER: u32 = 5;
/// Longest wait for the page to load.
const LOAD_TIMEOUT: Duration = Duration::from_secs(30);
/// A break that is due within this time replaces a reminder.
const BREAK_NEAR: Duration = Duration::from_secs(15);
/// When to try again if something else is on screen when a break is due.
const BREAK_BUSY_RETRY: Duration = Duration::from_secs(10);
/// Time from a break to the next reminder, unless the interval is shorter.
const AFTER_BREAK: Duration = Duration::from_secs(60);
/// Less than this between the two clocks isn't sleep: the wall clock gets corrected.
const SHORTEST_SLEEP: Duration = Duration::from_secs(2);
/// Longest time until a break is tried again that a pause rule held back.
const BREAK_BLOCKED_RETRY: Duration = Duration::from_secs(60);

/// A deadline on the monotonic clock plus the wall-clock time it was armed.
/// If far more wall time than expected has passed when it fires, the machine
/// was asleep: re-arm instead of firing, so waking up never causes a burst.
struct Deadline {
    at: Instant,
    armed_wall: SystemTime,
    expected: Duration,
}

impl Deadline {
    fn after(d: Duration) -> Self {
        Self { at: Instant::now() + d, armed_wall: SystemTime::now(), expected: d }
    }

    fn looks_like_resume(&self) -> bool {
        let wall = self.armed_wall.elapsed().unwrap_or_default();
        wall > self.expected * 2 + Duration::from_secs(5)
    }
}

/// The delay to a reminder that comes after `delay`, but not before `earliest`.
fn delay_until(now: Instant, delay: Duration, earliest: Option<Instant>) -> Duration {
    earliest.map_or(delay, |at| delay.max(at.saturating_duration_since(now)))
}

/// Sleeps until `at`, or forever without one.
async fn sleep_until_some(at: Option<Instant>) {
    match at {
        Some(at) => sleep_until(at).await,
        None => std::future::pending().await,
    }
}

/// Something to show that waits for the overlay page to load.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Waiting {
    what: Pick,
    /// The schedule brought it; false if someone asked for it.
    scheduled: bool,
    /// When to give up.
    until: Instant,
}

impl Waiting {
    /// Adds a request to one that may be waiting already. That one keeps its
    /// time limit, so that short intervals don't keep pushing it back. An
    /// animation someone asked for and a break win over the next one in the rotation.
    fn add(waiting: Option<Self>, what: Pick, scheduled: bool, now: Instant) -> Self {
        match waiting {
            // Asked for now, so a blink doesn't cancel it any more.
            Some(w) if what == Pick::Next => Self { scheduled: w.scheduled && (scheduled || w.what == Pick::Break), ..w },
            Some(w) => Self { what, scheduled, ..w },
            None => Self { what, scheduled, until: now + LOAD_TIMEOUT },
        }
    }
}

/// What the schedule can bring.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Due {
    Reminder,
    Break,
}

/// Something due that waits for a pause in typing and mouse movement.
struct Pending {
    what: Due,
    since: Instant,
    /// When it plays even without a pause.
    until: Instant,
    pause: Pin<Box<dyn Future<Output = ()> + Send>>,
}

/// Waits for the pause, or forever if nothing is pending. Returns false if the
/// time was up first. It can be dropped and called again without losing the pause.
async fn wait_for_pause(pending: &mut Option<Pending>) -> bool {
    match pending {
        Some(p) => timeout_at(p.until, &mut p.pause).await.is_ok(),
        None => std::future::pending().await,
    }
}

/// Why the scheduler woke up.
enum Wake {
    /// Time to see whether a pause rule says not to use the camera.
    Rules,
    /// You haven't blinked for too long.
    NoBlink,
    /// Your face may have been gone for long enough to mean that you left.
    FaceGone,
    UnloadCheck,
    LoadTimeout,
    Reminder,
    Break,
    /// For the pending item: whether there was a pause.
    Pause(bool),
    Command(Command),
}

pub fn spawn(app: AppHandle, rx: UnboundedReceiver<Command>) {
    tauri::async_runtime::spawn(Scheduler::new(app).run(rx));
}

struct Scheduler {
    app: AppHandle,
    paused: bool,
    skip_next: bool,
    /// End of a "Pause for 30 minutes", while it is still ahead.
    snoozed_until: Option<Instant>,
    /// The next reminder.
    deadline: Deadline,
    session: Session,
    /// The last input, while there has been none for "Away after".
    no_input_since: Option<Instant>,
    /// There was no input for `SESSION_END`, but the camera saw your face, so
    /// the session goes on until that is as long ago.
    session_by_face: bool,
    pending: Option<Pending>,
    /// A rule such as a locked screen says not to remind you, so the camera is
    /// off. Also at first, until that was looked at.
    blocked: bool,
    /// When to look at the rules again, while blinks are counted.
    rules_check: Instant,
    /// A missing blink counts from here at the earliest: the end of the last
    /// animation, or whatever else gave you time to blink.
    reminded: Option<Instant>,
    /// No reminder before this: there was a break.
    clear_until: Option<Instant>,
    /// The break on screen came from the schedule; only means something while there is one.
    break_scheduled: bool,
    /// Reminders for a missing blink since the last blink.
    unanswered: u32,
    waiting: Option<Waiting>,
    /// When to see whether the page can be unloaded.
    unload_check: Option<Instant>,
}

impl Scheduler {
    fn new(app: AppHandle) -> Self {
        let interval = Duration::from_secs(app.state::<AppState>().settings.lock().unwrap().interval_secs);
        Self {
            app,
            paused: false,
            skip_next: false,
            snoozed_until: None,
            deadline: Deadline::after(interval),
            session: Session::new(Instant::now(), SystemTime::now()),
            no_input_since: None,
            session_by_face: false,
            pending: None,
            blocked: true,
            rules_check: Instant::now(),
            reminded: None,
            clear_until: None,
            break_scheduled: false,
            unanswered: 0,
            waiting: None,
            unload_check: None,
        }
    }

    async fn run(mut self, mut rx: UnboundedReceiver<Command>) {
        loop {
            let break_at = self.break_at();
            let rules_at = self.count_blinks();
            let no_blink_at = self.no_blink_at();
            let face_gone_at = self.face_gone_at();
            let wake = tokio::select! {
                _ = sleep_until_some(self.unload_check) => Wake::UnloadCheck,
                _ = sleep_until_some(self.waiting.map(|w| w.until)) => Wake::LoadTimeout,
                _ = sleep_until(self.deadline.at), if !self.paused => Wake::Reminder,
                _ = sleep_until_some(break_at) => Wake::Break,
                _ = sleep_until_some(rules_at) => Wake::Rules,
                _ = sleep_until_some(no_blink_at) => Wake::NoBlink,
                _ = sleep_until_some(face_gone_at) => Wake::FaceGone,
                paused = wait_for_pause(&mut self.pending) => Wake::Pause(paused),
                cmd = rx.recv() => match cmd {
                    Some(cmd) => Wake::Command(cmd),
                    None => break,
                },
            };
            // First: whatever is due may be from before the computer slept.
            let slept = self.session.slept(Instant::now(), SystemTime::now());
            if slept >= SHORTEST_SLEEP {
                self.reminded = Some(Instant::now());
            }
            if slept >= smart::SESSION_END {
                log::debug!("the computer slept; breaks count from now");
                self.pending = None;
                // Being away is timed by a clock that stands still during sleep.
                if self.smart().fresh_start && !self.paused {
                    self.reschedule();
                }
            }
            match wake {
                Wake::UnloadCheck => {
                    self.unload_check = None;
                    self.unload_if_unused();
                    continue;
                }
                Wake::Rules => {
                    self.may_remind().await;
                    continue;
                }
                // Decided anew: there may have been a blink, or the computer slept.
                Wake::NoBlink => {
                    if self.no_blink_at().is_none_or(|at| at > Instant::now()) {
                        continue;
                    }
                    self.no_blink().await;
                }
                // Whether you're away is decided anew before each wait.
                Wake::FaceGone => {
                    if self.session_by_face && !face_within(&self.app, smart::SESSION_END) {
                        self.end_session();
                    }
                    continue;
                }
                Wake::LoadTimeout => {
                    log::warn!("the overlay page didn't load in time; no reminder");
                    if self.break_waiting() {
                        self.retry_break(BREAK_BLOCKED_RETRY);
                    }
                    self.waiting = None;
                    overlay::unload(&self.app); // the next reminder tries again
                }
                // Not if it slept: then these may have moved.
                Wake::Reminder => {
                    if self.deadline.at <= Instant::now() {
                        self.reminder_due().await;
                    }
                }
                Wake::Break => {
                    if self.break_within(Duration::ZERO) {
                        self.due(Due::Break).await;
                    }
                }
                Wake::Pause(paused) => self.pause_over(paused).await,
                Wake::Command(cmd) => {
                    if !self.command(cmd) {
                        continue;
                    }
                }
            }
            // Whatever happened may mean the page isn't needed any more.
            let linger = if self.watched_since().is_some() { LINGER_WATCHED } else { LINGER };
            self.unload_check = Some(Instant::now() + linger);
        }
    }

    /// Returns whether it may concern the overlay page.
    fn command(&mut self, cmd: Command) -> bool {
        let now = Instant::now();
        log::debug!("scheduler command: {cmd:?}");
        match cmd {
            // Decided anew before each wait.
            Command::FaceAppeared => return false,
            Command::SettingsChanged => {
                let wait = self.smart().wait_for_pause;
                if let Some(pending) = self.pending.as_mut().filter(|_| !wait) {
                    pending.until = now;
                }
                return false;
            }
            Command::Blinked => return self.blinked(),
            Command::Input(event) => return self.input(event),
            Command::BlinkNow(what) => {
                self.drop_pending(Due::Reminder);
                self.show(what, false);
            }
            Command::SkipNext => self.skip(),
            Command::SetPaused(paused) => {
                self.paused = paused;
                self.pending = None;
                if paused {
                    self.waiting = None;
                    self.end_break();
                }
                self.session.resume_breaks(now);
                self.snoozed_until = None; // an explicit pause or resume ends a snooze
                self.deadline = Deadline::after(self.interval());
            }
            Command::Snooze(d) => {
                self.paused = false;
                self.waiting = None;
                self.pending = None;
                self.end_break();
                self.session.retry_break(now + d);
                self.snoozed_until = Some(now + d);
                self.deadline = Deadline::after(d);
            }
            Command::Reschedule => self.reschedule(),
            Command::RestartBreaks => {
                self.drop_pending(Due::Break);
                self.waiting.take_if(|w| w.scheduled && w.what == Pick::Break);
                self.session.break_done(now);
            }
            Command::OverlayReady => {
                if let Some(w) = self.waiting.take() {
                    self.show(w.what, w.scheduled);
                }
            }
            Command::OverlayIdle => self.reminded = Some(now),
        }
        true
    }

    /// Returns whether a reminder that waited isn't needed any more.
    fn blinked(&mut self) -> bool {
        self.unanswered = 0;
        // The camera view counts blinks too, whatever the settings say.
        if !self.smart().count_blinks || self.paused || self.snoozed() {
            return false;
        }
        // The interval takes over when the camera loses you: it counts from here.
        self.arm(self.interval());
        let loading = self.waiting.take_if(|w| w.scheduled && w.what == Pick::Next).is_some();
        let pending = self.drop_pending(Due::Reminder);
        if loading || pending {
            log::debug!("blinked while the reminder waited");
        }
        loading || pending
    }

    /// Returns whether it changed the schedule.
    fn input(&mut self, event: InputEvent) -> bool {
        match event {
            InputEvent::Away => self.no_input_since = Instant::now().checked_sub(away_after(&self.app)),
            InputEvent::Back => {
                self.rules_check = Instant::now();
                // The camera may have seen you since the last input.
                let here = self.no_input_since.take().max(self.app.state::<AppState>().camera.face_seen());
                let away = here.map_or(Duration::ZERO, |last| last.elapsed());
                if self.smart().fresh_start && !self.paused && smart::was_a_rest(away, self.interval()) {
                    log::debug!("back at the computer; fresh countdown");
                    self.reschedule();
                    return true;
                }
            }
            InputEvent::Rested => {
                if face_within(&self.app, smart::SESSION_END) {
                    self.session_by_face = true;
                } else {
                    self.end_session();
                }
            }
            InputEvent::Returned => {
                self.session_by_face = false;
                log::debug!("input again; a new session started");
                self.session.input_back(Instant::now());
            }
        }
        false
    }

    fn end_session(&mut self) {
        log::debug!("you were gone for {} s; the session ended", smart::SESSION_END.as_secs());
        self.session_by_face = false;
        self.session.input_gone();
    }

    /// Without input, your face alone says that you're there. Returns when that
    /// has to be looked at again.
    fn face_gone_at(&self) -> Option<Instant> {
        let state = self.app.state::<AppState>();
        let seen = state.camera.face_seen()?;
        let away = state.idle.load(Ordering::Relaxed).then(|| seen + away_after(&self.app));
        let session = self.session_by_face.then(|| seen + smart::SESSION_END);
        let now = Instant::now();
        // The session is looked at even if that's late; whether you're away has no such step.
        away.filter(|at| *at > now).into_iter().chain(session).min()
    }

    fn reschedule(&mut self) {
        self.drop_pending(Due::Reminder);
        self.arm(self.interval());
        self.reminded = Some(Instant::now());
    }

    /// The next reminder comes after `delay`, or later if there was a break or
    /// a snooze is on.
    fn arm(&mut self, delay: Duration) {
        let earliest = self.clear_until.max(self.snoozed_until);
        self.deadline = Deadline::after(delay_until(Instant::now(), delay, earliest));
    }

    fn skip(&mut self) {
        let loading = self.waiting.take_if(|w| w.scheduled).map(|w| if w.what == Pick::Break { Due::Break } else { Due::Reminder });
        if let Some(what) = self.pending.take().map(|p| p.what).or(loading) {
            log::debug!("skipped what was waiting: {what:?}");
            match what {
                Due::Break => self.skip_break(),
                Due::Reminder => self.reschedule(),
            }
        } else if !self.end_break() {
            self.skip_next = true;
        }
    }

    /// Returns whether there was a break on screen.
    fn end_break(&mut self) -> bool {
        let ended = overlay::end_break(&self.app);
        if ended && self.break_scheduled {
            self.skip_break();
            // It was set for after the whole break.
            if self.deadline.at > Instant::now() + self.interval() {
                self.arm(self.interval());
            }
        }
        ended
    }

    fn skip_break(&mut self) {
        self.session.break_done(Instant::now());
        self.keep_clear(Duration::ZERO);
    }

    /// No reminder right after a break that lasts `shown` from now. A later one
    /// keeps its time: with breaks more often than reminders, it would never come.
    fn keep_clear(&mut self, shown: Duration) {
        let clear = shown + self.interval().min(AFTER_BREAK);
        self.clear_until = Some(Instant::now() + clear);
        if self.deadline.at < Instant::now() + clear {
            self.deadline = Deadline::after(clear);
        }
    }

    /// Returns whether it was pending.
    fn drop_pending(&mut self, what: Due) -> bool {
        self.pending.take_if(|p| p.what == what).is_some()
    }

    /// Smart mode without what can't work here: without input events, a session
    /// would never end, and the camera would stay on when you're gone.
    fn smart(&self) -> Smart {
        let state = self.app.state::<AppState>();
        let mut smart = state.settings.lock().unwrap().smart;
        smart.count_blinks &= state.camera_supported();
        if !state.idle_supported {
            smart = Smart { wait_for_pause: false, fresh_start: false, long_sessions: false, break_reminder: false, ..smart };
        }
        smart
    }

    /// The time between reminders at this moment.
    fn interval(&self) -> Duration {
        let base = Duration::from_secs(self.app.state::<AppState>().settings.lock().unwrap().interval_secs);
        if !self.smart().long_sessions {
            return base;
        }
        let interval = smart::interval(base, self.session.length(Instant::now()));
        if interval < base {
            log::debug!("a long session; the interval is {:.1} s", interval.as_secs_f64());
        }
        interval
    }

    /// When the next break is due; None while none can come.
    fn break_at(&self) -> Option<Instant> {
        let smart = self.smart();
        let under_way = self.break_waiting() || self.pending.as_ref().is_some_and(|p| p.what == Due::Break);
        if !smart.break_reminder || self.paused || under_way {
            return None;
        }
        self.session.next_break(Duration::from_secs(smart.break_every_secs))
    }

    /// Whether a break from the schedule waits for the page to load.
    fn break_waiting(&self) -> bool {
        self.waiting.is_some_and(|w| w.scheduled && w.what == Pick::Break)
    }

    fn break_within(&self, time: Duration) -> bool {
        self.break_at().is_some_and(|at| at <= Instant::now() + time)
    }

    /// Has blinks counted while you're there and may be reminded. Returns when
    /// to look at the rules again.
    fn count_blinks(&self) -> Option<Instant> {
        let state = self.app.state::<AppState>();
        let possible = self.smart().count_blinks
            && !self.paused
            && !away(&self.app)
            // A video keeps you from counting as away, but not a session from ending.
            && self.session.started();
        let now = possible && !self.snoozed() && !self.blocked && !quiet_now(&self.app);
        state.camera.want(now);
        // Not before a snooze ends, but then at once.
        possible.then(|| self.snoozed_until.map_or(self.rules_check, |end| end.max(self.rules_check)))
    }

    /// Since when you haven't blinked, if the camera can tell. Then this
    /// decides when to remind you, and not the interval.
    fn watched_since(&self) -> Option<Instant> {
        let possible = self.smart().count_blinks && self.unanswered < DOUBT_AFTER;
        possible.then(|| self.app.state::<AppState>().camera.no_blink_since()).flatten()
    }

    /// The last blink that the camera saw, if blinks count.
    fn last_blink(&self) -> Option<Instant> {
        self.smart().count_blinks.then(|| self.app.state::<AppState>().camera.last_blink()).flatten()
    }

    /// When you'll have gone without a blink for too long.
    fn no_blink_at(&self) -> Option<Instant> {
        let busy = self.pending.is_some() || self.waiting.is_some() || self.app.state::<AppState>().overlay_busy.load(Ordering::Acquire);
        if busy || self.paused || self.blocked || self.snoozed() {
            return None;
        }
        // An animation gives you time to blink: count from its end.
        let since = self.watched_since()?;
        let at = self.reminded.map_or(since, |end| end.max(since)) + self.smart().longest_gap();
        Some(self.clear_until.map_or(at, |clear| clear.max(at)))
    }

    async fn no_blink(&mut self) {
        log::debug!("no blink for too long");
        // First, or a break that is held back would bring us here again at once.
        self.reminded = Some(Instant::now());
        if self.break_within(BREAK_NEAR) {
            self.due(Due::Break).await;
            return;
        }
        // The interval is for when the camera doesn't see you.
        self.arm(self.interval());
        self.unanswered += 1;
        if self.unanswered == DOUBT_AFTER {
            log::info!("no blink after {DOUBT_AFTER} reminders; the interval decides until there is one");
        }
        self.due(Due::Reminder).await;
    }

    fn snoozed(&self) -> bool {
        self.snoozed_until.is_some_and(|end| end > Instant::now())
    }

    /// Asks the pause rules, and keeps the answer for the camera.
    async fn may_remind(&mut self) -> bool {
        self.blocked = !may_remind(&self.app).await;
        self.rules_check = Instant::now() + if self.blocked { RULES_RETRY } else { RULES_EVERY };
        !self.blocked
    }

    /// Whether `what`, which is due since `due`, may be shown now. If not, it
    /// has been dealt with.
    async fn allowed(&mut self, what: Due, due: Instant) -> bool {
        if !self.may_remind().await {
            self.held_back(what);
            return false;
        }
        // The rules take a moment, and `Blinked` may not have been read yet.
        if what == Due::Reminder && self.last_blink().is_some_and(|at| at > due) {
            log::debug!("blinked just now; no reminder");
            return false;
        }
        true
    }

    async fn reminder_due(&mut self) {
        let slept = self.deadline.looks_like_resume();
        self.snoozed_until = None;
        self.arm(self.interval());
        // With a short interval, the camera may still have time to wait for. Not
        // from when the face appeared: one that keeps getting lost would hold
        // every reminder back.
        let enough = self.last_blink().max(self.reminded).is_some_and(|at| at.elapsed() < self.smart().longest_gap());
        if slept {
            log::info!("woke from sleep; restarting countdown");
        } else if self.break_within(BREAK_NEAR) {
            self.due(Due::Break).await;
        } else if self.smart().count_blinks && self.app.state::<AppState>().camera.shut() {
            log::debug!("your eyes are shut; no reminder");
        } else if enough && self.watched_since().is_some() {
            log::debug!("the camera decides; no reminder by the interval");
        } else {
            self.due(Due::Reminder).await;
        }
    }

    /// Shows what is due, unless a rule says not to or it must wait for a pause.
    async fn due(&mut self, what: Due) {
        if what == Due::Break {
            log::debug!("break due");
        } else if self.pending.is_some() {
            log::debug!("something is waiting for a pause already; no other reminder");
            return;
        }
        if !self.allowed(what, Instant::now()).await {
            return;
        }
        // Only here: a reminder that wasn't due to show can't use up the skip.
        if std::mem::take(&mut self.skip_next) {
            log::info!("skipped one reminder");
            if what == Due::Break {
                self.skip_break();
            }
            return;
        }
        // A break takes the place of a reminder that is pending.
        self.pending = self.pending(what);
        if self.pending.is_none() {
            self.play(what);
        } else if let Err(e) = overlay::load(&self.app) {
            // Now, so that it plays the moment you pause, not when you type again.
            log::error!("could not load the overlay: {e}");
        }
    }

    /// `what` as an item that waits for a pause; None if it shouldn't wait.
    fn pending(&self, what: Due) -> Option<Pending> {
        if !self.smart().wait_for_pause {
            return None;
        }
        let pause = platform::input_pause()?;
        log::debug!("waiting for a pause: {what:?}");
        let since = Instant::now();
        Some(Pending { what, since, until: since + smart::MAX_WAIT, pause: Box::pin(pause) })
    }

    /// The pending item has waited long enough.
    async fn pause_over(&mut self, paused: bool) {
        let Some(Pending { what, since, .. }) = self.pending.take() else { return };
        log::debug!("{}: {what:?}", if paused { "a pause" } else { "no pause in time" });
        if what == Due::Reminder {
            // It may have waited for longer than the interval.
            self.arm(self.interval());
        }
        // Asked again: locking the screen also looks like a pause.
        if self.allowed(what, since).await {
            self.play(what);
        }
    }

    /// A pause rule didn't allow it. A reminder is dropped, a break comes later.
    fn held_back(&mut self, what: Due) {
        if what == Due::Break {
            self.retry_break(self.interval().min(BREAK_BLOCKED_RETRY));
        }
    }

    fn retry_break(&mut self, delay: Duration) {
        log::debug!("the break is tried again in {:.1} s", delay.as_secs_f64());
        self.session.retry_break(Instant::now() + delay);
    }

    fn play(&mut self, what: Due) {
        match what {
            Due::Reminder => self.show(Pick::Next, true),
            // Doesn't push out something that was asked for and is about to play.
            Due::Break if self.waiting.is_some_and(|w| !w.scheduled) => self.retry_break(BREAK_BUSY_RETRY),
            Due::Break => self.show(Pick::Break, true),
        }
    }

    /// Plays now if the overlay page is loaded. Otherwise loads it, and it plays
    /// at `Command::OverlayReady`.
    fn show(&mut self, what: Pick, scheduled: bool) {
        let waiting = self.waiting.take();
        let played = overlay::play(&self.app, what);
        if played == Played::NotLoaded {
            match overlay::load(&self.app) {
                Ok(()) => {
                    self.waiting = Some(Waiting::add(waiting, what, scheduled, Instant::now()));
                    return;
                }
                Err(e) => log::error!("could not load the overlay: {e}"),
            }
        }
        // A break counts once it's on screen; a try-out never does.
        if what == Pick::Break && played == Played::Started {
            self.break_scheduled = scheduled;
        }
        if what == Pick::Break && scheduled {
            match played {
                Played::Started => {
                    let shown = self.smart().break_shown();
                    self.session.break_done(Instant::now() + shown);
                    self.keep_clear(shown);
                }
                Played::Busy => self.retry_break(BREAK_BUSY_RETRY),
                Played::NotLoaded | Played::Failed => self.retry_break(BREAK_BLOCKED_RETRY),
            }
        }
    }

    fn unload_if_unused(&self) {
        let soon = Instant::now() + KEEP_IF_WITHIN;
        let needed_soon = !self.paused
            && !quiet_now(&self.app)
            && (self.deadline.at < soon || self.break_at().is_some_and(|at| at < soon));
        // Before the first load is done there are no animations to choose from.
        let started = !self.app.state::<AppState>().animations.lock().unwrap().is_empty();
        if started && self.waiting.is_none() && self.pending.is_none() && !needed_soon {
            overlay::unload(&self.app);
        }
    }
}

fn quiet_now(app: &AppHandle) -> bool {
    app.state::<AppState>().settings.lock().unwrap().is_quiet(quiet::now())
}

fn away_after(app: &AppHandle) -> Duration {
    Duration::from_secs(app.state::<AppState>().settings.lock().unwrap().idle_after_secs.into())
}

/// Whether the camera saw your face in the last `time`.
fn face_within(app: &AppHandle, time: Duration) -> bool {
    app.state::<AppState>().camera.face_seen().is_some_and(|seen| seen.elapsed() < time)
}

/// Whether you're away: no input, and your face wasn't seen either.
fn away(app: &AppHandle) -> bool {
    app.state::<AppState>().idle.load(Ordering::Relaxed) && !face_within(app, away_after(app))
}

/// Whether a reminder that is due may be shown: no pause rule says not to.
async fn may_remind(app: &AppHandle) -> bool {
    if quiet_now(app) {
        log::debug!("quiet hours; no reminder");
        return false;
    }
    let state = app.state::<AppState>();
    let (pause_when_idle, quiet_in_calls) = {
        let s = state.settings.lock().unwrap();
        (s.pause_when_idle, s.smart.quiet_in_calls)
    };
    if pause_when_idle && away(app) {
        log::debug!("away from the computer; no reminder");
        return false;
    }
    // The platform limits the time of these checks: they run inside the
    // scheduler's only loop, so a wedged D-Bus service must not stall it.
    if platform::screen_locked().await {
        log::debug!("screen locked; no reminder");
        return false;
    }
    !(quiet_in_calls && in_call().await)
}

/// Whether a call or video is on, or Do Not Disturb.
async fn in_call() -> bool {
    let (kept_on, silenced) = tokio::join!(platform::screen_kept_on(), platform::do_not_disturb());
    if kept_on {
        log::debug!("a call or video; no reminder");
    } else if silenced {
        log::debug!("Do Not Disturb; no reminder");
    }
    kept_on || silenced
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_waiting_request_keeps_its_time_and_the_explicit_choice() {
        let now = Instant::now();
        let later = now + Duration::from_secs(5);
        let first = Waiting::add(None, Pick::Next, true, now);
        assert_eq!(first, Waiting { what: Pick::Next, scheduled: true, until: now + LOAD_TIMEOUT });
        let chosen = Waiting::add(Some(first), Pick::Chosen, false, later);
        assert_eq!(chosen, Waiting { what: Pick::Chosen, scheduled: false, until: first.until });
        assert_eq!(Waiting::add(Some(chosen), Pick::Next, true, later), chosen);
        assert_eq!(Waiting::add(Some(first), Pick::Next, false, later), Waiting { scheduled: false, ..first });
        let pause = Waiting::add(Some(first), Pick::Break, true, later);
        assert_eq!(Waiting::add(Some(pause), Pick::Next, false, later), pause);
    }

    #[test]
    fn the_wait_for_a_pause_goes_on_after_an_interruption() {
        tauri::async_runtime::block_on(async {
            let ms = Duration::from_millis;
            let pending = |pause: Duration, limit: Duration| {
                let pause = Box::pin(tokio::time::sleep(pause));
                Some(Pending { what: Due::Reminder, since: Instant::now(), until: Instant::now() + limit, pause })
            };
            let start = Instant::now();
            let mut p = pending(ms(60), ms(5000));
            // Something else wakes the scheduler first.
            assert!(tokio::time::timeout(ms(20), wait_for_pause(&mut p)).await.is_err());
            assert!(wait_for_pause(&mut p).await);
            assert!(start.elapsed() < ms(2000));
            assert!(!wait_for_pause(&mut pending(ms(5000), ms(20))).await);
            assert!(tokio::time::timeout(ms(20), wait_for_pause(&mut None)).await.is_err());
        });
    }

    #[test]
    fn a_snooze_or_a_break_holds_the_next_reminder_back() {
        let now = Instant::now();
        let secs = Duration::from_secs;
        assert_eq!(delay_until(now, secs(20), None), secs(20));
        assert_eq!(delay_until(now, secs(20), Some(now + secs(1500))), secs(1500));
        // One that ends sooner, or that is over.
        assert_eq!(delay_until(now, secs(20), Some(now + secs(10))), secs(20));
        assert_eq!(delay_until(now + secs(60), secs(20), Some(now + secs(10))), secs(20));
    }
}
