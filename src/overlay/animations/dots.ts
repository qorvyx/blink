import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, blinkTrack, choiceMenu, clamp, colorMenu, delayed, eyeCount, eyeCountMenu, fadeTrack, fitWidth,
  glanceTrack, pivot, place, sizeMenu, svg, type Key, type Position,
} from "./kit";

export interface DotsOptions {
  position: Position;
  /** Width of one eye in px. */
  size: number;
  /** One or two eyes. */
  count: number;
  blinks: number;
  /** How the dots of the iris are arranged. */
  irisShape: "rings" | "spiral" | "heart";
  dotColor: string;
  irisColor: string;
  outlineColor: string;
  speed: number;
}

/** Point on a quadratic Bézier curve. */
const bez = (t: number, a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t ** 2 * c;

// Drawing box of one eye, and the space between two (the same share as in the eye icons).
const W = 120, H = 80, GAP = 26, MID = H / 2;
/** Steps along each lid. Few and big dots, so they still read as dots in a small eye. */
const LID = 17;

/** Eyes drawn in dots: they ripple in, zip shut from the corners to the middle and back, then scatter. */
export const dots: BlinkAnimation<DotsOptions> = {
  id: "dots",
  name: "Dot eyes",
  group: "Eye icons",
  defaults: { position: "center", size: 120, count: 2, blinks: 2, irisShape: "rings", dotColor: "#f7f3fb", irisColor: "#b99be0", outlineColor: "#2a1f33", speed: 1 },
  // Four menus at most in the tray, so Position is only in the settings window.
  menus: [
    sizeMenu("size", [80, 120, 180, 260]),
    eyeCountMenu(),
    choiceMenu("Iris shape", "irisShape", [["Rings", "rings"], ["Spiral", "spiral"], ["Heart", "heart"]]),
    colorMenu([
      ["Violet", { dotColor: "#f7f3fb", irisColor: "#b99be0", outlineColor: "#2a1f33" }],
      ["Lagoon", { dotColor: "#f0fbfb", irisColor: "#27b3b0", outlineColor: "#0f3540" }],
      ["Sunset", { dotColor: "#fff1dc", irisColor: "#f0633f", outlineColor: "#44161f" }],
      ["Lemon", { dotColor: "#fdfdf2", irisColor: "#f2c51d", outlineColor: "#3a3312" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const count = eyeCount(o.count);
    const dot = (x: number, y: number, r: number, fill: string) =>
      pivot(svg("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r, fill, stroke: o.outlineColor, "stroke-width": 1 }));

    const heart = o.irisShape === "heart", spiral = o.irisShape === "spiral";

    // The second eye mirrors the first: its iris turns or rocks the other way.
    const drawEye = (turn: 1 | -1) => {
      // Upper and lower lid curves: each dot zips to the middle line on a blink.
      const lid: { el: SVGElement; x: number; y: number }[] = [];
      for (let i = 0; i <= LID; i++) {
        const tt = i / LID, x = bez(tt, 6, 60, 114);
        for (const y of [bez(tt, 40, 0, 40), ...(i > 0 && i < LID ? [bez(tt, 40, 80, 40)] : [])]) {
          lid.push({ el: dot(x, y, 3.4, o.dotColor), x, y });
        }
      }
      // Iris rings and pupil, in three nested groups: squash (blink), look (glance), spin.
      const irisDots: SVGElement[] = [];
      if (spiral) {
        for (let i = 2; i < 22; i++) {
          const a = i * 2.39996 * turn, r = 2.95 * Math.sqrt(i); // the golden angle, like seeds in a sunflower
          irisDots.push(dot(60 + r * Math.cos(a), MID + r * Math.sin(a), 1.7 + r * 0.05, o.irisColor));
        }
      }
      if (heart) {
        const at = (i: number): [number, number] => {
          const a = (i / 240) * Math.PI * 2;
          return [16 * Math.sin(a) ** 3, 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)];
        };
        // Steps of equal length along the curve: equal angles would bunch the dots up at the point.
        const path = Array.from({ length: 241 }, (_, i) => at(i));
        const lengths = path.map(([x, y], i) => (i ? Math.hypot(x - path[i - 1][0], y - path[i - 1][1]) : 0));
        const HEART = 16, step = lengths.reduce((a, b) => a + b, 0) / HEART;
        let walked = 0, next = 0;
        path.forEach(([x, y], i) => {
          walked += lengths[i];
          if (walked < next || next >= step * (HEART - 0.5)) return;
          next += step;
          irisDots.push(dot(60 + x, MID - y - 1, 2.5, o.irisColor));
        });
      }
      for (const [r, count, size] of heart || spiral ? [] : [[13.8, 13, 3], [7, 6, 2.9]]) {
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          irisDots.push(dot(60 + r * Math.cos(a), MID + r * Math.sin(a), size, o.irisColor));
        }
      }
      irisDots.push(dot(60, MID + (heart ? 3 : 0), 3.2, o.irisColor));
      const spin = pivot(svg("g", {}, irisDots));
      const look = svg("g", {}, [spin]);
      const squash = pivot(svg("g", {}, [look]));
      return { turn, lid, spin, look, squash };
    };
    const eyes = ([1, -1] as const).slice(0, count).map(drawEye);
    // One drawing for the pair, so it shrinks as a whole when it wouldn't fit.
    const width = W * count + GAP * (count - 1);
    const art = svg("svg", { viewBox: `0 0 ${width} ${H}` },
      eyes.map((e, i) => svg("g", { transform: `translate(${i * (W + GAP)} 0)` }, [...e.lid.map((d) => d.el), e.squash])));
    art.style.width = fitWidth((clamp(o.size, 60, 1000) * width) / W, width / H);
    place(art, o.position);
    s.add(art);

    // Timeline (ms at speed 1).
    const ENTER = t(560), LOOK = t(620);
    const bs = s.beats(ENTER + LOOK, o.blinks, { close: 190, hold: 110, open: 280, gap: 320 });
    const LEAVE = bs[bs.length - 1].done + t(220);
    /** The second eye follows a moment later, so the pair feels alive. */
    const TRAIL = t(45);
    const total = LEAVE + t(520) + (count - 1) * TRAIL;

    if (reducedMotion) {
      animate(art, fadeTrack(ENTER, LEAVE, total));
      for (const e of eyes) {
        for (const el of [e.squash, ...e.lid.map((d) => d.el)]) animate(el, blinkTrack(bs, { opacity: 1 }, { opacity: 0.25 }));
      }
      return s.run(total);
    }

    const zip = 0.45; // share of the close/open time spent on the corner-to-centre stagger
    eyes.forEach((eye, i) => {
      const lag = i * TRAIL, leave = LEAVE + lag, beats = delayed(bs, lag), turn = eye.turn;
      for (const d of eye.lid) {
        const fromCentre = Math.hypot(d.x - 60, d.y - MID) / 54; // 0 centre … 1 corners
        const corner = Math.abs(d.x - 60) / 54;
        const wait = (1 - corner) * zip;
        const dy = MID - d.y;
        // Scatter direction on the way out.
        const ang = Math.atan2(d.y - MID, d.x - 60);
        const pose = (y: number, s: number, op = 1, x = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px) scale(${s})`, opacity: op });
        const keys: Key[] = [
          // Ripple in from the centre, popping past full size.
          [lag + fromCentre * t(300), pose(0, 0, 0), EASE.back],
          [lag + fromCentre * t(300) + t(260), pose(0, 1)],
        ];
        for (const b of beats) {
          const close = b.shut - b.at, open = b.done - b.reopen;
          keys.push(
            [b.at + close * wait, pose(0, 1), EASE.close],
            [b.shut - close * (zip - wait) * 0.2, pose(dy, 1.15)],
            [b.reopen + open * (zip - wait) * 0.6, pose(dy, 1.15), EASE.open],
            // Follow-through: overshoot past the resting spot, then settle.
            [b.done - open * 0.25, pose(-dy * 0.12, 1), EASE.inOut],
            [b.done + t(80), pose(0, 1)],
          );
        }
        const out = leave + fromCentre * t(160);
        keys.push(
          [out, pose(0, 1), EASE.in],
          [out + t(340), pose(Math.sin(ang) * 26, 0.2, 0, Math.cos(ang) * 26)],
        );
        animate(d.el, keys);
      }

      // Iris: pops in last, turns slowly, glances, squashes on every blink, then bursts.
      animate(eye.squash, [
        ...blinkTrack(beats, { transform: "scale(1, 1)", opacity: 1 }, { transform: "scale(1.1, 0.05)", opacity: 1 }, undefined, { transform: "scale(0.97, 1.1)", opacity: 1 }),
        [0, { transform: "scale(0, 0)", opacity: 0 }],
        [lag + t(220), { transform: "scale(0, 0)", opacity: 0 }, EASE.back],
        [lag + ENTER, { transform: "scale(1, 1)", opacity: 1 }],
        [leave, { transform: "scale(1, 1)", opacity: 1 }, EASE.anticipate],
        [leave + t(320), { transform: "scale(1.8, 1.8)", opacity: 0 }],
      ]);
      // A heart rocks instead of turning, so it stays the right way up.
      animate(eye.spin, heart
        ? [[0, { transform: `rotate(${-14 * turn}deg)` }, EASE.inOut], [total * 0.35, { transform: `rotate(${10 * turn}deg)` }, EASE.inOut], [total * 0.7, { transform: `rotate(${-8 * turn}deg)` }, EASE.inOut], [total, { transform: `rotate(${6 * turn}deg)` }]]
        : [[0, { transform: "rotate(0deg)" }], [total, { transform: `rotate(${120 * turn}deg)` }]]);
      animate(eye.look, glanceTrack(lag + ENTER, LOOK - t(60), 10));
    });
    await s.run(total);
  },
};
