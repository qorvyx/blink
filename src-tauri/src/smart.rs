//! Smart mode's decisions, without any I/O: how long you have been at the
//! computer, how often to remind you, and when a break is due. The time is
//! always passed in.

use crate::settings;
use std::time::{Duration, SystemTime};
use tokio::time::Instant;

// The settings page (src/settings/main.ts) describes these times in words.

/// This long without input ends a session at the computer.
pub const SESSION_END: Duration = Duration::from_secs(5 * 60);
/// A pause in typing and mouse movement that is long enough for a reminder.
pub const PAUSE: Duration = Duration::from_secs(3);
/// Longest wait for such a pause. Nearly everybody pauses sooner, so what
/// waits practically never comes while you type.
pub const MAX_WAIT: Duration = Duration::from_secs(5 * 60);

/// Up to this length of a session, reminders keep their normal interval.
const NORMAL_UNTIL: Duration = Duration::from_secs(30 * 60);
/// From this length on, the interval is two thirds of the normal one.
const SHORTEST_FROM: Duration = Duration::from_secs(2 * 60 * 60);

/// The interval between reminders after `session` at the computer.
pub fn interval(base: Duration, session: Duration) -> Duration {
    let span = SHORTEST_FROM - NORMAL_UNTIL;
    let over = session.saturating_sub(NORMAL_UNTIL).min(span);
    let shorter = base - base.mul_f64(over.as_secs_f64() / span.as_secs_f64() / 3.0);
    let shortest = Duration::from_secs(*settings::INTERVAL_SECS.start());
    shorter.max(shortest).min(base)
}

/// Whether being away for `away` was long enough for a fresh countdown. Reading
/// a page without touching the mouse is not: with a long interval, that would
/// keep pushing the next reminder back.
pub fn was_a_rest(away: Duration, interval: Duration) -> bool {
    away >= interval.min(SESSION_END)
}

/// The time at the computer without a long absence.
pub struct Session {
    /// None after `SESSION_END` without input.
    start: Option<Instant>,
    /// The time to the next break counts from here.
    breaks_from: Instant,
    /// No break before this: one that couldn't be shown is tried again then.
    not_before: Instant,
    /// Both clocks at the last `slept`.
    seen: (Instant, SystemTime),
}

impl Session {
    pub fn new(now: Instant, wall: SystemTime) -> Self {
        Self { start: Some(now), breaks_from: now, not_before: now, seen: (now, wall) }
    }

    fn begin(&mut self, now: Instant) {
        self.start = Some(now);
        self.break_done(now);
    }

    /// There was no input for `SESSION_END`.
    pub fn input_gone(&mut self) {
        self.start = None;
    }

    /// Input after `input_gone`: a new session.
    pub fn input_back(&mut self, now: Instant) {
        if self.start.is_none() {
            self.begin(now);
        }
    }

    /// For how long the computer slept since the last call. After `SESSION_END`
    /// or more, a new session starts. The monotonic clock stands still during
    /// sleep on Linux, the wall clock doesn't.
    pub fn slept(&mut self, now: Instant, wall: SystemTime) -> Duration {
        let (last, last_wall) = std::mem::replace(&mut self.seen, (now, wall));
        // A wall clock that was set back counts as no time.
        let passed = wall.duration_since(last_wall).unwrap_or_default();
        let slept = passed.saturating_sub(now - last);
        // Without a session, wait for input: the computer may have woken by itself.
        if slept >= SESSION_END && self.start.is_some() {
            self.begin(now);
        }
        slept
    }

    pub fn started(&self) -> bool {
        self.start.is_some()
    }

    /// Zero without a session.
    pub fn length(&self, now: Instant) -> Duration {
        self.start.map_or(Duration::ZERO, |start| now.saturating_duration_since(start))
    }

    /// When the next break is due, with one after every `every`.
    pub fn next_break(&self, every: Duration) -> Option<Instant> {
        self.start?;
        Some((self.breaks_from + every).max(self.not_before))
    }

    /// Restarts the count to the next break at `from`.
    pub fn break_done(&mut self, from: Instant) {
        self.breaks_from = from;
    }

    /// No break before `at`.
    pub fn retry_break(&mut self, at: Instant) {
        self.not_before = at;
    }

