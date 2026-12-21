//! Decides when to remind. One async task sleeps until the next deadline
//! (no polling) and wakes early only for commands from the tray.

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
}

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

        loop {
            tokio::select! {
                _ = sleep_until(deadline.at), if !paused => {
                    if deadline.looks_like_resume() {
                        log::info!("woke from sleep; restarting countdown");
                    } else if std::mem::take(&mut skip_next) {
                        log::info!("skipped one reminder");
                    } else {
                        remind(&app).await;
                    }
                    snoozed_until = None;
                    deadline = Deadline::after(interval(&app));
                }
                cmd = rx.recv() => {
                    let Some(cmd) = cmd else { break };
                    log::debug!("scheduler command: {cmd:?}");
                    match cmd {
                        Command::BlinkNow => overlay::play(&app),
                        Command::SkipNext => skip_next = true,
                        Command::SetPaused(p) => {
                            paused = p;
                            snoozed_until = None; // an explicit pause or resume ends a snooze
                            deadline = Deadline::after(interval(&app));
                        }
                        Command::Snooze(d) => {
                            paused = false;
                            snoozed_until = Some(Instant::now() + d);
                            deadline = Deadline::after(d);
                        }
                        Command::Reschedule => {
                            let delay;
                            (delay, snoozed_until) = reschedule_delay(Instant::now(), interval(&app), snoozed_until);
                            deadline = Deadline::after(delay);
                        }
                    }
                }
            }
        }
    });
}

/// Longest wait for the screen-lock check before reminding anyway.
const SCREEN_LOCK_TIMEOUT: Duration = Duration::from_secs(2);

/// Shows a reminder unless a pause rule says not to.
async fn remind(app: &AppHandle) {
    let state = app.state::<AppState>();
    let pause_when_idle = state.settings.lock().unwrap().pause_when_idle;
    if pause_when_idle && state.idle.load(std::sync::atomic::Ordering::Relaxed) {
        log::debug!("away from the computer; no reminder");
        return;
    }
    // Bounded: this runs inside the scheduler's only loop, so a wedged
    // D-Bus service must not stall reminders and tray commands.
    match tokio::time::timeout(SCREEN_LOCK_TIMEOUT, platform::screen_locked()).await {
        Ok(true) => {
            log::debug!("screen locked; no reminder");
            return;
        }
        Ok(false) => {}
        Err(_) => log::warn!("screen lock check timed out; assuming unlocked"),
    }
    overlay::play(app);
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
