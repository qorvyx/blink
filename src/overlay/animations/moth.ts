import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, blinkCount, clamp, colorMenu, div, fadeTrack, gradient, hinge, nextId, place, positionMenu, sizeMenu, svg,
  type Key, type Position,
} from "./kit";
import "./moth.css";

export interface MothOptions {
  position: Position;
  /** Wingspan in px. */
  size: number;
  /** Wing-fold blinks per reminder (1–3). */
  blinks: number;
  /** The eyespots glance around before blinking. */
  lookAround: boolean;
  /** Specks of wing dust when the wings snap open. */
  dust: boolean;
  wingColor: string;
  /** Pale bands, body fur and dust. */
  bandColor: string;
  /** Iris of the two eyespots. */
  eyeColor: string;
  /** Wing edges, veins and markings. */
  outlineColor: string;
  speed: number;
}

const INK = "#17120f";

// One right-hand wing pair, with the thorax at 0,0. The left side is mirrored.
const FOREWING =
  "M3 -20 C34 -66 96 -118 166 -128 C184 -130 192 -120 186 -106 C182 -96 186 -88 180 -78 " +
  "C174 -70 176 -60 168 -52 C162 -44 162 -34 152 -28 C132 -14 100 -16 70 -8 C42 -2 20 6 3 6 Z";
const HINDWING =
  "M3 -8 C30 -26 104 -32 138 -10 C150 0 152 14 150 26 C154 38 146 48 142 58 C140 72 128 78 120 86 " +
  "C112 98 98 98 88 100 C74 104 62 94 54 84 C36 66 14 44 3 22 Z";
const SPOT = { x: 86, y: 38 };

/** Fur: long and short tufts around an ellipse, all combed downwards. */
function fur(cx: number, cy: number, rx: number, ry: number, n: number, depth: number): string {
  const at = (i: number, out: number) => {
    const a = (i / n) * Math.PI * 2;
    return `${(cx + Math.sin(a) * (rx + out)).toFixed(1)} ${(cy - Math.cos(a) * (ry + out)).toFixed(1)}`;
  };
  let d = `M${at(0, 0)}`;
  for (let i = 0; i < n; i++) {
    const lean = 0.5 + 0.42 * Math.sin(((i + 0.5) / n) * Math.PI * 2);
    const len = depth * [1, 0.45, 0.8, 0.3, 0.65][i % 5];
    d += `Q${at(i + lean * 0.4, len * 0.9)} ${at(i + lean, len)}L${at(i + 1, 0)}`;
  }
  return `${d}Z`;
}

/** Repeatable scatter in 0..1: the same dust every time, but without a pattern. */
const scatter = (i: number, salt: number) => {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5;
  return v - Math.floor(v);
};

/**
 * A moth flutters in with its hindwings covered, then sweeps the forewings up
 * to bare two big eyespots, as real eyed moths do to startle a bird. The whole
 * wings fold shut and snap open: a blink the size of the moth.
 */
