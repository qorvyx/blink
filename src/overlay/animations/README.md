# Animations

Each reminder animation is one TypeScript file (plus an optional CSS file next to it) that
exports a `BlinkAnimation`. The Rust app knows nothing about individual animations: when the
overlay page loads it reports the list, and Rust builds the tray menus and the settings file
from it. Adding, removing or changing an animation only touches this folder.

```
animations/
  index.ts          the list (tray order) + checks for common mistakes
  types.ts          BlinkAnimation and OptionMenu
  kit/              building blocks shared by every animation
    scene.ts        Scene: speed, timing, blinks, play everything, clean up
    motion.ts       EASE curves, Key/track, blinkTrack/shutTrack/fadeTrack/glanceTrack, NATURAL rhythm
    svg.ts          svg(), pivot(), inked(), nextId(), segments()
    layout.ts       div(), place() at a screen spot, pinBottom() on the bottom edge
    menus.ts        sizeMenu(), choiceMenu(), eyeCountMenu()
    math.ts         clamp(), blinkCount()
  cat.ts  cat.css           one file (and its CSS) per animation
  peek.ts peek.css
  dark-eyes.ts …, tv.ts …, dots.ts …, eyelids.ts …
  eyes/             the "Eye icons" family: one engine, many styles
    engine.ts       entrance, look-around, blinks, exit, Size + Number of eyes menus
    shapes.ts       shared eye geometry
    one-eye.ts      "One eye", a top-level entry built from the cartoon style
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

The shape of an animation:

```ts
import type { BlinkAnimation } from "./types";
import { Scene, blinkTrack, clamp, fadeTrack, place, sizeMenu, svg, type Position } from "./kit";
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
  menus: [sizeMenu("size", [100, 160, 240, 340])],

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
- **Put everything on the stage with `s.add()`** and end with `await s.run()`. The stage must
  be empty when `play` returns, and `Scene` guarantees that even if something throws.
- **Honour `reducedMotion`:** replace movement with short fades.
- **Stay readable on light and dark screens:** give drawings a light rim, a dark outline or a
  halo (see `inked()` and the cat's `rimColor`).
- **Make SVG parts rotate and scale around themselves** with `pivot(el, "50% 100%")`;
  otherwise they turn around the corner of the whole drawing.
- **Times are in ms.** Keys are `[ms, values, easing]`, and order doesn't matter: `track()` sorts
  them and holds the first and last values. For lively motion, use `EASE.back` (overshoot),
  `EASE.anticipate` (pull back first), and `blinkTrack(..., antic, over)` (squint before and
  overshoot after a blink).
- **The whole animation should stay under about 10 s.** The app hides the overlay after 30 s
  if a page never reports back.

## Add an eye icon style

Create `eyes/styles/<name>.ts` with `eyeAnimation({ id, name, mode, haloColor, defaults, build })`.
`build` draws one eye in an SVG and returns `{ el, open, closed, pupil?, glance? }`. The engine
does the rest: one or two eyes, size, position, entrance, look-around, blinks and exit.
`mode: "squash"` squeezes the open drawing shut, and `"frames"` swaps whole frames
(`open`, `half`, `closed`) like pixel art. Then add it to `index.ts`.

## Add an option, or a tray menu for one

1. Add the field to the options interface and to `defaults`. Rust adds it to users' settings
   files on the next start.
2. For a quick choice in the tray, add a menu: `sizeMenu("size", [s, m, l, xl])`,
   `choiceMenu("Position", "side", [["Bottom left", "left"], …])` or `eyeCountMenu()`. The tray
   shows an animation's menus while that animation is selected.

Renaming an option drops users' saved value: the old key is removed and the new one starts
at its default.

## Remove an animation

Delete its line in `index.ts`, then its `.ts` and `.css` files. Users who had it selected fall
back to `DEFAULT_ANIMATION`, and its options are removed from their settings file
automatically.

## Change an animation

Everything about one animation is in its own file: its drawing, its timeline (a block of
named times near the top of `play`, in ms at speed 1) and its defaults. Adjust the times or
keys and watch the result in the preview page.
