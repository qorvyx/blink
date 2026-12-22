# Blink

We blink much less when we look at a screen, and our eyes dry out. Blink reminds you with a short
animation, never a notification. It never takes the keyboard, and clicks go straight through it.

![A cat, an owl, a frog and a flower take turns blinking over a desktop](docs/images/demo.webp)

It has 22 animations, and each has its own options: size, position, colors, speed and more.

![All 22 animations](docs/images/animations.webp)

You choose them in a window with a live preview. Reminders come every 5 seconds to every hour, as
you like, and wait while you are away or the screen is locked.

![The settings window](docs/images/settings.webp)

Blink runs on Linux. It is developed and used on Fedora 44 with KDE Plasma 6.8 (Wayland); on the systems below,
its packages are installed and tested automatically. With several monitors, the animation shows on the main one.
Windows and macOS are planned.

## Install

Download the file for your system from the [latest release](https://github.com/qorvyx/blink/releases/latest).
Every package is for 64-bit PCs (x86_64) and systems from about 2022 on.

| system | file | install |
|---|---|---|
| Debian 12+, Ubuntu 22.04+, Mint 21+ | `.deb` | `sudo apt install ./Blink_0.2.0_amd64.deb` |
| Fedora | `.rpm` | `sudo dnf install ./Blink-0.2.0-1.x86_64.rpm` |
| openSUSE | `.rpm` | `sudo zypper install --allow-unsigned-rpm ./Blink-0.2.0-1.x86_64.rpm` |
| Arch and others | AppImage | `chmod +x Blink_0.2.0_amd64.AppImage`, then run it |

Then start Blink from the app menu and turn on *Start at login*. GNOME hides tray icons: install the
"AppIndicator and KStatusNotifierItem Support" extension (Ubuntu has it already), or launch Blink a
second time to open its settings.

## Settings

Tray menu → *Open settings* (or launch Blink again). The window has a live preview, a picture of
every animation, controls for all its options, and the timing and pause settings. Changes apply
and save at once and play in the preview; *Blink now* plays the animation on the real screen. If
the file can't be written, the window says so; the change still works until Blink quits, and the
next change tries to save again.

The tray has the quick choices too (*Animation*, *Size*, *Remind every*...); choosing an animation
or option there plays it once on screen. The window and the tray always show the same state.

To edit the file by hand: tray menu → *Edit settings file*, then *Reload settings*.
If the file has a mistake, *Reload settings* keeps the current settings and leaves the file
as it is. At startup, a file that can't be read or parsed is moved to `settings.json.bad`
and the defaults are used, so your edits are never lost.

On Linux the file is `~/.config/app.blinkreminder.desktop/settings.json`:

| key | meaning |
|---|---|
| `interval_secs` | seconds between reminders (5–3600) |
| `animation` | an id from the table below |
| `animation_options` | one object per animation id. Every option is written into the file on startup with its default, so all knobs are visible, e.g. `size`, `position`, `blinks`, colors and `speed`. Options that no longer exist are removed from the file automatically |
| `pause_when_idle` | skip reminders while you're away |
| `idle_after_secs` | how long without input counts as away |

## Animations

| animation | what you see |
|---|---|
| Cat slow blink (`cat`, default) | a tuxedo cat rises with a bounce, notices you (pupils widen, ear twitch), squints, slowly blinks with a head tilt, and sinks away; tail swishes throughout |
| Sleepy owl (`owl`) | a snowy owl nods off, startles awake with a ruffle of feathers, then blinks slowly and tilts its head |
| Moth wings (`moth`) | a moth flutters in and shows two eyespots; folding its wings is the blink |
| Pond frog (`frog`) | the bottom edge turns to water, a frog surfaces, a dragonfly lands between its eyes and a big blink sends it off |
| Dragon eye (`dragon-eye`) | a scaled eye unfolds; a clear inner lid sweeps across, then the heavy outer lids shut |
| Eclipse (`eclipse`) | a sun for an iris; the moon slides down as the lid and the corona flares |
| Blinking flower (`flower`) | a flower grows from the bottom edge; its petals fold shut over an eye and burst open |
| Peacock (`peacock`) | a peacock snaps its tail open; the eyes on the feathers blink in a wave, then all together |
| Curious snail (`snail`) | a snail glides in and peers with its eyes on stalks; they pull in and spring back out on the blink |
| Shy octopus (`octopus`) | arms curl over the bottom edge, a big-eyed head rises, blushes, blinks slowly and slips away |
| Chameleon (`chameleon`) | rides in on a branch, its eye finds you, a color wave passes, the round lid closes; then it catches a fly |
| Pearl shell (`shell`) | a shell opens like eyelids around a pearl that looks around, then claps shut |
| House at night (`night-house`) | a crooked house pops up; its lit windows are the eyes, blinds and lights go down for the blink |
| Peekaboo (`peek`) | fingers grip the bottom edge, a face pops up with stretch and squash, raises its brows, looks around, blinks and ducks |
| Eyes in the dark (`dark-eyes`) | the screen dims, two glowing eyes wake up, dart left and right, blink a hair out of sync, and close again (boldest); Number of eyes menu: one or two |
| Old TV (`tv`) | a flicker, the screen squeezes to a flaring line and a pulsing dot, then powers back on with a small bounce |
| Soft eyelids (`eyelids`) | curved lids with lashes droop, lift, then blink shut from the screen edges and settle open |
| Eye icons (submenu) | cartoon, line, cute, pixel and dot eyes, one or two (Number of eyes menu): pop in, look left and right, blink with squash and stretch, wind up and leave. Dot eyes (`dots`) ripple in from the centre, zip shut and scatter |

With reduced motion turned on in the system, every animation falls back to fades.

## Run from source

```sh
pnpm install
pnpm tauri dev                  # run the app (tray icon appears)
pnpm tauri build --no-bundle    # optimized binary: src-tauri/target/release/blink
```

Launching the app a second time doesn't start a second copy; it opens the settings window of the
one already running. Debug logs: `RUST_LOG=blink_lib=debug pnpm tauri dev`.

## Make the packages

With podman or docker:

```sh
packaging/linux/build.sh    # .deb, .rpm and AppImage → packaging/linux/out/
packaging/linux/test.sh     # installs them on clean systems and checks that reminders play
```

They are built on Ubuntu 22.04, because a program doesn't start on systems older than the one it was built on.

To publish a version: raise it in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, write
`docs/releases/v<version>.md`, commit, then push a tag with the same name (`v<version>`). GitHub builds and tests the packages and
prepares a draft release ([`release.yml`](.github/workflows/release.yml)); publish it on the Releases page.

## Tune or add animations

```sh
pnpm dev    # then open http://localhost:1420/preview.html
```

The preview page plays any animation over sample text (light or dark) and hot-reloads on save.
Set `"speed": 0.1` in the options box to watch in slow motion.

To add, remove or change an animation, see
[`src/overlay/animations/README.md`](src/overlay/animations/README.md). In short, each animation is
one file (plus optional CSS) in that folder, built from the shared kit in `animations/kit/`.
List it in `animations/index.ts`, and the tray menu, settings window and settings file pick it up
automatically. Then make its picture for the settings window:

```sh
pnpm thumbs             # all animations → public/thumbs/<id>.webp
pnpm thumbs cat@0.4     # one, at a moment chosen by hand (0 = start, 1 = end)
```

This needs Playwright with Chromium, which isn't a dependency of the project: set
`PLAYWRIGHT_MODULE` (path to the package) and `CHROMIUM_PATH` (browser) if they aren't found. An
animation without a picture shows only its name. The settings page itself needs the running app for
its data, so work on it with `pnpm tauri dev`.

## Architecture

```
src-tauri/src/
  lib.rs           app setup, shared AppState
  scheduler.rs     one async task, sleeps to the next deadline; tray commands wake it.
                   Also decides when the overlay page is loaded and unloaded.
                   Detects resume from sleep and restarts the countdown (no burst).
  overlay.rs       one hidden, transparent, click-through, non-focusable window,
                   created once; show → play request → page reports done → hide.
                   Its page is loaded for a reminder (about 0.3 s, still hidden) and
                   unloaded 5 s after it, to save memory; it stays loaded if the
                   next reminder is less than 15 s away.
                   A watchdog (30 s, longer for slow `speed`) hides it if the page
                   never answers; late answers from older runs are ignored.
  control.rs       changes and saves settings, for the tray and the settings window alike;
                   the window (created on open, destroyed on close) and its commands,
                   which check everything the page sends
  tray.rs          open settings, blink now, skip, pause, pause 30 min, interval, start at login
  settings.rs      versioned JSON, atomic writes, defaults for missing fields
  platform/        everything OS-specific, behind a few functions:
    linux.rs       Wayland → overlay via XWayland; GTK no-focus hints;
                   idle via ext-idle-notify-v1; screen lock via logind
    fallback.rs    Windows/macOS placeholder (runs, no idle/lock detection yet)
src/overlay/
  main.ts          overlay page: waits for play events, no timers or loops
  overlay.css      the stage and what all drawings share; an animation adds its own CSS if needed
  animations/      one file per animation + registry (index.ts) + shared kit/ (see its README)
  preview.ts       browser playground
src/settings/      the settings window (settings.html)
  main.ts          wires everything together
  store.ts         last state from Rust + edits not confirmed yet; debounce, order, errors
  bridge.ts        the only file that calls Rust
  customize.ts     builds an animation's controls from its `defaults` and `menus`
  values.ts        labels, slider ranges, colors, durations; all by option name
  controls.ts      slider, switch, choice, position, color
  preview/         the preview iframe (settings-preview.html): a 1600x900 sample desktop, scaled
```

Each window may only call its own commands: `src-tauri/build.rs` lists them all, and
`src-tauri/capabilities/` says which window gets which.

## Measured (release build, KDE Wayland, Intel UHD 630)

- Binary 5.6 MB; about 68 KB of JavaScript (gzipped) for all the animations.
- CPU: ~0.37 CPU-seconds per minute at a 20 s interval (≈0.6 % of one core), nearly all during
  animations; ~0 while waiting.
- Memory (PSS, software-rendered test session, 1600x900): about 75-85 MB while waiting, of which WebKit's
  network process is 13 MB; about 220-235 MB for the ~10 s around a reminder, when the overlay page is
  loaded. Keeping the page loaded all the time took about 250 MB in that session. On a real screen with
  a GPU: about 147 MB while waiting and 260 MB while playing, instead of 320 MB all the time. Only about
  42 MB of those 147 are Blink's own data; the rest is mostly graphics drivers, which Linux drops from memory
  when it needs the room. The price is CPU time: about 1 CPU-second more per reminder in that session (4.5
  instead of 3.4 per minute at a 60 s interval). With an interval under about 25 s the page stays loaded.

## Roadmap

1. **Reduce memory further**, if it matters: what is left is GTK, WebKit and graphics libraries in the
   app itself. Going lower means drawing the overlay natively (Rust + GPU), with this web preview as
   the authoring tool. Tried without effect: WebKit's minimal cache model, turning off unused
   features, `malloc_trim`. Turning off hardware acceleration draws nothing here.
2. Native Wayland overlay via layer-shell (KDE, Sway, Hyprland); keep XWayland for GNOME.
3. One overlay per monitor.
4. Windows and macOS platform modules, with installers; signed packages and updates; Flatpak.
5. Optional smart mode: local webcam blink detection.

## License

Copyright (C) 2026 The Blink authors. Blink is free software: you can use, change and share it under the
[GNU General Public License](LICENSE), version 3 or any later version. It comes without any warranty.
