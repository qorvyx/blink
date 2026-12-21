import type { BlinkAnimation } from "./types";
import { EASE, Scene, blinkTrack, clamp, fadeTrack, glanceTrack, pivot, place, sizeMenu, svg, type Key, type Position } from "./kit";
import "./dots.css";

export interface DotsOptions {
  position: Position;
  /** Width in px. */
  size: number;
  blinks: number;
  dotColor: string;
  irisColor: string;
  outlineColor: string;
  speed: number;
}

/** Point on a quadratic Bézier curve. */
const bez = (t: number, a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t ** 2 * c;

/** An eye drawn in dots: they ripple in, zip shut from the corners to the middle and back, then scatter. */
export const dots: BlinkAnimation<DotsOptions> = {
  id: "dots",
  name: "Dot eye",
  defaults: { position: "center", size: 240, blinks: 2, dotColor: "#f7f3fb", irisColor: "#b99be0", outlineColor: "#2a1f33", speed: 1 },
  menus: [sizeMenu("size", [150, 240, 360, 520])],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const MID = 40;
    const dot = (x: number, y: number, r: number, fill: string) =>
      pivot(svg("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r, fill, stroke: o.outlineColor, "stroke-width": 1 }));

    // Upper and lower lid curves: each dot zips to the middle line on a blink.
    type LidDot = { el: SVGElement; x: number; y: number };
    const lid: LidDot[] = [];
    for (let i = 0; i <= 26; i++) {
      const tt = i / 26, x = bez(tt, 6, 60, 114);
      for (const y of [bez(tt, 40, 0, 40), ...(i > 0 && i < 26 ? [bez(tt, 40, 80, 40)] : [])]) {
        lid.push({ el: dot(x, y, 2.4, o.dotColor), x, y });
      }
    }
    // Iris rings and pupil, in three nested groups: squash (blink), look (glance), spin.
    const irisDots: SVGElement[] = [];
    for (const [r, count, size] of [[15, 22, 2.1], [9, 13, 2.1], [3.5, 6, 2.3]] as const) {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        irisDots.push(dot(60 + r * Math.cos(a), MID + r * Math.sin(a), size, o.irisColor));
      }
    }
    irisDots.push(dot(60, MID, 2.6, o.irisColor));
    const spin = pivot(svg("g", {}, irisDots));
    const look = svg("g", {}, [spin]);
    const squash = pivot(svg("g", {}, [look]));
    const art = svg("svg", { viewBox: "0 0 120 80", class: "dots" }, [...lid.map((d) => d.el), squash]);
    art.style.width = `${clamp(o.size, 60, 1000)}px`;
    place(art, o.position);
    s.add(art);

    // Timeline (ms at speed 1).
    const ENTER = t(560), LOOK = t(620);
    const bs = s.beats(ENTER + LOOK, o.blinks, { close: 190, hold: 110, open: 280, gap: 320 });
    const LEAVE = bs[bs.length - 1].done + t(220);
    const total = LEAVE + t(520);

    if (reducedMotion) {
      animate(art, fadeTrack(ENTER, LEAVE, total));
      animate(squash, blinkTrack(bs, { opacity: 1 }, { opacity: 0.25 }));
      lid.forEach((d) => animate(d.el, blinkTrack(bs, { opacity: 1 }, { opacity: 0.25 })));
      return s.run(total);
    }

    const zip = 0.45; // share of the close/open time spent on the corner-to-centre stagger
    for (const d of lid) {
      const fromCentre = Math.hypot(d.x - 60, d.y - MID) / 54; // 0 centre … 1 corners
      const corner = Math.abs(d.x - 60) / 54;
      const lag = (1 - corner) * zip;
      const dy = MID - d.y;
      // Scatter direction on the way out.
      const ang = Math.atan2(d.y - MID, d.x - 60);
      const pose = (y: number, s: number, op = 1, x = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px) scale(${s})`, opacity: op });
      const keys: Key[] = [
        // Ripple in from the centre, popping past full size.
        [fromCentre * t(300), pose(0, 0, 0), EASE.back],
        [fromCentre * t(300) + t(260), pose(0, 1)],
      ];
      for (const b of bs) {
        const close = b.shut - b.at, open = b.done - b.reopen;
        keys.push(
          [b.at + close * lag, pose(0, 1), EASE.close],
          [b.shut - close * (zip - lag) * 0.2, pose(dy, 1.15)],
          [b.reopen + open * (zip - lag) * 0.6, pose(dy, 1.15), EASE.open],
          // Follow-through: overshoot past the resting spot, then settle.
          [b.done - open * 0.25, pose(-dy * 0.12, 1), EASE.inOut],
          [b.done + t(80), pose(0, 1)],
        );
      }
      const out = LEAVE + fromCentre * t(160);
      keys.push(
        [out, pose(0, 1), EASE.in],
        [out + t(340), pose(Math.sin(ang) * 26, 0.2, 0, Math.cos(ang) * 26)],
      );
      animate(d.el, keys);
    }

    // Iris: pops in last, turns slowly, glances, squashes on every blink, then bursts.
    animate(squash, [
      ...blinkTrack(bs, { transform: "scale(1, 1)", opacity: 1 }, { transform: "scale(1.1, 0.05)", opacity: 1 }, undefined, { transform: "scale(0.97, 1.1)", opacity: 1 }),
      [0, { transform: "scale(0, 0)", opacity: 0 }],
      [t(220), { transform: "scale(0, 0)", opacity: 0 }, EASE.back],
      [ENTER, { transform: "scale(1, 1)", opacity: 1 }],
      [LEAVE, { transform: "scale(1, 1)", opacity: 1 }, EASE.anticipate],
      [LEAVE + t(320), { transform: "scale(1.8, 1.8)", opacity: 0 }],
    ]);
    animate(spin, [[0, { transform: "rotate(0deg)" }], [total, { transform: "rotate(120deg)" }]]);
    animate(look, glanceTrack(ENTER, LOOK - t(60), 10));
    await s.run(total);
  },
};
