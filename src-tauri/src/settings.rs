//! User settings: a small, versioned JSON file in the OS config folder
//! (Linux: ~/.config/<identifier>/settings.json). Hand-editable on purpose;
//! unknown or missing fields fall back to defaults.

use crate::quiet;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::{collections::HashSet, fs, io, ops::RangeInclusive, path::Path, time::Duration};

/// Bump when the file format changes, and add a step to `migrate`.
pub const SETTINGS_VERSION: u32 = 3;

// The settings window's sliders start at the same minimums: `stopsFrom` in src/settings/main.ts.

/// Allowed seconds between reminders.
pub const INTERVAL_SECS: RangeInclusive<u64> = 5..=3600;
/// Allowed seconds without input before you count as away.
pub const IDLE_AFTER_SECS: RangeInclusive<u32> = 10..=3600;
/// Allowed seconds between breaks.
pub const BREAK_EVERY_SECS: RangeInclusive<u64> = 300..=3600;
/// Allowed seconds for a break, apart from `LONG_BREAK_SECS`.
pub const BREAK_SECS: RangeInclusive<u64> = 10..=60;
/// Allowed values of `Smart::blinks_per_minute`.
pub const BLINKS_PER_MINUTE: RangeInclusive<u32> = 5..=20;
/// The long break. Only its start is shown on screen.
pub const LONG_BREAK_SECS: u64 = 300;
/// The settings page says so too.
const LONG_BREAK_SHOWN_SECS: u64 = 20;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub version: u32,
    /// Seconds between reminders.
    pub interval_secs: u64,
    /// Animation id, see src/overlay/animations/index.ts.
    pub animation: String,
    /// Play a different favorite each time instead of `animation`.
    pub rotate: bool,
    /// Animation ids to rotate through; empty means all of them.
    pub favorites: Vec<String>,
    /// Options per animation id, merged over that animation's defaults.
    /// Filled in with every animation's defaults on startup, so all knobs
    /// are visible in the file.
    pub animation_options: Map<String, Value>,
    /// Skip reminders while you're away from the keyboard and mouse.
    pub pause_when_idle: bool,
    /// How long without input counts as "away".
    pub idle_after_secs: u32,
    /// No reminders from `quiet_from` up to `quiet_to`, see quiet.rs.
    pub quiet_hours: bool,
    pub quiet_from: String,
    pub quiet_to: String,
    pub smart: Smart,
}

/// Smart mode: reminders that fit what you're doing. Each switch works alone.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Smart {
    /// Hold a reminder back until you stop typing for a moment.
    pub wait_for_pause: bool,
    /// No reminders while an app keeps the screen on, or in Do Not Disturb.
    pub quiet_in_calls: bool,
    /// Start a new countdown when you come back to the computer.
    pub fresh_start: bool,
    /// Remind more often the longer you're at the computer.
    pub long_sessions: bool,
    pub break_reminder: bool,
    /// Seconds at the computer between breaks.
    pub break_every_secs: u64,
    pub break_secs: u64,
    /// Count blinks with the webcam, and remind you as soon as there's none for too long.
    pub count_blinks: bool,
    /// Too long is a minute divided by this.
    pub blinks_per_minute: u32,
}

impl Default for Smart {
    fn default() -> Self {
        Self {
            wait_for_pause: false,
            quiet_in_calls: false,
            fresh_start: true,
            long_sessions: false,
            break_reminder: false,
            break_every_secs: 1200,
            break_secs: 20,
            count_blinks: false,
            blinks_per_minute: 10,
        }
    }
}

impl Smart {
    /// The longest time without a blink that is fine.
    pub fn longest_gap(&self) -> Duration {
        Duration::from_secs(60) / self.blinks_per_minute.max(1)
    }

    /// How long a break is on screen.
    pub fn break_shown(&self) -> Duration {
        Duration::from_secs(if self.break_secs == LONG_BREAK_SECS { LONG_BREAK_SHOWN_SECS } else { self.break_secs })
    }

