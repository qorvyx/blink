# Animations

Each reminder animation is one TypeScript file (plus a CSS file next to it if it needs one) that
exports a `BlinkAnimation`. The Rust app knows nothing about individual animations: when the
overlay page loads it reports the list, and Rust builds the tray menus and the settings file
from it. Adding, removing or changing an animation only touches this folder.

```
animations/
  index.ts          the list (tray order) + checks for common mistakes
  types.ts          BlinkAnimation and OptionMenu
  kit/              building blocks shared by every animation
    scene.ts        Scene: speed, timing, blinks, play everything, clean up
    motion.ts       EASE curves, Key/track, blinkTrack/shutTrack/whileShut/fadeTrack/glanceTrack,
                    repeated(), NATURAL rhythm
    svg.ts          svg(), pivot(), hinge(), hinged(), gradient(), inked(), nextId(), segments(), polyline(), starPath()
    color.ts        mix(), darker(), lighter(), faded(): shades of the user's colours
    layout.ts       div(), place() at a screen spot, pinBottom() on the bottom edge,
                    fitWidth() to keep a big drawing on the screen
    menus.ts        sizeMenu(), positionMenu(), sideMenu(), blinksMenu(), eyeCountMenu(),
                    colorMenu(), choiceMenu()
    math.ts         clamp(), blinkCount(), eyeCount(), n1(), seeded() (repeatable random numbers)
  tv.ts  tv.css             one file per animation, with its CSS if it needs any
  cat.ts, peek.ts, owl.ts, moth.ts, frog.ts        creatures
  peacock.ts, snail.ts, octopus.ts, chameleon.ts   more creatures
  dragon-eye.ts, eclipse.ts, flower.ts, shell.ts, night-house.ts   big drawn scenes
  dark-eyes.ts, dots.ts, eyelids.ts
  break.ts  break.css       the longer animation of a break; not in the list, so nobody picks it
  eyes/             the "Eye icons" group: one engine, many styles (`dots.ts` is in the
                    group too, but has its own timeline)
    engine.ts       entrance, look-around, blinks, exit, and the Size, Number of eyes,
                    Position and Colors menus
    shapes.ts       shared eye geometry
    styles/         one file per style: only draws one eye
```

Try changes in the browser: `pnpm dev`, then open http://localhost:1420/preview.html. Edits
reload there at once. Set `"speed": 0.25` in the options box to watch in slow motion, and tick
*Reduced motion* and *Dark page* to check those cases. Problems found by the checks in
`index.ts` show up in the browser console.

## Add an animation

1. Copy the smallest close match (`tv.ts` for full-screen effects, `peek.ts` for a character,
   or a file in `eyes/styles/` for a new eye icon) to a new file and change its `id` (lowercase
   words joined by dashes, e.g. `sleepy-moon`) and `name` (shown in the tray).
2. Add it to the `list` in `index.ts`. Its place in the list is its place in the tray menu.
3. Restart the app. The new animation appears in the Animation menu, and its options are written
   to the settings file with their defaults.
4. Run `pnpm thumbs <id>` for its picture in the settings window. If it shows a bad moment, set `pictureAt` (0–1 of its length).

The shape of an animation:

```ts
import type { BlinkAnimation } from "./types";
import { Scene, blinkTrack, clamp, fadeTrack, place, positionMenu, sizeMenu, svg, type Position } from "./kit";
import "./sleepy-moon.css"; // optional

export interface MoonOptions {
  position: Position;
  size: number;   // px
  blinks: number;
  speed: number;  // 1 = normal; every animation has it
}

export const moon: BlinkAnimation<MoonOptions> = {
  id: "sleepy-moon",
  name: "Sleepy moon",
  defaults: { position: "top-right", size: 160, blinks: 1, speed: 1 },
  menus: [sizeMenu("size", [100, 160, 240, 340]), positionMenu()],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s; // t(ms) = a design time, scaled by the speed option
    const art = s.add(svg("svg", { viewBox: "0 0 100 100" }, [/* drawing */]));
    art.style.width = `${clamp(o.size, 40, 800)}px`;
    place(art, o.position);

    const IN = t(300);
    const bs = s.beats(IN + t(200), o.blinks); // 1–3 natural blinks, scaled to the speed
    const OUT = bs[bs.length - 1].done + t(200);
    const total = OUT + t(300);

    animate(art, fadeTrack(IN, OUT, total));
    if (!reducedMotion) {
      // animate(eyelid, blinkTrack(bs, open, closed, anticipation, overshoot));
    }
    await s.run(total); // plays everything, then removes what was added
  },
};
```

