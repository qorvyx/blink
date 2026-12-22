import type { BlinkAnimation } from "./types";
import {
  EASE, NATURAL, Scene, blinkTrack, choiceMenu, clamp, colorMenu, delayed, div, eyeCount, eyeCountMenu, hinged, pivot,
  place, shutTrack, sizeMenu, svg, type Key, type Position,
} from "./kit";
import "./dark-eyes.css";

export interface DarkEyesOptions {
  position: Position;
  /** How dark the screen gets (0–1). */
  darkness: number;
  /** Width of the pair of eyes in px. */
  size: number;
  blinks: number;
  /** One or two eyes. */
  count: number;
  glowColor: string;
  /** The darkness itself. */
  shadeColor: string;
  /** A toothy grin that lights up under the eyes and widens as they blink. */
  grin: boolean;
  speed: number;
}

/**
 * Lights out: the screen dims, two glowing eyes wake up in the dark, look
 * around, blink at you, and close again. The boldest style.
 */
export const darkEyes: BlinkAnimation<DarkEyesOptions> = {
  id: "dark-eyes",
  name: "Eyes in the dark",
  defaults: { position: "center", darkness: 0.72, size: 260, blinks: 2, count: 2, glowColor: "#ffe27a", shadeColor: "#050308", grin: false, speed: 1 },
  menus: [
    sizeMenu("size", [170, 260, 380, 540]),
    choiceMenu("Darkness", "darkness", [["Dim", 0.45], ["Dark", 0.72], ["Pitch black", 0.92]]),
    eyeCountMenu(),
    colorMenu([
      ["Amber", { glowColor: "#ffe27a", shadeColor: "#050308" }],
      ["Swamp green", { glowColor: "#a4ff6b", shadeColor: "#030a05" }],
      ["Ice", { glowColor: "#93e4ff", shadeColor: "#03080f" }],
      ["Ember", { glowColor: "#ff8052", shadeColor: "#0c0302" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;

    const shade = div("dark-shade");
    shade.style.background = o.shadeColor;
    const eye = (cx: number) => {
      // A slanted, cat-like almond with a slit pupil.
      const d = `M${cx - 40} 52 Q${cx} 16 ${cx + 40} 52 Q${cx} 78 ${cx - 40} 52 Z`;
      const pupil = pivot(svg("ellipse", { cx, cy: 49, rx: 5, ry: 17, fill: "#120b05" }));
      return {
        pupil,
        open: pivot(svg("g", {}, [svg("path", { d, fill: o.glowColor }), pupil])),
        closed: svg("path", {
          d: `M${cx - 40} 52 Q${cx} 66 ${cx + 40} 52`, fill: "none", stroke: o.glowColor, "stroke-width": 4, "stroke-linecap": "round",
        }),
      };
    };
    const eyes = eyeCount(o.count) === 1 ? [eye(130)] : [eye(60), eye(200)];
    const grin = hinged(130, 112, [
      svg("path", { d: "M62 102 Q130 128 198 102 Q176 156 130 156 Q84 156 62 102 Z", fill: o.glowColor, stroke: o.glowColor, "stroke-width": 3, "stroke-linejoin": "round" }),
      svg("path", { d: "M70 119 Q130 146 190 119 M84 108 L89 141 M102 113 L105 152 M121 116 L121.5 156 M139 116 L138.5 156 M158 113 L155 152 M176 108 L171 141", fill: "none", stroke: o.shadeColor, "stroke-width": 3 }),
    ]);
    const art = svg("svg", { viewBox: `0 0 260 ${o.grin ? 165 : 100}`, class: "dark-eyes" }, [...(o.grin ? [grin.el] : []), ...eyes.map((e) => e.open), ...eyes.map((e) => e.closed)]);
    art.style.width = `${clamp(o.size, 60, 1200)}px`;
    place(art, o.position);
    art.style.setProperty("--glow", o.glowColor);
    s.add(shade, art);

    // Timeline (ms at speed 1): dark falls, eyes appear shut, wake up, look
    // around, blink, close slowly, then the dark lifts.
    const DARK = t(420), WAKE = t(620), AWAKE = t(900), LOOK = t(980);
    const bs = s.beats(LOOK + t(620), o.blinks, { ...NATURAL, gap: 300 });
    const SLEEP = bs[bs.length - 1].done + t(260);
    const ASLEEP = SLEEP + t(380);
    const total = ASLEEP + t(420);
    const dark = clamp(o.darkness, 0, 1);
    animate(shade, [[0, { opacity: 0 }, EASE.out], [DARK, { opacity: dark }], [ASLEEP + t(80), { opacity: dark }, EASE.inOut], [total, { opacity: 0 }]]);
    animate(art, [[t(200), { opacity: 0 }, EASE.out], [t(380), { opacity: 1 }], [ASLEEP, { opacity: 1 }, EASE.in], [total - t(100), { opacity: 0 }]]);

    if (o.grin) {
      const smile = (x: number, y: number, opacity = 1): Keyframe => ({ transform: reducedMotion ? "none" : `scale(${x}, ${y})`, opacity });
      animate(grin.move, [
        [AWAKE + t(60), smile(0.2, 0, 0), EASE.back], [AWAKE + t(380), smile(1, 1)],
        ...bs.flatMap((b): Key[] => [[b.at, smile(1, 1), EASE.inOut], [b.shut, smile(1.12, 1.14)], [b.reopen, smile(1.12, 1.14), EASE.back], [b.done, smile(1, 1)]]),
        [SLEEP + t(60), smile(1, 1), EASE.in], [ASLEEP, smile(0.4, 0, 0)],
      ]);
    }

    eyes.forEach((e, i) => {
      // The right eye trails the left by a hair, which reads as alive.
      const lag = reducedMotion ? 0 : i * t(35);
      const shifted = delayed(bs, lag);
      const open: Keyframe = { opacity: 1, transform: "scale(1, 1)" };
      const shut: Keyframe = reducedMotion ? { opacity: 0, transform: "scale(1, 1)" } : { opacity: 0, transform: "scale(1.06, 0.08)" };
      const antic: Keyframe | undefined = reducedMotion ? undefined : { opacity: 1, transform: "scale(0.98, 0.85)" };
      const over: Keyframe | undefined = reducedMotion ? undefined : { opacity: 1, transform: "scale(0.98, 1.1)" };
      // Shut at first, wake up (open with an overshoot), blink, then close slowly.
      const keys: Key[] = [
        [0, shut],
        [WAKE, shut, EASE.open],
        [WAKE + (AWAKE - WAKE) * 0.6, over ?? open, EASE.inOut],
        [AWAKE, open],
        ...blinkTrack(shifted, open, shut, antic, over),
        [SLEEP, open, EASE.inOut],
        [ASLEEP, shut],
      ];
      animate(e.open, keys);
      animate(e.closed, [
        [0, { opacity: 1 }],
        [WAKE, { opacity: 1 }],
        [WAKE + t(100), { opacity: 0 }],
        ...shutTrack(shifted),
        [ASLEEP - t(120), { opacity: 0 }],
        [ASLEEP, { opacity: 1 }],
      ]);

      if (!reducedMotion) {
        // Pupils flare open on waking, narrow onto you, and dart left and right.
        const glance = (f: number) => LOOK + t(560) * f;
        animate(e.pupil, [
          [WAKE, { transform: "translateX(0) scaleX(2.4)" }, EASE.inOut],
          [AWAKE + t(120), { transform: "translateX(0) scaleX(1)" }, EASE.out],
          [glance(0.1), { transform: "translateX(-9px) scaleX(1)" }],
          [glance(0.45), { transform: "translateX(-9px) scaleX(1)" }, EASE.out],
          [glance(0.6), { transform: "translateX(9px) scaleX(1)" }],
          [glance(0.85), { transform: "translateX(9px) scaleX(1)" }, EASE.inOut],
          [glance(1), { transform: "translateX(0) scaleX(1.3)" }],
        ]);
      }
    });

    if (!reducedMotion) {
      // A slow float, as if something is breathing in the dark.
      const float: Key[] = [];
      for (let at = 0, i = 0; at <= total; at += t(700), i++) {
        float.push([at, { transform: `translate(${i % 2 ? 3 : -3}px, ${i % 2 ? -2 : 3}px)` }, EASE.inOut]);
      }
      animate(art, float);
    }
    await s.run(total);
  },
};
