import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, choiceMenu, clamp, colorMenu, darker, delayed, eyeCount, fadeTrack, fitWidth, gradient, hinged, inked,
  lighter, mix, n1, nextId, pinBottom, seeded, sideMenu, sizeMenu, svg, whileShut, type Key,
} from "./kit";

export interface FlowerOptions {
  /** Which part of the bottom edge it grows from. */
  side: "left" | "center" | "right";
  /** Width of one flower in px. */
  size: number;
  /** One flower, or two side by side. */
  count: number;
  blinks: number;
  /** Petals in the front ring (5–12). */
  petals: number;
  petalColor: string;
  /** Petal tips and the ring of petals behind. */
  tipColor: string;
  /** The seeds around the eye. */
  centerColor: string;
  irisColor: string;
  leafColor: string;
  /** Pollen that puffs out when the petals burst open. */
  pollen: boolean;
  speed: number;
}

// One flower in a 260×330 box, its foot in the middle of the bottom edge.
const W = 260, H = 330, CX = 130, CY = 124;
/** The foot is this far below the screen edge, deep enough to hide the bud. */
const ROOT = 70;
const STEM_LENGTH = H + ROOT - CY;
/** Distance from the middle to the petals' joints. */
const RIM = 38;
/** Radius of the eye in the middle. */
const EYE = 30;

/** A petal growing up from (0, 0): narrow foot, full shoulders, a soft notch at the tip. */
const petalPath = (l: number, w: number) =>
  `M0 5 C${n1(-w * 0.3)} 2 ${n1(-w * 0.62)} ${n1(-l * 0.36)} ${n1(-w * 0.5)} ${n1(-l * 0.7)} C${n1(-w * 0.42)} ${n1(-l * 0.96)} ${n1(-w * 0.14)} ${n1(-l * 1.03)} 0 ${n1(-l * 0.94)} ` +
  `C${n1(w * 0.14)} ${n1(-l * 1.03)} ${n1(w * 0.42)} ${n1(-l * 0.96)} ${n1(w * 0.5)} ${n1(-l * 0.7)} C${n1(w * 0.62)} ${n1(-l * 0.36)} ${n1(w * 0.3)} 2 0 5 Z`;

/**
 * A flower with an eye for a heart. It shoots up as a bud, bursts open and
 * looks around; to blink, its petals fold shut one after another.
 */
