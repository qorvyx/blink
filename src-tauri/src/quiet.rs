//! Quiet hours: a time of day without reminders. Times are "HH:MM" on a
//! 24-hour clock in local time, handled here as minutes since midnight.

use chrono::Timelike;

/// Minutes since midnight for "HH:MM"; None for anything else.
pub fn parse(time: &str) -> Option<u32> {
    let (h, m) = time.split_once(':')?;
    let number = |s: &str| (s.len() == 2 && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.parse::<u32>().ok()).flatten();
    let (h, m) = (number(h)?, number(m)?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

/// Whether `now` is from `from` up to, not including, `to`. The hours may run
/// over midnight; with both times the same there are none.
pub fn contains(from: u32, to: u32, now: u32) -> bool {
    if from <= to { from <= now && now < to } else { now >= from || now < to }
}

/// The local time of day.
pub fn now() -> u32 {
    let time = chrono::Local::now();
    time.hour() * 60 + time.minute()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_24_hour_times_are_read() {
        assert_eq!(["00:00", "08:05", "23:59"].map(parse), [Some(0), Some(485), Some(1439)]);
        for bad in ["", "8:00", "24:00", "12:60", "12:5", "12:345", "+1:00", " 8:00", "12-30", "08:00:00", "é:00"] {
            assert_eq!(parse(bad), None, "{bad:?}");
        }
        assert!(now() < 24 * 60);
    }

    #[test]
    fn hours_can_run_over_midnight() {
        let (from, to) = (22 * 60, 8 * 60);
        assert_eq!([from - 1, from, 1439, 0, to - 1, to].map(|now| contains(from, to, now)), [false, true, true, true, true, false]);
        assert_eq!([539, 540, 719, 720].map(|now| contains(540, 720, now)), [false, true, true, false]);
        assert!((0..1440).all(|now| !contains(600, 600, now)));
    }
}
