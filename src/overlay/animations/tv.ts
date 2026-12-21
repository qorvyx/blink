import type { BlinkAnimation } from "./types";
import { EASE, Scene, choiceMenu, clamp, div, fadeTrack } from "./kit";
import "./tv.css";

export interface TvOptions {
  /** How dark the closing screen gets (0–1). */
  darkness: number;
  /** Color of the glowing line and dot. */
  glowColor: string;
  speed: number;
}

/**
 * The old TV switching off and on: the screen squeezes shut to a glowing
 * line, the line shrinks to a dot, then everything opens again, like an eye.
 * The overlay can't squeeze the real desktop, so two dark panels close over
 * it while the line glows in the middle.
 */
export const tv: BlinkAnimation<TvOptions> = {
  id: "tv",
  name: "Old TV",
  defaults: { darkness: 0.55, glowColor: "#e9f4ff", speed: 1 },
  menus: [choiceMenu("Strength", "darkness", [["Subtle", 0.3], ["Medium", 0.55], ["Strong", 0.8]])],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const total = s.t(1500);
    // Times below are fractions of the whole: f(0.5) = halfway.
    const f = (x: number) => x * total;

    const layer = s.add(div("tv"));
    layer.style.setProperty("--tv-glow", o.glowColor);
    layer.style.setProperty("--tv-dark", String(clamp(o.darkness, 0, 1)));
    const part = (cls: string) => div(cls, layer);
    const flash = part("tv-flash");
    const panels = [part("tv-panel tv-top"), part("tv-panel tv-bottom")];
    const line = part("tv-line");
    const dot = part("tv-dot");

    if (reducedMotion) {
      for (const p of panels) s.animate(p, fadeTrack(f(0.3), f(0.6), total));
      return s.run(total);
    }

    // Flicker 0–.08: a power surge before switching off (and again at .69 on the way back).
    s.animate(flash, [
      [0, { opacity: 0 }], [f(0.02), { opacity: 0.14 }], [f(0.035), { opacity: 0.03 }], [f(0.05), { opacity: 0.1 }], [f(0.08), { opacity: 0 }],
      [f(0.66), { opacity: 0 }], [f(0.69), { opacity: 0.12 }, EASE.out], [f(0.78), { opacity: 0 }],
    ]);
    // Panels close .06–.26, open .7–.86, then bounce a little until .97.
    for (const p of panels) {
      s.animate(p, [
        [0, { transform: "scaleY(0)", opacity: 1 }],
        [f(0.06), { transform: "scaleY(0)", opacity: 1 }, "cubic-bezier(.6,0,.9,.4)"],
        [f(0.26), { transform: "scaleY(1)", opacity: 1 }],
        [f(0.7), { transform: "scaleY(1)", opacity: 1 }, EASE.open],
        [f(0.86), { transform: "scaleY(0)", opacity: 1 }, EASE.out],
        [f(0.91), { transform: "scaleY(0.06)", opacity: 1 }, EASE.inOut],
        [f(0.97), { transform: "scaleY(0)", opacity: 1 }],
        [total, { transform: "scaleY(0)", opacity: 0 }],
      ]);
    }
    // Line flares as the panels meet, winds up, shrinks to the dot; later springs back out.
    s.animate(line, [
      [0, { opacity: 0, transform: "scale(1, 1)" }],
      [f(0.22), { opacity: 0, transform: "scale(1, 1)" }],
      [f(0.26), { opacity: 1, transform: "scale(1, 3.5)" }, EASE.out],
      [f(0.32), { opacity: 1, transform: "scale(1, 1)" }, EASE.anticipate],
      [f(0.44), { opacity: 1, transform: "scale(0.004, 1)" }],
      [f(0.46), { opacity: 0, transform: "scale(0.004, 1)" }],
      [f(0.58), { opacity: 0, transform: "scale(0.004, 1)" }],
      [f(0.6), { opacity: 1, transform: "scale(0.004, 1)" }, EASE.back],
      [f(0.7), { opacity: 1, transform: "scale(1, 1.6)" }, EASE.out],
      [f(0.76), { opacity: 0, transform: "scale(1, 1)" }],
      [total, { opacity: 0, transform: "scale(1, 1)" }],
    ]);
    // The dot pops, pulses, and fades as the line takes over again.
    s.animate(dot, [
      [0, { opacity: 0, transform: "scale(1)" }],
      [f(0.42), { opacity: 0, transform: "scale(1)" }, EASE.out],
      [f(0.46), { opacity: 1, transform: "scale(1.7)" }, EASE.inOut],
      [f(0.51), { opacity: 1, transform: "scale(0.85)" }, EASE.inOut],
      [f(0.56), { opacity: 1, transform: "scale(1.2)" }, EASE.in],
      [f(0.61), { opacity: 0, transform: "scale(0.6)" }],
      [total, { opacity: 0, transform: "scale(0.6)" }],
    ]);
    await s.run(total);
  },
};