Rules that keep it smooth and safe:

- **Animate only `transform` and `opacity`.** The GPU does that work and the CPU stays idle.
  `filter` and `box-shadow` are fine as fixed styles, but don't animate them.
- **Use `t()` for every duration** (and `s.beats()` for blinks), so the `speed` option works.
- **The stage is one monitor**, and several can play at once in the same page. For sizes relative to the screen
  use `cqw` and `cqh` or `stage.clientWidth`, never `vw`, `vh` or `window.innerWidth`.
- **Put everything on the stage with `s.add()`** and end with `await s.run(total)`. The stage must
  be empty when `play` returns, and `Scene` guarantees that once `run()` has started, even if something throws.
- **Honour `reducedMotion`:** replace movement with short fades.
- **Stay readable on light and dark screens:** give drawings a light rim, a dark outline or a
  halo (see `inked()` and the cat's `rimColor`).
- **Make SVG parts rotate and scale around themselves** with `pivot(el, "50% 100%")`;
  otherwise they turn around the corner of the whole drawing. When the turning point is a joint
  (a petal's base, the foot of a stem), use `hinge(el, x, y)`, or `hinged(x, y, parts)` and animate its `move`.
- **Times are in ms.** Keys are `[ms, values, easing]`, and order doesn't matter: `track()` sorts
  them and holds the first and last values. For lively motion, use `EASE.back` (overshoot),
  `EASE.anticipate` (pull back first), and `blinkTrack(..., antic, over)` (squint before and
  overshoot after a blink).
- **The whole animation should stay under about 10 s.** The app hides the overlay after 30 s
  if a page never reports back.

## Add an eye icon style

Create `eyes/styles/<name>.ts` with
`eyeAnimation({ id, name, mode, haloColor, defaults, colors, build })`. `colors` lists the palettes
of the Colors menu, and `build` draws one eye in an SVG and returns
`{ el, open, closed, pupil?, brow?, glance? }`. The engine
does the rest: one or two eyes, size, position, entrance, look-around, blinks and exit.
`mode: "squash"` squeezes the open drawing shut, and `"frames"` swaps whole frames
(`open`, `half`, `closed`) like pixel art. Then add it to `index.ts`.

## Add an option, or a tray menu for one

1. Add the field to the options interface and to `defaults`. Rust adds it to users' settings
   files on the next start.
2. For a quick choice in the tray, add a menu: `sizeMenu("size", [s, m, l, xl])`,
   `choiceMenu("Position", "side", [["Bottom left", "left"], …])` or `eyeCountMenu()`. The tray
   shows an animation's menus while that animation is selected. Keep it to four menus at most.

The settings window builds its controls from `defaults` and `menus`: a colour gets a colour field, a
number a slider, a boolean a switch, and `position` or `side` a small screen with its spots (with or
without a menu). Any other text option with fixed choices becomes a row of buttons; it needs a
`choiceMenu`, because that is the only place its choices are listed. Use these names, so every animation offers the same
thing in the same way:

| Option | Meaning |
| --- | --- |
| `position` | one of the seven spots of `place()`; menu: `positionMenu()` |
| `side` | `left`, `center` or `right` on the bottom edge; menu: `sideMenu()` |
| `size` | width in px (`eyeSize` in the eye icons) |
| `count` | how many eyes or characters, 1–2 |
| `blinks` | 1–3; menu: `blinksMenu()` |
| `darkness`, `opacity` | 0–1 |
| `somethingColor` | a colour: hex, or `rgba()` if it has transparency |
| `stars`, `pollen`, `lashes`, … | booleans for extras, named after what they show |
| `speed` | 1 = normal; required |

**Palettes.** `colorMenu([["Tuxedo", { furColor: …, eyeColor: … }], …])` makes the "Colors" menu,
where one pick sets several options. The first palette repeats the defaults, and all palettes set
the same options, so nothing is left over from the previous pick. Derive shadows and highlights
with `darker()` and `lighter()` instead of fixed colours, so any palette stays consistent.

Renaming an option drops users' saved value: the old key is removed and the new one starts
at its default.

## Remove an animation

Delete its line in `index.ts`, then its `.ts` file, and its `.css` file if it has one. Users who had it selected fall
back to `DEFAULT_ANIMATION`, and its options are removed from their settings file
automatically. If another animation replaces it, send them there instead, in `migrate` in
`src-tauri/src/settings.rs`.

## Change an animation

Everything about one animation is in its own file: its drawing, its timeline (a block of
named times near the top of `play`, in ms at speed 1) and its defaults. Adjust the times or
keys and watch the result in the preview page.