export const moth: BlinkAnimation<MothOptions> = {
  id: "moth",
  name: "Moth wings",
  defaults: {
    position: "center",
    size: 380,
    blinks: 1,
    lookAround: true,
    dust: true,
    wingColor: "#b9582f",
    bandColor: "#f6e0b5",
    eyeColor: "#4fb0b5",
    outlineColor: "#44201a",
    speed: 1,
  },
  menus: [
    sizeMenu("size", [240, 380, 540, 760]),
    positionMenu(),
    colorMenu([
      ["Emperor", { wingColor: "#b9582f", bandColor: "#f6e0b5", eyeColor: "#4fb0b5", outlineColor: "#44201a" }],
      ["Luna", { wingColor: "#a5cf8f", bandColor: "#f8f6d8", eyeColor: "#e0773c", outlineColor: "#35533f" }],
      ["Rosy maple", { wingColor: "#e87f98", bandColor: "#fdeaa4", eyeColor: "#8a5a34", outlineColor: "#6d2743" }],
      ["Blue dusk", { wingColor: "#41658f", bandColor: "#dfe9ee", eyeColor: "#f0ab3d", outlineColor: "#1b2b45" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const n = blinkCount(o.blinks);
    const line = { fill: "none", stroke: o.outlineColor, "stroke-linecap": "round", "stroke-linejoin": "round" };
    const sheenGrad = nextId("moth-sheen"), irisGrad = nextId("moth-iris"), rootGrad = nextId("moth-root");

    // --- Eyespot: built like an eye, with a limbus, iris streaks and a wet glint.
    const eyespot = (mirrored: boolean) => {
      const { x, y } = SPOT;
      const clip = nextId("moth-spot");
      const streaks: string[] = [];
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const r1 = 14 + (i % 3) * 2, r2 = 24 + ((i * 7) % 5);
        streaks.push(`M${(x + Math.cos(a) * r1).toFixed(1)} ${(y + Math.sin(a) * r1).toFixed(1)}L${(x + Math.cos(a) * r2).toFixed(1)} ${(y + Math.sin(a) * r2).toFixed(1)}`);
      }
      // The light comes from one side, so the glint must not be mirrored.
      const lit = mirrored ? 1 : -1;
      const pupil = hinge(svg("circle", { cx: x, cy: y, r: 13.5, fill: INK }), x, y);
      const gaze = svg("g", {}, [
        svg("circle", { cx: x, cy: y, r: 29, fill: `url(#${irisGrad})` }),
        svg("path", { d: streaks.join(""), stroke: "#fff", "stroke-width": 1.2, opacity: 0.4, "stroke-linecap": "round" }),
        svg("circle", { cx: x, cy: y, r: 28.5, fill: "none", stroke: INK, "stroke-width": 4, opacity: 0.75 }),
        pupil,
      ]);
      const el = svg("g", {}, [
        svg("circle", { cx: x, cy: y, r: 47, fill: o.outlineColor }),
        svg("circle", { cx: x, cy: y, r: 42.5, fill: o.bandColor }),
        svg("clipPath", { id: clip }, [svg("circle", { cx: x, cy: y, r: 37 })]),
        svg("circle", { cx: x, cy: y, r: 37, fill: "#fffaf0" }),
        svg("g", { "clip-path": `url(#${clip})` }, [
          gaze,
          svg("ellipse", { cx: x, cy: y - 34, rx: 42, ry: 19, fill: INK, opacity: 0.3 }),
        ]),
        svg("ellipse", { cx: x + lit * 10, cy: y - 12, rx: 7.5, ry: 6, fill: "#fff", transform: `rotate(${lit * 30} ${x + lit * 10} ${y - 12})` }),
        svg("circle", { cx: x - lit * 11, cy: y + 13, r: 3, fill: "#fff", opacity: 0.8 }),
        svg("circle", { cx: x, cy: y, r: 37, fill: "none", stroke: INK, "stroke-width": 3 }),
        // Dark upper lid line, longer towards the outer corner.
        svg("path", { d: `M${x - 38} ${y + 2} C${x - 36} ${y - 48} ${x + 34} ${y - 50} ${x + 50} ${y - 8} C${x + 30} ${y - 38} ${x - 26} ${y - 38} ${x - 38} ${y + 2} Z`, fill: INK }),
      ]);
      return { el, gaze, pupil };
    };

    // --- Wings. ------------------------------------------------------------------
    const wingArt = (d: string, inner: SVGElement[]) => {
      const clip = nextId("moth-clip");
      const shade = svg("path", { d, fill: "#1a0f14", opacity: 0 });
      return {
        shade,
        parts: [
          svg("clipPath", { id: clip }, [svg("path", { d })]),
          // Pale rim under the dark edge: readable on dark screens.
          svg("path", { d, fill: "none", stroke: o.bandColor, "stroke-width": 8, "stroke-linejoin": "round" }),
          svg("path", { d, fill: o.wingColor }),
          svg("path", { d, fill: `url(#${sheenGrad})` }),
          svg("g", { "clip-path": `url(#${clip})` }, inner),
          svg("path", { d, ...line, "stroke-width": 3 }),
          shade,
        ],
      };
    };
    const side = (mirrored: boolean) => {
      const spot = eyespot(mirrored);
      const hind = wingArt(HINDWING, [
        // Scalloped border, then a row of little moons.
        svg("path", { d: "M160 -6 C142 4 142 20 136 32 C134 46 124 56 116 70 C104 84 84 88 72 86 C56 82 40 66 26 50 L40 110 H170 Z", fill: o.outlineColor, opacity: 0.55 }),
        svg("path", { d: "M160 6 C148 14 148 26 142 38 C140 50 130 62 122 76 C108 92 86 94 70 92", fill: "none", stroke: o.bandColor, "stroke-width": 5, "stroke-dasharray": "9 6", "stroke-linecap": "round" }),
        svg("path", { d: "M0 0 L60 -20 M0 4 L52 14 M0 8 L46 44 M2 14 L56 78", ...line, "stroke-width": 1.8, opacity: 0.4 }),
        svg("path", { d: "M0 -30 H60 V90 H0 Z", fill: `url(#${rootGrad})` }),
        spot.el,
      ]);
      const fore = wingArt(FOREWING, [
        svg("path", { d: "M156 -140 C152 -112 158 -100 148 -88 C144 -74 146 -62 136 -52 C132 -40 130 -30 118 -10 L200 0 V-140 Z", fill: o.outlineColor, opacity: 0.6 }),
        svg("path", { d: "M146 -140 C140 -112 146 -100 137 -88 C132 -74 134 -62 124 -52 C120 -40 118 -30 106 -8", fill: "none", stroke: o.bandColor, "stroke-width": 9 }),
        svg("path", { d: "M133 -140 C128 -110 133 -98 125 -86 C120 -72 122 -60 112 -50 C108 -40 106 -28 95 -8", ...line, "stroke-width": 2.6, opacity: 0.75 }),
        svg("path", { d: "M176 -122 C166 -110 172 -100 164 -92 C160 -80 162 -70 154 -62 C150 -52 150 -42 142 -34", fill: "none", stroke: o.bandColor, "stroke-width": 4, "stroke-dasharray": "2 9", "stroke-linecap": "round" }),
        svg("path", { d: "M52 -80 C54 -52 48 -30 40 2", fill: "none", stroke: o.bandColor, "stroke-width": 5, opacity: 0.85 }),
        svg("path", { d: "M44 -76 C46 -52 41 -30 33 4", ...line, "stroke-width": 2.6, opacity: 0.7 }),
        svg("path", { d: "M0 -14 C50 -50 100 -86 170 -110 M0 -10 C50 -36 110 -60 166 -72 M0 -6 C46 -24 100 -36 148 -38", ...line, "stroke-width": 1.8, opacity: 0.35 }),
        svg("path", { d: "M84 -66 q10 -10 18 0 q-6 -2 -9 4 q-4 -6 -9 -4 Z", fill: o.bandColor, stroke: o.outlineColor, "stroke-width": 2 }),
        svg("path", { d: "M0 -60 H60 V20 H0 Z", fill: `url(#${rootGrad})` }),
      ]);
      const hindEl = hinge(svg("g", {}, hind.parts), 0, 0);
      const foreEl = hinge(svg("g", {}, fore.parts), 0, -8);
      const fold = hinge(svg("g", {}, [hindEl, foreEl]), 0, 0);
      return { fold, hind: hindEl, fore: foreEl, shades: [hind.shade, fore.shade], spot, group: svg("g", { transform: `translate(200 150)${mirrored ? " scale(-1 1)" : ""}` }, [fold]) };
    };
    const sides = [side(true), side(false)];

    // --- Body: striped abdomen, fur collar, feathered antennae. ----------------
    const bodyRim = { stroke: o.outlineColor, "stroke-width": 2.6, "stroke-linejoin": "round" };
    const abdomen = hinge(svg("g", {}, [
      svg("path", { d: "M188 158 C182 184 188 214 200 234 C212 214 218 184 212 158 Z", fill: o.wingColor, ...bodyRim }),
      ...[174, 189, 203, 216].map((y, i) => svg("path", { d: `M${187.5 + i * 1.6} ${y} Q200 ${y + 7} ${212.5 - i * 1.6} ${y}`, fill: "none", stroke: o.bandColor, "stroke-width": 4.4 - i * 0.5, "stroke-linecap": "round" })),
    ]), 200, 160);
    const antenna = (dir: number) => {
      const pt = (f: number) => [200 + dir * (5 + 50 * f), 118 - 62 * f + 22 * f * f];
      let combs = "";
      for (let i = 2; i <= 13; i++) {
        const f = i / 14, [x, y] = pt(f), len = 13 * Math.sin(Math.PI * (0.12 + f * 0.86)) + 2;
        combs += `M${x.toFixed(1)} ${y.toFixed(1)}l${(dir * len * 0.15).toFixed(1)} ${(-len).toFixed(1)}M${x.toFixed(1)} ${y.toFixed(1)}l${(dir * len * 0.8).toFixed(1)} ${(len * 0.5).toFixed(1)}`;
      }
      const spine = `M${pt(0).join(" ")}` + Array.from({ length: 14 }, (_, i) => `L${pt((i + 1) / 14).map((v) => v.toFixed(1)).join(" ")}`).join("");
      return hinge(svg("g", {}, [
        svg("path", { d: spine + combs, ...line, "stroke-width": 5 }),
        svg("path", { d: spine + combs, ...line, stroke: o.bandColor, "stroke-width": 2 }),
      ]), 200 + dir * 5, 118);
    };
    const antennae = [antenna(-1), antenna(1)];
    const headArt = hinge(svg("g", {}, [
      ...antennae,
      svg("ellipse", { cx: 200, cy: 120, rx: 12, ry: 11, fill: o.wingColor, ...bodyRim }),
      svg("circle", { cx: 191, cy: 118, r: 4.6, fill: INK }), svg("circle", { cx: 209, cy: 118, r: 4.6, fill: INK }),
      svg("circle", { cx: 190, cy: 116.4, r: 1.5, fill: "#fff" }), svg("circle", { cx: 208, cy: 116.4, r: 1.5, fill: "#fff" }),
    ]), 200, 128);
    const thorax = svg("g", {}, [
      svg("path", { d: fur(200, 149, 17, 22, 30, 8), fill: o.bandColor, ...bodyRim }),
      svg("path", { d: fur(200, 140, 11, 11, 20, 6), fill: o.outlineColor, opacity: 0.22 }),
      svg("path", { d: "M191 152 q1 6 4 10 M200 156 v11 M209 152 q-1 6 -4 10 M187 144 q0 5 2 8 M213 144 q0 5 -2 8", ...line, "stroke-width": 1.8, opacity: 0.5 }),
    ]);

    const specks = o.dust && !reducedMotion
      ? Array.from({ length: 30 }, (_, i) => {
          const dir = i % 2 ? -1 : 1;
          const x = 200 + dir * (40 + 125 * scatter(i, 1)), y = 70 + 150 * scatter(i, 2);
          return { dir, i, el: hinge(svg("ellipse", { cx: x, cy: y, rx: 2 + 1.6 * scatter(i, 3), ry: 1.6 + scatter(i, 4), fill: o.bandColor, stroke: o.outlineColor, "stroke-width": 0.9, opacity: 0 }), x, y) };
        })
      : [];

    const art = svg("svg", { viewBox: "0 0 400 300", class: "moth-art" }, [
      svg("defs", {}, [
        gradient(irisGrad, [[0.3, "#fff4c9"], [0.62, o.eyeColor], [1, o.eyeColor]]),
        gradient(sheenGrad, [[0, "#fff", 0.28], [0.6, "#fff", 0]], { x1: 0, y1: 0, x2: 0.3, y2: 1 }),
        gradient(rootGrad, [[0, o.outlineColor, 0.55], [1, o.outlineColor, 0]], { x1: 0 }),
      ]),
      abdomen, ...sides.map((x) => x.group), headArt, thorax, ...specks.map((d) => d.el),
    ]);
    const box = div("moth");
    const flight = div("moth-flight", box);
    flight.append(art);
    const size = clamp(o.size, 80, 1200);
    box.style.width = `${size}px`;
    place(box, o.position);
    s.add(box);

    // --- Timeline (ms at speed 1). ----------------------------------------------
    const LAND = t(1000), BARE = t(1120), BARED = t(1400);
    const LOOK = t(1440), START = o.lookAround ? t(2080) : t(1640);
    const bs = s.beats(START, n, { close: 160, hold: 230, open: 340, gap: 280 });
    const last = bs[n - 1];
    const LEAVE = last.done + t(260), TAKEOFF = LEAVE + t(170);
    const total = TAKEOFF + t(900);

    // Folded wings: a thin, dark sliver either side of the body.
    const fold = (x: number, skew = 0): Keyframe => ({ transform: `skewY(${skew}deg) scaleX(${x})` });

    if (reducedMotion) {
      animate(box, fadeTrack(t(400), LEAVE, LEAVE + t(500)));
      // Open wings fade out while a folded copy fades in: no movement, clear blink.
      for (const side of sides) {
        const shut = side.fold.cloneNode(true) as SVGGElement;
        shut.style.transform = "skewY(-10deg) scaleX(0.1)";
        shut.style.opacity = "0";
        side.group.prepend(shut);
        const swap = (rest: number, blink: number) => bs.flatMap((b): Key[] => [[b.at, { opacity: rest }], [b.shut, { opacity: blink }], [b.reopen, { opacity: blink }], [b.done, { opacity: rest }]]);
        animate(side.fold, swap(1, 0));
        animate(shut, swap(0, 1));
      }
      await s.run(LEAVE + t(500));
      return;
    }

    // --- Flight: a swooping curve in, another one out, sampled so the body can
    // bob with every wing beat.
    const W = stage.clientWidth || window.innerWidth, H = stage.clientHeight || window.innerHeight;
    const at = box.getBoundingClientRect(), screen = stage.getBoundingClientRect();
    const mid = { x: at.left - screen.left + at.width / 2, y: at.top - screen.top + at.height / 2 };
    const from = mid.x > W * 0.6 ? 1 : -1; // comes in over the nearer side edge
    const off = size * 0.45;
    const entry = { x: from < 0 ? -off - mid.x : W + off - mid.x, y: (mid.y > H * 0.6 ? -0.3 : 0.25) * H };
    const exit = { x: -from * Math.min(W * 0.42, size * 1.6), y: -mid.y - off };
    const bezier = (p: number[], f: number) => (1 - f) ** 3 * p[0] + 3 * (1 - f) ** 2 * f * p[1] + 3 * (1 - f) * f * f * p[2] + f ** 3 * p[3];
    const FLAP = t(150);
    const swoop = (start: number, end: number, xs: number[], ys: number[], ease: (f: number) => number, scale: (f: number) => number, bank: (f: number) => number): Key[] => {
      const steps = Math.round((end - start) / (FLAP / 4));
      return Array.from({ length: steps + 1 }, (_, i): Key => {
        const f = i / steps, e = ease(f);
        const bob = Math.sin((i / 4) * Math.PI * 2) * size * 0.022 * Math.min(1, 4 * f, 4 * (1 - f));
        return [start + (end - start) * f, { transform: `translate(${bezier(xs, e).toFixed(1)}px, ${(bezier(ys, e) + bob).toFixed(1)}px) rotate(${bank(f).toFixed(1)}deg) scale(${scale(f).toFixed(3)})` }];
      });
    };
    const rest = (y = 0, r = 0): Keyframe => ({ transform: `translate(0px, ${y}px) rotate(${r}deg) scale(1)` });
    const u = size / 400;
    const flightKeys: Key[] = [
      ...swoop(0, LAND, [entry.x, entry.x * 0.55, entry.x * 0.12, 0], [entry.y, entry.y - H * 0.42, H * 0.2, 0],
        (f) => 1 - (1 - f) ** 1.7, (f) => 0.62 + 0.38 * f, (f) => -from * 26 * Math.cos(f * Math.PI * 1.5) * (1 - f)),
      [LAND + t(110), rest(12 * u), EASE.back], [BARED, rest()],
    ];
    for (const b of bs) flightKeys.push([b.at, rest(), EASE.close], [b.shut, rest(7 * u)], [b.reopen, rest(7 * u), EASE.open], [b.reopen + t(180), rest(-10 * u), EASE.inOut], [b.done + t(60), rest()]);
    flightKeys.push([LEAVE, rest(), EASE.out], [TAKEOFF - t(10), rest(14 * u), EASE.in]);
    flightKeys.push(...swoop(TAKEOFF, total, [0, exit.x * -0.45, exit.x * 0.5, exit.x], [14 * u, -H * 0.04, exit.y * 0.25, exit.y],
      (f) => f ** 1.6, (f) => 1 - 0.35 * f, (f) => -from * 24 * Math.sin(f * Math.PI)));
    animate(flight, flightKeys);

    for (const side of sides) {
      const keys: Key[] = [];
      const beatWings = (start: number, end: number) => {
        for (let at = start; at < end - FLAP * 0.4; at += FLAP) keys.push([at, fold(1), EASE.inOut], [at + FLAP / 2, fold(0.38, -14), EASE.inOut]);
      };
      beatWings(0, LAND);
      keys.push([LAND, fold(1), EASE.inOut], [LAND + t(90), fold(0.72, -6), EASE.back], [BARED, fold(1)]);
      for (const b of bs) {
        keys.push(
          [b.at - t(110), fold(1), EASE.inOut], [b.at, fold(1.05, 2), EASE.close],
          [b.shut, fold(0.07, -13), EASE.out], [b.reopen, fold(0.1, -11), EASE.open],
          [b.reopen + t(190), fold(1.09, 5), EASE.inOut], [b.done, fold(0.97, -1), EASE.inOut], [b.done + t(110), fold(1)],
        );
      }
      // A half-fold gathers the wings before the jump.
      keys.push([LEAVE, fold(1), EASE.inOut], [TAKEOFF - t(20), fold(0.55, -10), EASE.out]);
      beatWings(TAKEOFF + t(40), total);
      animate(side.fold, keys);

      // Wings darken as they turn away from the light.
      for (const sh of side.shades) {
        animate(sh, bs.flatMap((b): Key[] => [[b.at, { opacity: 0 }, EASE.close], [b.shut, { opacity: 0.42 }], [b.reopen, { opacity: 0.42 }], [b.reopen + t(180), { opacity: 0 }]]));
      }

      // Forewings: over the spots in flight, swept up to bare them, and they
      // lead into every fold like a brow coming down.
      const r = (d: number): Keyframe => ({ transform: `rotate(${d}deg)` });
      const fk: Key[] = [[0, r(40)], [BARE - t(120), r(40), EASE.inOut], [BARE, r(46), EASE.back], [BARED, r(0)]];
      const tucked: Keyframe = { transform: "rotate(9deg) scale(0.74, 0.42)" };
      const spread = (d: number): Keyframe => ({ transform: `rotate(${d}deg) scale(1, 1)` });
      const hk: Key[] = [[0, tucked], [BARE - t(20), tucked, EASE.back], [BARED, spread(0)]];
      for (const b of bs) {
        fk.push([b.at - t(80), r(0), EASE.inOut], [b.at, r(-4), EASE.close], [b.shut, r(16)], [b.reopen, r(16), EASE.open], [b.reopen + t(210), r(-8), EASE.inOut], [b.done + t(60), r(0)]);
        hk.push([b.at, spread(0), EASE.close], [b.shut + t(40), spread(-8)], [b.reopen + t(30), spread(-8), EASE.open], [b.reopen + t(250), spread(6), EASE.inOut], [b.done + t(130), spread(0)]);
      }
      fk.push([LEAVE, r(0), EASE.inOut], [TAKEOFF, r(40)]);
      hk.push([LEAVE, spread(0), EASE.inOut], [TAKEOFF - t(30), tucked]);
      animate(side.fore, fk);
      animate(side.hind, hk);
    }

    // The spots behave like eyes: widen when bared, look about, tighten after.
    sides.forEach(({ spot }, i) => {
      const flip = i === 0 ? -1 : 1;
      const p = (x: number, y = 0): Keyframe => ({ transform: `translate(${flip * x}px, ${y}px)` });
      if (o.lookAround) {
        animate(spot.gaze, [
          [LOOK, p(0), EASE.out], [LOOK + t(110), p(-9, 1)], [LOOK + t(270), p(-9, 1), EASE.out],
          [LOOK + t(390), p(9, -1)], [LOOK + t(540), p(9, -1), EASE.out], [LOOK + t(630), p(0)],
        ]);
      }
      const z = (v: number): Keyframe => ({ transform: `scale(${v})` });
      const pk: Key[] = [[BARE, z(0.6), EASE.back], [BARED + t(80), z(1)]];
      for (const b of bs) pk.push([b.reopen, z(1.3), EASE.inOut], [b.done + t(160), z(1)], [b.at, z(1), EASE.close], [b.shut, z(1.3)]);
      animate(spot.pupil, pk);
    });

    // Antennae and abdomen drag behind every move.
    antennae.forEach((el, i) => {
      const dir = i ? 1 : -1;
      const r = (d: number): Keyframe => ({ transform: `rotate(${dir * d}deg)` });
      const keys: Key[] = [];
      for (let at = 0, k = 0; at < LAND; at += FLAP, k++) keys.push([at, r(k % 2 ? 22 : 10), EASE.inOut]);
      keys.push([LAND + t(120), r(-14), EASE.back], [BARED + t(80), r(0)]);
      for (const b of bs) keys.push([b.at + t(30), r(0), EASE.inOut], [b.shut + t(70), r(-15), EASE.inOut], [b.reopen + t(60), r(-10), EASE.out], [b.reopen + t(270), r(17), EASE.inOut], [b.done + t(60), r(-5), EASE.inOut], [b.done + t(180), r(0)]);
      keys.push([LEAVE + t(20), r(0), EASE.inOut], [TAKEOFF, r(-12), EASE.out], [TAKEOFF + t(200), r(26)]);
      animate(el, keys);
    });
    const tail = (d: number, y = 1): Keyframe => ({ transform: `rotate(${d}deg) scaleY(${y})` });
    const ak: Key[] = [[0, tail(from * 16), EASE.inOut], [t(500), tail(from * -8), EASE.inOut], [LAND, tail(from * 8, 1.05), EASE.out], [LAND + t(130), tail(from * -7, 0.92), EASE.back], [BARED + t(100), tail(0)]];
    for (const b of bs) ak.push([b.at, tail(0), EASE.inOut], [b.shut + t(50), tail(0, 0.86)], [b.reopen, tail(0, 0.86), EASE.back], [b.reopen + t(260), tail(0, 1.08), EASE.inOut], [b.done + t(90), tail(0)]);
    ak.push([LEAVE, tail(0), EASE.inOut], [TAKEOFF, tail(0, 0.88), EASE.out], [TAKEOFF + t(240), tail(from * 14, 1.06), EASE.inOut], [TAKEOFF + t(560), tail(from * -10)]);
    animate(abdomen, ak);
    const hk: Key[] = [[LAND, { transform: "translateY(0)" }]];
    for (const b of bs) hk.push([b.at, { transform: "translateY(0)" }, EASE.inOut], [b.shut + t(30), { transform: "translateY(4px)" }], [b.reopen, { transform: "translateY(4px)" }, EASE.back], [b.done, { transform: "translateY(0)" }]);
    animate(headArt, hk);

    // Dust: shaken loose as the wings snap open, then sifts down.
    for (const { el, dir, i } of specks) {
      const p = (x: number, y: number, r: number, k: number, opacity: number): Keyframe => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${k})`, opacity });
      const reach = 14 + 62 * scatter(i, 5), lift = 6 - 56 * scatter(i, 6), k = 0.7 + 0.8 * scatter(i, 7);
      const keys: Key[] = [[0, p(0, 0, 0, 0, 0)]];
      for (const b of bs) {
        const go = b.reopen + t(50 + 110 * scatter(i, 8));
        const end = Math.min(go + t(740), b === last ? total : b.done + t(270));
        keys.push(
          [go, p(0, 0, 0, 0.3, 0), EASE.out], [go + (end - go) * 0.3, p(dir * reach, lift, dir * 90, k, 1), EASE.inOut],
          [go + (end - go) * 0.7, p(dir * (reach + 8), lift + 34, dir * 200, k, 0.9), EASE.inOut], [end, p(dir * (reach - 4), lift + 72, dir * 290, k * 0.6, 0)],
        );
      }
      animate(el, keys);
    }

    await s.run(total);
  },
};
