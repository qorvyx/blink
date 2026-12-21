// Shared engine for every eye style: placement, one or two eyes, entrance
// and exit, a look around, and the blinks. A style only draws one eye (see styles/).

import type { BlinkAnimation, OptionMenu } from "../types";
import { EASE, Scene, blinkTrack, clamp, div, eyeCountMenu, fadeTrack, glanceTrack, place, shutTrack, sizeMenu, type Beat, type Key, type Position } from "../kit";
import "./eyes.css";

export interface BaseEyeOptions {
  /** Where the eyes appear. */
  position: Position;
  /** Width of one eye in px. */
  eyeSize: number;
  /** One or two eyes. */
  count: number;
  /** Blinks per reminder (1–3). */
  blinks: number;
  /** Glance left and right before blinking. */
  lookAround: boolean;
  /** Shadow/glow around the eyes (transparent to turn off). */
  haloColor: string;
  /** Speed multiplier: 1 = natural blink. */
  speed: number;
}

/** What a style draws for one eye. */
export interface EyeParts {
  el: SVGSVGElement;
  /** Shown while open. */
  open: SVGElement;
  /** "squash": shown while closed. "frames": the closed frame. */
  closed: SVGElement;
  /** "frames" only: the in-between frame. */
  half?: SVGElement;
  /** Inside `open`: the part that looks left and right (iris and pupil). */
  pupil?: SVGElement;
  /** How far the pupil travels when glancing, in viewBox units. */
  glance?: number;
}

export interface EyeStyle<S extends object> {
  id: string;
  name: string;
  /**
   * squash: the open eye squeezes shut (squash and stretch) and the closed
   * drawing takes over. frames: open → half → closed swaps, like pixel art.
   */
  mode: "squash" | "frames";
  /** CSS filter for the halo; defaults to a soft shadow. */
  filter?: string;
  haloColor: string;
  defaults: S;
  build(o: BaseEyeOptions & S): EyeParts;
}

// Timeline at speed 1, in ms.
const ENTER = 420, LOOK = 720, TAIL = 220, EXIT = 340;
/** Eye widths for the Size menu: Small, Medium, Large, Extra large. */
const EYE_SIZES: [number, number, number, number] = [54, 90, 135, 200];
const SOFT_SHADOW = "drop-shadow(0 0 1.5px var(--halo)) drop-shadow(0 2px 10px var(--halo))";

/** What a caller can change about the animation built from a style. */
export interface EyeAnimationOverrides<S extends object> {
  id?: string;
  name?: string;
  /** Tray submenu; null lists it at the top level of the Animation menu. */
  group?: string | null;
  defaults?: Partial<BaseEyeOptions & S>;
  menus?: OptionMenu<BaseEyeOptions & S>[];
}

