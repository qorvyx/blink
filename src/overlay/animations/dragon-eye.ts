import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, clamp, colorMenu, darker, delayed, eyeCount, eyeCountMenu, fadeTrack, faded, fitWidth, gradient, hinged,
  lighter, mix, n1, nextId, place, positionMenu, seeded, sizeMenu, svg, whileShut, type Key, type Position,
} from "./kit";

export interface DragonEyeOptions {
  position: Position;
  /** Width of one eye, scales included, in px. */
  size: number;
  /** One eye, or a mirrored pair. */
  count: number;
  blinks: number;
  scaleColor: string;
  /** Brow plates and the light edges of the scales. */
  ridgeColor: string;
  irisColor: string;
  /** Fibres round the pupil, its rim light, and the sparks. */
  fireColor: string;
  /** The see-through inner lid that sweeps sideways before each blink. */
  innerLid: boolean;
  /** Embers that rise as the eye closes for good. */
  sparks: boolean;
  speed: number;
}

// Drawing box of one eye. The inner corner is low on the left, the outer
// corner high on the right: that slant is what makes it look fierce.
const W = 350, H = 250, GAP = -44;
const CX = 175, CY = 128;
const ALMOND = "M70 153 C94 107 142 73 196 75 C236 77 262 95 276 115 C256 159 206 183 156 179 C118 176 92 167 70 153 Z";
/** Where the lids meet, a little below the middle, like a real reptile's. */
const SEAM: Pt[] = [[70, 153], [118, 176], [206, 172], [276, 115]];
const IRIS = { x: 178, y: 126, r: 55 };

type Pt = [number, number];
const bezier = ([a, b, c, d]: Pt[], t: number): Pt => {
  const u = 1 - t;
  const at = (i: 0 | 1) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i];
  return [at(0), at(1)];
};
const curve = ([a, b, c, d]: Pt[]) => `M${a} C${b} ${c} ${d}`;

/** One armour scale: base at the origin, blunt tip pointing along +x. */
const scalePath = (l: number, w: number) =>
  `M0 ${n1(-w * 0.42)} Q${n1(l * 0.3)} ${n1(-w * 0.62)} ${n1(l * 0.62)} ${n1(-w * 0.46)} L${n1(l * 0.93)} ${n1(-w * 0.1)} Q${l.toFixed(1)} 0 ${n1(l * 0.93)} ${n1(w * 0.1)} ` +
  `L${n1(l * 0.62)} ${n1(w * 0.46)} Q${n1(l * 0.3)} ${n1(w * 0.62)} 0 ${n1(w * 0.42)} Z`;
/** The half of a scale that falls away from the light: a keel down the middle is what makes it horn, not leaf. */
const facetPath = (l: number, w: number, side: number) =>
  `M0 0 L${n1(l * 0.97)} 0 L${n1(l * 0.62)} ${n1(side * w * 0.46)} Q${n1(l * 0.3)} ${n1(side * w * 0.62)} 0 ${n1(side * w * 0.42)} Z`;

/** Rows of small overlapping scales between two edges: the skin of a lid. */
function lidScales(from: Pt[], to: Pt[], rows: number, columns: number): string {
  let d = "";
  for (let r = 1; r < rows; r++) {
    const point = (c: number): Pt => {
      const [x0, y0] = bezier(from, clamp(c / columns, 0, 1)), [x1, y1] = bezier(to, clamp(c / columns, 0, 1));
      const f = r / rows;
      return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
    };
    const drop = 11 * Math.sign(bezier(to, 0.5)[1] - bezier(from, 0.5)[1]);
    for (let c = r % 2 ? 0 : -0.5; c < columns; c++) {
      const a = point(c), b = point(c + 1);
      d += `M${n1(a[0])} ${n1(a[1])}Q${n1((a[0] + b[0]) / 2)} ${n1((a[1] + b[1]) / 2 + drop)} ${n1(b[0])} ${n1(b[1])}`;
    }
  }
  return d;
}

