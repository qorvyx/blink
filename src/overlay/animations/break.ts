import type { BlinkAnimation } from "./types";
import { EASE, Scene, beats, clamp, div, fadeTrack, gradient, n1, nextId, place, polyline, seeded, svg, whileShut, type Key } from "./kit";
import "./break.css";

export interface BreakOptions {
  /** How long the ring takes to fill; coming in and out is extra. */
  secs: number;
  speed: number;
}

type Pt = [number, number];

// The opening, and the margin around it for the ring and its soft shadow.
const W = 560, H = 280, M = 30;
/** Height of the corners of the eye, and the width of the dark rim the ring fills. */
const CORNER = 165, RIM = 15;
const UPPER: Pt[] = [[0, CORNER], [150, -55], [410, -55], [W, CORNER]];
const LOWER: Pt[] = [[0, CORNER], [160, 318], [400, 318], [W, CORNER]];
/** Where the lids meet. */
const MEET: Pt[] = [[-6, CORNER - 2], [150, 240], [410, 240], [W + 6, CORNER - 2]];
const SEAM = `M${MEET[0]} C${MEET.slice(1).join(" ")}`;
/** The point on the horizon everything comes from or goes to. */
const FAR = { x: 296, y: 128 };

const BLINK = { close: 750, hold: 450, open: 950 };
/** Quiet time before the first blink, and roughly from one blink to the next. */
const FIRST = 3600, EVERY = 5500;

/**
 * The longer animation of a break: "look far away and blink slowly", without words.
 * Lids part on a bay, a boat sails off to the horizon, and the lids close now
 * and then to blink along with. The rim fills from one corner of the eye to
 * the other; when both lines meet, the break is over.
 * Not in the list of index.ts: only a break plays it, nobody picks it.
 */
export const breakTime: BlinkAnimation<BreakOptions> = {
  id: "break",
  name: "Break",
  defaults: { secs: 20, speed: 1 },

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const secs = clamp(o.secs, 10, 60);
    const d = drawBreak();
    place(d.el, "center");
    s.add(d.el);

    // Timeline (ms at speed 1).
    const START = t(700), END = START + t(secs * 1000), SHUT = END + t(800), total = END + t(1300);
    // The lids closing for good are the last beat, so the blinks lead up to them evenly.
    const quiet = secs * 1000 - FIRST, n = Math.max(1, Math.round(quiet / EVERY));
    const { close, hold, open } = BLINK;
    const bs = beats(START + t(FIRST), n, { close: t(close), hold: t(hold), open: t(open), gap: t(quiet / n - close - hold - open) });

    animate(d.el, fadeTrack(t(450), SHUT - t(100), total));

    // The window moves right while the line in it moves left, so the line stands still and is uncovered.
    const fill = reducedMotion ? `steps(${Math.round(secs / 2)})` : "linear";
    const x = (percent: number): Keyframe => ({ transform: `translateX(${percent}%)` });
    animate(d.wipe, [[START, x(-97), fill], [END, x(0)]]);
    animate(d.line, [[START, x(97), fill], [END, x(0)]]);

    if (reducedMotion) {
      const lids: Key[] = [[t(450), { opacity: 1 }], [t(1100), { opacity: 0 }], ...whileShut(bs), [END, { opacity: 0 }], [SHUT, { opacity: 1 }]];
      for (const lid of [d.upper, d.lower]) animate(lid, lids);
      return s.run(total);
    }

    const lid = (k: number): Keyframe => ({ transform: `scaleY(${k})` });
    const lids: Key[] = [[t(350), lid(1), EASE.inOut], [t(1500), lid(0)]];
    for (const b of bs) lids.push([b.at, lid(0), EASE.inOut], [b.shut, lid(1)], [b.reopen, lid(1), EASE.inOut], [b.done, lid(0)]);
    lids.push([END, lid(0), EASE.inOut], [SHUT, lid(1)]);
    for (const el of [d.upper, d.lower]) animate(el, lids);

    // Depth: all layers grow from the same far point, near ones faster. The boat shrinks into it.
    const length = secs + 2;
    const grow = (k: number): Keyframe => ({ transform: `scale(${k})` });
    animate(d.near, [[0, grow(1)], [total, grow(1 + 0.0035 * length)]]);
    animate(d.mid, [[0, grow(1)], [total, grow(1 + 0.002 * length)]]);
    animate(d.clouds, [[0, x(0)], [total, x(0.14 * length)]]);
    const steps = Math.ceil(length);
    animate(d.boat, Array.from({ length: steps + 1 }, (_, i): Key => [(total * i) / steps, grow(1 / (1 + (0.08 * length * i) / steps))]));
    await s.run(total);
  },
};

