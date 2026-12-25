//! Tells blinks from how far the eyes are open, without any I/O. The time is
//! always passed in, in seconds.

use std::collections::VecDeque;

/// The eyes close when they are open less than this part of their level...
const CLOSED: f32 = 0.7;
/// ...or less than this part, if the head is turned: from the side, a blink
/// looks smaller. Then it only counts if it is quick.
const CLOSED_TURNED: f32 = 0.83;
const QUICK: f64 = 0.45;
/// ...and are open again once they came back this part of the way.
const BACK: f32 = 0.5;
/// The level is the middle one of the values from this long. A longer memory
/// would miss blinks after every change of posture or gaze.
const LEVEL_SECS: f64 = 1.5;
const FEWEST_VALUES: usize = 3;
/// Eyes that aren't open again after this long are no blink but how they look
/// now, as when you look down...
const LONGEST: f64 = 1.0;
/// ...unless they are shut: open less than this part of their level for
/// `SHUT_AFTER`. That counts as a blink at once, and they stay shut until they
/// open again. Not forever, in case you only look far down.
const SHUT: f32 = 0.45;
const SHUT_AFTER: f64 = 0.5;
const LONGEST_SHUT: f64 = 30.0;
/// Shut eyes that rose by this part of their level for `LONGEST` are open, if
/// only a little: say you blinked and then looked down.
const RAISED: f32 = 0.2;
/// The least a blink closes the eyes. Less is noise around eyes that are shut.
const LEAST: f32 = 0.04;

/// No blinks are counted for this long after a face appears.
const WARM_UP: f64 = 1.0;
/// A face that comes back after this long is a new one.
const GONE: f64 = 2.0;

/// What a picture says about the eyes.
#[derive(Clone, Copy)]
pub struct Look {
    pub openness: f32,
    /// The head is turned to a side.
    pub turned: bool,
}

struct Closing {
    /// The last time the eyes were open.
    since: f64,
    level: f32,
    lowest: f32,
    /// They stay closed, and were counted already.
    shut: bool,
    /// Since when they have been open a little.
    raised: Option<f64>,
}

impl Closing {
    /// Above this, the eyes are open again.
    fn reopened(&self) -> f32 {
        self.lowest + BACK * (self.level - self.lowest)
    }
}

#[derive(Default)]
pub struct Detector {
    /// Time and openness of open eyes in the last `LEVEL_SECS`.
    open: VecDeque<(f64, f32)>,
    /// When the face appeared, and when it was last seen.
    face: Option<(f64, f64)>,
    /// While the eyes are closed.
    closing: Option<Closing>,
    turned: bool,
}

impl Detector {
    /// What the openness has to cross next: down to close, or up to be open again.
    pub fn limit(&self) -> f32 {
        match &self.closing {
            Some(c) => c.reopened(),
            None => self.level().unwrap_or_default() * self.closed_part(),
        }
    }

    pub fn closed(&self) -> bool {
        self.closing.is_some()
    }

    /// The eyes are kept shut.
    pub fn shut(&self) -> bool {
        self.closing.as_ref().is_some_and(|c| c.shut)
    }

    fn closed_part(&self) -> f32 {
        if self.turned { CLOSED_TURNED } else { CLOSED }
    }

    fn level(&self) -> Option<f32> {
        let mut values: Vec<f32> = self.open.iter().map(|&(_, openness)| openness).collect();
        values.sort_unstable_by(f32::total_cmp);
        (values.len() >= FEWEST_VALUES).then(|| values[(values.len() - 1) / 2])
    }

