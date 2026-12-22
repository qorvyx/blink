<div align="center">

<img src="docs/images/logo.svg" width="128" height="128" alt="Blink logo: an eye blinking">

# Blink

**Gentle on-screen reminders to blink, for people who work at a screen.**

[![Latest release](https://img.shields.io/github/v/release/qorvyx/blink?color=7a5ca3)](https://github.com/qorvyx/blink/releases/latest)
[![Release build](https://img.shields.io/github/actions/workflow/status/qorvyx/blink/release.yml?label=build)](https://github.com/qorvyx/blink/actions/workflows/release.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-7a5ca3)](LICENSE)
![Platform: Linux](https://img.shields.io/badge/platform-Linux-7a5ca3)

[Install](#install) · [Settings](#settings) · [Animations](#animations) · [Development](docs/development.md)

</div>

![A cat, a pair of cartoon eyes, an owl, a frog and a flower take turns blinking over a desktop](docs/images/demo.webp)

People blink much less when they look at a screen, and their eyes dry out. Blink lives in the system tray and
plays a short animation from time to time. You see it, you blink, and you carry on working.

## Features

- **Never in the way.** Clicks go straight through the animation, and it never takes the keyboard or sends a notification.
- **22 animations**, from a cat's slow blink to a dragon's eye, each with its own size, position, colors and speed.
- **Live preview.** Every change plays at once in the settings window.
- **Your rhythm.** A reminder every 5 seconds to every hour. Skip one, pause for 30 minutes, or pause until you resume.
- **Considerate.** It waits while you are away or the screen is locked, and follows the system's reduced motion setting.
- **Private.** No account and no tracking.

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

**Requirements:** a 64-bit PC (x86_64) with a Linux system from about 2022 or later. GNOME hides tray icons: install the
"AppIndicator and KStatusNotifierItem Support" extension (Ubuntu has it already), or launch Blink a second time to
open its settings.

**Status:** developed and used on Fedora with KDE Plasma (Wayland). For every release, the packages are installed on
Debian, Ubuntu, Fedora, openSUSE and Arch and checked automatically. With several monitors, the animation shows on the main one.
Windows and macOS are [planned](docs/development.md#roadmap).

## Settings

Open them from the tray menu (*Open settings*), or by launching Blink again. Changes apply and save at once; *Blink now* plays
the animation on the real screen. The tray menu has the quick choices too: the animation, its main options and the interval.

<details>
<summary>Editing the settings file by hand</summary>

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

</details>

## Animations

![All 22 animations](docs/images/animations.webp)

<details>
<summary>What each one does</summary>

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

</details>

## Contributing

Bug reports and ideas are welcome in the [issues](https://github.com/qorvyx/blink/issues). To build Blink, add an animation
or make the packages, see the [development guide](docs/development.md).

## License

Copyright (C) 2026 The Blink authors. Blink is free software: you can use, change and share it under the
[GNU General Public License](LICENSE), version 3 or any later version. It comes without any warranty.