    fn sanitize(&mut self) {
        self.break_every_secs = self.break_every_secs.clamp(*BREAK_EVERY_SECS.start(), *BREAK_EVERY_SECS.end());
        self.break_secs = match self.break_secs {
            LONG_BREAK_SECS.. => LONG_BREAK_SECS,
            secs => secs.clamp(*BREAK_SECS.start(), *BREAK_SECS.end()),
        };
        self.blinks_per_minute = self.blinks_per_minute.clamp(*BLINKS_PER_MINUTE.start(), *BLINKS_PER_MINUTE.end());
    }
}

/// Why `Settings::try_load` failed.
#[derive(Debug)]
pub enum LoadError {
    /// The file could not be read (including not found).
    Read(io::Error),
    /// The file is not valid settings JSON.
    Parse(serde_json::Error),
}

impl std::fmt::Display for LoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Read(e) => write!(f, "could not read it: {e}"),
            Self::Parse(e) => write!(f, "not valid JSON settings: {e}"),
        }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            version: SETTINGS_VERSION,
            interval_secs: 60,
            animation: "cat".into(),
            rotate: false,
            favorites: Vec::new(),
            animation_options: Map::new(),
            pause_when_idle: true,
            idle_after_secs: 60,
            quiet_hours: false,
            quiet_from: "22:00".into(),
            quiet_to: "08:00".into(),
            smart: Smart::default(),
        }
    }
}

impl Settings {
    /// Reads and parses the file (migrated and sanitized) without touching
    /// it: no file is created, moved or written. For "Reload settings",
    /// where a typo must not cost the user their settings.
    pub fn try_load(path: &Path) -> Result<Self, LoadError> {
        let text = fs::read_to_string(path).map_err(LoadError::Read)?;
        let s = serde_json::from_str::<Settings>(&text).map_err(LoadError::Parse)?;
        Ok(s.migrate().sanitized())
    }

    /// Loads the file at startup, creating it with defaults on first run. A
    /// file that can't be read or parsed is moved aside to `settings.json.bad`
    /// (so the user's edits survive the next save) and the defaults are used
    /// for this run.
    pub fn load(path: &Path) -> Self {
        match Self::try_load(path) {
            Ok(s) => s,
            Err(LoadError::Read(e)) if e.kind() == io::ErrorKind::NotFound => {
                let s = Self::default();
                if let Err(e) = s.save(path) {
                    log::warn!("could not create {}: {e}", path.display());
                }
                s
            }
            // The file exists but is broken (bad JSON) or unreadable (e.g. not
            // UTF-8). Defaults get saved soon (animation sync, tray choices),
            // which would replace it: keep a copy of the user's file first.
            Err(e) => {
                let bad = path.with_extension("json.bad");
                let _ = fs::remove_file(&bad); // rename can't replace on Windows
                match fs::rename(path, &bad) {
                    Ok(()) => log::warn!(
                        "{} could not be used ({e}); moved it to {} and using defaults",
                        path.display(),
                        bad.display()
                    ),
                    Err(re) => log::error!(
                        "{} could not be used ({e}) and could not be moved to {} ({re}); using defaults",
                        path.display(),
                        bad.display()
                    ),
                }
                Self::default()
            }
        }
    }

