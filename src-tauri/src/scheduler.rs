//! Decides when to remind, and when the overlay page is worth its memory. One
//! async task sleeps until the next deadline (no polling) and wakes early only
//! for commands from the tray, the settings window and the overlay.

use crate::{AppState, overlay, platform};
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Manager};
use tokio::{
    sync::mpsc::UnboundedReceiver,
    time::{Instant, sleep_until},
};

#[derive(Debug)]
pub enum Command {
    /// Show a reminder right away (does not change the schedule).
    BlinkNow,
    /// Don't show the next reminder.
    SkipNext,
    SetPaused(bool),
    Snooze(Duration),
    /// Interval or other settings changed: start a fresh countdown (but never
    /// end an active snooze early).
    Reschedule,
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
/// Longest wait for the page to load.
const LOAD_TIMEOUT: Duration = Duration::from_secs(30);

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

/// Delay for a fresh countdown: the normal interval, or the rest of an
/// active snooze if that ends later. Also returns the snooze end to keep
/// (None once the interval deadline covers it or it has passed).
fn reschedule_delay(now: Instant, interval: Duration, snoozed_until: Option<Instant>) -> (Duration, Option<Instant>) {
    match snoozed_until {
        Some(end) if end > now + interval => (end - now, Some(end)),
        _ => (interval, None),
    }
}

/// Sleeps until `at`, or forever without one.
async fn sleep_until_some(at: Option<Instant>) {
    match at {
        Some(at) => sleep_until(at).await,
        None => std::future::pending().await,
    }
}

/// Plays now if the overlay page is loaded. Otherwise loads it and returns when
/// to give up waiting for `Command::OverlayReady`: `waiting`, if a reminder
/// waits already, so that short intervals don't keep pushing that back.
fn play_or_load(app: &AppHandle, waiting: Option<Instant>) -> Option<Instant> {
    if overlay::play(app) {
        return None;
    }
    if let Err(e) = overlay::load(app) {
        log::error!("could not load the overlay: {e}");
        return None;
    }
    waiting.or_else(|| Some(Instant::now() + LOAD_TIMEOUT))
}

pub fn spawn(app: AppHandle, mut rx: UnboundedReceiver<Command>) {
    tauri::async_runtime::spawn(async move {
        let interval = |app: &AppHandle| {
            Duration::from_secs(app.state::<AppState>().settings.lock().unwrap().interval_secs)
        };
        let mut paused = false;
        let mut skip_next = false;
        // End of a "Pause for 30 minutes", while it is still ahead.
        let mut snoozed_until: Option<Instant> = None;
        let mut deadline = Deadline::after(interval(&app));
        // Set while a reminder waits for the page to load: when to give up.
        let mut waiting: Option<Instant> = None;
        // When to see whether the page can be unloaded.
        let mut unload_check: Option<Instant> = None;

        loop {
            tokio::select! {
                _ = sleep_until_some(unload_check) => {
                    unload_check = None;
                    let needed_soon = !paused && deadline.at < Instant::now() + KEEP_IF_WITHIN;
                    // Before the first load is done there are no animations to choose from.
                    let started = !app.state::<AppState>().animations.lock().unwrap().is_empty();
                    if started && waiting.is_none() && !needed_soon {
                        overlay::unload(&app);
                    }
                    continue;
                }
                _ = sleep_until_some(waiting) => {
                    log::warn!("the overlay page didn't load in time; no reminder");
                    waiting = None;
                    overlay::unload(&app); // the next reminder tries again
                }
                _ = sleep_until(deadline.at), if !paused => {
                    if deadline.looks_like_resume() {
                        log::info!("woke from sleep; restarting countdown");
                    } else if std::mem::take(&mut skip_next) {
                        log::info!("skipped one reminder");
                    } else if may_remind(&app).await {
                        waiting = play_or_load(&app, waiting);
                    }
                    snoozed_until = None;
                    deadline = Deadline::after(interval(&app));
                }
                cmd = rx.recv() => {
                    let Some(cmd) = cmd else { break };
                    log::debug!("scheduler command: {cmd:?}");
                    match cmd {
                        Command::BlinkNow => waiting = play_or_load(&app, waiting),
                        Command::SkipNext => skip_next = true,
                        Command::SetPaused(p) => {
                            paused = p;
                            if paused {
                                waiting = None;
                            }
                            snoozed_until = None; // an explicit pause or resume ends a snooze
                            deadline = Deadline::after(interval(&app));
                        }
                        Command::Snooze(d) => {
                            paused = false;
                            waiting = None;
                            snoozed_until = Some(Instant::now() + d);
                            deadline = Deadline::after(d);
                        }
                        Command::Reschedule => {
                            let delay;
                            (delay, snoozed_until) = reschedule_delay(Instant::now(), interval(&app), snoozed_until);
                            deadline = Deadline::after(delay);
                        }
                        Command::OverlayReady => {
                            if waiting.take().is_some() {
                                overlay::play(&app);
                            }
                        }
                        Command::OverlayIdle => {} // only for the check below
                    }
                }
            }
            // Whatever happened may mean the page isn't needed any more.
            unload_check = Some(Instant::now() + LINGER);
        }
    });
}

/// Longest wait for the screen-lock check before reminding anyway.
const SCREEN_LOCK_TIMEOUT: Duration = Duration::from_secs(2);

/// Whether a reminder that is due may be shown: no pause rule says not to.
async fn may_remind(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    let pause_when_idle = state.settings.lock().unwrap().pause_when_idle;
    if pause_when_idle && state.idle.load(std::sync::atomic::Ordering::Relaxed) {
        log::debug!("away from the computer; no reminder");
        return false;
    }
    // Bounded: this runs inside the scheduler's only loop, so a wedged
    // D-Bus service must not stall reminders and tray commands.
    match tokio::time::timeout(SCREEN_LOCK_TIMEOUT, platform::screen_locked()).await {
        Ok(true) => {
            log::debug!("screen locked; no reminder");
            false
        }
        Ok(false) => true,
        Err(_) => {
            log::warn!("screen lock check timed out; assuming unlocked");
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reschedule_keeps_a_longer_snooze_and_drops_a_shorter_one() {
        let now = Instant::now();
        let interval = Duration::from_secs(20);
        assert_eq!(reschedule_delay(now, interval, None), (interval, None));

        let end = now + Duration::from_secs(25 * 60);
        assert_eq!(reschedule_delay(now, interval, Some(end)), (Duration::from_secs(25 * 60), Some(end)));

        // Snooze ending before the new interval deadline (or already over).
        let soon = now + Duration::from_secs(10);
        assert_eq!(reschedule_delay(now, interval, Some(soon)), (interval, None));
        assert_eq!(reschedule_delay(now + Duration::from_secs(60), interval, Some(soon)), (interval, None));
    }
}
