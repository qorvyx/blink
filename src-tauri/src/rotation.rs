//! Which animation comes next while Blink rotates through the favorites.

use std::hash::{BuildHasher, Hasher, RandomState};

/// What has played already. Kept here and not in the overlay page, which is
/// unloaded between reminders.
#[derive(Default)]
pub struct Rotation {
    /// Played in this round, the last one at the end.
    played: Vec<String>,
}

impl Rotation {
    /// A random animation from `pool`. Every one plays once before any repeats,
    /// and never the same twice in a row unless it's the only one. `random(n)`
    /// gives a number below `n`. None if `pool` is empty.
    pub fn next(&mut self, pool: &[String], random: impl FnOnce(usize) -> usize) -> Option<String> {
        let mut left: Vec<&String> = pool.iter().filter(|id| !self.played.contains(id)).collect();
        if left.is_empty() {
            // A new round, which doesn't start with what just played.
            let last = self.played.pop();
            self.played.clear();
            left = pool.iter().filter(|id| Some(*id) != last.as_ref()).collect();
            if left.is_empty() {
                left = pool.iter().collect();
            }
        }
        if left.is_empty() {
            return None;
        }
        let id = left[random(left.len())].clone();
        self.played.push(id.clone());
        Some(id)
    }
}

/// A random number below `n`, good enough for picking animations: the standard
/// library seeds each `RandomState` differently.
pub fn random_below(n: usize) -> usize {
    (RandomState::new().build_hasher().finish() % n as u64) as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pool(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|id| id.to_string()).collect()
    }

    #[test]
    fn every_one_plays_once_per_round_and_never_twice_in_a_row() {
        let pool = pool(&["a", "b", "c", "d"]);
        let mut rotation = Rotation::default();
        let order: Vec<_> = (0..400).map(|_| rotation.next(&pool, random_below).unwrap()).collect();
        for round in order.chunks(4) {
            assert!(pool.iter().all(|id| round.contains(id)), "{round:?}");
        }
        assert!(order.windows(2).all(|w| w[0] != w[1]));
    }

    #[test]
    fn small_pools() {
        let mut rotation = Rotation::default();
        assert_eq!(rotation.next(&[], |_| 0), None);
        let one = pool(&["a"]);
        assert_eq!([(); 3].map(|()| rotation.next(&one, |_| 0).unwrap()), ["a", "a", "a"]);
        let two = pool(&["a", "b"]);
        assert_eq!([(); 4].map(|()| rotation.next(&two, |_| 0).unwrap()), ["b", "a", "b", "a"]);
    }

    #[test]
    fn a_changed_pool_takes_effect_at_once() {
        let mut rotation = Rotation::default();
        assert_eq!(rotation.next(&pool(&["a", "b"]), |_| 0).unwrap(), "a");
        // "c" is new and hasn't played; "b" is gone.
        assert_eq!(rotation.next(&pool(&["a", "c"]), |_| 0).unwrap(), "c");
        assert_eq!(rotation.next(&pool(&["a", "c"]), |_| 0).unwrap(), "a");
    }
}
