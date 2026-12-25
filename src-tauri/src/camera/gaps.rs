//! Knows from the helper's lines since when you haven't blinked. The time is
//! always passed in.

use std::time::Duration;
use tokio::time::Instant;

/// With more time between two lines a second than this, some of it wasn't watched.
const LONGEST_SILENCE: Duration = Duration::from_secs(3);
/// Blinks aren't found right after a face appears.
const SETTLE: Duration = Duration::from_secs(1);

#[derive(Default)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct Gaps {
    /// Since when the face has been seen without a gap.
    face_since: Option<Instant>,
    last_line: Option<Instant>,
    pub last_blink: Option<Instant>,
    shut: bool,
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl Gaps {
    /// The line for a second, with or without a face whose blinks can be counted.
    /// `shut`: the eyes are kept shut. Returns whether such a face appeared.
    pub fn second(&mut self, at: Instant, face: bool, shut: bool) -> bool {
        self.shut = shut;
        if shut {
            self.last_blink = Some(at); // shut eyes don't dry: count from when they open
        }
        let watched = self.last_line.replace(at).is_some_and(|last| at - last <= LONGEST_SILENCE);
        let before = self.face_since.filter(|_| watched);
        self.face_since = if face { before.or(Some(at)) } else { None };
        face && before.is_none()
    }

    pub fn blink(&mut self, at: Instant) {
        self.last_blink = Some(at);
    }

    fn fresh(&self, now: Instant) -> bool {
        self.last_line.is_some_and(|last| now - last <= LONGEST_SILENCE)
    }

    /// Whether the eyes are kept shut, also if the face got lost meanwhile.
    pub fn shut(&self, now: Instant) -> bool {
        self.shut && self.fresh(now)
    }

    /// Since when you haven't blinked for sure; None if the camera doesn't see you.
    pub fn since(&self, now: Instant) -> Option<Instant> {
        let face = self.face_since.filter(|_| self.fresh(now))? + SETTLE;
        Some(self.last_blink.map_or(face, |blink| blink.max(face)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn secs(n: u64) -> Duration {
        Duration::from_secs(n)
    }

    #[test]
    fn counts_from_the_last_blink_or_the_face() {
        let t = Instant::now();
        let mut gaps = Gaps::default();
        assert_eq!(gaps.since(t), None);
        assert!(gaps.second(t, true, false));
        assert!(!gaps.second(t + secs(1), true, false));
        assert_eq!(gaps.since(t + secs(2)), Some(t + SETTLE));
        gaps.blink(t + secs(2));
        assert_eq!(gaps.since(t + secs(3)), Some(t + secs(2)));
        // Without lines, nobody knows.
        assert_eq!(gaps.since(t + secs(5)), None);
    }

    #[test]
    fn a_lost_face_starts_over() {
        let t = Instant::now();
        let mut gaps = Gaps::default();
        gaps.second(t, true, false);
        gaps.blink(t + secs(1));
        gaps.second(t + secs(1), false, false);
        assert_eq!(gaps.since(t + secs(1)), None);
        assert!(gaps.second(t + secs(2), true, false));
        assert_eq!(gaps.since(t + secs(2)), Some(t + secs(2) + SETTLE));
        // Nor was a longer silence watched.
        assert!(gaps.second(t + secs(6), true, false));
        assert_eq!(gaps.since(t + secs(6)), Some(t + secs(6) + SETTLE));
    }

    #[test]
    fn shut_eyes_count_from_when_they_open() {
        let t = Instant::now();
        let mut gaps = Gaps::default();
        gaps.second(t, true, false);
        gaps.second(t + secs(1), true, true);
        gaps.second(t + secs(2), false, true);
        assert!(gaps.shut(t + secs(3)) && !gaps.shut(t + secs(6)));
        gaps.second(t + secs(3), true, true);
        gaps.second(t + secs(4), true, true);
        gaps.second(t + secs(5), true, false);
        assert_eq!((gaps.shut(t + secs(5)), gaps.since(t + secs(5))), (false, Some(t + secs(4))));
    }
}
