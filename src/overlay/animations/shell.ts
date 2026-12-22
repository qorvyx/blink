import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, clamp, colorMenu, darker, fadeTrack, fitWidth, gradient, hinged, lighter, mix, n1, nextId, place,
  positionMenu, seeded, sizeMenu, svg, whileShut, type Key, type Position,
} from "./kit";

export interface ShellOptions {
  position: Position;
  /** Width of the shell in px. */
  size: number;
  blinks: number;
  shellColor: string;
  /** Growth bands and the light side of the ribs. */
  bandColor: string;
  /** Mother-of-pearl inside. */
  nacreColor: string;
  pearlColor: string;
  bubbles: boolean;
  /** Sand puffed out of the corners when the halves clap shut. */
  sand: boolean;
  speed: number;
}

type Pt = [number, number];
const W = 400, H = 340;
const CX = 200, CY = 190;
/** Half width of the opening, and how far it bows up and down when wide open. */
const HALF = 146, UP = 76, DOWN = 62;
/** The halves meet a little below the corners, like eyelids. */
const SAG = 22;
/** Ribs of the upper half; the lower one has one less, so its rim sits in the gaps. */
const RIBS = 11;
const PEARL = 57;
/** The opening's outline: 0 at the corners, 1 in the middle. */
const bow = (f: number) => Math.cos((f * Math.PI) / 2) ** 0.8;

