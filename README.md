# Blink

A tray app that shows a short, gentle animation on screen every few seconds to remind you to
blink. It never takes focus and clicks pass straight through it.

Status: prototype (milestone 1), tested on Fedora 44 / KDE Plasma 6.8 (Wayland).

## Run

```sh
pnpm install
pnpm tauri dev                  # run the app (tray icon appears)
pnpm tauri build --no-bundle    # optimized binary: src-tauri/target/release/blink
```

Launching the app a second time doesn't start a second copy; it shows a blink right away
(handy for testing). Debug logs: `RUST_LOG=blink_lib=debug pnpm tauri dev`.

## Tune or add animations

```sh
pnpm dev    # then open http://localhost:1420/preview.html
```

The preview page plays any animation over sample text (light or dark) and hot-reloads on save.
Set `"speed": 0.1` in the options box to watch in slow motion.

To add, remove or change an animation, see
[`src/overlay/animations/README.md`](src/overlay/animations/README.md). In short, each animation is
one file (plus optional CSS) in that folder, built from the shared kit in `animations/kit/`.
List it in `animations/index.ts`, and the tray menu and settings file pick it up automatically.

| animation | what you see |
|---|---|
| Cat slow blink (`cat`, default) | a tuxedo cat rises with a bounce, notices you (pupils widen, ear twitch), squints, slowly blinks with a head tilt, and sinks away; tail swishes throughout |
| One eye (`one-eye`) | one big cartoon eye that looks around and blinks; listed on its own in the Animation menu, with a Size menu |
| Peekaboo (`peek`) | fingers grip the bottom edge, a face pops up with stretch and squash, raises its brows, looks around, blinks and ducks |
| Eyes in the dark (`dark-eyes`) | the screen dims, two glowing eyes wake up, dart left and right, blink a hair out of sync, and close again (boldest); Number of eyes menu: one or two |
| Old TV (`tv`) | a flicker, the screen squeezes to a flaring line and a pulsing dot, then powers back on with a small bounce |
| Dot eye (`dots`) | dots ripple in from the centre, the iris turns and glances, the eye zips shut and bounces open, then the dots scatter |
| Soft eyelids (`eyelids`) | curved lids with lashes droop, lift, then blink shut from the screen edges and settle open |
| Eye icons (submenu) | cartoon, line, cute and pixel eyes, one or two (Number of eyes menu): pop in, look left and right, blink with squash and stretch, wind up and leave |

With reduced motion turned on in the system, every animation falls back to fades.

Ideas and references behind these: `reports/Blink reminder animation ideas.md`.

## Settings

Pick an animation and its size from the tray (*Animation* and *Size* menus; choosing one
plays it once). For finer tuning: tray menu → *Edit settings file*, then *Reload settings*.
If the file has a mistake, *Reload settings* keeps the current settings and leaves the file
as it is. At startup, a file that can't be read or parsed is moved to `settings.json.bad`
and the defaults are used, so your edits are never lost.

On Linux the file is `~/.config/app.blinkreminder.desktop/settings.json`:

| key | meaning |
|---|---|
| `interval_secs` | seconds between reminders (5–3600) |
| `animation` | an id from the table above |
| `animation_options` | one object per animation id. Every option is written into the file on startup with its default, so all knobs are visible. Eye icons: `position`, `eyeSize`, `count`, `blinks`, `lookAround`, colors (`inkColor`, `outlineColor`, `haloColor`, `irisColor`), `speed`. `cat`: `side`, `size`, `blinks`, `furColor`, `creamColor`, `eyeColor`, `rimColor`, `speed`. Options that no longer exist are removed from the file automatically. `eyelids`: `coverage`, `opacity`, `color`, `rim`, `lashes`, colors, `speed` |
| `pause_when_idle` | skip reminders while you're away |
| `idle_after_secs` | how long without input counts as away |

## Architecture

```
src-tauri/src/
  lib.rs           app setup, shared AppState
  scheduler.rs     one async task, sleeps to the next deadline; tray commands wake it.
                   Detects resume from sleep and restarts the countdown (no burst).
  overlay.rs       one hidden, transparent, click-through, non-focusable window,
                   created once; show → emit "blink://play" → page reports done → hide.
                   A watchdog (30 s, longer for slow `speed`) hides it if the page
                   never answers; late answers from older runs are ignored.
  tray.rs          blink now, skip, pause, pause 30 min, interval, start at login, settings
  settings.rs      versioned JSON, atomic writes, defaults for missing fields
  platform/        everything OS-specific, behind 4 functions:
    linux.rs       Wayland → overlay via XWayland; GTK no-focus hints;
                   idle via ext-idle-notify-v1; screen lock via logind
    fallback.rs    Windows/macOS placeholder (runs, no idle/lock detection yet)
src/overlay/
  main.ts          overlay page: waits for play events, no timers or loops
  overlay.css      stage only; each animation brings its own CSS
  animations/      one file per animation + registry (index.ts) + shared kit/ (see its README)
  preview.ts       browser playground
```

## Measured (release build, KDE Wayland, Intel UHD 630)

- Binary 5.2 MB; overlay JS 1.6 KB.
- CPU: ~0.37 CPU-seconds per minute at a 20 s interval (≈0.6 % of one core), nearly all during
  animations; ~0 while waiting.
- Memory: ~250 MB PSS total (app + WebKit network and web processes). This is the main cost
  of using a webview; see roadmap.

## Roadmap

1. **Reduce memory**: try WebKit's minimal cache model and memory-pressure settings; compare
   with creating the webview only for each reminder; if still heavy, render the overlay
   natively (Rust + GPU) while keeping this web preview as the authoring tool.
2. Native Wayland overlay via layer-shell (KDE, Sway, Hyprland); keep XWayland for GNOME.
3. One overlay per monitor (after memory work).
4. Settings window (Svelte) with live preview.
5. Windows and macOS platform modules; packaging (AppImage/deb/rpm/Flatpak, NSIS, dmg) and
   signed updates via GitHub Actions.
6. Optional smart mode: local webcam blink detection.
