//! User settings: a small, versioned JSON file in the OS config folder
//! (Linux: ~/.config/<identifier>/settings.json). Hand-editable on purpose;
//! unknown or missing fields fall back to defaults.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::{fs, io, path::Path};

/// Bump when the file format changes, and add a step to `migrate`.
pub const SETTINGS_VERSION: u32 = 3;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub version: u32,
    /// Seconds between reminders.
    pub interval_secs: u64,
    /// Animation id, see src/overlay/animations/index.ts.
    pub animation: String,
    /// Options per animation id, merged over that animation's defaults.
    /// Filled in with every animation's defaults on startup, so all knobs
    /// are visible in the file.
    pub animation_options: Map<String, Value>,
    /// Skip reminders while you're away from the keyboard and mouse.
    pub pause_when_idle: bool,
    /// How long without input counts as "away".
    pub idle_after_secs: u32,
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
            interval_secs: 20,
            animation: "cat".into(),
            animation_options: Map::new(),
            pause_when_idle: true,
            idle_after_secs: 60,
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
        // v2 -> v3 used to turn "one-eye" into "eyes" with one eye. "one-eye" is
        // a real animation again, so it is kept as is; nothing else changed in v3.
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

    /// Options for the chosen animation (empty if none are set).
    pub fn current_options(&self) -> Value {
        self.animation_options.get(&self.animation).cloned().unwrap_or_else(|| json!({}))
    }

    /// Sets some options of the chosen animation.
    pub fn apply_options(&mut self, patch: &Map<String, Value>) {
        let entry = self.animation_options.entry(self.animation.clone()).or_insert_with(|| json!({}));
        if let Some(obj) = entry.as_object_mut() {
            for (k, v) in patch {
                obj.insert(k.clone(), v.clone());
            }
        }
    }

    /// True if the chosen animation's options already have these values.
    /// Numbers compare by value, so 0.1 written as 0.10 still matches.
    pub fn has_options(&self, patch: &Map<String, Value>) -> bool {
        let current = self.current_options();
        patch.iter().all(|(k, v)| match (current.get(k), v) {
            (Some(Value::Number(a)), Value::Number(b)) => a.as_f64() == b.as_f64(),
            (Some(a), b) => a == b,
            (None, _) => false,
        })
    }

    /// Makes the file match the animations that exist: adds missing options
    /// with their defaults, removes options and animations that no longer
    /// exist, and falls back to the first animation if the chosen one is gone.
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
        self.interval_secs = self.interval_secs.clamp(5, 3600);
        self.idle_after_secs = self.idle_after_secs.clamp(10, 3600);
        self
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
        s.apply_options(large);
        assert!(s.has_options(large));
        assert!(s.has_options(json!({ "size": 300.0 }).as_object().unwrap()));
    }

    #[test]
    fn v2_one_eye_is_kept_with_its_options() {
        let s: Settings = serde_json::from_str(
            r#"{ "version": 2, "animation": "one-eye", "animation_options": { "one-eye": { "size": 300 } } }"#,
        )
        .unwrap();
        let s = s.migrate();
        assert_eq!(s.animation, "one-eye");
        assert_eq!(s.current_options(), json!({ "size": 300 }));
        assert!(!s.animation_options.contains_key("eyes"));
        assert_eq!(s.version, SETTINGS_VERSION);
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