/** Where rib boundary `f` (corner to corner, -1 … 1) leaves the opening, and where it ends on the outside. */
const archAt = (f: number, top: boolean): Pt => [CX + f * HALF, CY + (top ? -UP : DOWN) * bow(f)];
const tipAt = (f: number, top: boolean): Pt => [CX + Math.sin(f * 1.3) * (top ? 180 : 162), CY + Math.cos(f * 1.3) * (top ? -170 : 112)];
const line = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${n1(x)} ${n1(y)}`).join("");
const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);

/**
 * A seashell drifts up in a stream of bubbles and opens like an eye: the two
 * ribbed halves are the lids and the pearl on its bed of nacre is the iris.
 * All shading is drawn with gradients, so nothing is blurred live.
 */
export const shell: BlinkAnimation<ShellOptions> = {
  id: "shell",
  name: "Pearl shell",
  pictureAt: 0.53,
  defaults: {
    position: "center", size: 360, blinks: 1,
    shellColor: "#eaa92f", bandColor: "#fff3d1", nacreColor: "#1b7d8f", pearlColor: "#fff1ec",
    bubbles: true, sand: true, speed: 1,
  },
  menus: [
    sizeMenu("size", [230, 360, 500, 680]),
    positionMenu(),
    colorMenu([
      ["Golden sand", { shellColor: "#eaa92f", bandColor: "#fff3d1", nacreColor: "#1b7d8f", pearlColor: "#fff1ec" }],
      ["Lilac reef", { shellColor: "#a678c9", bandColor: "#fbe3cf", nacreColor: "#2f9e77", pearlColor: "#fff6d9" }],
      ["Deep sea", { shellColor: "#3d6fb4", bandColor: "#cfeaf2", nacreColor: "#4b2f7a", pearlColor: "#dff7f2" }],
      ["Coral rose", { shellColor: "#e0678b", bandColor: "#ffeedd", nacreColor: "#3f5fa8", pearlColor: "#f3fbe9" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const d = drawShell(o);
    const art = svg("svg", { viewBox: `0 0 ${W} ${H}` }, [d.el]);
    art.style.width = fitWidth(clamp(o.size, 80, 1100), W / H);
    place(art, o.position);
    s.add(art);

    // Timeline (ms at speed 1).
    const RISEN = t(560), CRACK = t(720), OPEN = t(1080), LOOK = t(1130);
    const bs = s.beats(LOOK + t(960), o.blinks, { close: 140, hold: 190, open: 340, gap: 420 });
    const LAST = bs[bs.length - 1];
    const CLOSE = LAST.done + t(330), SHUT = CLOSE + t(190);
    const total = SHUT + t(620);

    if (reducedMotion) {
      animate(art, fadeTrack(t(350), LAST.done + t(350), LAST.done + t(700)));
      // A shut shell fades in and out over the open one.
      for (const p of d.rims) {
        p.pad.style.transform = `translateY(${n1(p.open)}px) rotate(${n1(p.lean)}deg)`;
        p.rib.style.transform = "scaleY(0.01)";
      }
      const shut = drawShell(o);
      for (const p of shut.rims) p.pad.style.transform = `translateY(${n1(p.shut)}px)`;
      art.append(shut.el);
      const keys: Key[] = [[0, { opacity: 0 }]];
      keys.push(...whileShut(bs));
      animate(shut.el, keys);
      return s.run(LAST.done + t(700));
    }

    // --- The whole shell: bobs up like something light under water, sinks away at the end. ---
    const pose = (y: number, r = 0, x = 1, sy = x, opacity = 1): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg) scale(${x}, ${sy})`, opacity });
    const body: Key[] = [
      [0, pose(190, -16, 0.35, 0.35, 0), EASE.out], [t(140), pose(120, -13, 0.6, 0.66), EASE.out],
      [t(430), pose(-16, 7, 1, 1.03), EASE.inOut], [RISEN + t(40), pose(5, -3, 1.01, 0.985), EASE.inOut], [CRACK, pose(0, 0), EASE.inOut],
      // A shiver before it dares to open.
      [CRACK + t(45), pose(1, -1.6)], [CRACK + t(90), pose(1, 1.6)], [CRACK + t(135), pose(1, -1)], [CRACK + t(170), pose(3, 0, 1.03, 0.96), EASE.out],
      [OPEN, pose(-6, 0, 1.01, 1.03), EASE.inOut], [LOOK + t(180), pose(-2, -2.2), EASE.inOut], [LOOK + t(520), pose(-5, 2.2), EASE.inOut], [LOOK + t(780), pose(0, 0)],
    ];
    for (const b of bs) {
      body.push(
        [b.at - t(90), pose(0, 0), EASE.inOut], [b.at, pose(-7, 0, 0.985, 1.035), EASE.close], [b.shut, pose(3, 0, 1.04, 0.95), EASE.out], [b.shut + t(70), pose(5, 0, 1.025, 0.965)],
        [b.reopen, pose(5, 0, 1.03, 0.955), EASE.back], [b.done, pose(-2, 0), EASE.inOut],
      );
    }
    body.push([CLOSE, pose(-2, 0), EASE.inOut], [CLOSE + t(110), pose(-9, 0, 0.99, 1.03), EASE.in], [SHUT, pose(2, 0, 1.03, 0.96), EASE.inOut], [SHUT + t(110), pose(-8, 3), EASE.in], [total - t(20), pose(200, -14, 0.4, 0.4, 0)]);
    animate(d.body, body);

    // --- The halves. `k`: 0 shut … 1 open. Each rib of the rim travels between
    // the open arch and the seam by itself, the middle ones a hair ahead. ---
    const halves = (list: [number, number, string?][]) => {
      for (const p of d.rims) {
        const at = (ms: number) => ms + Math.abs(p.f) * t(26);
        animate(p.pad, list.map(([ms, k, e]): Key => [at(ms), { transform: `translateY(${n1(p.shut + (p.open - p.shut) * k)}px) rotate(${n1(p.lean * k)}deg)` }, e]));
        // The rib behind it folds away towards the arch.
        animate(p.rib, list.map(([ms, k, e]): Key => [at(ms), { transform: `scaleY(${Math.max(0.01, 1 - k).toFixed(3)})` }, e]));
      }
      animate(d.upper, list.map(([ms, k, e]): Key => [ms, { transform: `translateY(${n1((1 - k) * 9)}px) scale(1, ${(1 - (1 - k) * 0.06).toFixed(3)})` }, e]));
      animate(d.lower, list.map(([ms, k, e]): Key => [ms, { transform: `translateY(${n1((k - 1) * 6)}px) scale(1, ${(1 - (1 - k) * 0.05).toFixed(3)})` }, e]));
    };
    const REST = 0.93;
    const gape: [number, number, string?][] = [
      [CRACK + t(150), 0, EASE.out], [CRACK + t(215), 0.13, EASE.inOut], [CRACK + t(255), 0.08, EASE.out], [OPEN, 1.05, EASE.inOut], [OPEN + t(150), REST],
      [LOOK + t(600), REST, EASE.inOut], [LOOK + t(800), 0.86],
    ];
    for (const b of bs) {
      gape.push(
        [b.at - t(90), 0.86, EASE.inOut], [b.at, 1.05, EASE.close], [b.shut, 0], [b.reopen - t(60), 0, EASE.inOut], [b.reopen, 0.04, EASE.open],
        [b.reopen + (b.done - b.reopen) * 0.6, 1.07, EASE.inOut], [b.done, REST], [b.done + t(110), 0.88],
      );
    }
    gape.push([CLOSE, 0.88, EASE.inOut], [CLOSE + t(90), 0.98, EASE.in], [SHUT, 0]);
    halves(gape);

    // The fans ruffle outwards from the clap, like a ruff being shaken.
    for (const r of d.ribs) {
      const k = (y: number): Keyframe => ({ transform: `scale(${y})` });
      const lag = r.from * t(80);
      const keys: Key[] = [[CRACK + t(150), k(0.96), EASE.out], [OPEN + lag, k(1.035), EASE.inOut], [OPEN + lag + t(140), k(1)]];
      for (const b of bs) keys.push([b.at, k(1), EASE.close], [b.shut + lag, k(0.97), EASE.out], [b.shut + lag + t(100), k(1.02), EASE.inOut], [b.reopen + lag, k(0.98), EASE.out], [b.reopen + lag + t(170), k(1.045), EASE.inOut], [b.done + lag, k(1)]);
      keys.push([CLOSE + t(90), k(1), EASE.in], [SHUT + lag, k(0.97), EASE.out], [SHUT + lag + t(120), k(1)]);
      animate(r.el, keys);
    }

    // --- The pearl rolls as it looks: its sheen stays with the light while the pupil travels. ---
    const looks: [number, number, number, string?][] = [
      [OPEN - t(60), 0, 5, EASE.out], [LOOK + t(120), -1, 0.1], [LOOK + t(290), -1, 0.1, EASE.out],
      [LOOK + t(440), 1, -0.15], [LOOK + t(620), 1, -0.15, EASE.inOut], [LOOK + t(770), 0, 0],
      [LAST.done + t(20), 0, 0, EASE.inOut], [LAST.done + t(170), 0, -0.5, EASE.inOut], [CLOSE, 0, 0.3],
    ];
    const clampY = (y: number) => clamp(y, -1, 1);
    animate(d.pearl, looks.map(([ms, x, y, e]): Key => [ms, { transform: `translate(${n1(x * 42)}px, ${n1(clampY(y) * 9)}px)` }, e]));
    animate(d.gaze, looks.map(([ms, x, y, e]): Key => [ms, { transform: `translate(${n1(x * 15)}px, ${n1(clampY(y) * 9)}px) scale(${(1 - Math.abs(x) * 0.12).toFixed(2)}, 1)` }, e]));
    const pupil = (k: number): Keyframe => ({ transform: `scale(${k})` });
    animate(d.pupil, [
      [OPEN - t(60), pupil(0.7), EASE.back], [OPEN + t(130), pupil(1)], [LOOK + t(720), pupil(0.92), EASE.back], [LOOK + t(860), pupil(1.12)],
      ...bs.flatMap((b): Key[] => [[b.shut, pupil(1.12)], [b.reopen + t(110), pupil(1.35), EASE.inOut], [b.done + t(80), pupil(1.05)]]),
    ]);
    const shine = (x: number, opacity: number): Keyframe => ({ transform: `translateX(${x}px)`, opacity });
    animate(d.sheen, [[CRACK, shine(-60, 0)], [OPEN + t(60), shine(-50, 0.9), EASE.inOut], [LOOK + t(800), shine(45, 0.45), EASE.inOut], [LAST.done, shine(-10, 0.9)]]);

    // --- Bubbles: a stream on the way up, then a burst from each clap. ---
    const drift = (b: Mote, f: number, k: number, opacity: number): Keyframe =>
      ({ transform: `translate(${n1(b.dx * f + (Math.round(f * 4) % 2 ? 7 : -7) * b.lag)}px, ${n1(b.dy * f)}px) scale(${k})`, opacity });
    const bursts = [...bs.map((b) => b.shut), SHUT];
    d.stream.forEach((b) => {
      const at = b.lag * t(420);
      animate(b.el, [[at, drift(b, 0, 0.2, 0), EASE.out], [at + t(120), drift(b, 0.25, 1, 1), EASE.inOut], [at + t(480), drift(b, 0.75, 1.05, 1), EASE.out], [at + t(700), drift(b, 1, 1.25, 0)]]);
    });
    d.burst.forEach((b) => {
      const keys: Key[] = [[0, drift(b, 0, 0.2, 0)]];
      bursts.forEach((ms, i) => {
        const at = ms - t(15) + b.lag * t(90), end = Math.min(at + t(640) + b.lag * t(160), (bursts[i + 1] ?? total) - t(20));
        keys.push([at, drift(b, 0, 0.2, 0), EASE.out], [at + t(90), drift(b, 0.35, 1, 1), EASE.out], [end - t(130), drift(b, 0.9, 1.05, 0.95), EASE.out], [end, drift(b, 1, 1.35, 0)], [end + t(5), drift(b, 0, 0.2, 0)]);
      });
      animate(b.el, keys);
    });
    d.sand.forEach((g) => {
      const keys: Key[] = [[0, drift(g, 0, 0.3, 0)]];
      bursts.forEach((ms, i) => {
        const at = ms - t(25), end = Math.min(at + t(430) + g.lag * t(200), (bursts[i + 1] ?? total) - t(20));
        keys.push([at, drift(g, 0, 0.3, 0), EASE.out], [at + t(60), drift(g, 0.45, 0.9, g.opacity), EASE.out], [at + t(230), drift(g, 0.85, 1.2, g.opacity * 0.8), EASE.inOut], [end, drift(g, 1, 1.5, 0)], [end + t(5), drift(g, 0, 0.3, 0)]);
      });
      animate(g.el, keys);
    });
    await s.run(total);
  },
};