    /// "Pause reminders" ended (or with it, a snooze).
    pub fn resume_breaks(&mut self, now: Instant) {
        self.break_done(now);
        self.not_before = now;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn mins(n: u64) -> Duration {
        Duration::from_secs(n * 60)
    }
    const EVERY: Duration = mins(20);

    fn session() -> (Session, Instant, SystemTime) {
        let (now, wall) = (Instant::now(), SystemTime::now());
        (Session::new(now, wall), now, wall)
    }

    #[test]
    fn long_sessions_shorten_the_interval_to_two_thirds() {
        let secs = |base, session| interval(Duration::from_secs(base), mins(session)).as_secs_f64();
        assert_eq!([0, 30, 75, 120, 600].map(|m| secs(60, m).round()), [60.0, 60.0, 50.0, 40.0, 40.0]);
        assert_eq!(secs(60, 120), 40.0);
        assert!(secs(60, 31) < 60.0);
        // Never below the shortest interval, nor above the normal one.
        assert_eq!((secs(6, 120), secs(5, 120)), (5.0, 5.0));
        assert_eq!(secs(3600, 120), 2400.0);
    }

    #[test]
    fn a_session_ends_without_input_and_starts_again_with_it() {
        let (mut s, t, _) = session();
        assert_eq!((s.length(t + mins(10)), s.next_break(EVERY)), (mins(10), Some(t + EVERY)));
        // Input during a session changes nothing.
        s.input_back(t + mins(1));
        assert_eq!(s.length(t + mins(10)), mins(10));

        s.input_gone();
        assert_eq!((s.length(t + mins(16)), s.next_break(EVERY)), (Duration::ZERO, None));
        s.input_back(t + mins(17));
        assert_eq!((s.length(t + mins(18)), s.next_break(EVERY)), (mins(1), Some(t + mins(17) + EVERY)));
    }

    #[test]
    fn a_break_is_retried_and_then_counted_from_its_end() {
        let (mut s, t, _) = session();
        s.retry_break(t + mins(21));
        assert_eq!(s.next_break(EVERY), Some(t + mins(21)));
        s.break_done(t + mins(22));
        assert_eq!(s.next_break(EVERY), Some(t + mins(42)));

        // A snooze holds breaks back, also after a new session; resuming ends that.
        s.retry_break(t + mins(90));
        s.input_gone();
        s.input_back(t + mins(50));
        assert_eq!(s.next_break(EVERY), Some(t + mins(90)));
        s.resume_breaks(t + mins(60));
        assert_eq!(s.next_break(EVERY), Some(t + mins(80)));
    }

    #[test]
    fn short_absences_are_no_rest_with_a_long_interval() {
        let rest = |away, interval| was_a_rest(Duration::from_secs(away), Duration::from_secs(interval));
        assert!(rest(60, 60) && rest(300, 1200) && rest(10, 5));
        assert!(!rest(60, 1200) && !rest(59, 60));
    }

    #[test]
    fn sleeping_starts_a_new_session() {
        let (mut s, t, wall) = session();
        // An hour awake, then four minutes asleep: too short.
        assert_eq!(s.slept(t + mins(60), wall + mins(60)), mins(0));
        assert_eq!(s.slept(t + mins(61), wall + mins(65)), mins(4));
        assert_eq!(s.length(t + mins(61)), mins(61));
        // Five minutes asleep.
        assert_eq!(s.slept(t + mins(62), wall + mins(71)), mins(5));
        assert_eq!((s.length(t + mins(62)), s.next_break(EVERY)), (Duration::ZERO, Some(t + mins(62) + EVERY)));
        // Only reported once; a clock that was set back is harmless.
        assert_eq!(s.slept(t + mins(63), wall + mins(72)), mins(0));
        assert_eq!(s.slept(t + mins(64), wall), mins(0));
        assert_eq!(s.slept(t + mins(65), wall + mins(1)), mins(0));
        assert_eq!(s.length(t + mins(65)), mins(3));

        // Nobody was there before it slept, so nobody is until there is input.
        s.input_gone();
        assert!(s.slept(t + mins(66), wall + mins(30)) > SESSION_END);
        assert_eq!(s.next_break(EVERY), None);
    }
}
