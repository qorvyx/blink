# Development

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

To publish a version: raise it in `package.json`, `src-tauri/Cargo.toml` (then run `cargo check` there, for `Cargo.lock`) and `src-tauri/tauri.conf.json`, write
`docs/releases/v<version>.md`, commit, then push a tag with the same name (`v<version>`). GitHub builds and tests the packages and
prepares a draft release ([`release.yml`](../.github/workflows/release.yml)); publish it on the Releases page.

## Change the logo

Edit `app-icon.svg`, then run `pnpm tauri icon app-icon.svg` and delete the `android` and `ios` folders it makes in
`src-tauri/icons/`. `docs/images/logo.svg` is the same drawing, blinking, and so is the eye in `banner.svg`.

## Tune or add animations

```sh
pnpm dev    # then open http://localhost:1420/preview.html
```

The preview page plays any animation over sample text (light or dark) and hot-reloads on save.
Set `"speed": 0.1` in the options box to watch in slow motion.

To add, remove or change an animation, see
[`src/overlay/animations/README.md`](../src/overlay/animations/README.md). In short, each animation is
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

## Architecture

```
src-tauri/src/
  lib.rs           app setup, shared AppState
  scheduler.rs     one async task, sleeps to the next deadline; tray commands wake it.
                   Also decides when the overlay page is loaded and unloaded.
                   Detects resume from sleep and restarts the countdown (no burst).
                   For anything due, in this order: quiet hours, away, locked, calls and videos,
                   skip, wait for a pause (then the checks once more), play.
  overlay.rs       one hidden, transparent, click-through, non-focusable window
                   over all monitors, created once; show → play request → page reports done → hide.
                   Its page is loaded for a reminder (about 0.3 s, still hidden) and
                   unloaded 5 s after it, to save memory; it stays loaded if the
                   next reminder is less than 15 s away.
                   A watchdog (30 s, longer for slow `speed`) hides it if the page
                   never answers; late answers from older runs are ignored.
  rotation.rs      which favorite comes next: a random order in which each plays once per round
  quiet.rs         the time of day, and whether it is in the quiet hours
  smart.rs         smart mode's decisions, without I/O: length of the session, the shorter
                   interval, waiting for a pause, when a break is due
  camera/          counts blinks with the webcam, see "Counting blinks"
  control.rs       changes and saves settings, for the tray and the settings window alike;
                   the window (created on open, destroyed on close) and its commands,
                   which check everything the page sends
  tray.rs          open settings, interval, blink now, skip, pause, pause 30 min, quiet hours,
                   smart mode, animation or rotation, the animation's main options, start at login
  settings.rs      versioned JSON, atomic writes, defaults for missing fields
  platform/        everything OS-specific, behind a few functions:
    linux.rs       Wayland → overlay via XWayland; GTK no-focus hints;
                   idle via ext-idle-notify-v1; screen lock via logind
                   calls and videos: an idle notification that apps can hold back next to one
                   they can't, plus KDE's and GNOME's services; Do Not Disturb over D-Bus
                   (with version 1 of that protocol, input alone isn't reported: while a video
                   plays, you never count as away, so the camera stays on, and "Wait for a
                   pause" waits its full 5 minutes)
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
  camera-view.ts   what the camera sees; with `BLINK_ENV=dev` also the blink test
  customize.ts     builds an animation's controls from its `defaults` and `menus`
  values.ts        labels, slider ranges, colors, durations; all by option name
  controls.ts      slider, switch, choice, position, color
  preview/         the preview iframe (settings-preview.html): a 1600x900 sample desktop, scaled
```

Each window may only call its own commands: `src-tauri/build.rs` lists them all, and
`src-tauri/capabilities/` says which window gets which.

## Counting blinks

`src-tauri/src/camera/`, Linux only. The camera is read by a second process: the same program, started as
`blink --count-blinks <model folder>`. So the memory of the models is free again when it ends, and a crash in it only means normal reminders.

- `supervisor.rs`: a task in Blink itself. The scheduler tells it when blinks should be counted: the switch is on, not paused, not
  away, no quiet hours, and no locked screen, call or the like (looked at once a minute). It downloads the models if they are missing
  (`models.rs`, checked by SHA-256), starts the helper, and stops it by closing its input, so the helper also ends when Blink does.
  After a problem it tries again in 1 minute, then every 5 minutes. The scheduler never waits for any of this.
- While your face is seen, you're not away, even without input: `away()` in `scheduler.rs`, also for the fresh countdown, breaks and long
  sessions.
- `helper.rs`: the second process. It writes one line a second, `{"seen":0.93,"slow":false,"shut":false,"dark":false}` (`slow`: fewer than 9 pictures, too few to count blinks; `shut`: the eyes are kept shut, so no reminder; `dark`: no face, and too little light for one), one right after each blink, `{"blink":7}`, and at the end why it stops, `{"end":"taken"}`.
- `capture.rs`: pictures from the camera (V4L2). It lets go of the camera as soon as another program opens it.
- `face.rs`: YuNet finds the face, MediaPipe Face Mesh the eyelids. `blinks.rs`: what is a blink.
- `gaps.rs`: since when you haven't blinked. After a minute divided by `blinks_per_minute`, the scheduler reminds you (`no_blink()`), and the interval
  doesn't count. After 5 reminders without a single blink the camera must be wrong, and the interval decides until there is one.

The button "See what the camera sees" under Smart mode works while blinks are counted.
It shows the camera's picture, how far the eyes are open and the blinks counted. The camera is on while it's open, whatever the settings say.
Blink then writes `+` to the helper's input (`-` when it closes), and the helper sends every picture after a line of JSON (`View` in `mod.rs`), over the same pipe; they are never saved.
With `BLINK_ENV=dev`, it also has a blink test, which saves numbers about the face, and it works with the switch off.

Without a face, the helper takes about 1% of one CPU core; with one, about 33% and 37 MB. The accuracy test runs the helper's
code over videos in which people labelled every blink ([Eyeblink8 and Talking Face](https://www.blinkingmatters.com/research)); it needs ffmpeg:

```sh
cd src-tauri
BLINK_VIDEOS=<folder> BLINK_MODELS=<folder> cargo test --release camera -- --ignored --nocapture
```

At 15 pictures a second it found 97% of the blinks in Eyeblink8, and 95% of what it found was a blink.
Eyes that stay shut count as one blink after half a second, and no reminder comes until they open (30 seconds at most).

## Measured (release build, KDE Wayland, Intel UHD 630)

- Binary 8.6 MB, of which counting blinks and downloading its models take 2.9 MB; about 68 KB of JavaScript (gzipped) for all the animations.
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
3. Windows and macOS platform modules (macOS needs one window per monitor), with installers; signed packages and updates; Flatpak.
4. Counting blinks on Windows and macOS, and with webcams that only offer compressed pictures.