/**
 * A dragon opens one eye. Scales unfold from a slit, the pupil narrows on
 * you, a glassy inner lid wipes sideways and the heavy lids slam after it.
 * No filters: the scales carry their own light edges, so the drawing reads on
 * any background without the cost of a live shadow.
 */
export const dragonEye: BlinkAnimation<DragonEyeOptions> = {
  id: "dragon-eye",
  name: "Dragon eye",
  pictureAt: 0.4,
  defaults: {
    position: "center", size: 340, count: 1, blinks: 1,
    scaleColor: "#35685f", ridgeColor: "#d9cf9a", irisColor: "#e8590c", fireColor: "#ffd43b",
    innerLid: true, sparks: true, speed: 1,
  },
  menus: [
    sizeMenu("size", [220, 340, 480, 660]),
    positionMenu(),
    eyeCountMenu(),
    colorMenu([
      ["Forest", { scaleColor: "#35685f", ridgeColor: "#d9cf9a", irisColor: "#e8590c", fireColor: "#ffd43b" }],
      ["Lava", { scaleColor: "#6e2a26", ridgeColor: "#e08a52", irisColor: "#f59f00", fireColor: "#fff3a3" }],
      ["Frost", { scaleColor: "#3f6485", ridgeColor: "#c3e2ee", irisColor: "#1c8fb8", fireColor: "#c5fbff" }],
      ["Old gold", { scaleColor: "#7a5a24", ridgeColor: "#f0cf7a", irisColor: "#2b8a3e", fireColor: "#d8f56a" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const count = eyeCount(o.count);
    const eyes = Array.from({ length: count }, (_, i) => drawEye(o, i));
    const width = W * count + GAP * (count - 1);
    const art = svg("svg", { viewBox: `0 0 ${width} ${H}` },
      eyes.map((e, i) => svg("g", {
        // In a pair the left eye is the mirrored one: both inner corners meet at the nose.
        transform: count === 2 && i === 0 ? `translate(${W} 0) scale(-1 1)` : `translate(${i * (W + GAP)} 0)`,
      }, [e.el])));
    art.style.width = fitWidth((clamp(o.size, 80, 1100) * width) / W, width / H);
    place(art, o.position);
    s.add(art);

    // Timeline (ms at speed 1).
    const SLIT = t(170), GROWN = t(620), WAKE = t(560), AWAKE = t(900), LOOK = t(980);
    const bs = s.beats(LOOK + t(1000), o.blinks, { close: 150, hold: 170, open: 340, gap: 420 });
    const SLEEP = bs[bs.length - 1].done + t(300), ASLEEP = SLEEP + t(260);
    const total = ASLEEP + t(560);

    if (reducedMotion) {
      animate(art, fadeTrack(t(300), ASLEEP, ASLEEP + t(300)));
      for (const e of eyes) {
        e.membrane.setAttribute("opacity", "0");
        for (const lid of [e.upper, e.lower]) {
          const keys: Key[] = [[0, { opacity: 0 }]];
          keys.push(...whileShut(bs, (b) => b.at - t(60)));
          animate(lid, keys);
        }
      }
      return s.run(ASLEEP + t(300));
    }

    eyes.forEach((e, i) => {
      // The second eye trails by a hair, so a pair looks alive.
      const lag = i * t(40);
      moveEye(e, lag, count === 2 && i === 0 ? -1 : 1);
    });

    // `facing` is -1 for the mirrored eye, so a pair looks the same way.
    function moveEye(e: DrawnEye, lag: number, facing: number) {
      const beats = delayed(bs, lag);

      // The socket: a slit cuts open sideways, then swells; at the end it seals.
      const pose = (x: number, y: number, opacity = 1): Keyframe => ({ transform: `scale(${x}, ${y})`, opacity });
      animate(e.socket, [
        [lag, pose(0.05, 0.05, 0), EASE.out],
        [SLIT + lag, pose(1.04, 0.1), EASE.inOut],
        [SLIT + lag + t(60), pose(1.04, 0.1), EASE.back],
        [t(480) + lag, pose(1, 1)],
        [ASLEEP + t(130) + lag, pose(1, 1), EASE.in],
        [ASLEEP + t(330) + lag, pose(1.03, 0.07), EASE.in],
        [ASLEEP + t(460) + lag, pose(0.05, 0.03, 0)],
      ]);

      // The whole head: nods with each blink, and leans in before the first one.
      const head = (y: number, r = 0, k = 1): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg) scale(${k})` });
      const headKeys: Key[] = [
        [0, head(0)],
        [WAKE, head(0), EASE.back],
        [AWAKE, head(-3, -1.5)],
        [LOOK + t(430), head(-3, -1.5), EASE.inOut],
        [LOOK + t(620), head(0, 1, 1.02)],
      ];
      for (const b of beats) {
        headKeys.push(
          [b.at - t(90), head(0, 0.5, 1.02), EASE.inOut], [b.at, head(-3, 0, 1.03), EASE.close],
          [b.shut + t(30), head(6, 0, 0.985)], [b.reopen, head(5, 0, 0.99), EASE.back], [b.done, head(0, 0.5, 1.02)],
        );
      }
      headKeys.push([SLEEP, head(0, 0, 1.01), EASE.inOut], [ASLEEP, head(4)]);
      animate(e.head, headKeys);

      // Scales unfold from the slit outwards, bristle on every blink, and fold back.
      for (const p of e.plates) {
        const at = t(230) + lag + p.order * t(300), out = ASLEEP - t(60) + (1 - p.order) * t(110) + lag;
        const size = (x: number, y = x, r = 0): Keyframe => ({ transform: `rotate(${r}deg) scale(${x}, ${y})` });
        const keys: Key[] = [
          [at, size(0, 0.3, p.sweep * 40), EASE.back],
          [Math.min(at + t(260), GROWN + t(150)), size(1)],
        ];
        for (const b of beats) {
          const wave = p.order * t(70);
          keys.push(
            [b.at + wave * 0.5, size(1), EASE.close],
            [b.shut + wave * 0.5, size(0.84, 1.06, -p.sweep * 5), EASE.inOut],
            [b.reopen + wave, size(0.88, 1.04, -p.sweep * 4), EASE.out],
            [b.reopen + wave + t(130), size(1.1, 1, p.sweep * 5), EASE.inOut],
            [b.done + wave + t(60), size(1)],
          );
        }
        keys.push([out, size(1), EASE.in], [out + t(200), size(0, 0.3, p.sweep * 30)]);
        animate(p.el, keys);
      }

      // The brow is heavy: it presses down first and lifts last.
      const brow = (y: number, r = 0): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg)` });
      const browKeys: Key[] = [[WAKE, brow(7), EASE.back], [AWAKE, brow(-5, -2), EASE.inOut], [LOOK + t(620), brow(2, 1)]];
      for (const b of beats) {
        browKeys.push(
          [b.at - t(80), brow(2, 1), EASE.inOut], [b.at, brow(-4, -1), EASE.close],
          [b.shut, brow(12, 2)], [b.reopen, brow(12, 2), EASE.back], [b.done + t(40), brow(2, 1)],
        );
      }
      browKeys.push([SLEEP, brow(2, 1), EASE.inOut], [ASLEEP, brow(9)]);
      animate(e.brow, browKeys);

      animate(e.ridge, [
        [t(200) + lag, pose(0.6, 0), EASE.back], [t(500) + lag, pose(1, 1)],
        [ASLEEP + t(110) + lag, pose(1, 1), EASE.in], [ASLEEP + t(290) + lag, pose(0.8, 0)],
      ]);

      // Outer lids. They rest slightly closed (a dragon is never wide-eyed),
      // except for the wide flash just before and after a blink.
      const REST = { up: 0.17, low: 0.1 };
      const lid = (k: number): Keyframe => ({ transform: `scaleY(${k})`, opacity: 1 });
      const lidKeys = (rest: number): Key[] => {
        const keys: Key[] = [
          [WAKE + lag, lid(1), EASE.inOut],
          [WAKE + lag + t(90), lid(0.8), EASE.inOut],
          [WAKE + lag + t(150), lid(0.86), EASE.out],
          [AWAKE + lag, lid(0.02), EASE.inOut],
          [AWAKE + lag + t(180), lid(rest)],
          // Narrows its eyes while it looks you over.
          [LOOK + t(430), lid(rest), EASE.inOut],
          [LOOK + t(600), lid(rest * 1.9)],
        ];
        for (const b of beats) {
          keys.push(
            [b.at - t(110), lid(rest * 1.9), EASE.inOut], [b.at, lid(rest * 0.4), EASE.close],
            [b.shut, lid(1)], [b.reopen, lid(1), EASE.open],
            [b.reopen + (b.done - b.reopen) * 0.6, lid(0.01), EASE.inOut], [b.done, lid(rest)],
            [b.done + t(60), lid(rest), EASE.inOut], [b.done + t(180), lid(rest * 1.9)],
          );
        }
        keys.push([SLEEP + lag, lid(rest * 1.9), EASE.inOut], [ASLEEP + lag, lid(1)]);
        return keys;
      };
      animate(e.upper, lidKeys(REST.up));
      animate(e.lower, lidKeys(REST.low));

      // Inner lid: wipes across from the nose side just ahead of the outer lids, and drains back after them.
      if (o.innerLid) {
        const x = (v: number): Keyframe => ({ transform: `translateX(${v}px)` });
        const keys: Key[] = [[0, x(0)], [WAKE + lag, x(0)], [WAKE + lag + t(180), x(0), EASE.inOut], [AWAKE + lag + t(120), x(-240)]];
        for (const b of beats) {
          keys.push([b.at - t(300), x(-240), EASE.inOut], [b.at + t(10), x(0)], [b.reopen + t(120), x(0), EASE.inOut], [b.done + t(110), x(-240)]);
        }
        animate(e.membrane, keys);
      } else {
        e.membrane.setAttribute("opacity", "0");
      }

      // Gaze: a slow look to each side, then it locks on to you.
      const gaze = (gx: number, gy = 0): Keyframe => ({ transform: `translate(${gx * facing}px, ${gy}px)` });
      animate(e.look, [
        [AWAKE, gaze(0), EASE.out], [LOOK + t(120), gaze(-27, 5)], [LOOK + t(320), gaze(-27, 5), EASE.out],
        [LOOK + t(450), gaze(24, -4)], [LOOK + t(620), gaze(24, -4), EASE.inOut], [LOOK + t(740), gaze(0)],
      ]);
      // Pupil: wide in the dark, snaps to a slit in the light, and flares after each blink.
      const slit = (k: number, y = 1): Keyframe => ({ transform: `scale(${k}, ${y})` });
      const pupilKeys: Key[] = [
        [WAKE + t(140), slit(3.4, 0.94), EASE.inOut], [AWAKE + t(130), slit(0.75, 1.02), EASE.inOut],
        [LOOK + t(560), slit(1.5), EASE.out], [LOOK + t(760), slit(0.6)],
      ];
      for (const b of beats) {
        pupilKeys.push([b.at, slit(0.6), EASE.inOut], [b.shut, slit(3)], [b.reopen + t(110), slit(3), EASE.inOut], [b.done + t(60), slit(0.7)]);
      }
      animate(e.pupil, pupilKeys);
      // The fire in the iris turns slowly, so the fibres shimmer.
      animate(e.fibres, [[0, { transform: "rotate(-14deg)" }], [total, { transform: "rotate(16deg)" }]]);

      for (const k of e.sparks) {
        const at = ASLEEP + t(60) + k.delay * t(170);
        const spark = (f: number, scale: number, opacity: number): Keyframe =>
          ({ transform: `translate(${n1(k.dx * f)}px, ${n1(k.dy * f)}px) scale(${scale})`, opacity });
        animate(k.el, [
          [0, spark(0, 0, 0)], [at, spark(0, 0.3, 0), EASE.out], [at + t(70), spark(0.35, 1.2, 1), EASE.out],
          [Math.min(total, at + t(440)), spark(1, 0.2, 0)],
        ]);
      }
    }
    await s.run(total);
  },
};

interface DrawnEye {
  el: SVGElement;
  head: SVGElement;
  socket: SVGElement;
  brow: SVGElement;
  ridge: SVGElement;
  upper: SVGElement;
  lower: SVGElement;
  membrane: SVGElement;
  look: SVGElement;
  pupil: SVGElement;
  fibres: SVGElement;
  /** order: 0 unfolds first … 1 last. sweep: which way it turns while unfolding. */
  plates: { el: SVGElement; order: number; sweep: number }[];
  sparks: { el: SVGElement; dx: number; dy: number; delay: number }[];
}

function drawEye(o: DragonEyeOptions, index: number): DrawnEye {
  const random = seeded(11 + index * 7);
  const id = (name: string) => nextId(`dragon-${name}`);
  const ids = { ball: id("ball"), iris: id("iris"), lid: id("lid"), low: id("low"), wet: id("wet"), film: id("film"), horn: id("horn"), shade: id("shade"), clip: id("clip"), upClip: id("up"), lowClip: id("lowclip") };
  const dark = darker(o.scaleColor, 72);
  const defs: SVGElement[] = [];

  // --- Scales: three rings, lit from above, tips swept towards the outer corner. ---
  const tones = [0, 1, 2, 3].map((i) => {
    const g = id("scale");
    const body = i < 3 ? darker(o.scaleColor, [34, 14, 0][i]) : mix(o.scaleColor, o.ridgeColor, 24);
    defs.push(gradient(g, [[0, darker(o.scaleColor, 66)], [0.5, body], [0.86, mix(o.scaleColor, o.ridgeColor, 18 + i * 14)], [1, mix(o.scaleColor, o.ridgeColor, 45 + i * 15)]], { x1: 0, x2: 1, y1: 0, y2: 0 }));
    return g;
  });
  const plates: DrawnEye["plates"] = [];
  const plate = (x: number, y: number, angle: number, l: number, w: number, fill: string, order: number, sweep: number) => {
    const el = svg("g", {}, [
      svg("path", { d: scalePath(l, w), fill, stroke: dark, "stroke-width": 1.6, "stroke-linejoin": "round" }),
      svg("path", { d: facetPath(l, w, Math.cos((angle * Math.PI) / 180) >= 0 ? 1 : -1), fill: "#000", opacity: 0.3 }),
      svg("path", { d: `M${n1(l * 0.6)} ${n1(-w * 0.36 * (Math.cos((angle * Math.PI) / 180) >= 0 ? 1 : -1))} L${n1(l * 0.88)} ${n1(-w * 0.07 * (Math.cos((angle * Math.PI) / 180) >= 0 ? 1 : -1))}`, stroke: lighter(o.ridgeColor, 45), "stroke-width": 1.7, "stroke-linecap": "round", opacity: 0.75 }),
    ]);
    plates.push({ el, order, sweep });
    return svg("g", { transform: `translate(${n1(x)} ${n1(y)}) rotate(${n1(angle)})` }, [el]);
  };
  const rings: SVGElement[] = [];
  const TILT = (-11 * Math.PI) / 180;
  [[122, 73, 21, 35, 36], [119, 66, 27, 25, 28], [108, 54, 34, 20, 20]].forEach(([rx, ry, n, l, w], ring) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + (ring % 2) / 2) / n) * Math.PI * 2;
      const ex = rx * Math.cos(a), ey = ry * Math.sin(a);
      let nx = Math.cos(a) / rx, ny = Math.sin(a) / ry;
      const len = Math.hypot(nx, ny);
      nx = nx / len + 0.6; ny /= len; // the sweep towards the outer corner
      const angle = ((Math.atan2(ny, nx) + TILT) * 180) / Math.PI;
      const corner = Math.abs(Math.cos(a));
      const light = -ny * 1.2 + 1.3 + (random() - 0.5) * 1.3;
      rings.push(plate(
        CX + ex * Math.cos(TILT) - ey * Math.sin(TILT), CY + ex * Math.sin(TILT) + ey * Math.cos(TILT), angle,
        l * (0.86 + (ring === 0 && ex > 0 ? corner * 0.45 : 0) + random() * 0.24), w * (0.92 + random() * 0.16),
        `url(#${tones[Math.round(clamp(light, 0, 3))]})`, clamp((2 - ring) * 0.28 + (1 - corner) * 0.4, 0, 1), Math.sign(ey) || 1,
      ));
    }
  });

  // --- Brow: horn plates over a solid ridge. -----------------------------------------
  defs.push(gradient(ids.horn, [[0, darker(o.scaleColor, 45)], [0.4, mix(o.scaleColor, o.ridgeColor, 45)], [1, lighter(o.ridgeColor, 35)]], { x1: 0, x2: 1, y1: 0, y2: 0 }));
  const BROW: Pt[] = [[70, 124], [112, 72], [190, 48], [282, 82]];
  const horns = [0.99, 0.84, 0.69, 0.54, 0.39, 0.25, 0.12].map((f, i) => {
    const [x, y] = bezier(BROW, f);
    return plate(x - 6, y + 8, -8 - (1 - f) * 34, 40 + f * 34, 32 + f * 6, `url(#${ids.horn})`, 0.5 + f * 0.45 - i * 0.01, -1);
  });
  // The shadowed fold under the plates; it grows with them.
  const ridge = hinged(CX, 100, [
    svg("path", { d: "M56 142 C88 82 148 48 206 50 C254 54 286 76 298 104 C270 82 238 72 200 72 C146 72 100 102 56 142 Z", fill: darker(o.scaleColor, 58), stroke: dark, "stroke-width": 2, "stroke-linejoin": "round" }),
  ]);
  const browParts = hinged(CX, CY, [ridge.el, ...horns]);

  // --- Eyeball. -----------------------------------------------------------------------
  defs.push(
    svg("clipPath", { id: ids.clip }, [svg("path", { d: ALMOND })]),
    gradient(ids.ball, [[0, darker(o.irisColor, 45)], [0.6, darker(o.irisColor, 72)], [1, darker(o.irisColor, 90)]]),
    gradient(ids.iris, [[0, o.fireColor], [0.3, mix(o.fireColor, o.irisColor, 45)], [0.62, o.irisColor], [0.88, darker(o.irisColor, 48)], [1, darker(o.irisColor, 82)]]),
    gradient(ids.shade, [[0, "#000", 0.75], [0.35, "#000", 0.28], [0.6, "#000", 0]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
    gradient(ids.wet, [[0, "#fff", 0.95], [1, "#fff", 0.25]], { x1: 0, x2: 0.6, y1: 0, y2: 1 }),
  );
  const wedges = (n: number, r0: () => number, r1: () => number, width: number) => {
    let d = "";
    for (let i = 0; i < n; i++) {
      const a = ((i + random() * 0.7) / n) * Math.PI * 2, from = r0(), to = r1();
      const p = (r: number, da: number) => `${n1(r * Math.cos(a + da))} ${n1(r * Math.sin(a + da))}`;
      d += `M${p(from, -width)}L${p(to, (random() - 0.5) * 0.05)}L${p(from, width)}Z`;
    }
    return d;
  };
  const fibres = svg("g", {}, [
    svg("path", { d: wedges(46, () => 53, () => 20 + random() * 16, 0.045), fill: darker(o.irisColor, 62), opacity: 0.75 }),
    svg("path", { d: wedges(40, () => 12, () => 34 + random() * 15, 0.09), fill: o.fireColor, opacity: 0.55 }),
    svg("path", { d: wedges(30, () => 8, () => 20 + random() * 13, 0.13), fill: lighter(o.fireColor, 45), opacity: 0.75 }),
  ]);
  const lens = (w: number, h: number) => `M0 ${-h} Q${w} 0 0 ${h} Q${-w} 0 0 ${-h} Z`;
  const pupil = svg("g", {}, [
    svg("path", { d: lens(22, 51), fill: lighter(o.fireColor, 30), opacity: 0.85 }),
    svg("path", { d: lens(16, 48), fill: "#0b0705" }),
  ]);
  const look = svg("g", {}, [svg("g", { transform: `translate(${IRIS.x} ${IRIS.y})` }, [
    svg("circle", { r: IRIS.r, fill: `url(#${ids.iris})` }),
    fibres,
    svg("circle", { r: IRIS.r - 1.5, fill: "none", stroke: darker(o.irisColor, 85), "stroke-width": 4 }),
    pupil,
  ])]);

  // --- Inner lid: milky, veined, with a bright wet leading edge. ----------------------
  const film = mix(o.fireColor, "#dfeee6", 74);
  defs.push(gradient(ids.film, [[0, film, 0.55], [0.7, film, 0.5], [1, "#fff", 0.9]], { x1: 0, x2: 1, y1: 0, y2: 0 }));
  const membrane = svg("g", {}, [
    svg("path", { d: "M40 40 H262 Q300 128 262 210 H40 Z", fill: `url(#${ids.film})` }),
    svg("path", { d: "M50 150 Q130 120 262 96 M120 132 Q170 142 272 134 M60 156 Q150 160 262 172 M170 114 Q200 98 232 66", fill: "none", stroke: darker(o.irisColor, 25), "stroke-width": 1.6, opacity: 0.35 }),
    svg("path", { d: "M262 40 Q300 128 262 210", fill: "none", stroke: "#fff", "stroke-width": 3.5, opacity: 0.9 }),
  ]);

  // --- Outer lids. Drawn shut; scaling them towards their hinge opens them. -----------
  const lid = (hinge: number, top: boolean, columns: number) => {
    const edge = curve(SEAM), clip = top ? ids.upClip : ids.lowClip, fill = top ? ids.lid : ids.low;
    const back: Pt[] = [[62, hinge], [130, hinge], [210, hinge], [284, hinge]];
    const area = `${edge} L300 115 L300 ${hinge} L46 ${hinge} L46 153 Z`;
    const skin = lidScales(back, SEAM, top ? 7 : 3, columns);
    defs.push(svg("clipPath", { id: clip }, [svg("path", { d: area })]));
    return hinged(CX, hinge, [
      svg("path", { d: area, fill: `url(#${fill})` }),
      svg("g", { "clip-path": `url(#${clip})`, fill: "none", "stroke-linecap": "round" }, [
        svg("path", { d: skin, stroke: dark, "stroke-width": 2.6, opacity: 0.8 }),
        svg("path", { d: skin, stroke: o.ridgeColor, "stroke-width": 1.3, opacity: 0.6, transform: `translate(0 ${top ? -2.4 : 2.4})` }),
      ]),
      svg("path", { d: edge, fill: "none", stroke: dark, "stroke-width": top ? 9 : 5 }),
      ...(top ? [svg("path", { d: edge, fill: "none", stroke: mix(o.scaleColor, o.ridgeColor, 65), "stroke-width": 3.2, transform: "translate(0 -3)" })] : []),
    ]);
  };
  defs.push(
    gradient(ids.lid, [[0, darker(o.scaleColor, 55)], [0.55, o.scaleColor], [1, mix(o.scaleColor, o.ridgeColor, 35)]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
    gradient(ids.low, [[0, darker(o.scaleColor, 20)], [1, darker(o.scaleColor, 55)]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
  );
  const upper = lid(68, true, 13), lower = lid(186, false, 12);

  // Bead scales along the lid margin.
  const margin = [[[70, 153], [94, 107], [142, 73], [196, 75]], [[196, 75], [236, 77], [262, 95], [276, 115]], [[276, 115], [256, 159], [206, 183], [156, 179]], [[156, 179], [118, 176], [92, 167], [70, 153]]] as Pt[][];
  const beads = margin.flatMap((c, i) => Array.from({ length: [13, 8, 12, 8][i] }, (_, k) => {
    const [x, y] = bezier(c, k / [13, 8, 12, 8][i]);
    const dx = x - CX, dy = y - CY, far = Math.hypot(dx, dy);
    return svg("circle", { cx: n1(x + (dx / far) * 4), cy: n1(y + (dy / far) * 5), r: n1(3.6 + random() * 1.2), fill: mix(o.scaleColor, o.ridgeColor, i < 2 ? 55 : 28), stroke: dark, "stroke-width": 1.4 });
  }));

  const socket = hinged(CX, CY + 12, [
    // Bare skin behind the scales, so no gap shows the page.
    svg("ellipse", { cx: CX, cy: CY, rx: 120, ry: 70, fill: dark, transform: `rotate(-11 ${CX} ${CY})` }),
    svg("path", { d: ALMOND, fill: dark, stroke: dark, "stroke-width": 17, "stroke-linejoin": "round" }),
    ...beads,
    svg("g", { "clip-path": `url(#${ids.clip})` }, [
      svg("path", { d: ALMOND, fill: `url(#${ids.ball})` }),
      look,
      // Shadow of the brow and the lid's thickness on the wet ball.
      svg("path", { d: ALMOND, fill: `url(#${ids.shade})` }),
      svg("path", { d: "M84 156 C112 170 150 174 176 172 C214 170 244 150 262 128", fill: "none", stroke: "#fff", "stroke-width": 2.6, "stroke-linecap": "round", opacity: 0.4 }),
      membrane,
      // The highlight belongs to the light in the room, so it stays put while the eye turns.
      svg("path", { d: "M196 92 C208 90 222 94 228 101 C226 110 217 116 206 117 C198 111 194 101 196 92 Z", fill: `url(#${ids.wet})` }),
      svg("ellipse", { cx: 150, cy: 152, rx: 6, ry: 3.4, fill: "#fff", opacity: 0.55, transform: "rotate(18 150 152)" }),
      lower.el,
      upper.el,
    ]),
    svg("path", { d: ALMOND, fill: "none", stroke: dark, "stroke-width": 3, "stroke-linejoin": "round" }),
  ]);

  // --- Embers, waiting along the seam. ---------------------------------------------
  const sparks: DrawnEye["sparks"] = [];
  const embers = o.sparks ? Array.from({ length: 16 }, (_, i) => {
    const f = (i + random()) / 16, [x, y] = bezier(SEAM, f), r = 2 + random() * 3;
    const el = svg("g", { opacity: 0 }, [
      svg("circle", { r: n1(r * 2.4), fill: faded(o.irisColor, 35) }),
      svg("circle", { r: n1(r), fill: o.irisColor }),
      svg("circle", { r: n1(r * 0.55), fill: lighter(o.fireColor, 30) }),
    ]);
    sparks.push({ el, dx: (f - 0.5) * 60 + (random() - 0.5) * 50, dy: -45 - random() * 75, delay: random() });
    return svg("g", { transform: `translate(${n1(x)} ${n1(y - 8)})` }, [el]);
  }) : [];

  const head = hinged(CX, CY, [...rings, socket.el, browParts.el]);
  return {
    el: svg("g", {}, [svg("defs", {}, defs), head.el, ...embers]),
    head: head.move, socket: socket.move, brow: browParts.move, ridge: ridge.move, upper: upper.move, lower: lower.move,
    membrane, look, pupil, fibres, plates, sparks,
  };
}