    /// Takes what the next picture says, None without a usable face. Returns
    /// when a blink began if one just ended, or if the eyes stay shut.
    pub fn see(&mut self, time: f64, look: Option<Look>) -> Option<f64> {
        let Some(Look { openness, turned }) = look else {
            // Shut eyes make a face harder to find.
            self.closing.take_if(|c| !c.shut || time - c.since > LONGEST_SHUT);
            return None;
        };
        self.turned = turned;
        let (appeared, last) = self.face.filter(|(_, last)| time - last < GONE).unwrap_or_else(|| {
            self.open.clear();
            self.closing = None;
            (time, time)
        });
        self.face = Some((appeared, time));

        let mut blink = None;
        if let Some(closing) = &mut self.closing {
            closing.lowest = closing.lowest.min(openness);
            closing.raised = if openness > closing.lowest + closing.level * RAISED { closing.raised.or(Some(time)) } else { None };
            let Closing { since, level, lowest, shut, raised } = *closing;
            let real = since - appeared >= WARM_UP && level - lowest >= LEAST;
            if openness > closing.reopened() {
                let longest = if lowest < level * CLOSED { LONGEST } else { QUICK };
                blink = (real && !shut && time - since <= longest).then_some(since);
            } else if real && !shut && openness < level * SHUT && time - since >= SHUT_AFTER {
                closing.shut = true;
                return Some(since);
            } else if time - since > if shut { LONGEST_SHUT } else { LONGEST } || (shut && raised.is_some_and(|at| time - at > LONGEST)) {
                // This is how the eyes look now.
                self.open.clear();
            } else {
                return None;
            }
            self.closing = None;
        } else {
            while self.open.front().is_some_and(|(at, _)| time - at > LEVEL_SECS) {
                self.open.pop_front();
            }
            if let Some(level) = self.level().filter(|level| openness < level * self.closed_part()) {
                self.closing = Some(Closing { since: last, level, lowest: openness, shut: false, raised: None });
                return None;
            }
        }
        self.open.push_back((time, openness));
        blink
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Feeds 15 pictures a second and returns when blinks ended.
    fn blinks(openness: impl Fn(f64) -> Option<f32>, secs: u32) -> Vec<f64> {
        blinks_of(false, openness, secs)
    }

    fn blinks_of(turned: bool, openness: impl Fn(f64) -> Option<f32>, secs: u32) -> Vec<f64> {
        let mut detector = Detector::default();
        let look = |t| openness(t).map(|openness| Look { openness, turned });
        (0..secs * 15).map(|n| f64::from(n) / 15.0).filter(|&t| detector.see(t, look(t)).is_some()).collect()
    }

    /// Eyes that are open except during the given times.
    fn closed(times: &[(f64, f64)]) -> impl Fn(f64) -> Option<f32> {
        move |t| Some(if times.iter().any(|&(from, to)| (from..to).contains(&t)) { 0.05 } else { 0.3 })
    }

    #[test]
    fn counts_every_closure_once() {
        // The second one is in a single picture; the third is a rest, counted as soon as that is clear.
        let found = blinks(closed(&[(5.0, 5.2), (8.0, 8.05), (10.0, 13.0), (15.0, 15.3)]), 20);
        assert_eq!(found.iter().map(|t| t.round()).collect::<Vec<_>>(), [5.0, 8.0, 10.0, 15.0]);
    }

    #[test]
    fn eyes_are_shut_until_they_open() {
        let shut_at = |openness: &dyn Fn(f64) -> Option<f32>, at: f64| {
            let mut detector = Detector::default();
            for t in (0..).map(|n| f64::from(n) / 15.0).take_while(|&t| t <= at) {
                detector.see(t, openness(t).map(|openness| Look { openness, turned: false }));
            }
            detector.shut()
        };
        let rest = closed(&[(5.0, 15.0)]);
        assert_eq!([5.3, 6.0, 14.9, 15.2].map(|at| shut_at(&rest, at)), [false, true, true, false]);
        // The face may get lost for a moment, but not for long.
        let lost = |to: f64| move |t: f64| if (8.0..to).contains(&t) { None } else { closed(&[(5.0, 15.0)])(t) };
        assert!(shut_at(&lost(9.0), 12.0) && !shut_at(&lost(11.0), 12.0));
        assert!(!shut_at(&|t| if t < 5.0 { Some(0.3) } else if t < 6.0 { Some(0.05) } else { None }, 36.0));
        // A blink, and then the eyes look down: they are open again soon.
        let down = |t: f64| Some(if t < 5.0 { 0.3 } else if t < 5.2 { 0.04 } else if (9.0..9.2).contains(&t) { 0.03 } else { 0.13 });
        assert!(!shut_at(&down, 7.0));
        assert_eq!(blinks(down, 12).len(), 2);
        // Looking down isn't shut, and nothing is for good.
        assert!(!shut_at(&|t| Some(if t < 5.0 { 0.3 } else { 0.18 }), 7.0));
        assert!(!shut_at(&closed(&[(5.0, 60.0)]), 36.0));
    }

    #[test]
    fn counts_a_fast_blink_that_no_picture_shows_fully() {
        assert_eq!(blinks(|t| Some(if (5.0..5.05).contains(&t) { 0.19 } else { 0.3 }), 10).len(), 1);
        assert!(blinks(|t| Some(if (5.0..5.05).contains(&t) { 0.23 } else { 0.3 }), 10).is_empty());
    }

    #[test]
    fn a_turned_head_blinks_less_deeply() {
        let shallow = |secs: f64| move |t: f64| Some(if (5.0..5.0 + secs).contains(&t) { 0.23 } else { 0.3 });
        assert_eq!((blinks_of(true, shallow(0.2), 10).len(), blinks_of(false, shallow(0.2), 10).len()), (1, 0));
        // Not if it takes long, as when looking down.
        assert_eq!(blinks_of(true, shallow(0.7), 10).len(), 0);
        assert_eq!(blinks_of(true, closed(&[(5.0, 5.7)]), 10).len(), 1);
    }

    #[test]
    fn counts_blinks_after_the_eyes_were_wide_open() {
        // Wide open for a moment, and then half as far, as at a screen below the camera.
        let wide = |t: f64| Some(if (3.0..4.0).contains(&t) { 0.4 } else if closed(&[(6.0, 6.3), (8.0, 8.3), (9.0, 9.3)])(t) == Some(0.05) { 0.06 } else { 0.2 });
        assert_eq!(blinks(wide, 12).iter().filter(|t| **t > 5.0).count(), 3);
    }

    #[test]
    fn follows_eyes_that_get_smaller() {
        let slowly = |t: f64| 0.3 - 0.2 * (t / 20.0).min(1.0) as f32;
        assert!(blinks(|t| Some(slowly(t)), 30).is_empty());
        // Or from one picture to the next.
        assert!(blinks(|t| Some(if t < 10.0 { 0.3 } else { 0.17 }), 20).is_empty());
    }

    #[test]
    fn shut_eyes_that_tremble_do_not_blink() {
        // Only when they shut, also once that is how they look.
        assert_eq!(blinks(|t| Some(if t < 5.0 { 0.3 } else if ((t * 3.0) as u32).is_multiple_of(2) { 0.05 } else { 0.03 }), 50).len(), 1);
    }

    #[test]
    fn a_new_face_is_watched_first() {
        assert!(blinks(closed(&[(0.0, 0.2), (0.8, 1.0)]), 10).is_empty());
        // Away for a moment changes nothing; for longer, it starts over.
        let away = |from: f64, to: f64| move |t: f64| if (from..to).contains(&t) { None } else { closed(&[(10.6, 10.8)])(t) };
        assert_eq!(blinks(away(9.0, 10.0), 20).len(), 1);
        assert_eq!(blinks(away(5.0, 10.0), 20).len(), 0);
    }

    #[test]
    fn a_face_lost_with_closed_eyes_is_no_blink() {
        let lost = |t: f64| if (5.1..5.3).contains(&t) { None } else { closed(&[(5.0, 5.3)])(t) };
        assert!(blinks(lost, 10).is_empty());
    }
}
