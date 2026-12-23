import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, clamp, colorMenu, darker, fadeTrack, fitWidth, gradient, hinged, lighter, mix, n1, nextId, pinBottom,
  sideMenu, sizeMenu, starPath, svg, whileShut, type Beat, type Key,
} from "./kit";

export interface PeacockOptions {
  /** Which part of the bottom edge it steps up to. */
  side: "left" | "center" | "right";
  /** Width of the open fan in px. */
  size: number;
  /** Blinks of the whole fan together (1–3). */
  blinks: number;
  /** First a blink that ripples across the fan, feather by feather. */
  wave: boolean;
  /** Golden glints shaken off when the fan snaps open. */
  glints: boolean;
  /** Head, neck and chest. */
  bodyColor: string;
  featherColor: string;
  /** The ring round each eyespot, the beak and the wings. */
  ringColor: string;
  irisColor: string;
  speed: number;
}

const INK = "#14182b";
const W = 420, H = 256, CX = 210;
/** Every feather turns around this point, hidden behind the chest. */
const ROOT_Y = 240;
const SPREAD = 82;

/** A feather growing up from (0, 0): a thin shaft that widens into a round-tipped vane. */
const vane = (l: number, w: number) =>
  `M-2 0 C${n1(-w * 0.2)} ${n1(-l * 0.4)} ${n1(-w)} ${n1(-l * 0.5)} ${n1(-w)} ${n1(-l * 0.8)} C${n1(-w)} ${n1(-l * 0.94)} ${n1(-w * 0.5)} ${-l} 0 ${-l} ` +
  `C${n1(w * 0.5)} ${-l} ${n1(w)} ${n1(-l * 0.94)} ${n1(w)} ${n1(-l * 0.8)} C${n1(w)} ${n1(-l * 0.5)} ${n1(w * 0.2)} ${n1(-l * 0.4)} 2 0 Z`;

/** The fine barbs on both sides of the shaft. */
function barbs(l: number, w: number, step: number): string {
  let d = `M0 0V${n1(-l * 0.94)}`;
  for (let f = 0.42; f < 0.94; f += step) {
    const reach = w * 0.86 * Math.min(1, (f - 0.24) * 2.1) * (f > 0.82 ? 0.72 : 1);
    for (const dir of [-1, 1]) d += `M0 ${n1(-l * f)}Q${n1(dir * reach * 0.6)} ${n1(-l * f - 3)} ${n1(dir * reach)} ${n1(-l * f - 13)}`;
  }
  return d;
}

/**
 * A peacock struts up, crouches, and snaps its tail into a full fan. Every
 * feather carries an eye: they look about, blink in a wave that ripples across
 * the fan, then all shut together with the bird's own.
 */