interface Mote { el: SVGElement; dx: number; dy: number; lag: number; opacity: number }

interface DrawnShell {
  el: SVGElement;
  body: SVGElement;
  /** The outer halves, ribs and all. */
  upper: SVGElement;
  lower: SVGElement;
  /** Pieces of the wavy rim with the ribs behind them. `open`, `shut`: heights; `lean`: tilt when open. */
  rims: { pad: SVGElement; rib: SVGElement; f: number; open: number; shut: number; lean: number }[];
  /** The fans' ribs. from: 0 in the middle … 1 at the corners. */
  ribs: { el: SVGElement; from: number }[];
  pearl: SVGElement;
  gaze: SVGElement;
  pupil: SVGElement;
  sheen: SVGElement;
  stream: Mote[];
  burst: Mote[];
  sand: Mote[];
}

function drawShell(o: ShellOptions): DrawnShell {
  const random = seeded(33);
  const id = (name: string) => nextId(`shell-${name}`);
  const ids = { top: id("top"), low: id("low"), pad: id("pad"), nacre: id("nacre"), pearl: id("pearl"), shade: id("shade"), sheen: id("sheen"), inside: id("inside"), glow: id("glow") };
  const ink = darker(o.shellColor, 74);
  const tone = (percent: number) => mix(o.shellColor, o.bandColor, percent);
  // One gradient per half in drawing coordinates, so fans and rims shade as one surface.
  const defs: SVGElement[] = [
    gradient(ids.top, [[0, tone(30)], [0.3, tone(8)], [0.48, darker(o.shellColor, 13)], [0.72, tone(12)], [1, tone(74)]], { gradientUnits: "userSpaceOnUse", cx: CX, cy: CY, r: 188 }),
    gradient(ids.low, [[0, tone(6)], [0.42, darker(o.shellColor, 26)], [0.7, darker(o.shellColor, 8)], [1, tone(42)]], { gradientUnits: "userSpaceOnUse", cx: CX, cy: CY, r: 140 }),
    gradient(ids.pad, [[0, tone(4)], [1, tone(58)]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
  ];

  // --- Fans: fat ribs from the opening to a scalloped outer edge, crossed by growth bands. ---
  const ribs: DrawnShell["ribs"] = [];
  const fan = (top: boolean) => {
    const n = top ? RIBS : RIBS - 1;
    const parts = Array.from({ length: n }, (_, i) => {
      const f0 = (i / n) * 2 - 1, f1 = f0 + 2 / n, mid = (f0 + f1) / 2;
      const at = (f: number, g: number): Pt => { const [ax, ay] = archAt(f, top), [bx, by] = tipAt(f, top); return [ax + (bx - ax) * g, ay + (by - ay) * g]; };
      const p = (f: number, g: number) => at(f, g).map(n1).join(" ");
      // Left open at the foot: there the rib runs on into the moving edge.
      const contour = `M${p(f0, 0)}L${p(f0, 0.96)}C${p(f0 + 0.02, 1.14)} ${p(f1 - 0.02, 1.14)} ${p(f1, 0.96)}L${p(f1, 0)}`;
      const outline = `${contour}L${p(f1, -0.05)}L${p(f0, -0.05)}Z`;
      const arcs = (g: number) => `M${p(f0, g)}Q${p(mid, g + 0.16)} ${p(f1, g)}`;
      const w = 2 / n;
      const [hx, hy] = at(mid, 0);
      const rib = hinged(hx, hy, [
        svg("path", { d: outline, fill: `url(#${top ? ids.top : ids.low})` }),
        svg("path", { d: `M${p(f0 + w * 0.62, -0.05)}L${p(f0 + w * 0.62, 1.02)}Q${p(f1 - w * 0.06, 1.1)} ${p(f1, 0.96)}L${p(f1, -0.05)}Z`, fill: darker(o.shellColor, 55), opacity: 0.26 }),
        svg("path", { d: arcs(0.24) + arcs(0.55) + arcs(0.82), fill: "none", stroke: o.bandColor, "stroke-width": 6, opacity: top ? 0.75 : 0.5 }),
        svg("path", { d: arcs(0.13) + arcs(0.4) + arcs(0.69), fill: "none", stroke: ink, "stroke-width": 1.5, opacity: 0.35 }),
        svg("path", { d: `M${p(f0 + w * 0.32, 0.34)}L${p(f0 + w * 0.32, 0.92)}`, fill: "none", stroke: "#fff", "stroke-width": 4.5, "stroke-linecap": "round", opacity: top ? 0.6 : 0.28 }),
        svg("path", { d: contour, fill: "none", stroke: ink, "stroke-width": 2.4, "stroke-linejoin": "round" }),
      ]);
      ribs.push({ el: rib.move, from: Math.abs(mid) });
      return { el: rib.el, from: Math.abs(mid), outline };
    });
    // The middle rib lies on top, the others tuck under it to both sides.
    return [
      // One heavy contour round the whole fan, so it reads as a single shell.
      svg("path", { d: parts.map((q) => q.outline).join(""), fill: ink, stroke: ink, "stroke-width": 9, "stroke-linejoin": "round" }),
      ...parts.sort((a, b) => b.from - a.from).map((q) => q.el),
    ];
  };

  // --- The moving edge: one piece per rib. ------------------------------------------------
  const rims: DrawnShell["rims"] = [];
  const edge = (top: boolean) => {
    const n = top ? RIBS : RIBS - 1, sign = top ? -1 : 1, reach = top ? UP : DOWN;
    const behind: SVGElement[] = [], front: SVGElement[] = [];
    for (let i = 0; i < n; i++) {
      const f = ((i + 0.5) / n) * 2 - 1, x = CX + f * HALF, w = HALF / n + 1;
      const y = (g: number, h: number) => h * bow(clamp(f + g / n, -1, 1));
      const arch = (g: number) => CY + sign * reach * bow(clamp(f + g / n, -1, 1));
      // The rib from the arch to the seam, drawn shut and hinged at the arch.
      const hinge = arch(0);
      const strip = (l: number, r: number) => `M${n1(CX + (f + l / n) * HALF)} ${n1(arch(l) + sign * 3)}L${n1(CX + (f + r / n) * HALF)} ${n1(arch(r) + sign * 3)}L${n1(CX + (f + r / n) * HALF)} ${n1(CY + y(r, SAG))}L${n1(CX + (f + l / n) * HALF)} ${n1(CY + y(l, SAG))}Z`;
      const across = (k: number) => { const at = (g: number) => arch(g) + (CY + y(g, SAG) - arch(g)) * k; return `M${n1(x - w)} ${n1(at(-1))}Q${n1(x)} ${n1(at(0) - sign * 6)} ${n1(x + w)} ${n1(at(1))}`; };
      const rib = hinged(x, hinge, [
        svg("path", { d: strip(-1, 1), fill: `url(#${top ? ids.top : ids.low})` }),
        svg("path", { d: strip(0.2, 1), fill: darker(o.shellColor, 58), opacity: 0.28 }),
        svg("path", { d: across(0.3) + across(0.68), fill: "none", stroke: o.bandColor, "stroke-width": 6, opacity: top ? 0.7 : 0.45 }),
        svg("path", { d: strip(-1, -1) + strip(1, 1), fill: "none", stroke: ink, "stroke-width": 1.4 }),
        svg("path", { d: across(0.5), fill: "none", stroke: ink, "stroke-width": 1.6, opacity: 0.35 }),
      ]);
      behind.push(rib.el);
      // The rim piece itself: a rounded tongue pointing at the other half.
      const h = (top ? 11 : 9) * (0.72 + 0.28 * bow(f)), s = -sign;
      const pad = svg("g", {}, [
        svg("path", { d: `M${n1(-w - 0.6)} ${-s * 9} Q0 ${-s * 13} ${n1(w + 0.6)} ${-s * 9} C${n1(w + 1.5)} ${n1(s * h * 0.6)} ${n1(w * 0.5)} ${n1(s * h)} 0 ${n1(s * h)} C${n1(-w * 0.5)} ${n1(s * h)} ${n1(-w - 1.5)} ${n1(s * h * 0.6)} ${n1(-w - 0.6)} ${-s * 9} Z`, fill: top ? `url(#${ids.pad})` : darker(o.shellColor, 6), stroke: ink, "stroke-width": 3, "stroke-linejoin": "round" }),
        svg("path", { d: `M${n1(-w * 0.7)} ${n1(s * (h - 8))} Q0 ${n1(s * (h + 1))} ${n1(w * 0.7)} ${n1(s * (h - 8))}`, fill: "none", stroke: o.bandColor, "stroke-width": 3, "stroke-linecap": "round", opacity: top ? 0.95 : 0.6 }),
      ]);
      const slope = (reach * (bow(clamp(f + 0.09, -1, 1)) - bow(clamp(f - 0.09, -1, 1)))) / (0.18 * HALF);
      rims.push({ pad, rib: rib.move, f, open: sign * reach * bow(f), shut: SAG * bow(f) + (top ? 0 : 7), lean: clamp((Math.atan(sign * slope) * 180) / Math.PI, -40, 40) });
      front.push(svg("g", { transform: `translate(${n1(x)} ${CY})` }, [pad]));
    }
    return [...behind, ...front];
  };
  const upper = hinged(CX, CY, [...fan(true), ...edge(true)]);
  const lower = hinged(CX, CY, [...fan(false), ...edge(false)]);

  // --- Inside: nacre in shimmering layers, darkest at the back. -----------------------------
  const bowed = (g: number, h: number): Pt => [CX + (g * 2 - 1) * HALF, CY + h * bow(g * 2 - 1)];
  const opening = `${line(steps(24).map((g) => bowed(g, -UP - 6)))}${line(steps(24).map((g) => bowed(1 - g, DOWN + 6))).replace("M", "L")}Z`;
  defs.push(
    gradient(ids.nacre, [[0, lighter(o.nacreColor, 62)], [0.45, lighter(o.nacreColor, 22)], [0.8, darker(o.nacreColor, 22)], [1, darker(o.nacreColor, 58)]], { cx: 0.5, cy: 0.58, r: 0.58 }),
    gradient(ids.shade, [[0, "#000", 0.62], [0.34, "#000", 0.18], [0.6, "#000", 0]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
    gradient(ids.sheen, [[0, "#fff", 0], [0.5, "#fff", 0.55], [1, "#fff", 0]], { x1: 0, x2: 1, y1: 0, y2: 0 }),
    gradient(ids.glow, [[0, lighter(o.pearlColor, 50), 0.85], [0.6, o.pearlColor, 0.28], [1, o.pearlColor, 0]]),
    svg("clipPath", { id: ids.inside }, [svg("path", { d: opening })]),
  );
  const swirl = (h: number) => line(steps(24).map((g) => bowed(g, h)));
  const sheen = svg("g", {}, [svg("path", { d: "M150 70 L205 70 L170 260 L115 260 Z M232 70 L250 70 L215 260 L197 260 Z", fill: `url(#${ids.sheen})` })]);

  // --- Pearl. ---------------------------------------------------------------------------------
  defs.push(gradient(ids.pearl, [
    [0, "#fff"], [0.3, lighter(o.pearlColor, 30)], [0.62, o.pearlColor], [0.82, mix(o.pearlColor, "#c58fc9", 38)], [0.94, mix(o.pearlColor, o.nacreColor, 55)], [1, lighter(mix(o.pearlColor, o.nacreColor, 50), 18)],
  ], { cx: 0.42, cy: 0.36, r: 0.68 }));
  const pupil = svg("g", {}, [svg("circle", { r: 21, fill: darker(o.nacreColor, 86) })]);
  const gaze = svg("g", {}, [
    // Orient: the soft ring of colour that turns a pearl into an iris.
    svg("circle", { r: 35, fill: "none", stroke: o.nacreColor, "stroke-width": 9, opacity: 0.35 }),
    svg("circle", { r: 30, fill: "none", stroke: mix("#d77fb8", o.nacreColor, 40), "stroke-width": 6, opacity: 0.55 }),
    svg("circle", { r: 26, fill: darker(o.nacreColor, 20), opacity: 0.85 }),
    pupil,
  ]);
  const pearl = svg("g", {}, [
    svg("ellipse", { cx: CX, cy: CY + 58, rx: 56, ry: 13, fill: "#000", opacity: 0.35 }),
    svg("circle", { cx: CX, cy: CY + 4, r: PEARL + 22, fill: `url(#${ids.glow})` }),
    svg("g", { transform: `translate(${CX} ${CY + 4})` }, [
      svg("circle", { r: PEARL, fill: `url(#${ids.pearl})`, stroke: darker(o.nacreColor, 62), "stroke-width": 3 }),
      gaze,
      svg("path", { d: "M22 45 A50 50 0 0 0 48 14", fill: "none", stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", opacity: 0.6 }),
      svg("ellipse", { cx: -17, cy: -22, rx: 12, ry: 8.5, transform: "rotate(-38 -17 -22)", fill: "#fff" }),
      svg("circle", { cx: 15, cy: 17, r: 4, fill: "#fff", opacity: 0.85 }),
    ]),
  ]);
  const inside = svg("g", { "clip-path": `url(#${ids.inside})` }, [
    svg("path", { d: opening, fill: `url(#${ids.nacre})` }),
    svg("path", { d: swirl(-56) + swirl(-38) + swirl(52), fill: "none", stroke: "#ffc4e4", "stroke-width": 5, opacity: 0.35 }),
    svg("path", { d: swirl(-47) + swirl(44) + swirl(28), fill: "none", stroke: "#c9fff2", "stroke-width": 4, opacity: 0.4 }),
    sheen, pearl,
    svg("path", { d: opening, fill: `url(#${ids.shade})` }),
  ]);

  // --- Bubbles and sand, rim lit so they show on white and on black. ----------------------------
  const motes = (n: number, make: (i: number) => { x: number; y: number; dx: number; dy: number; opacity?: number; parts: SVGElement[] }) => {
    const list: Mote[] = [], nodes: SVGElement[] = [];
    for (let i = 0; i < n; i++) {
      const m = make(i), el = svg("g", { opacity: 0 }, m.parts);
      list.push({ el, dx: m.dx, dy: m.dy, lag: random(), opacity: m.opacity ?? 1 });
      nodes.push(svg("g", { transform: `translate(${n1(m.x)} ${n1(m.y)})` }, [el]));
    }
    return { list, nodes };
  };
  const bubble = (r: number) => [
    svg("circle", { r: n1(r), fill: "#dff6ff", "fill-opacity": 0.35, stroke: "#2f7f9e", "stroke-width": 2.6 }),
    svg("circle", { r: n1(r - 1.6), fill: "none", stroke: "#eefcff", "stroke-width": 1.6 }),
    svg("path", { d: `M${n1(-r * 0.55)} ${n1(-r * 0.1)} A${n1(r * 0.56)} ${n1(r * 0.56)} 0 0 1 ${n1(-r * 0.05)} ${n1(-r * 0.55)}`, fill: "none", stroke: "#fff", "stroke-width": n1(Math.max(1.6, r * 0.24)), "stroke-linecap": "round" }),
  ];
  const stream = motes(o.bubbles ? 9 : 0, (i) => ({ x: 60 + i * 35, y: 300 - random() * 30, dx: (random() - 0.5) * 50, dy: -190 - random() * 110, parts: bubble(5 + random() * 10) }));
  const burst = motes(o.bubbles ? 10 : 0, (i) => {
    const side = i % 2 ? 1 : -1;
    return { x: CX + side * (HALF + 6 - (i % 5) * 7), y: CY - 6, dx: side * (26 + random() * 62), dy: -95 - random() * 100, parts: bubble(4 + random() * 9) };
  });
  const sand = motes(o.sand ? 18 : 0, (i) => {
    const side = i % 2 ? 1 : -1, big = i < 8;
    const r = big ? 11 + random() * 9 : 2.6 + random() * 2.4;
    return {
      x: CX + side * (HALF + 8), y: CY + 6, dx: side * (22 + random() * (big ? 46 : 84)), dy: (random() - 0.35) * (big ? 46 : 80), opacity: big ? 0.72 : 1,
      parts: [svg("circle", { r: n1(r), fill: i % 3 ? "#e9cf9c" : "#d3b077", ...(big ? {} : { stroke: "#86643a", "stroke-width": 1.2 }) })],
    };
  });

  // Little wings at the hinge line: they hide where the halves meet and make the corners of the eye.
  const ears = [-1, 1].map((side) => svg("path", {
    d: `M${CX + side * (HALF - 14)} ${CY - 13} Q${CX + side * (HALF + 16)} ${CY - 19} ${CX + side * (HALF + 27)} ${CY - 11} Q${CX + side * (HALF + 21)} ${CY + 2} ${CX + side * (HALF + 27)} ${CY + 14} Q${CX + side * (HALF + 14)} ${CY + 19} ${CX + side * (HALF - 14)} ${CY + 13} Q${CX + side * (HALF - 2)} ${CY} ${CX + side * (HALF - 14)} ${CY - 13} Z`,
    fill: tone(70), stroke: ink, "stroke-width": 3.2, "stroke-linejoin": "round",
  }));
  const body = hinged(CX, CY + 60, [inside, lower.el, upper.el, ...ears]);
  return {
    el: svg("g", {}, [svg("defs", {}, defs), ...sand.nodes, ...stream.nodes, body.el, ...burst.nodes]),
    body: body.move, upper: upper.move, lower: lower.move, ribs, rims, pearl, gaze, pupil, sheen,
    stream: stream.list, burst: burst.list, sand: sand.list,
  };
}