export const flower: BlinkAnimation<FlowerOptions> = {
  id: "flower",
  name: "Blinking flower",
  defaults: {
    side: "right", size: 230, count: 1, blinks: 1, petals: 9,
    petalColor: "#f25c54", tipColor: "#ffb38a", centerColor: "#f7b32b", irisColor: "#2a9d8f", leafColor: "#4c9a4f",
    pollen: true, speed: 1,
  },
  menus: [
    sizeMenu("size", [150, 230, 330, 460]),
    sideMenu(),
    choiceMenu("Number of flowers", "count", [["One flower", 1], ["Two flowers", 2]]),
    colorMenu([
      ["Coral", { petalColor: "#f25c54", tipColor: "#ffb38a", centerColor: "#f7b32b", irisColor: "#2a9d8f", leafColor: "#4c9a4f" }],
      ["Daisy", { petalColor: "#e9eef2", tipColor: "#ffffff", centerColor: "#fcbf1e", irisColor: "#4a86c5", leafColor: "#5a9e4b" }],
      ["Sunflower", { petalColor: "#f59e0b", tipColor: "#ffdd55", centerColor: "#6b3f1d", irisColor: "#7a9a2e", leafColor: "#4f8a34" }],
      ["Cornflower", { petalColor: "#2f6fd6", tipColor: "#8cc8ff", centerColor: "#ffd166", irisColor: "#d9622b", leafColor: "#3f8f74" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const count = eyeCount(o.count);
    const flowers = Array.from({ length: count }, (_, i) => drawFlower(o, i));
    const step = W * 0.8, width = W + step * (count - 1);
    const art = svg("svg", { viewBox: `0 0 ${width} ${H}` },
      // The second one is a little shorter: siblings, not copies.
      flowers.map((f, i) => svg("g", { transform: i ? `translate(${step + CX * 0.14} ${H * 0.14}) scale(0.86)` : "" }, [f.el])));
    art.style.width = fitWidth((clamp(o.size, 60, 900) * width) / W, width / H);
    pinBottom(art, o.side);
    s.add(art);

    // Timeline (ms at speed 1). `last` is when the last petal starts to fold.
    const TOP = t(430), BLOOM = t(520), OPEN = t(900), LOOK = t(1000);
    const bs = s.beats(LOOK + t(830), o.blinks, { close: 360, hold: 240, open: 380, gap: 420 });
    const LEAVE = bs[bs.length - 1].done + t(420);
    const total = LEAVE + t(760);

    if (reducedMotion) {
      animate(art, fadeTrack(t(320), LEAVE, LEAVE + t(320)));
      for (const f of flowers) {
        const shut: Key[] = [[0, { opacity: 0 }]];
        shut.push(...whileShut(bs, (b) => b.at + t(120), (b) => b.reopen + t(220)));
        animate(f.cover, shut);
        animate(f.closed, shut);
        f.lid.setAttribute("opacity", "0");
      }
      return s.run(LEAVE + t(320));
    }

    flowers.forEach((f, i) => grow(f, i * t(110)));

    function grow(f: DrawnFlower, lag: number) {
      // They grow one after the other, but blink almost together.
      const beats = delayed(bs, lag * 0.35);
      const at = (ms: number) => t(ms) + lag;
      const top = TOP + lag, bloom = BLOOM + lag, open = OPEN + lag, look = LOOK + lag, leave = LEAVE + lag;

      // Stem and head share times and easings, so the head stays on the stem's tip.
      const heights: [number, number, string?][] = [
        [lag, 0, EASE.out], [top, 1.07, EASE.inOut], [top + t(130), 0.97, EASE.inOut], [top + t(250), 1],
        [bloom + t(130), 1, EASE.inOut], [bloom + t(230), 0.96, EASE.back], [bloom + t(430), 1],
      ];
      for (const b of beats) heights.push([b.at, 1, EASE.inOut], [b.shut + t(40), 0.955], [b.reopen, 0.95, EASE.back], [b.reopen + t(300), 1]);
      heights.push([leave + t(210), 1, EASE.out], [leave + t(330), 1.05, EASE.in], [leave + t(700), 0]);
      animate(f.stem, heights.map(([ms, k, ease]): Key => [ms, { transform: `scaleY(${k})` }, ease]));
      animate(f.lift, heights.map(([ms, k, ease]): Key => [ms, { transform: `translateY(${n1((1 - k) * STEM_LENGTH)}px)` }, ease]));

      // The whole plant sways from its foot, and the head follows a beat later.
      const lean = (r: number, k = 1): Keyframe => ({ transform: `rotate(${r}deg) scale(${k})` });
      animate(f.plant, [
        [lag, lean(-7), EASE.inOut], [top, lean(4), EASE.inOut], [at(760), lean(-2), EASE.inOut], [look + t(160), lean(-4.5), EASE.inOut],
        [look + t(520), lean(4.5), EASE.inOut], [look + t(780), lean(0), EASE.inOut],
        ...beats.flatMap((b, i): Key[] => [[b.shut, lean(i % 2 ? -2.5 : 2.5), EASE.inOut], [b.done, lean(i % 2 ? 1 : -1), EASE.inOut]]),
        [leave + t(300), lean(-2), EASE.in], [leave + t(640), lean(5)],
      ]);
      const headKeys: Key[] = [
        [lag, lean(-16, 0.55), EASE.out], [top, lean(-6, 0.86), EASE.inOut], [bloom, lean(5, 0.78), EASE.back], [bloom + t(260), lean(0, 1.06), EASE.inOut], [open, lean(0)],
        [look + t(180), lean(-9), EASE.inOut], [look + t(330), lean(-9), EASE.inOut], [look + t(560), lean(8), EASE.inOut], [look + t(800), lean(0)],
      ];
      for (const b of beats) {
        headKeys.push([b.at, lean(0), EASE.inOut], [b.shut, lean(9, 0.93)], [b.reopen - t(40), lean(12, 0.9), EASE.out], [b.reopen + t(150), lean(-5, 1.09), EASE.inOut], [b.done, lean(0)]);
      }
      headKeys.push([leave, lean(0), EASE.inOut], [leave + t(280), lean(-8, 0.84), EASE.in], [leave + t(600), lean(10, 0.5)]);
      animate(f.head, headKeys);

      // Front petals: hinged at the rim, they flip over the eye one after another.
      const n = f.petals.length;
      const fold = (k: number, w = 1): Keyframe => ({ transform: `scale(${w}, ${k})` });
      const SHUT = -1;
      f.petals.forEach((p, i) => {
        const order = i / (n - 1), wave = order * 0.55;
        const keys: Key[] = [[0, fold(SHUT)], [bloom + (1 - order) * t(110), fold(SHUT), EASE.out], [bloom + (1 - order) * t(110) + t(190), fold(1.14, 0.94), EASE.inOut], [open + (1 - order) * t(60), fold(1)]];
        const under: Key[] = [[0, { opacity: 1 }], [bloom + (1 - order) * t(110) + t(40), { opacity: 1 }], [bloom + (1 - order) * t(110) + t(100), { opacity: 0 }]];
        // A ripple runs round while it looks about, so the ring never freezes.
        keys.push([look + order * t(420), fold(1), EASE.inOut], [look + order * t(420) + t(130), fold(1.08, 0.97), EASE.inOut], [look + order * t(420) + t(290), fold(1)]);
        for (const b of beats) {
          const len = b.shut - b.at, from = b.at + len * wave, to = from + len * 0.45, burst = b.reopen + (1 - order) * t(80);
          keys.push(
            [from - t(90), fold(1), EASE.out], [from, fold(1.1, 0.95), EASE.in], [to, fold(SHUT - 0.05, 1.03), EASE.out], [to + t(70), fold(SHUT)],
            [b.reopen - t(70), fold(SHUT), EASE.inOut], [burst, fold(SHUT * 0.9, 1.04), EASE.out],
            [burst + t(170), fold(1.18, 0.92), EASE.inOut], [burst + t(270), fold(0.95, 1.02), EASE.inOut], [b.done + (1 - order) * t(60), fold(1)],
          );
          under.push([from + (to - from) * 0.5, { opacity: 0 }], [from + (to - from) * 0.7, { opacity: 1 }], [burst + t(35), { opacity: 1 }], [burst + t(80), { opacity: 0 }]);
        }
        const out = leave + order * t(130);
        keys.push([out, fold(1), EASE.in], [out + t(170), fold(SHUT)]);
        under.push([out + t(95), { opacity: 0 }], [out + t(130), { opacity: 1 }]);
        animate(p.el, keys);
        animate(p.under, under);
      });

      // Back petals: spread with the bloom, draw in while the front ones are shut.
      f.back.forEach((el, i) => {
        const w = (i % 3) * t(35);
        const keys: Key[] = [[0, fold(0.2, 0.5)], [bloom + w, fold(0.2, 0.5), EASE.back], [open - t(60) + w, fold(1)]];
        for (const b of beats) keys.push([b.at + w, fold(1), EASE.inOut], [b.shut + w, fold(0.76, 0.86)], [b.reopen + w, fold(0.74, 0.86), EASE.out], [b.reopen + t(180) + w, fold(1.13, 1), EASE.inOut], [b.done + w, fold(1)]);
        keys.push([leave + w, fold(1), EASE.in], [leave + t(260) + w, fold(0.2, 0.5)]);
        animate(el, keys);
      });

      // The eye: the lid sinks first, as a warning that the petals are coming.
      const lid = (k: number): Keyframe => ({ transform: `scaleY(${k})` });
      const lidKeys: Key[] = [[0, lid(1)], [bloom + t(160), lid(1), EASE.open], [open, lid(0), EASE.inOut], [look, lid(0.14)]];
      for (const b of beats) lidKeys.push([b.at - t(150), lid(0.14), EASE.inOut], [b.at + t(60), lid(0.5), EASE.close], [b.shut - t(60), lid(1)], [b.reopen + t(30), lid(1), EASE.open], [b.reopen + t(230), lid(0), EASE.inOut], [b.done, lid(0.14)]);
      lidKeys.push([leave - t(120), lid(0.14), EASE.inOut], [leave + t(110), lid(1)]);
      animate(f.lid, lidKeys);
      const gaze = (x: number, y = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
      animate(f.iris, [
        [open, gaze(0, -2), EASE.out], [look + t(110), gaze(-9, 1)], [look + t(330), gaze(-9, 1), EASE.out],
        [look + t(470), gaze(9, 0)], [look + t(650), gaze(9, 0), EASE.inOut], [look + t(780), gaze(0)],
      ]);
      const pupil = (k: number): Keyframe => ({ transform: `scale(${k})` });
      animate(f.pupil, [[open, pupil(0.8), EASE.back], [look + t(780), pupil(0.9), EASE.back], [look + t(900), pupil(1.12)],
        ...beats.flatMap((b): Key[] => [[b.reopen + t(90), pupil(1.3), EASE.inOut], [b.done, pupil(1.05)]])]);

      // The closed eye drawn across the folded petals: no doubt that this is a blink.
      const lash = (k: number, opacity: number): Keyframe => ({ transform: `scale(${k})`, opacity });
      const lashKeys: Key[] = [[0, lash(0.6, 0)]];
      for (const b of beats) lashKeys.push([b.shut - t(50), lash(0.6, 0), EASE.back], [b.shut + t(80), lash(1, 1)], [b.reopen - t(40), lash(1.04, 1), EASE.in], [b.reopen + t(40), lash(0.7, 0)]);
      animate(f.closed, lashKeys);
      f.cover.setAttribute("opacity", "0");

      // Leaves unfurl on the way up and flap with every blink.
      f.leaves.forEach((el, i) => {
        const dir = i ? -1 : 1, w = i * t(80);
        const flap = (r: number, k = 1): Keyframe => ({ transform: `rotate(${dir * r}deg) scale(${k})` });
        const keys: Key[] = [
          [at(170) + w, flap(50, 0), EASE.back], [at(520) + w, flap(-8, 1.05), EASE.inOut], [at(700) + w, flap(5), EASE.inOut], [open + w, flap(0)],
          [look + t(300) + w, flap(-5), EASE.inOut], [look + t(720) + w, flap(3)],
        ];
        for (const b of beats) keys.push([b.at + w, flap(3), EASE.inOut], [b.shut + w, flap(17, 0.97)], [b.reopen + w, flap(18, 0.97), EASE.out], [b.reopen + t(150) + w, flap(-15, 1.04), EASE.inOut], [b.reopen + t(310) + w, flap(6), EASE.inOut], [b.done + t(80) + w, flap(0)]);
        keys.push([leave + t(230), flap(0), EASE.in], [leave + t(480), flap(44, 0)]);
        animate(el, keys);
      });

      // Pollen puffs out as the petals burst, then drifts up.
      f.pollen.forEach((p) => {
        const puff = (d: number, y: number, k: number, opacity: number): Keyframe =>
          ({ transform: `translate(${n1(p.dx * d)}px, ${n1(p.dy * d + y)}px) scale(${k})`, opacity });
        const keys: Key[] = [[0, puff(0.3, 0, 0, 0)]];
        beats.forEach((b, i) => {
          const next = beats[i + 1]?.reopen ?? Infinity;
          keys.push(
            [b.reopen + t(30), puff(0.3, 0, 0, 0), EASE.out], [b.reopen + t(230) + p.lag * t(60), puff(1, 0, 1.1, 1), EASE.inOut],
            [Math.min(b.reopen + t(720) + p.lag * t(260), next - t(10)), puff(1.12, -32, 0.3, 0)],
          );
        });
        animate(p.el, keys);
      });
    }
    await s.run(total + (count - 1) * t(110));
  },
};

interface DrawnFlower {
  el: SVGElement;
  plant: SVGElement;
  stem: SVGElement;
  /** Carries the head up and down with the tip of the stem. */
  lift: SVGElement;
  head: SVGElement;
  petals: { el: SVGElement; under: SVGElement }[];
  back: SVGElement[];
  lid: SVGElement;
  iris: SVGElement;
  pupil: SVGElement;
  closed: SVGElement;
  /** Reduced motion only: all petals folded shut, as one still picture to fade in. */
  cover: SVGElement;
  leaves: SVGElement[];
  pollen: { el: SVGElement; dx: number; dy: number; lag: number }[];
}

function drawFlower(o: FlowerOptions, index: number): DrawnFlower {
  const random = seeded(21 + index * 13);
  const id = (name: string) => nextId(`flower-${name}`);
  const ids = { petal: id("petal"), under: id("under"), back: id("back"), seeds: id("seeds"), iris: id("iris"), leaf: id("leaf"), stem: id("stem"), eye: id("eye") };
  const line = darker(o.petalColor, 48);
  const dark = darker(o.leafColor, 55);
  const n = Math.round(clamp(o.petals, 5, 12));
  const width = 47 * (9 / n) ** 0.8;

  const veins = (l: number, w: number) => `M0 ${n1(-l * 0.12)} L0 ${n1(-l * 0.72)} M${n1(-w * 0.1)} ${n1(-l * 0.16)} Q${n1(-w * 0.27)} ${n1(-l * 0.4)} ${n1(-w * 0.24)} ${n1(-l * 0.64)} M${n1(w * 0.1)} ${n1(-l * 0.16)} Q${n1(w * 0.27)} ${n1(-l * 0.4)} ${n1(w * 0.24)} ${n1(-l * 0.64)}`;
  const around = (angle: number, r: number, el: SVGElement) =>
    svg("g", { transform: `translate(${CX} ${CY}) rotate(${n1(angle)}) translate(0 ${-r})` }, [el]);
  const petal = (l: number, w: number, fill: string) => svg("g", {}, [
    svg("path", { d: petalPath(l, w), fill: `url(#${fill})`, stroke: line, "stroke-width": 2.2, "stroke-linejoin": "round" }),
    svg("path", { d: veins(l, w), fill: "none", stroke: darker(o.petalColor, 25), "stroke-width": 1.5, "stroke-linecap": "round", opacity: 0.5 }),
  ]);

  const back: SVGElement[] = [];
  const backRing = Array.from({ length: n }, (_, i) => {
    const el = petal(74 + random() * 6, width * 1.02, ids.back);
    back.push(el);
    return around(((i + 0.5) / n) * 360, RIM - 8, el);
  });
  const frontLength = () => 62 + random() * 5;
  const petals: DrawnFlower["petals"] = [];
  const frontRing = Array.from({ length: n }, (_, i) => {
    const l = frontLength();
    // The petal's shaded back, seen once it has flipped over.
    const under = svg("g", { opacity: 0 }, [
      svg("path", { d: petalPath(l, width), fill: `url(#${ids.under})`, stroke: line, "stroke-width": 2.2, "stroke-linejoin": "round" }),
      svg("path", { d: veins(l, width), fill: "none", stroke: line, "stroke-width": 1.5, "stroke-linecap": "round", opacity: 0.45 }),
    ]);
    const el = svg("g", {}, [petal(l, width, ids.petal), under]);
    petals.push({ el, under });
    return around((i / n) * 360, RIM, el);
  });
  const cover = svg("g", { opacity: 0 }, Array.from({ length: n }, (_, i) =>
    around((i / n) * 360, RIM, svg("path", { d: petalPath(62, width), transform: "scale(1 -1)", fill: `url(#${ids.under})`, stroke: line, "stroke-width": 2.2 }))));

  // --- Heart: seeds in a spiral round an eye. ---------------------------------------
  let seedsLight = "", seedsDark = "";
  for (let i = 0; i < 170; i++) {
    // The golden angle, the way real flower heads pack their seeds.
    const a = i * 2.39996, r = 3.35 * Math.sqrt(i);
    if (r < EYE) continue;
    const x = CX + r * Math.cos(a), y = CY + r * Math.sin(a), k = 1.9;
    const d = `M${n1(x - k)} ${n1(y)}a${k} ${k} 0 1 0 ${2 * k} 0a${k} ${k} 0 1 0 ${-2 * k} 0Z`;
    if (i % 3) seedsLight += d; else seedsDark += d;
  }
  const pupil = svg("g", {}, [svg("circle", { r: 8.6, fill: "#1b1210" })]);
  const iris = svg("g", {}, [svg("g", { transform: `translate(${CX} ${CY}) scale(1.25)` }, [
    svg("circle", { r: 17, fill: `url(#${ids.iris})`, stroke: darker(o.irisColor, 55), "stroke-width": 2 }),
    svg("path", { d: Array.from({ length: 18 }, (_, i) => { const a = (i / 18) * Math.PI * 2; return `M${n1(9 * Math.cos(a))} ${n1(9 * Math.sin(a))}L${n1(14.5 * Math.cos(a))} ${n1(14.5 * Math.sin(a))}`; }).join(""), stroke: lighter(o.irisColor, 60), "stroke-width": 1.4, opacity: 0.6 }),
    pupil,
    svg("circle", { cx: 6, cy: -6.5, r: 4.6, fill: "#fff" }),
    svg("circle", { cx: -6, cy: 6.5, r: 2, fill: "#fff", opacity: 0.85 }),
  ])]);
  const lid = hinged(CX, CY - EYE - 2, [
    svg("path", { d: `M${CX - 34} ${CY - EYE - 2} V${CY + 16} Q${CX} ${CY + 48} ${CX + 34} ${CY + 16} V${CY - EYE - 2} Z`, fill: mix(o.centerColor, o.petalColor, 25), stroke: darker(o.centerColor, 58), "stroke-width": 4.5 }),
  ]);
  const heart = [
    svg("circle", { cx: CX, cy: CY, r: RIM + 6, fill: `url(#${ids.seeds})`, stroke: darker(o.centerColor, 50), "stroke-width": 2.2 }),
    svg("path", { d: seedsDark, fill: darker(o.centerColor, 42) }),
    svg("path", { d: seedsLight, fill: lighter(o.centerColor, 42) }),
    svg("circle", { cx: CX, cy: CY, r: EYE, fill: "#fffdf6" }),
    svg("g", { "clip-path": `url(#${ids.eye})` }, [iris, lid.el]),
    svg("circle", { cx: CX, cy: CY, r: EYE, fill: "none", stroke: darker(o.centerColor, 62), "stroke-width": 3 }),
  ];
  const lashes = `M${CX - 31} ${CY - 4} Q${CX} ${CY + 23} ${CX + 31} ${CY - 4} M${CX - 21} ${CY + 5} l-7 11 M${CX} ${CY + 10} v13 M${CX + 21} ${CY + 5} l7 11`;
  const closed = hinged(CX, CY, inked("path", { d: lashes }, 5, "#2b1a17", lighter(o.tipColor, 65), 4.5));
  closed.move.setAttribute("opacity", "0");

  const pollen: DrawnFlower["pollen"] = [];
  const grains = o.pollen ? Array.from({ length: 14 }, (_, i) => {
    const a = ((i + random() * 0.6) / 14) * Math.PI * 2, r = 82 + random() * 44;
    const el = svg("g", { opacity: 0 }, [svg("circle", { r: n1(3 + random() * 2.4), fill: lighter(o.centerColor, 22), stroke: darker(o.centerColor, 35), "stroke-width": 1.2 })]);
    pollen.push({ el, dx: Math.cos(a) * r, dy: Math.sin(a) * r * 0.9, lag: random() });
    return svg("g", { transform: `translate(${CX} ${CY})` }, [el]);
  }) : [];

  // The head turns around its own middle; `lift` rides the stem.
  const head = hinged(CX, CY, [...backRing, ...heart, ...frontRing, cover, closed.el]);
  const lift = svg("g", {}, [head.el, ...grains]);

  // --- Stem and leaves. ---------------------------------------------------------------
  const stemPath = `M${CX} ${H + ROOT} C${CX - 13} ${H - 60} ${CX + 13} ${CY + 90} ${CX} ${CY}`;
  const stem = hinged(CX, H + ROOT, [
    svg("path", { d: stemPath, fill: "none", stroke: dark, "stroke-width": 13, "stroke-linecap": "round" }),
    svg("path", { d: stemPath, fill: "none", stroke: o.leafColor, "stroke-width": 8.5, "stroke-linecap": "round" }),
    svg("path", { d: stemPath, fill: "none", stroke: lighter(o.leafColor, 45), "stroke-width": 2.4, "stroke-linecap": "round", transform: "translate(-1.8 0)", opacity: 0.75 }),
  ]);
  const leaf = (x: number, y: number, flip: number, k: number) => {
    const h = hinged(x, y, [svg("g", { transform: `translate(${x} ${y}) scale(${flip * k} ${k})` }, [
      svg("path", { d: "M0 0 C8 -34 44 -52 92 -42 C76 -6 38 16 0 0 Z", fill: `url(#${ids.leaf})`, stroke: dark, "stroke-width": 2.4, "stroke-linejoin": "round" }),
      svg("path", { d: "M4 -3 Q40 -14 80 -36 M26 -11 Q30 -24 40 -34 M46 -19 Q52 -30 62 -38 M34 -13 Q46 -8 56 -9 M54 -23 Q62 -20 70 -21", fill: "none", stroke: lighter(o.leafColor, 48), "stroke-width": 1.8, "stroke-linecap": "round", opacity: 0.75 }),
    ])]);
    return h;
  };
  const leaves = [leaf(CX - 1, H - 34, 1, 1), leaf(CX - 1, H - 58, -1, 0.86)];

  const plant = hinged(CX, H, [stem.el, ...leaves.map((l) => l.el), lift]);
  const defs = svg("defs", {}, [
    svg("clipPath", { id: ids.eye }, [svg("circle", { cx: CX, cy: CY, r: EYE })]),
    gradient(ids.petal, [[0, darker(o.petalColor, 28)], [0.3, o.petalColor], [0.72, mix(o.petalColor, o.tipColor, 45)], [1, o.tipColor]], { x1: 0, x2: 0, y1: 1, y2: 0 }),
    gradient(ids.under, [[0, darker(o.petalColor, 34)], [0.55, darker(o.petalColor, 12)], [1, mix(o.petalColor, o.tipColor, 40)]], { x1: 0, x2: 0, y1: 1, y2: 0 }),
    gradient(ids.back, [[0, darker(o.petalColor, 45)], [0.6, darker(o.petalColor, 16)], [1, mix(o.petalColor, o.tipColor, 40)]], { x1: 0, x2: 0, y1: 1, y2: 0 }),
    gradient(ids.seeds, [[0, darker(o.centerColor, 30)], [0.8, o.centerColor], [1, darker(o.centerColor, 22)]]),
    gradient(ids.iris, [[0, lighter(o.irisColor, 55)], [0.6, o.irisColor], [1, darker(o.irisColor, 40)]]),
    gradient(ids.leaf, [[0, darker(o.leafColor, 24)], [1, lighter(o.leafColor, 24)]], { x1: 0, x2: 1, y1: 1, y2: 0 }),
  ]);
  return {
    el: svg("g", {}, [defs, plant.el]), plant: plant.move, stem: stem.move, lift, head: head.move, petals, back,
    lid: lid.move, iris, pupil, closed: closed.move, cover, leaves: leaves.map((l) => l.move), pollen,
  };
}