export const peacock: BlinkAnimation<PeacockOptions> = {
  id: "peacock",
  name: "Peacock",
  pictureAt: 0.25,
  defaults: {
    side: "center", size: 440, blinks: 1, wave: true, glints: true,
    bodyColor: "#2456d6", featherColor: "#12917c", ringColor: "#f2b632", irisColor: "#1d6fd1",
    speed: 1,
  },
  menus: [
    sizeMenu("size", [280, 440, 570, 700]),
    sideMenu(),
    colorMenu([
      ["Royal", { bodyColor: "#2456d6", featherColor: "#12917c", ringColor: "#f2b632", irisColor: "#1d6fd1" }],
      ["White", { bodyColor: "#f3f1ea", featherColor: "#dfe6ea", ringColor: "#e2bd6b", irisColor: "#4f93c4" }],
      ["Garnet", { bodyColor: "#8d1f4f", featherColor: "#d1495b", ringColor: "#ffc46b", irisColor: "#7a3b9a" }],
      ["Violet dusk", { bodyColor: "#4b2f9e", featherColor: "#7d6bd0", ringColor: "#f59b7c", irisColor: "#2b8f9a" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const line = darker(o.featherColor, 62);
    const lidColor = lighter(o.ringColor, 34);
    const ids = { outer: nextId("peacock-outer"), inner: nextId("peacock-inner"), fringe: nextId("peacock-fringe"), ring: nextId("peacock-ring"), iris: nextId("peacock-iris"), body: nextId("peacock-body") };

    // --- Eyes. The lid is a disc that unrolls from the eye's top edge, with the
    // lash line drawn on it: no clipping, which matters with twenty of them. ------
    const makeEye = (r: number, lidFill: string) => {
      const gaze = svg("g", {}, [
        svg("circle", { r: r * 0.7, fill: `url(#${ids.iris})`, stroke: darker(o.irisColor, 55), "stroke-width": r * 0.09 }),
        svg("circle", { r: r * 0.38, fill: INK }),
        svg("circle", { cx: r * 0.24, cy: -r * 0.27, r: r * 0.2, fill: "#fff" }),
      ]);
      const lashes = [-0.55, 0, 0.55].map((x) => `M${n1(x * r)} ${n1(r * (0.52 - Math.abs(x) * 0.42))}l${n1(x * r * 0.35)} ${n1(r * 0.3)}`).join("");
      const lid = hinged(0, -r, [
        svg("circle", { r: r * 1.05, fill: lidFill, stroke: INK, "stroke-width": r * 0.1 }),
        svg("path", { d: `M${n1(-r * 0.8)} ${n1(r * 0.06)}Q0 ${n1(r * 0.98)} ${n1(r * 0.8)} ${n1(r * 0.06)}${lashes}`, fill: "none", stroke: INK, "stroke-width": r * 0.19, "stroke-linecap": "round" }),
      ]);
      const el = svg("g", {}, [svg("circle", { r, fill: "#fffaf0", stroke: INK, "stroke-width": r * 0.14 }), gaze, lid.el]);
      return { el, gaze, lid: lid.move };
    };

    // --- Fan. --------------------------------------------------------------------
    interface Feather { move: SVGElement; angle: number; i: number; eye?: ReturnType<typeof makeEye> }
    const feathers: Feather[] = [];
    const feather = (angle: number, l: number, w: number, fill: string, eyeAt = 0, r = 0) => {
      const parts: SVGElement[] = [
        svg("path", { d: vane(l, w), fill: `url(#${fill})`, stroke: line, "stroke-width": 2, "stroke-linejoin": "round" }),
        svg("path", { d: barbs(l, w, eyeAt ? 0.075 : 0.06), fill: "none", stroke: lighter(o.featherColor, 45), "stroke-width": 1.3, "stroke-linecap": "round", opacity: 0.55 }),
      ];
      let eye: Feather["eye"];
      if (eyeAt) {
        eye = makeEye(r, lidColor);
        parts.push(svg("g", { transform: `translate(0 ${-eyeAt})` }, [
          svg("path", { d: `M0 ${n1(r * 2.5)}C${n1(-r * 0.9)} ${n1(r * 1.7)} ${n1(-r * 1.6)} ${n1(r * 0.9)} ${n1(-r * 1.6)} 0A${n1(r * 1.6)} ${n1(r * 1.6)} 0 0 1 ${n1(r * 1.6)} 0C${n1(r * 1.6)} ${n1(r * 0.9)} ${n1(r * 0.9)} ${n1(r * 1.7)} 0 ${n1(r * 2.5)}Z`, fill: `url(#${ids.ring})`, stroke: line, "stroke-width": 1.6 }),
          svg("circle", { r: r * 1.27, fill: darker(o.bodyColor, 18) }),
          // Upright on the open fan, wherever the feather points.
          svg("g", { transform: `rotate(${n1(-angle)})` }, [eye.el]),
        ]));
      }
      const move = svg("g", {}, parts);
      feathers.push({ move, angle, i: feathers.length, eye });
      return svg("g", { transform: `translate(${CX} ${ROOT_Y})` }, [move]);
    };
    const row = (n: number, make: (angle: number) => SVGElement) => Array.from({ length: n }, (_, i) => make(-SPREAD + (i * 2 * SPREAD) / (n - 1)));
    const STEP = (2 * SPREAD) / 10;
    const fan = [
      ...Array.from({ length: 10 }, (_, i) => feather(-SPREAD + (i + 0.5) * STEP, 212, 17, ids.fringe)),
      // The middle one is plain: the crest stands in front of it.
      ...row(11, (a) => feather(a, 205, 30, ids.outer, Math.abs(a) < 1 ? 0 : 171, 14.5)),
      // No feathers in the very middle of the front row: the head is there.
      ...[-4.5, -3.5, -2.5, -1.5, 1.5, 2.5, 3.5, 4.5].map((k) => feather(k * STEP, 140, 21, ids.inner, 113, 11)),
    ];

    // --- Bird. ---------------------------------------------------------------------
    const rim = { stroke: INK, "stroke-width": 3, "stroke-linejoin": "round", "stroke-linecap": "round" };
    const scales: string[] = [];
    [[168, 2, 13], [181, 3, 13], [194, 4, 13], [207, 5, 14], [220, 6, 14], [233, 7, 14]].forEach(([y, n, gap]) => {
      for (let i = 0; i < n; i++) { const x = CX + (i - (n - 1) / 2) * gap; scales.push(`M${n1(x - 5)} ${y}q5 6 10 0`); }
    });
    const wings = [-1, 1].map((dir) => hinged(CX + dir * 38, 194, [svg("g", { transform: `translate(${CX} 0) scale(${dir} 1)` }, [
      svg("path", { d: "M34 188 C58 190 76 214 74 238 Q75 250 66 262 L44 270 C34 244 28 212 34 188 Z", fill: mix(o.ringColor, o.bodyColor, 30), ...rim }),
      svg("path", { d: "M42 203 q9 -2 14 6 M43 217 q12 -3 21 6 M45 231 q13 -3 23 6 M48 245 q11 -2 19 5", fill: "none", stroke: darker(o.ringColor, 58), "stroke-width": 3, "stroke-linecap": "round" }),
    ])]));
    const chest = "M196 124 C195 146 188 160 173 176 C153 197 150 226 160 275 H260 C270 226 267 197 247 176 C232 160 225 146 224 124 Z";
    const body = [
      svg("path", { d: chest, fill: `url(#${ids.body})`, ...rim }),
      svg("path", { d: scales.join(""), fill: "none", stroke: lighter(o.bodyColor, 42), "stroke-width": 2.2, "stroke-linecap": "round", opacity: 0.7 }),
      svg("path", { d: "M203 146 C202 158 195 167 187 175", fill: "none", stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round", opacity: 0.35 }),
    ];
    const HY = 106;
    const crest = [-2, 2, -1, 1, 0].map((k) => {
      const len = 30 - Math.abs(k) * 3;
      const h = hinged(CX + k * 3.5, HY - 23, [svg("g", { transform: `translate(${CX + k * 3.5} ${HY - 23}) rotate(${k * 17})` }, [
        svg("path", { d: `M0 3V${-len}`, stroke: INK, "stroke-width": 2.4 }),
        svg("path", { d: `M0 ${-len + 5}C-8 ${-len} -7 ${-len - 10} 0 ${-len - 12}C7 ${-len - 10} 8 ${-len} 0 ${-len + 5}Z`, fill: k % 2 ? o.ringColor : lighter(o.featherColor, 15), stroke: INK, "stroke-width": 2.2 }),
      ])]);
      return { ...h, k };
    });
    const birdEyes = [-1, 1].map((dir) => {
      const eye = makeEye(11.5, lighter(o.bodyColor, 38));
      return { ...eye, el: svg("g", { transform: `translate(${CX + dir * 13.5} ${HY - 1})` }, [
        svg("ellipse", { rx: 14.5, ry: 16.5, fill: "#fff", stroke: darker(o.bodyColor, 30), "stroke-width": 1.4, transform: `rotate(${dir * -14})` }), eye.el]) };
    });
    const head = hinged(CX, 146, [
      ...crest.map((c) => c.el),
      // Open at the bottom, so no outline crosses the neck.
      svg("path", { d: `M196 142 C194 132 180 126 180 ${HY} C180 88 193 77 ${CX} 77 C227 77 240 88 240 ${HY} C240 126 226 132 224 142`, fill: o.bodyColor, ...rim }),
      svg("path", { d: "M194 88 Q203 81 214 83", fill: "none", stroke: "#fff", "stroke-width": 3.6, "stroke-linecap": "round", opacity: 0.5 }),
      ...birdEyes.map((e) => e.el),
      svg("path", { d: `M${CX - 7} 116 Q${CX} 109 ${CX + 7} 116 Q${CX + 5} 127 ${CX} 132 Q${CX - 5} 127 ${CX - 7} 116 Z`, fill: o.ringColor, stroke: INK, "stroke-width": 2.4, "stroke-linejoin": "round" }),
    ]);
    const bird = hinged(CX, H + 14, [...wings.map((w) => w.el), ...body, head.el]);

    const glints = o.glints && !reducedMotion ? [-74, -52, -33, -14, 9, 27, 47, 70].map((a, i) => {
      const rad = (a * Math.PI) / 180;
      const el = svg("g", { opacity: 0 }, [svg("path", { d: starPath(9, 9, 1.5), fill: lighter(o.ringColor, 40), stroke: darker(o.ringColor, 45), "stroke-width": 1.4, "stroke-linejoin": "round" })]);
      return { el, x: Math.sin(rad), y: -Math.cos(rad), far: 226 + (i % 3) * 14, i };
    }) : [];

    const all = svg("g", {}, [...fan, bird.el]);
    const art = svg("svg", { viewBox: `0 0 ${W} ${H}` }, [
      svg("defs", {}, [
        gradient(ids.outer, [[0, darker(o.featherColor, 55)], [0.5, o.featherColor], [1, lighter(o.featherColor, 28)]], { x1: 0, x2: 0, y1: 1, y2: 0 }),
        gradient(ids.inner, [[0, darker(o.featherColor, 60)], [0.55, mix(o.featherColor, o.bodyColor, 30)], [1, lighter(o.featherColor, 14)]], { x1: 0, x2: 0, y1: 1, y2: 0 }),
        gradient(ids.fringe, [[0, darker(o.featherColor, 55)], [0.7, darker(o.featherColor, 22)], [1, mix(o.featherColor, o.ringColor, 45)]], { x1: 0, x2: 0, y1: 1, y2: 0 }),
        gradient(ids.ring, [[0, lighter(o.ringColor, 25)], [0.6, o.ringColor], [1, darker(o.ringColor, 28)]]),
        gradient(ids.iris, [[0, lighter(o.irisColor, 45)], [1, o.irisColor]]),
        gradient(ids.body, [[0, o.bodyColor], [0.55, o.bodyColor], [1, darker(o.bodyColor, 38)]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
      ]),
      all,
      svg("g", { transform: `translate(${CX} ${ROOT_Y})` }, glints.map((g) => g.el)),
    ]);
    art.style.width = fitWidth(clamp(o.size, 80, 1400), W / H);
    pinBottom(art, o.side, "2cqw");
    s.add(art);

    // --- Timeline (ms at speed 1). ----------------------------------------------
    const UP = t(430), CROUCH = t(500), SNAP = t(680), OPEN = t(1120);
    const LOOK = t(1160), WAVE = t(1760), WAVE_SPAN = t(430);
    const ripple = { close: 120, hold: 80, open: 200, gap: 0 };
    const START = o.wave ? WAVE + WAVE_SPAN + t(120 + 80 + 200 + 130) : t(1850);
    const bs = s.beats(START, o.blinks, { close: 150, hold: 270, open: 320, gap: 260 });
    const last = bs[bs.length - 1];
    const SHIVER = last.done + t(60), FOLD = SHIVER + t(330), GO = FOLD + t(230);
    const total = GO + t(430);

    const spread = (angle: number, k: number, w = k): Keyframe => ({ transform: `rotate(${n1(angle)}deg) scale(${w}, ${k})` });
    const lids = [...feathers.flatMap((f) => (f.eye ? [f.eye.lid] : [])), ...birdEyes.map((e) => e.lid)];

    if (reducedMotion) {
      for (const f of feathers) f.move.style.transform = String(spread(f.angle, 1).transform);
      // Only the blink they share; a ripple is movement too.
      const calm = s.beats(t(900), o.blinks, { close: 220, hold: 320, open: 300, gap: 300 });
      const leave = calm[calm.length - 1].done + t(400);
      for (const el of lids) animate(el, whileShut(calm));
      animate(art, fadeTrack(t(350), leave, leave + t(350)));
      await s.run(leave + t(350));
      return;
    }

    // Struts up in two steps, rocking from foot to foot; ducks away at the end.
    animate(all, [
      [0, { transform: "translateY(200px)" }, EASE.out], [t(200), { transform: "translateY(74px)" }, EASE.inOut], [t(250), { transform: "translateY(80px)" }, EASE.out],
      [UP, { transform: "translateY(0)" }], [GO, { transform: "translateY(0)" }, EASE.in], [total, { transform: "translateY(230px)" }],
    ]);
    const squash = (sx: number, sy: number, r = 0): Keyframe => ({ transform: `rotate(${r}deg) scale(${sx}, ${sy})` });
    const birdKeys: Key[] = [
      [0, squash(0.96, 1.05, -5), EASE.inOut], [t(200), squash(1, 1, 5), EASE.inOut], [UP, squash(1.03, 0.97, -2), EASE.inOut],
      [CROUCH, squash(1, 1), EASE.inOut], [SNAP, squash(1.09, 0.86), EASE.out], [SNAP + t(150), squash(0.94, 1.09), EASE.inOut], [SNAP + t(290), squash(1.03, 0.98), EASE.inOut], [OPEN, squash(1, 1)],
      [LOOK + t(150), squash(1, 1, -2.5), EASE.inOut], [LOOK + t(430), squash(1, 1, 2.5), EASE.inOut], [LOOK + t(600), squash(1, 1)],
    ];
    for (const b of bs) birdKeys.push([b.at - t(110), squash(1, 1), EASE.inOut], [b.at, squash(0.98, 1.035), EASE.close], [b.shut + t(50), squash(1.045, 0.93)], [b.reopen, squash(1.045, 0.93), EASE.back], [b.done, squash(1, 1)]);
    birdKeys.push([FOLD, squash(1, 1), EASE.inOut], [FOLD + t(150), squash(1.05, 0.93), EASE.inOut], [GO + t(60), squash(0.96, 1.06)]);
    animate(bird.move, birdKeys);

    const nod = (y: number, r = 0): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg)` });
    const headKeys: Key[] = [
      [0, nod(6, 8), EASE.inOut], [t(200), nod(-3, -7), EASE.inOut], [UP, nod(3, 4), EASE.inOut], [CROUCH, nod(0), EASE.inOut],
      [SNAP, nod(9), EASE.out], [SNAP + t(160), nod(-7), EASE.inOut], [OPEN, nod(0)],
      [LOOK, nod(0), EASE.out], [LOOK + t(170), nod(0, -9)], [LOOK + t(300), nod(0, -9), EASE.inOut], [LOOK + t(460), nod(0, 9)], [LOOK + t(560), nod(0, 9), EASE.inOut], [LOOK + t(700), nod(0)],
    ];
    // Follows the ripple as it runs from one side of the fan to the other.
    if (o.wave) headKeys.push([WAVE, nod(0), EASE.inOut], [WAVE + t(150), nod(1, -8), EASE.inOut], [WAVE + WAVE_SPAN + t(80), nod(1, 8), EASE.inOut], [START - t(120), nod(0)]);
    for (const b of bs) headKeys.push([b.at - t(110), nod(0), EASE.inOut], [b.at, nod(-3), EASE.close], [b.shut + t(60), nod(6)], [b.reopen, nod(6), EASE.back], [b.done, nod(0)]);
    headKeys.push([FOLD, nod(0), EASE.inOut], [FOLD + t(140), nod(5), EASE.inOut], [GO, nod(0, 6)]);
    animate(head.move, headKeys);

    // Crest plumes are light: they trail every move of the head.
    crest.forEach(({ move, k }, i) => {
      const lag = t(i * 14);
      const r = (d: number): Keyframe => ({ transform: `rotate(${d}deg)` });
      const keys: Key[] = [
        [0, r(-14), EASE.inOut], [t(240) + lag, r(14), EASE.inOut], [UP + t(40) + lag, r(-9), EASE.inOut], [CROUCH + lag, r(0), EASE.inOut],
        [SNAP + lag, r(k * -7), EASE.out], [SNAP + t(130) + lag, r(k * 11), EASE.back], [OPEN + lag, r(0), EASE.inOut],
        [LOOK + t(120) + lag, r(13), EASE.back], [LOOK + t(290) + lag, r(0), EASE.inOut], [LOOK + t(420) + lag, r(-15), EASE.back], [LOOK + t(620) + lag, r(0)],
      ];
      for (const b of bs) keys.push([b.at + lag, r(0), EASE.inOut], [b.shut + t(70) + lag, r(k * 9), EASE.inOut], [b.reopen + lag, r(k * 7), EASE.out], [b.reopen + t(130) + lag, r(k * -7), EASE.back], [b.done + lag, r(0)]);
      keys.push([FOLD + lag, r(0), EASE.inOut], [FOLD + t(200) + lag, r(k * -8)]);
      animate(move, keys);
    });
    wings.forEach(({ move }, i) => {
      const dir = i ? 1 : -1;
      const r = (d: number): Keyframe => ({ transform: `rotate(${-dir * d}deg)` });
      const keys: Key[] = [[0, r(3), EASE.inOut], [t(220), r(12), EASE.inOut], [CROUCH, r(0), EASE.inOut], [SNAP, r(-5), EASE.out], [SNAP + t(140), r(34), EASE.inOut], [OPEN, r(6)]];
      for (const b of bs) keys.push([b.at, r(6), EASE.inOut], [b.shut, r(0)], [b.reopen, r(0), EASE.back], [b.done, r(6)]);
      keys.push([FOLD, r(6), EASE.inOut], [FOLD + t(150), r(18), EASE.inOut], [GO + t(100), r(0)]);
      animate(move, keys);
    });

    // The fan. Folded, the feathers are short and hidden behind the bird.
    for (const f of feathers) {
      const a = f.angle, far = Math.abs(a) / SPREAD, side = f.i % 2 ? 1 : -1;
      const from = SNAP + far * t(45);
      const keys: Key[] = [
        [0, spread(a * 0.1, 0.3)], [CROUCH, spread(a * 0.1, 0.3), EASE.inOut], [SNAP, spread(a * 0.02, 0.24), EASE.out],
        [from + t(190), spread(a * 1.08, 1.08, 0.96), EASE.inOut], [from + t(300), spread(a * 0.96, 0.965, 1.02), EASE.inOut], [OPEN, spread(a, 1)],
      ];
      if (f.eye && o.wave) {
        const b = waveBeat(a);
        keys.push([b.at - t(70), spread(a, 1), EASE.inOut], [b.shut, spread(a - 1.6, 0.955), EASE.inOut], [b.reopen, spread(a - 1.6, 0.955), EASE.back], [b.done, spread(a, 1)]);
      }
      for (const b of bs) {
        keys.push([b.at - t(120), spread(a, 1), EASE.inOut], [b.at, spread(a * 1.025, 1.03), EASE.close], [b.shut + t(50), spread(a * 0.93, 0.93, 1.02)], [b.reopen, spread(a * 0.93, 0.93, 1.02), EASE.out],
          [b.reopen + t(150), spread(a * 1.045, 1.06, 0.98), EASE.inOut], [b.done, spread(a, 1)]);
      }
      // Rattles its train, as peacocks do, then shuts it like a hand fan.
      for (let j = 0; j < 6; j++) keys.push([SHIVER + t(j * 48 + 30), spread(a + side * (j % 2 ? 1.7 : -1.7), 1.01), EASE.inOut]);
      keys.push([FOLD, spread(a, 1), EASE.inOut], [FOLD + t(80), spread(a * 1.03, 1.03), EASE.in], [FOLD + t(300) + (1 - far) * t(30), spread(a * 0.09, 0.8), EASE.inOut], [GO + t(300), spread(a * 0.04, 0.6)]);
      animate(f.move, keys);
    }

    function waveBeat(angle: number): Beat {
      const at = WAVE + ((angle + SPREAD) / (2 * SPREAD)) * WAVE_SPAN;
      return { at, shut: at + t(ripple.close), reopen: at + t(ripple.close + ripple.hold), done: at + t(ripple.close + ripple.hold + ripple.open) };
    }
    const lid = (k: number): Keyframe => ({ transform: `scaleY(${k})` });
    const lidKeys = (beats: Beat[], sleepy: number): Key[] => {
      const keys: Key[] = [[0, lid(1)], [SNAP + t(150) + sleepy, lid(1), EASE.open], [SNAP + t(330) + sleepy, lid(0)]];
      for (const b of beats) keys.push([b.at, lid(0), EASE.close], [b.shut, lid(1)], [b.reopen, lid(1), EASE.open], [b.done, lid(0)]);
      keys.push([FOLD + t(60), lid(0), EASE.inOut], [FOLD + t(230), lid(1)]);
      return keys;
    };
    const look = (x: number, y = 0): Keyframe => ({ transform: `translate(${n1(x)}px, ${n1(y)}px)` });
    const gazeKeys = (d: number, a: number): Key[] => {
      // The feathers watch one spot moving past, so each turns a moment later.
      const w = ((a + SPREAD) / (2 * SPREAD)) * t(110);
      const keys: Key[] = [[LOOK + w, look(0), EASE.out], [LOOK + w + t(110), look(-d, 0)], [LOOK + w + t(240), look(-d, 0), EASE.inOut], [LOOK + w + t(370), look(d, d * 0.2)], [LOOK + w + t(480), look(d, d * 0.2), EASE.inOut], [t(1740), look(0)]];
      return [...keys, [last.done, look(0), EASE.out], [SHIVER + t(100), look(0, d * 0.7)], [FOLD, look(0, d * 0.7)]];
    };
    for (const f of feathers) {
      if (!f.eye) continue;
      const far = Math.abs(f.angle) / SPREAD;
      animate(f.eye.lid, lidKeys([...(o.wave ? [waveBeat(f.angle)] : []), ...bs], far * t(90)));
      animate(f.eye.gaze, gazeKeys(3.4, f.angle));
    }
    for (const e of birdEyes) {
      const keys = lidKeys(bs, 0);
      // Awake while it walks up; a squint of effort in the crouch.
      keys[0] = [0, lid(0)];
      keys[1] = [CROUCH, lid(0), EASE.inOut];
      keys[2] = [SNAP, lid(0.62), EASE.open];
      keys.push([SNAP + t(170), lid(0)]);
      animate(e.lid, keys);
      animate(e.gaze, gazeKeys(2.6, 0));
    }

    for (const { el, x, y, far, i } of glints) {
      const at = SNAP + t(130 + (i % 4) * 30);
      const p = (d: number, k: number, r: number, opacity: number, fall = 0): Keyframe => ({ transform: `translate(${n1(x * d)}px, ${n1(y * d + fall)}px) rotate(${r}deg) scale(${k})`, opacity });
      animate(el, [[at, p(far * 0.8, 0, 0, 0), EASE.out], [at + t(170), p(far, 1.15, 40, 1), EASE.inOut], [at + t(330), p(far + 8, 0.6, 70, 1), EASE.inOut], [at + t(470), p(far + 10, 1, 95, 1), EASE.in], [at + t(760 + (i % 3) * 60), p(far + 6, 0, 150, 0, 16)]]);
    }
    await s.run(total);
  },
};