    /// Writes atomically (temp file + rename) so a crash never leaves half a file.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_string_pretty(self)? + "\n")?;
        fs::rename(tmp, path)
    }

    fn migrate(mut self) -> Self {
        if self.version < 2 {
            // v1 had one flat options object, used only by "eyelids".
            let flat = std::mem::take(&mut self.animation_options);
            if !flat.is_empty() {
                self.animation_options.insert("eyelids".into(), Value::Object(flat));
            }
            // v1 had only "eyelids", so it was never a real choice: use the eyes default of that time.
            self.animation = "eyes".into();
        }
        // "one-eye" was removed: "eyes" shows the same eye with `count` 1, and
        // has the same options. Checked by id, not by version, so it also works
        // for a file without a version. Must happen before `sync_animations`,
        // which drops the options of animations that no longer exist.
        if self.animation == "one-eye" {
            let mut options = match self.animation_options.remove("one-eye") {
                Some(Value::Object(options)) => options,
                _ => Map::new(),
            };
            options.insert("count".into(), json!(1));
            self.animation = "eyes".into();
            self.apply_options("eyes", &options);
        }
        if self.version > SETTINGS_VERSION {
            // Keep the higher number so saving never stamps the file down to
            // a version it isn't; fields this build doesn't know are dropped.
            log::warn!(
                "settings file is version {}, from a newer Blink (this one knows {SETTINGS_VERSION}); unknown fields are ignored",
                self.version
            );
        } else {
            self.version = SETTINGS_VERSION;
        }
        self
    }

    /// Options for one animation (empty if none are set).
    pub fn options_for(&self, id: &str) -> Value {
        self.animation_options.get(id).cloned().unwrap_or_else(|| json!({}))
    }

    /// Whether the time of day `now` is in the quiet hours, if they are on.
    pub fn is_quiet(&self, now: u32) -> bool {
        match (quiet::parse(&self.quiet_from), quiet::parse(&self.quiet_to)) {
            (Some(from), Some(to)) => self.quiet_hours && quiet::contains(from, to, now),
            _ => false,
        }
    }

    /// Sets some options of one animation (not necessarily the chosen one).
    /// Its other options keep their values.
    pub fn apply_options(&mut self, id: &str, patch: &Map<String, Value>) {
        let entry = self.animation_options.entry(id.to_string()).or_insert_with(|| json!({}));
        if let Some(obj) = entry.as_object_mut() {
            for (k, v) in patch {
                obj.insert(k.clone(), v.clone());
            }
        }
    }

    /// Puts every option of one animation back to its default.
    pub fn reset_options(&mut self, id: &str, defaults: &Map<String, Value>) {
        self.animation_options.insert(id.to_string(), Value::Object(defaults.clone()));
    }

    /// True if the chosen animation's options already have these values.
    /// Numbers compare by value, so 0.1 written as 0.10 still matches.
    pub fn has_options(&self, patch: &Map<String, Value>) -> bool {
        let current = self.options_for(&self.animation);
        patch.iter().all(|(k, v)| match (current.get(k), v) {
            (Some(Value::Number(a)), Value::Number(b)) => a.as_f64() == b.as_f64(),
            (Some(a), b) => a == b,
            (None, _) => false,
        })
    }

    /// Makes the file match the animations that exist: adds missing options
    /// with their defaults, removes options and animations that no longer
    /// exist (also from the favorites), and falls back to the first animation
    /// if the chosen one is gone.
    /// User values for existing options are never changed. Returns true if
    /// anything changed.
    pub fn sync_animations<'a>(
        &mut self,
        available: impl IntoIterator<Item = (&'a str, &'a Map<String, Value>)>,
    ) -> bool {
        let available: Vec<_> = available.into_iter().collect();
        let mut changed = false;

        let before = self.animation_options.len();
        self.animation_options.retain(|id, _| available.iter().any(|(a, _)| a == id));
        changed |= self.animation_options.len() != before;

        let before = self.favorites.len();
        self.favorites.retain(|id| available.iter().any(|(a, _)| a == id));
        changed |= self.favorites.len() != before;

        for (id, defaults) in &available {
            let entry = self.animation_options.entry(id.to_string()).or_insert_with(|| json!({}));
            if !entry.is_object() {
                *entry = json!({});
            }
            let obj = entry.as_object_mut().expect("just ensured an object");
            let before = obj.len();
            obj.retain(|k, _| defaults.contains_key(k));
            changed |= obj.len() != before;
            for (k, v) in defaults.iter() {
                if !obj.contains_key(k) {
                    obj.insert(k.clone(), v.clone());
                    changed = true;
                }
            }
        }

        if !available.iter().any(|(id, _)| *id == self.animation)
            && let Some((first, _)) = available.first()
        {
            self.animation = first.to_string();
            changed = true;
        }
        changed
    }

    fn sanitized(mut self) -> Self {
        self.sanitize();
        self
    }

    /// Brings the numbers within their limits, replaces times that aren't
    /// "HH:MM" and drops repeated favorites. Used for the file and for changes
    /// from the settings window, so both follow the same rules.
    pub fn sanitize(&mut self) {
        self.interval_secs = self.interval_secs.clamp(*INTERVAL_SECS.start(), *INTERVAL_SECS.end());
        self.idle_after_secs = self.idle_after_secs.clamp(*IDLE_AFTER_SECS.start(), *IDLE_AFTER_SECS.end());
        self.smart.sanitize();
        let default = Self::default();
        for (name, time, default) in
            [("quiet_from", &mut self.quiet_from, default.quiet_from), ("quiet_to", &mut self.quiet_to, default.quiet_to)]
        {
            if quiet::parse(time).is_none() {
                log::warn!("{name} {time:?} is not a time like \"22:00\"; using {default}");
                *time = default;
            }
        }
        let mut seen = HashSet::new();
        self.favorites.retain(|id| seen.insert(id.clone()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_fields_use_defaults_and_values_are_clamped() {
        let s: Settings = serde_json::from_str(r#"{ "interval_secs": 1 }"#).unwrap();
        let s = s.migrate().sanitized();
        assert_eq!(s.interval_secs, 5);
        assert_eq!(s.animation, "cat");
        assert_eq!(s.version, SETTINGS_VERSION);
    }

    #[test]
    fn rotation_and_quiet_hours_are_off_and_cleaned_up() {
        let s: Settings = serde_json::from_str("{}").unwrap();
        assert!(!s.rotate && s.favorites.is_empty() && !s.quiet_hours);
        assert_eq!((s.quiet_from.as_str(), s.quiet_to.as_str()), ("22:00", "08:00"));

        let s: Settings = serde_json::from_str(
            r#"{ "favorites": ["tv", "cat", "tv", "gone"], "quiet_hours": true, "quiet_from": "9pm", "quiet_to": "07:30" }"#,
        )
        .unwrap();
        let mut s = s.migrate().sanitized();
        assert_eq!((s.quiet_from.as_str(), s.quiet_to.as_str()), ("22:00", "07:30"));
        assert_eq!(s.favorites, ["tv", "cat", "gone"]);
        let none = Map::new();
        s.sync_animations([("cat", &none), ("tv", &none)]);
        assert_eq!(s.favorites, ["tv", "cat"]);

        assert!(s.is_quiet(23 * 60) && s.is_quiet(0) && !s.is_quiet(12 * 60));
        s.quiet_hours = false;
        assert!(!s.is_quiet(23 * 60));
    }

    #[test]
    fn smart_mode_is_nearly_off_and_its_times_are_limited() {
        let s: Settings = serde_json::from_str("{}").unwrap();
        assert_eq!(s.smart, Smart::default());
        let on = |s: &Smart| s.wait_for_pause || s.quiet_in_calls || s.long_sessions || s.break_reminder || s.count_blinks;
        assert!(!on(&s.smart) && s.smart.fresh_start);

        let s: Settings = serde_json::from_str(r#"{ "smart": { "fresh_start": false, "break_every_secs": 10 } }"#).unwrap();
        let s = s.migrate().sanitized();
        assert_eq!(s.smart, Smart { fresh_start: false, break_every_secs: 300, ..Smart::default() });

        let per_minute = |blinks| {
            let mut smart = Smart { blinks_per_minute: blinks, ..Smart::default() };
            smart.sanitize();
            smart.blinks_per_minute
        };
        assert_eq!([0, 5, 15, 20, 999].map(per_minute), [5, 5, 15, 20, 20]);

        let break_secs = |secs| {
            let mut smart = Smart { break_secs: secs, ..Smart::default() };
            smart.sanitize();
            (smart.break_secs, smart.break_shown().as_secs())
        };
        assert_eq!([0, 10, 45, 60].map(break_secs), [(10, 10), (10, 10), (45, 45), (60, 60)]);
        assert_eq!([61, 299, 300, 9999].map(break_secs), [(60, 60), (60, 60), (300, 20), (300, 20)]);
    }

    #[test]
    fn v1_flat_options_move_under_eyelids() {
        let s: Settings = serde_json::from_str(
            r#"{ "version": 1, "animation": "eyelids", "animation_options": { "coverage": 0.3 } }"#,
        )
        .unwrap();
        let s = s.migrate();
        assert_eq!(s.animation_options["eyelids"]["coverage"], 0.3);
        assert_eq!(s.animation, "eyes");
        assert_eq!(s.version, SETTINGS_VERSION);
    }

    #[test]
    fn sync_keeps_user_values_and_drops_obsolete() {
        // "word" is an animation that no longer exists.
        let mut s = Settings { animation: "word".into(), ..Default::default() };
        s.animation_options.insert("eyes".into(), json!({ "size": 300, "label": "Blink" }));
        s.animation_options.insert("word".into(), json!({ "text": "blink" }));
        let defaults = json!({ "size": 200, "blinks": 2 });
        let d = defaults.as_object().unwrap();
        assert!(s.sync_animations([("eyes", d)]));
        assert_eq!(s.animation_options["eyes"], json!({ "size": 300, "blinks": 2 }));
        assert!(!s.animation_options.contains_key("word"));
        assert_eq!(s.animation, "eyes");
        assert!(!s.sync_animations([("eyes", d)]));
    }

    #[test]
    fn size_presets_apply_and_match() {
        let mut s = Settings::default();
        let large = json!({ "size": 300 });
        let large = large.as_object().unwrap();
        assert!(!s.has_options(large));
        s.apply_options("cat", large);
        assert!(s.has_options(large));
        assert!(s.has_options(json!({ "size": 300.0 }).as_object().unwrap()));
    }

    #[test]
    fn options_change_and_reset_for_one_animation_only() {
        let mut s = Settings::default(); // "cat" is chosen
        s.animation_options.insert("cat".into(), json!({ "size": 300 }));
        s.animation_options.insert("tv".into(), json!({ "darkness": 0.8, "speed": 2 }));
        s.apply_options("tv", json!({ "speed": 0.5 }).as_object().unwrap());
        assert_eq!(s.animation_options["tv"], json!({ "darkness": 0.8, "speed": 0.5 }));
        s.reset_options("tv", json!({ "darkness": 0.55, "speed": 1 }).as_object().unwrap());
        assert_eq!(s.animation_options["tv"], json!({ "darkness": 0.55, "speed": 1 }));
        assert_eq!(s.animation_options["cat"], json!({ "size": 300 }));
    }

    #[test]
    fn one_eye_becomes_eyes_with_one_eye() {
        let s: Settings = serde_json::from_str(
            r##"{ "version": 3, "animation": "one-eye", "interval_secs": 60, "pause_when_idle": false, "animation_options": {
                "one-eye": { "eyeSize": 240, "irisColor": "#2680c2", "count": 1, "gone": true },
                "eyes": { "eyeSize": 90, "irisColor": "#7a5ca3", "count": 2, "lashes": false },
                "cat": { "size": 340 } } }"##,
        )
        .unwrap();
        let mut s = s.migrate();
        let eyes = json!({ "eyeSize": 90, "irisColor": "#7a5ca3", "count": 2, "lashes": true, "speed": 1 });
        let cat = json!({ "size": 240 });
        s.sync_animations([("cat", cat.as_object().unwrap()), ("eyes", eyes.as_object().unwrap())]);
        assert_eq!(s.animation, "eyes");
        assert_eq!(
            s.options_for("eyes"),
            json!({ "eyeSize": 240, "irisColor": "#2680c2", "count": 1, "lashes": false, "speed": 1 })
        );
        assert_eq!(s.animation_options["cat"], json!({ "size": 340 }));
        assert!(!s.animation_options.contains_key("one-eye"));
        assert_eq!((s.interval_secs, s.pause_when_idle), (60, false));
    }

    #[test]
    fn one_eye_without_version_or_options_still_shows_one_eye() {
        let s: Settings = serde_json::from_str(r#"{ "animation": "one-eye" }"#).unwrap();
        let s = s.migrate();
        assert_eq!(s.animation, "eyes");
        assert_eq!(s.options_for("eyes"), json!({ "count": 1 }));
    }

    #[test]
    fn eyes_keep_two_eyes_when_one_eye_was_not_chosen() {
        let s: Settings = serde_json::from_str(
            r#"{ "version": 3, "animation": "tv", "animation_options": { "one-eye": { "count": 1 }, "eyes": { "count": 2 } } }"#,
        )
        .unwrap();
        let s = s.migrate();
        assert_eq!(s.animation, "tv");
        assert_eq!(s.animation_options["eyes"], json!({ "count": 2 }));
    }

    #[test]
    fn first_run_creates_file_and_round_trips() {
        let dir = std::env::temp_dir().join(format!("blink-test-{}", std::process::id()));
        let path = dir.join("settings.json");
        let created = Settings::load(&path);
        assert!(path.exists());
        assert_eq!(Settings::load(&path).interval_secs, created.interval_secs);
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn broken_file_is_kept_aside_and_next_save_is_valid() {
        let dir = std::env::temp_dir().join(format!("blink-test-bad-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        let broken = "{ \"interval_secs\": 30, }\n";
        fs::write(dir.join("settings.json.bad"), "older backup").unwrap();
        fs::write(&path, broken).unwrap();

        let s = Settings::load(&path);
        assert_eq!(s.interval_secs, Settings::default().interval_secs);
        assert_eq!(fs::read_to_string(dir.join("settings.json.bad")).unwrap(), broken);

        s.save(&path).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        assert!(serde_json::from_str::<Settings>(&text).is_ok());
        assert_eq!(fs::read_to_string(dir.join("settings.json.bad")).unwrap(), broken);
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn unreadable_file_is_kept_aside_too() {
        let dir = std::env::temp_dir().join(format!("blink-test-latin1-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        // Saved as Latin-1: "é" is the single byte 0xE9, not valid UTF-8.
        let latin1: &[u8] = b"{ \"animation\": \"caf\xe9\" }";
        fs::write(&path, latin1).unwrap();

        let s = Settings::load(&path);
        assert_eq!(s.animation, Settings::default().animation);
        assert_eq!(fs::read(dir.join("settings.json.bad")).unwrap(), latin1);
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn try_load_reports_bad_json_and_leaves_the_file_alone() {
        let dir = std::env::temp_dir().join(format!("blink-test-try-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        let broken = "{ \"interval_secs\": 30, }\n";
        fs::write(&path, broken).unwrap();

        assert!(matches!(Settings::try_load(&path), Err(LoadError::Parse(_))));
        assert_eq!(fs::read_to_string(&path).unwrap(), broken);
        assert!(!dir.join("settings.json.bad").exists());

        fs::write(&path, "{ \"interval_secs\": 1 }").unwrap();
        assert_eq!(Settings::try_load(&path).unwrap().interval_secs, 5);
        fs::remove_dir_all(dir).ok();
        assert!(matches!(Settings::try_load(&path), Err(LoadError::Read(_))));
    }

    #[test]
    fn newer_version_is_kept_not_stamped_down() {
        let s: Settings = serde_json::from_str(r#"{ "version": 99, "animation": "cat" }"#).unwrap();
        let s = s.migrate().sanitized();
        assert_eq!(s.version, 99);
        let saved: Value = serde_json::to_value(&s).unwrap();
        assert_eq!(saved["version"], 99);
    }
}