export function eyeAnimation<S extends object>(
  style: EyeStyle<S>,
  over: EyeAnimationOverrides<S> = {},
): BlinkAnimation<BaseEyeOptions & S> {
  return {
    id: over.id ?? style.id,
    name: over.name ?? style.name,
    group: over.group === null ? undefined : (over.group ?? "Eye icons"),
    defaults: {
      position: "center",
      eyeSize: EYE_SIZES[1],
      count: 2,
      blinks: 2,
      lookAround: true,
      haloColor: style.haloColor,
      speed: 1,
      ...style.defaults,
      ...over.defaults,
    } as BaseEyeOptions & S,
    // The cast: S could in theory redefine these keys; it never does.
    menus: over.menus ?? ([sizeMenu<BaseEyeOptions, "eyeSize">("eyeSize", EYE_SIZES), eyeCountMenu<BaseEyeOptions>()] as OptionMenu<BaseEyeOptions & S>[]),

    async play(stage, o, reducedMotion) {
      const s = new Scene(stage, o.speed);
      const { t, animate } = s;
      const count = Math.round(clamp(o.count, 1, 2));
      const size = clamp(o.eyeSize, 24, 600);

      const row = div("eyes-row");
      row.style.gap = `${size * 0.22}px`;
      row.style.setProperty("--halo", o.haloColor);
      row.style.filter = style.filter ?? SOFT_SHADOW;
      place(row, o.position);
      const eyes = Array.from({ length: count }, () => style.build(o));
      for (const e of eyes) {
        e.el.classList.add("eye");
        e.el.style.width = `${size}px`;
        row.append(e.el);
      }
      s.add(row);

      const look = o.lookAround && !reducedMotion && eyes[0].pupil ? t(LOOK) : t(180);
      const bs = s.beats(t(ENTER) + look, o.blinks);
      const leave = bs[bs.length - 1].done + t(TAIL);
      const total = leave + t(EXIT);
      const frames = style.mode === "frames";
  
      // The row: pops in past full size and settles, dips a little with every
      // blink (the head nods with the lids), winds up, then shrinks away.
      if (reducedMotion) {
        animate(row, fadeTrack(t(ENTER), leave, total));
      } else {
        const dip = size * 0.05;
        const pose = (y: number, s: number, o = 1): Keyframe => ({ opacity: o, transform: `translateY(${y}px) scale(${s})` });
        const pop = frames ? "steps(4, end)" : EASE.back;
        const keys: Key[] = [
          [0, pose(dip * 2, 0.4, 0), pop],
          [t(ENTER), pose(0, 1)],
        ];
        for (const b of bs) {
          keys.push([b.at, pose(0, 1), EASE.close], [b.shut, pose(dip, 1)], [b.reopen, pose(dip, 1), EASE.back], [b.done, pose(0, 1)]);
        }
        keys.push(
          [leave, pose(0, 1), frames ? "steps(2, end)" : EASE.out],
          [leave + t(EXIT) * 0.3, pose(-dip * 0.6, 1.06), frames ? "steps(3, end)" : EASE.in],
          [total, pose(dip, 0.3, 0)],
        );
        animate(row, keys);
      }

      for (const e of eyes) {
        // Look left, then right, then back, before the first blink.
        if (e.pupil && look > t(400)) {
          animate(e.pupil, glanceTrack(t(ENTER + 60), look - t(120), e.glance ?? 10, frames ? "steps(1, end)" : EASE.inOut));
        }

        if (reducedMotion) {
          // A gentle crossfade between the open and closed drawings.
          animate(e.open, blinkTrack(bs, { opacity: 1 }, { opacity: 0 }));
          animate(e.closed, shutTrack(bs));
        } else if (!frames) {
          // Squash and stretch: a slight squint first, the eye widens as it
          // shuts, and it opens a touch too far before settling.
          animate(e.open, blinkTrack(
            bs,
            { transform: "scale(1, 1)", opacity: 1 },
            { transform: "scale(1.1, 0.08)", opacity: 0 },
            { transform: "scale(0.98, 0.86)", opacity: 1 },
            { transform: "scale(0.97, 1.08)", opacity: 1 },
          ));
          animate(e.closed, shutTrack(bs, { opacity: 1, transform: "scale(1.08, 1)" }, { opacity: 0, transform: "scale(1, 1)" }));
        } else {
          // Frames: hard swaps, no tweening. Half on the way in and out.
          const swap = (el: SVGElement | undefined, spans: (b: Beat) => [number, number][], base: number) => {
            if (!el) return;
            const keys: Key[] = [[0, { opacity: base }, "step-end"]];
            for (const b of bs) {
              for (const [from, to] of spans(b)) keys.push([from, { opacity: 1 - base }, "step-end"], [to, { opacity: base }, "step-end"]);
            }
            animate(el, keys);
          };
          const mid = (a: number, b: number) => a + (b - a) / 2;
          swap(e.open, (b) => [[b.at, mid(b.reopen, b.done)]], 1);
          swap(e.half, (b) => [[b.at, b.shut], [b.reopen, mid(b.reopen, b.done)]], 0);
          swap(e.closed, (b) => [[b.shut, b.reopen]], 0);
        }
      }

      await s.run(total);
    },
  };
}