/** Points along a curve, moved outwards by `out`. */
function outline([a, b, c, e]: Pt[], out: number, side: 1 | -1): Pt[] {
  return Array.from({ length: 49 }, (_, i): Pt => {
    const p = i / 48, q = 1 - p;
    const at = (k: 0 | 1) => q ** 3 * a[k] + 3 * q * q * p * b[k] + 3 * q * p * p * c[k] + p ** 3 * e[k];
    const slope = (k: 0 | 1) => q * q * (b[k] - a[k]) + 2 * q * p * (c[k] - b[k]) + p * p * (e[k] - c[k]);
    const length = Math.hypot(slope(0), slope(1));
    return [at(0) + (side * out * slope(1)) / length, at(1) - (side * out * slope(0)) / length];
  });
}

function drawBreak() {
  const id = (name: string) => nextId(`break-${name}`);
  const ids = { sky: id("sky"), sea: id("sea"), glow: id("glow"), mid: id("mid"), near: id("near"), upper: id("upper"), lower: id("lower") };
  const down = { x1: 0, x2: 0, y1: 0, y2: 1 };
  const layer = (...children: SVGElement[]) => svg("svg", { viewBox: `0 0 ${W} ${H}` }, children);
  const around = (...children: SVGElement[]) => svg("svg", { viewBox: `${-M} ${-M} ${W + 2 * M} ${H + 2 * M}` }, children);

  // --- What stands still: sky, sun, far islands and the sea. ---
  let glitter = "";
  const random = seeded(5);
  for (let i = 0; i < 26; i++) {
    const depth = (i / 25) ** 1.7, half = 3 + depth * 11 * (0.5 + random());
    glitter += `M${n1(FAR.x + (random() - 0.5) * (18 + depth * 62) - half)} ${n1(FAR.y + 4 + depth * 140)}h${n1(half * 2)}`;
  }
  const still = layer(
    gradient(ids.sky, [[0, "#78adc4"], [0.55, "#b9d9da"], [1, "#fbe8c6"]], down),
    gradient(ids.sea, [[0, "#d9e6d6"], [0.16, "#92c0c1"], [0.55, "#4f93a1"], [1, "#2f6f82"]], down),
    gradient(ids.glow, [[0, "#fff8e2", 0.95], [0.3, "#fff0cb", 0.5], [1, "#fff0cb", 0]]),
    svg("rect", { x: -5, y: -5, width: W + 10, height: FAR.y + 6, fill: `url(#${ids.sky})` }),
    svg("circle", { cx: FAR.x, cy: 104, r: 92, fill: `url(#${ids.glow})` }),
    svg("circle", { cx: FAR.x, cy: 104, r: 15, fill: "#fffaea" }),
    svg("path", { d: "M120 129 C150 118 168 108 190 112 C208 104 222 119 246 124 L258 129 Z M344 129 C362 122 376 113 394 117 C416 106 440 112 470 129 Z", fill: "#b4cfcf" }),
    svg("rect", { x: -5, y: FAR.y, width: W + 10, height: H - FAR.y + 5, fill: `url(#${ids.sea})` }),
    svg("path", { d: glitter, fill: "none", stroke: "#fff3d2", "stroke-width": 1.8, "stroke-linecap": "round", opacity: 0.55 }),
  );

  const cloud = (cx: number, y: number, k: number) => svg("path", { d: "M-52 0 C-44 -9 -30 -8 -24 -10 C-14 -20 6 -18 12 -10 C26 -13 44 -8 54 0 Z", transform: `translate(${cx} ${y}) scale(${k})`, fill: "#fff", opacity: 0.6 });
  const clouds = layer(cloud(196, 66, 0.9), cloud(376, 62, 0.95), cloud(318, 28, 0.6));

  // --- The bay: two headlands further off, two near ones with pines. ---
  const mid = layer(
    gradient(ids.mid, [[0, "#6fa09b"], [1, "#8fbab3"]], down),
    svg("path", { d: "M-80 152 V92 C-20 70 40 74 84 96 C116 108 140 132 186 147 Q120 154 -80 152 Z M640 150 V70 C580 62 520 72 484 94 C456 108 436 130 398 144 Q470 153 640 150 Z", fill: `url(#${ids.mid})` }),
  );
  const pine = (px: number, y: number, k: number) => `M${px} ${y - 46 * k}L${n1(px + 8 * k)} ${n1(y - 26 * k)}h${n1(-3 * k)}L${n1(px + 13 * k)} ${n1(y - 8 * k)}h${n1(-10 * k)}v${n1(14 * k)}h${n1(-6 * k)}v${n1(-14 * k)}h${n1(-10 * k)}L${n1(px - 5 * k)} ${n1(y - 26 * k)}h${n1(-3 * k)}Z`;
  const near = layer(
    gradient(ids.near, [[0, "#2f625f"], [1, "#1b4145"]], down),
    svg("path", { d: "M-140 420 V150 C-40 142 40 160 92 184 C150 211 196 244 268 296 L400 420 Z M700 420 V138 C620 146 540 164 492 190 C444 216 408 246 352 300 L250 420 Z", fill: `url(#${ids.near})` }),
    svg("path", { d: [pine(60, 172, 0.8), pine(84, 182, 1.05), pine(110, 196, 0.72), pine(466, 208, 0.75), pine(492, 192, 1.15), pine(519, 178, 0.85)].join(""), fill: "#275553" }),
  );

  const boat = layer(
    svg("path", { d: "M322 222 L306 246 M336 222 L352 246", stroke: "#fff", "stroke-width": 2, "stroke-linecap": "round", opacity: 0.45 }),
    svg("path", { d: "M327 178 V214 H306 C311 200 319 188 327 178 Z", fill: "#fffaf0" }),
    svg("path", { d: "M331 184 C339 193 345 204 347 214 H331 Z", fill: "#e2683f" }),
    svg("path", { d: "M303 217 H351 L344 225 H311 Z", fill: "#27474d" }),
  );
  // They reach far out of view; cut off, they need less memory while they move.
  mid.style.overflow = near.style.overflow = "hidden";
  for (const el of [mid, near, boat]) el.style.transformOrigin = `${(FAR.x / W) * 100}% ${(FAR.y / H) * 100}%`;

  // --- Lids, the colour of the bay in the shade: closing them must not flash. ---
  const seam = outline(MEET, 0, 1);
  let lashes = "";
  for (let i = -4; i <= 4; i++) {
    const [lx, y] = seam[24 + i * 4];
    lashes += `M${n1(lx)} ${n1(y)}q${n1(i * 0.8)} 9 ${n1(i * 3.2)} ${n1(18 - Math.abs(i) * 1.5)}`;
  }
  const lash = { fill: "none", stroke: "#17363d", "stroke-linecap": "round" };
  const upper = layer(
    gradient(ids.upper, [[0, "#567f8b"], [1, "#86adb2"]], down),
    svg("path", { d: `${SEAM} V-6 H-6 Z`, fill: `url(#${ids.upper})` }),
    svg("path", { d: "M52 112 C170 172 390 172 508 112", ...lash, stroke: "#466c78", "stroke-width": 3, opacity: 0.6 }),
    svg("path", { d: SEAM, ...lash, "stroke-width": 6 }),
    svg("path", { d: lashes, ...lash, "stroke-width": 4 }),
  );
  const lower = layer(
    gradient(ids.lower, [[0, "#6d98a0"], [1, "#4f7a86"]], down),
    svg("path", { d: `${SEAM} V${H + 6} H-6 Z`, fill: `url(#${ids.lower})` }),
  );
  upper.style.transformOrigin = "50% 0";
  lower.style.transformOrigin = "50% 100%";

  const view = div("break-view");
  const edge = [...outline(UPPER, 0, 1), ...outline(LOWER, 0, -1).reverse()];
  view.style.clipPath = `polygon(${edge.map(([px, y]) => `${((px / W) * 100).toFixed(2)}% ${((y / H) * 100).toFixed(2)}%`).join(",")})`;
  view.append(still, clouds, mid, boat, near, lower, upper);

  // --- The rim, dark with a light edge to show on any desktop, and the line that fills it. ---
  const eye = `${polyline(edge)}Z`;
  const band = (width: number, stroke: string, opacity = 1) => svg("path", { d: eye, fill: "none", stroke, "stroke-width": width, "stroke-linejoin": "round", opacity });
  const rim = around(...[28, 23, 18, 13, 8].map((more) => band(RIM * 2 + more, "#0c2329", 0.045)), band(RIM * 2 + 4, "#e9f3f0", 0.85), band(RIM * 2, "#1b3a42"));
  const above = outline(UPPER, RIM / 2, 1), below = outline(LOWER, RIM / 2, -1).reverse();
  const corner = `A${RIM / 2} ${RIM / 2} 0 0 1`;
  const line = around(svg("path", { d: `${polyline(above)}${corner}${below[0].map(n1).join(" ")}${polyline(below).replace("M", "L")}${corner}${above[0].map(n1).join(" ")}`, fill: "none", stroke: "#ffdf9e", "stroke-width": 5 }));
  const wipe = div("break-wipe");
  wipe.append(line);

  const el = div("break");
  el.append(rim, view, wipe);
  return { el, wipe, line, clouds, mid, near, boat, upper, lower };
}
