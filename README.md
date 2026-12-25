<div align="center">

<p><img src="docs/images/banner.svg" width="100%" alt="Blink: gentle on-screen reminders to blink"></p>

[![Latest release](https://img.shields.io/github/v/release/qorvyx/blink?color=7a5ca3)](https://github.com/qorvyx/blink/releases/latest)
[![Release build](https://img.shields.io/github/actions/workflow/status/qorvyx/blink/release.yml?label=build)](https://github.com/qorvyx/blink/actions/workflows/release.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-7a5ca3)](LICENSE)
![Platform: Linux](https://img.shields.io/badge/platform-Linux-7a5ca3)

[Install](#install) · [Settings](#settings) · [Development](docs/development.md)

</div>

<img src="docs/images/demo.webp" width="100%" alt="A cat, a pair of cartoon eyes, an owl, a frog and a flower take turns blinking over a desktop">

People blink much less when they look at a screen, and their eyes dry out. Blink lives in the system tray and
plays a short animation from time to time. You see it, you blink, and you carry on working.

## Features

- **Never in the way.** Clicks go straight through the animation, and it never takes the keyboard or sends a notification.
- **22 animations**, from a cat's slow blink to a dragon's eye, each with its own size, position, colors and speed.
- **Live preview.** Every change plays at once in the settings window.
- **On every monitor.** The animation plays on all your screens at once.
- **Your rhythm.** One reminder a minute to start with. Pick anything from 10 seconds to 1 hour in the tray menu, skip one, or pause for a while.
- **Considerate.** It waits while you are away or the screen is locked, and follows the system's reduced motion setting.
- **Smart mode**, if you want it: reminders that wait until you stop typing, stay quiet during calls and videos, come more often in long sessions, and a longer break to look into the distance. Only the fresh countdown when you come back is on from the start.
- **Counts your blinks**, if you want it: with the webcam, Blink reminds you as soon as you haven't blinked for a few seconds, and leaves you alone while you do. Off until you turn it on.
- **Private.** No account and no tracking. Camera pictures are looked at only on your PC and only in memory; they are never saved or sent. Blink goes online only to download the face model for counting blinks, once, after you turn that on.

![The settings window: a live preview, the animations to choose from, and their options](docs/images/settings.webp)

## Install

Download the file for your system from the [latest release](https://github.com/qorvyx/blink/releases/latest), then
run the command in the folder where you saved it.

| System | File | Command |
|---|---|---|
| Debian 12+, Ubuntu 22.04+, Mint 21+ | `.deb` | `sudo apt install ./Blink_*_amd64.deb` |
| Fedora | `.rpm` | `sudo dnf install ./Blink-*.x86_64.rpm` |
| openSUSE | `.rpm` | `sudo zypper install --allow-unsigned-rpm ./Blink-*.x86_64.rpm` |
| Arch and others | `.AppImage` | `chmod +x Blink_*.AppImage && ./Blink_*.AppImage` |

Start Blink from the app menu, then turn on *Start at login* in its tray menu.

### Requirements

- **System:** Linux from about 2022 or later, on a 64-bit PC (x86_64).
- **GNOME:** it hides tray icons. Install the
  [AppIndicator and KStatusNotifierItem Support](https://extensions.gnome.org/extension/615/appindicator-support/)
  extension; Ubuntu already has it. Without it, launch Blink a second time to open its settings.

## Settings

Open them from the tray menu (*Open settings*), or by launching Blink again. Changes apply and save at once; *Blink now* plays
the animation on the real screen. The tray menu has the quick choices too: how often to remind you, the animation and its main options.

<details>
<summary>Editing the settings file by hand</summary>

To edit the file by hand: tray menu → *Edit settings file*, then *Reload settings*.
If the file has a mistake, *Reload settings* keeps the current settings and leaves the file
as it is. At startup, a file that can't be read or parsed is moved to `settings.json.bad`
and the defaults are used, so your edits are never lost.

On Linux the file is `~/.config/app.blinkreminder.desktop/settings.json`:

| key | meaning |
|---|---|
| `interval_secs` | seconds between reminders (5–3600, default 60) |
| `animation` | an id from the [list of animations](docs/development.md#animations) |
| `rotate` | play a different favorite each time instead of `animation` |
| `favorites` | the animation ids to rotate through; empty means all of them |
| `animation_options` | one object per animation id. Every option is written into the file on startup with its default, so all knobs are visible, e.g. `size`, `position`, `blinks`, colors and `speed`. Options that no longer exist are removed from the file automatically |
| `pause_when_idle` | skip reminders while you're away |
| `idle_after_secs` | how long without input counts as away |
| `quiet_hours` | no reminders between `quiet_from` and `quiet_to` |
| `quiet_from`, `quiet_to` | local time on a 24-hour clock, default `"22:00"` and `"08:00"`; may run over midnight |
| `smart` | smart mode, see below; every switch but `fresh_start` is `false` by default |

Inside `smart`:

| key | meaning |
|---|---|
| `wait_for_pause` | not recommended, since you blink least when you're busy: a due reminder waits until you stop typing and moving the mouse for 3 seconds; at most 5 minutes |
| `quiet_in_calls` | not recommended either: no reminders while an app keeps the screen on, or while Do Not Disturb is on |
| `fresh_start` | the countdown starts again when you come back after being away for `idle_after_secs` and at least as long as the interval (or 5 minutes, if that is shorter) |
| `long_sessions` | after 30 minutes at the screen the interval slowly shrinks, to two thirds after 2 hours; 5 minutes without input start a new session |
| `break_reminder` | show a longer animation, the break, from time to time |
| `break_every_secs` | seconds at the computer between breaks (300–3600, default 1200) |
| `break_secs` | how long a break is (10–60, default 20), or 300 for a break away from the screen: then a 20-second animation tells you when to go |
| `count_blinks` | count your blinks with the webcam, and remind you as soon as there is none for too long (see `blinks_per_minute`). The interval is then only used when the camera can't see your eyes. The camera, and its light, is on while you're at the computer; while it sees your face, you don't count as away, even without keyboard or mouse. It goes off when no reminder may come, say in quiet hours, behind a locked screen or in a call. It is let go when another program opens it |
| `blinks_per_minute` | how often you want to blink at least (5–20, default 10): a reminder comes after a minute divided by this without a blink, so after 6 seconds with 10 |

A break of 20 seconds every 20 minutes is commonly recommended by eye-care organizations, but the evidence that it helps is limited. Blink is not a medical device.

Counting blinks needs a webcam that offers uncompressed (YUYV) pictures, as most do. The two models it uses, 5 MB together,
are downloaded when they are first needed, to `~/.local/share/app.blinkreminder.desktop/models/`: [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) finds the face (MIT license),
and [MediaPipe Face Mesh](https://huggingface.co/fernandotonon/QtMeshEditor-facemesh-onnx) finds the eyelids (Apache-2.0).

</details>

## Contributing

Bug reports and ideas are welcome in the [issues](https://github.com/qorvyx/blink/issues). To build Blink, add an animation
or make the packages, see the [development guide](docs/development.md).

## License

Copyright (C) 2026 The Blink authors. Blink is free software: you can use, change and share it under the
[GNU General Public License](LICENSE), version 3 or any later version. It comes without any warranty.
