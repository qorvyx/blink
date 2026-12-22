import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, blinkCount, clamp, colorMenu, delayed, fadeTrack, gradient, hinge, nextId, pinBottom, sideMenu, sizeMenu,
  svg, whileShut, type Key,
} from "./kit";

export interface OwlOptions {
  /** Which part of the bottom edge the owl rises from. */
  side: "left" | "center" | "right";
  /** Width in px. */
  size: number;
  /** Slow blinks per reminder (1–3). */
  blinks: number;
  /** Nods off, then catches itself with a feather ruffle and loses some down. */
  ruffle: boolean;
  /** The curious head tilt before it leaves. */
  headTilt: boolean;
  featherColor: string;
  /** Facial discs, brows and feet. */
  faceColor: string;
  /** Bars and flecks on the feathers. */
  markColor: string;
  eyeColor: string;
  /** Outline: dark around a pale owl, light around a dark one. */
  rimColor: string;
  speed: number;
}

const INK = "#1d2028";
const CX = 150;
const EYE_Y = 116;
const EYE_R = 30;
/** How far the lids travel between open and shut. */
const LID = 74;

/**
 * A closed outline made of `n` feather tufts around an ellipse. The tips all
 * lean downwards, the way feathers lie, so the edge looks like plumage and not
 * like a cog.
 */
function plumage(cx: number, cy: number, rx: number, ry: number, n: number, depth: number, square = 1): string {
  const at = (i: number, out: number) => {
    const a = (i / n) * Math.PI * 2; // clockwise from the top
    const soft = (v: number) => Math.sign(v) * Math.abs(v) ** square;
    return [cx + soft(Math.sin(a)) * (rx + out), cy - soft(Math.cos(a)) * (ry + out)];
  };
  const p = ([x, y]: number[]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  let d = `M${p(at(0, 0))}`;
  for (let i = 0; i < n; i++) {
    const down = Math.sin(((i + 0.5) / n) * Math.PI * 2);
    const tip = 0.5 + 0.34 * down;
    // Uneven tufts: a regular edge looks machine-made.
    const len = depth * [1, 0.62, 1.3, 0.8][i % 4];
    d += `Q${p(at(i + tip * 0.45, len * 1.15))} ${p(at(i + tip, len))}Q${p(at(i + tip + (1 - tip) * 0.4, len * 0.2))} ${p(at(i + 1, 0))}`;
  }
  return `${d}Z`;
}

/**
 * A round snowy owl pops up from the bottom edge, nods off, catches itself
 * with a ruffle, then gives one long, contented blink and tilts its head.
 */
export const owl: BlinkAnimation<OwlOptions> = {
  id: "owl",
  name: "Sleepy owl",
  defaults: {
    side: "right",
    size: 280,
    blinks: 1,
    ruffle: true,
    headTilt: true,
    featherColor: "#e9eef3",
    faceColor: "#ffffff",
    markColor: "#77869a",
    eyeColor: "#f7b52c",
    rimColor: "#364152",
    speed: 1,
  },
  menus: [
    sizeMenu("size", [180, 280, 400, 560]),
    sideMenu(),
    colorMenu([
      ["Snowy", { featherColor: "#e9eef3", faceColor: "#ffffff", markColor: "#77869a", eyeColor: "#f7b52c", rimColor: "#364152" }],
      ["Tawny", { featherColor: "#b3713a", faceColor: "#f6dfb9", markColor: "#5e3216", eyeColor: "#ff9d2e", rimColor: "#fff1da" }],
      ["Midnight", { featherColor: "#2f4664", faceColor: "#cfdeec", markColor: "#16243a", eyeColor: "#ffd95a", rimColor: "#e3eef8" }],
      ["Moss", { featherColor: "#71804f", faceColor: "#efe9cc", markColor: "#38432a", eyeColor: "#f2743a", rimColor: "#f7f3dc" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const n = blinkCount(o.blinks);
    const rim = { stroke: o.rimColor, "stroke-width": 3.2, "stroke-linejoin": "round" };
    const shadeId = nextId("owl-shade");
    const mark = { fill: "none", stroke: o.markColor, "stroke-linecap": "round" };

    // --- Eyes: nearly all iris, like a real owl, under heavy lids. -------------
    const irisId = nextId("owl-iris");
    const iris = gradient(irisId, [[0, "#fff3b8"], [0.52, o.eyeColor], [0.86, o.eyeColor], [1, "#8a4a12"]], { cx: "50%", cy: "58%", r: "58%" });
    const eye = (cx: number, dir: number) => {
      const cy = EYE_Y;
      const clip = nextId("owl-eye");
      const pupil = hinge(svg("circle", { cx, cy, r: 13.5, fill: INK }), cx, cy);
      const gaze = svg("g", {}, [
        pupil,
        svg("circle", { cx: cx + 7, cy: cy - 9, r: 6, fill: "#fff" }),
        svg("circle", { cx: cx - 8, cy: cy + 8, r: 2.6, fill: "#fff", opacity: 0.85 }),
      ]);
      const seam = `M${cx - 36} ${cy + 13} Q${cx} ${cy + 46} ${cx + 36} ${cy + 13}`;
      const lidShape = `${seam} V${cy - 46} H${cx - 36} Z`;
      const upper = svg("g", {}, [
        svg("path", { d: lidShape, fill: o.faceColor }),
        // Shaded, so shut eyes stand out from the face around them.
        svg("path", { d: lidShape, fill: o.markColor, opacity: 0.38 }),
        svg("path", { d: `M${cx - 30} ${cy - 8} Q${cx} ${cy + 14} ${cx + 30} ${cy - 8}`, ...mark, "stroke-width": 2, opacity: 0.5 }),
        svg("path", { d: seam, fill: "none", stroke: INK, "stroke-width": 5 }),
      ]);
      // Shut, the lid's edge becomes one bold curve with lashes below it.
      // It also hides the dark ring, so the eye doesn't look like a goggle.
      const lashes = svg("g", { opacity: 0 }, [
        svg("circle", { cx, cy, r: EYE_R, fill: "none", stroke: o.faceColor, "stroke-width": 5.5 }),
        svg("path", {
          d: `M${cx - 29} ${cy + 9} Q${cx} ${cy + 50} ${cx + 29} ${cy + 9}` + [-17, 0, 17]
            .map((x) => `M${cx + x} ${cy + 30 - Math.abs(x) * 0.36} l${x * 0.42 + dir * 2} ${11 - Math.abs(x) * 0.16}`).join(""),
          fill: "none", stroke: INK, "stroke-width": 5, "stroke-linecap": "round",
        }),
      ]);
      const el = hinge(svg("g", {}, [
        svg("clipPath", { id: clip }, [svg("circle", { cx, cy, r: EYE_R })]),
        svg("g", { "clip-path": `url(#${clip})` }, [
          svg("circle", { cx, cy, r: EYE_R, fill: `url(#${irisId})` }),
          gaze,
          svg("ellipse", { cx, cy: cy - 26, rx: 34, ry: 14, fill: "#5a2c08", opacity: 0.28 }),
          upper,
        ]),
        svg("circle", { cx, cy, r: EYE_R, fill: "none", stroke: INK, "stroke-width": 3.6 }),
        lashes,
      ]), cx, cy);
      return { el, gaze, pupil, upper, lashes };
    };
    const eyes = [eye(107, -1), eye(193, 1)];

    // --- Head: two feathery discs, a beak and expressive brows. ----------------
    const disc = (cx: number) => {
      const rays: string[] = [];
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        const [r1, r2] = [EYE_R + 5, EYE_R + (i % 2 ? 13 : 9)];
        rays.push(`M${(cx + Math.cos(a) * r1).toFixed(1)} ${(EYE_Y + Math.sin(a) * r1).toFixed(1)}L${(cx + Math.cos(a) * r2).toFixed(1)} ${(EYE_Y + Math.sin(a) * r2).toFixed(1)}`);
      }
      return [
        svg("path", { d: plumage(cx, EYE_Y + 3, 45, 47, 18, 5), fill: o.faceColor, stroke: o.markColor, "stroke-width": 1.8, "stroke-opacity": 0.6 }),
        svg("path", { d: rays.join(""), ...mark, "stroke-width": 1.7, opacity: 0.55 }),
      ];
    };
    const brow = (dir: number) => {
      const x = (v: number) => CX + dir * v;
      return hinge(svg("path", {
        d: `M${x(8)} 97 C${x(12)} 78 ${x(34)} 64 ${x(58)} 67 C${x(72)} 69 ${x(84)} 76 ${x(95)} 89 L${x(83)} 85 L${x(86)} 93 C${x(74)} 82 ${x(60)} 79 ${x(46)} 79 C${x(30)} 79 ${x(18)} 86 ${x(8)} 97 Z`,
        fill: o.faceColor, stroke: o.rimColor, "stroke-width": 2.4, "stroke-linejoin": "round",
      }), x(12), 94);
    };
    const brows = [brow(-1), brow(1)];
    const crest = [-1, 1, 0].map((k) =>
      hinge(svg("path", {
        d: `M${CX + k * 7 - 6} 38 Q${CX + k * 15 - 7} ${20 + Math.abs(k) * 5} ${CX + k * 19 + 2} ${9 + Math.abs(k) * 7} Q${CX + k * 13 + 8} 24 ${CX + k * 7 + 6} 38 Z`,
        fill: o.featherColor, ...rim, "stroke-width": 2.6,
      }), CX + k * 7, 38));
    const beak = svg("g", {}, [
      svg("path", { d: `M${CX - 10} 126 Q${CX} 116 ${CX + 10} 126 Q${CX + 9} 144 ${CX} 155 Q${CX - 9} 144 ${CX - 10} 126 Z`, fill: "#2b303b", stroke: o.faceColor, "stroke-width": 2 }),
      svg("path", { d: `M${CX - 4} 126 Q${CX - 4} 136 ${CX - 1} 143`, fill: "none", stroke: "#8c96a6", "stroke-width": 2.4, "stroke-linecap": "round" }),
    ]);
    // Flecks on the crown, thinning out towards the face.
    const crown = svg("path", {
      d: [[104, 50], [125, 43], [150, 47], [175, 43], [196, 50], [137, 57], [163, 57], [86, 60], [214, 60], [150, 66]]
        .map(([x, y]) => `M${x - 4} ${y} q4 5 8 0`).join(""),
      ...mark, "stroke-width": 3.2,
    });
    const head = hinge(svg("g", {}, [
      ...crest,
      svg("path", { d: plumage(CX, 116, 104, 84, 26, 9, 0.88), fill: o.featherColor, ...rim }),
      svg("path", { d: plumage(CX, 116, 102, 82, 26, 9, 0.88), fill: `url(#${shadeId})` }),
      crown,
      ...disc(107), ...disc(193),
      ...eyes.map((e) => e.el),
      ...brows,
      beak,
    ]), CX, 122);

    // --- Body: rows of bars that ripple during the ruffle, wings, feet. --------
    const rows = [222, 238, 254, 270, 286].map((y, r) => {
      const xs = r % 2 ? [-51, -30, -10, 10, 30, 51] : [-42, -20, 0, 20, 42];
      return svg("path", {
        d: xs.map((x) => `M${CX + x - 7} ${y - Math.abs(x) * 0.12} q7 7 14 0`).join(""),
        ...mark, "stroke-width": 3.6, opacity: 0.55 + r * 0.09,
      });
    });
    const wing = (dir: number) => {
      const x = (v: number) => CX + dir * v;
      const bars = [[94, 206], [104, 224], [88, 228], [114, 243], [98, 248], [121, 263], [106, 268], [90, 270], [115, 287], [99, 290]];
      return hinge(svg("g", {}, [
        svg("path", {
          d: `M${x(84)} 176 C${x(114)} 184 ${x(134)} 222 ${x(136)} 262 Q${x(136)} 272 ${x(130)} 279 Q${x(134)} 294 ${x(127)} 301 Q${x(131)} 318 ${x(122)} 326 L${x(118)} 356 L${x(88)} 356 C${x(72)} 270 ${x(70)} 214 ${x(84)} 176 Z`,
          fill: o.featherColor, ...rim,
        }),
        svg("path", { d: bars.map(([bx, by]) => `M${x(bx) - 7} ${by} q7 7 14 0`).join(""), ...mark, "stroke-width": 3.6 }),
      ]), x(90), 186);
    };
    const wings = [wing(-1), wing(1)];
    const foot = (cx: number) => hinge(svg("g", {}, [
      svg("path", { d: `M${cx - 24} 290 Q${cx - 26} 262 ${cx} 260 Q${cx + 26} 262 ${cx + 24} 290 Z`, fill: o.faceColor, stroke: o.rimColor, "stroke-width": 2.6 }),
      ...[-15, 15, 0].flatMap((x) => [
        svg("path", { d: `M${cx + x - 5} 288 Q${cx + x - 2} 298 ${cx + x} 300 Q${cx + x + 3} 298 ${cx + x + 5} 288 Z`, fill: INK }),
        svg("path", { d: `M${cx + x - 9} 279 Q${cx + x - 10} 291 ${cx + x} 292 Q${cx + x + 10} 291 ${cx + x + 9} 279 Q${cx + x} 272 ${cx + x - 9} 279 Z`, fill: o.faceColor, stroke: o.rimColor, "stroke-width": 2.2 }),
      ]),
    ]), cx, 300);
    const feet = [foot(112), foot(188)];
    const body = hinge(svg("g", {}, [
      svg("path", { d: plumage(CX, 262, 112, 104, 26, 9), fill: o.featherColor, ...rim }),
      svg("path", { d: plumage(CX, 262, 110, 102, 26, 9), fill: `url(#${shadeId})`, opacity: 0.8 }),
      ...rows,
      ...wings,
    ]), CX, 300);
    // The head's shadow on the chest keeps white on white from going flat.
    const shadow = svg("ellipse", { cx: CX, cy: 200, rx: 82, ry: 17, fill: o.markColor, opacity: 0.4 });
    const bird = hinge(svg("g", {}, [body, shadow, head, ...feet]), CX, 300);

    // Loose down, shaken off by the ruffle.
    const down = o.ruffle && !reducedMotion
      ? [[-96, 190, -46, -30], [98, 176, 52, -44], [-70, 160, -80, -66], [84, 214, 76, -12], [40, 60, 34, -52]].map(([x, y, dx, dy]) => {
          const el = hinge(svg("g", { opacity: 0 }, [
            svg("path", { d: `M${CX + x} ${y} q9 -11 20 -8 q-2 12 -20 8 Z`, fill: o.featherColor, stroke: o.rimColor, "stroke-width": 1.8, "stroke-linejoin": "round" }),
            svg("path", { d: `M${CX + x - 4} ${y + 2} l14 -6`, ...mark, "stroke-width": 1.4 }),
          ]), CX + x + 8, y - 4);
          return { el, dx, dy };
        })
      : [];

    const art = svg("svg", { viewBox: "0 0 300 300" }, [
      svg("defs", {}, [iris, gradient(shadeId, [[0.45, o.markColor, 0], [1, o.markColor, 0.45]], { x1: 0, y1: 0, x2: 0, y2: 1 })]),
      bird,
      ...down.map((d) => d.el),
    ]);
    art.style.width = `${clamp(o.size, 60, 900)}px`;
    pinBottom(art, o.side);
    s.add(art);

    // --- Timeline (ms at speed 1). ----------------------------------------------
    const LAND = t(420), SETTLED = t(640);
    const DROWSY = t(780), NOD = t(1420);          // lids sink in two steps, the head follows
    const WAKE = t(1500), AWAKE = t(2060);         // startle and ruffle
    const BLINK = o.ruffle ? t(2230) : t(1500);
    const bs = s.beats(BLINK, n, { close: 230, hold: 330, open: 380, gap: 240 });
    const last = bs[n - 1];
    const TILT = last.done + t(60), TILTED = TILT + t(300);
    const LEAVE = o.headTilt ? TILTED + t(620) : last.done + t(300);
    const total = LEAVE + t(520);

    // Lids: [ms, how far shut (0 open, 1 shut), easing].
    const steps: [number, number, string?][] = [[0, reducedMotion ? 0 : 0.12]];
    if (!reducedMotion) {
      if (o.ruffle) {
        steps.push(
          [DROWSY, 0.12, EASE.inOut], [DROWSY + t(260), 0.45, EASE.inOut], [DROWSY + t(380), 0.36, EASE.inOut],
          [NOD, 0.68], [WAKE, 0.68, EASE.out], [WAKE + t(90), 0], [AWAKE, 0, EASE.inOut],
        );
      } else steps.push([DROWSY, 0.12, EASE.inOut], [DROWSY + t(300), 0.4]);
    }
    bs.forEach((b, i) => {
      if (reducedMotion) return;
      const rest = i === 0 ? (o.ruffle ? 0.14 : 0.4) : 0.1;
      steps.push([b.at, rest, EASE.inOut], [b.shut, 1], [b.reopen, 1, EASE.inOut], [b.reopen + (b.done - b.reopen) * 0.7, 0, EASE.inOut], [b.done, 0.08]);
    });
    eyes.forEach((e, i) => {
      if (reducedMotion) {
        // The shut lids simply fade in over the open eyes.
        animate(e.upper, whileShut(bs));
      } else {
        // One lid trails the other by a hair, which reads as sleepy.
        const late = steps.map(([ms, p, ez]): [number, number, string?] => [ms ? ms + i * t(10) : 0, p, ez]);
        animate(e.upper, late.map(([ms, p, ez]): Key => [ms, { transform: `translateY(${-LID * (1 - p)}px)` }, ez]));
      }
      animate(e.lashes, whileShut(delayed(bs, reducedMotion ? 0 : i * t(10)), (b) => b.shut - t(70), (b) => b.reopen + t(90)));
    });

    if (reducedMotion) {
      animate(art, fadeTrack(t(350), LEAVE, total));
      await s.run(total);
      return;
    }

    animate(art, [
      [0, { transform: "translateY(112%)" }, EASE.out],
      [LAND, { transform: "translateY(-5%)" }, EASE.inOut],
      [SETTLED, { transform: "translateY(0)" }],
      [LEAVE, { transform: "translateY(0)" }, EASE.out],
      [LEAVE + t(150), { transform: "translateY(-5%)" }, EASE.in],
      [total, { transform: "translateY(112%)" }],
    ]);

    // Whole bird: stretch on the way up, squash on landing, sag with each blink.
    const squash = (sx: number, sy: number): Keyframe => ({ transform: `scale(${sx}, ${sy})` });
    const birdKeys: Key[] = [
      [0, squash(0.9, 1.12), EASE.out], [LAND, squash(0.96, 1.05), EASE.inOut],
      [LAND + t(110), squash(1.06, 0.92), EASE.back], [SETTLED + t(60), squash(1, 1)],
      [LEAVE, squash(1, 1), EASE.out], [LEAVE + t(150), squash(0.95, 1.07), EASE.in], [total, squash(1.02, 0.96)],
    ];
    for (const b of bs) birdKeys.push([b.at, squash(1, 1), EASE.inOut], [b.shut + t(60), squash(1.035, 0.955)], [b.reopen, squash(1.035, 0.955), EASE.back], [b.done, squash(1, 1)]);
    animate(bird, birdKeys);

    // Head: sinks as it nods off, jerks awake, bows into the blink, then tilts.
    const pose = (y: number, r = 0): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg)` });
    const toMiddle = o.side === "right" ? -1 : 1;
    const headKeys: Key[] = [[0, pose(14), EASE.out], [LAND, pose(-3), EASE.inOut], [LAND + t(120), pose(9), EASE.back], [SETTLED + t(80), pose(0)]];
    if (o.ruffle) {
      headKeys.push(
        [DROWSY + t(60), pose(0), EASE.inOut], [DROWSY + t(300), pose(6, toMiddle * 3), EASE.inOut],
        [DROWSY + t(400), pose(4, toMiddle * 2), EASE.in], [NOD + t(50), pose(20, toMiddle * 9), EASE.out],
        [WAKE + t(110), pose(-9, 0), EASE.inOut],
      );
      // The shake: quick, and dying away.
      [8, -8, 6, -5, 3, -1].forEach((r, i) => headKeys.push([WAKE + t(170 + i * 58), pose(-4 + i, r), EASE.inOut]));
      headKeys.push([AWAKE + t(20), pose(0)]);
    }
    for (const b of bs) headKeys.push([b.at - t(70), pose(0), EASE.inOut], [b.at, pose(-3), EASE.inOut], [b.shut + t(90), pose(10)], [b.reopen, pose(10), EASE.back], [b.done, pose(0)]);
    if (o.headTilt) {
      headKeys.push(
        [TILT, pose(0), EASE.inOut], [TILT + t(80), pose(0, -toMiddle * 5), EASE.back],
        [TILTED, pose(3, toMiddle * 34)], [LEAVE - t(200), pose(3, toMiddle * 34), EASE.inOut], [LEAVE, pose(0)],
      );
    }
    headKeys.push([LEAVE + t(150), pose(3), EASE.in], [total, pose(-8)]);
    animate(head, headKeys);

    // Brows ride the lids: worried when drowsy, shot up when startled.
    brows.forEach((el, i) => {
      const dir = i ? 1 : -1;
      const p = (y: number, r: number): Keyframe => ({ transform: `translateY(${y}px) rotate(${dir * r}deg)` });
      const keys: Key[] = [[0, p(0, 0)]];
      if (o.ruffle) keys.push([DROWSY, p(0, 0), EASE.inOut], [NOD, p(5, 11)], [WAKE, p(5, 11), EASE.back], [WAKE + t(120), p(-9, -7)], [AWAKE - t(80), p(-9, -7), EASE.inOut], [AWAKE + t(60), p(0, 0)]);
      for (const b of bs) keys.push([b.at, p(0, 0), EASE.inOut], [b.shut, p(7, 8)], [b.reopen, p(7, 8), EASE.back], [b.done, p(0, 0)]);
      if (o.headTilt) keys.push([TILT, p(0, 0), EASE.back], [TILTED, p(-5, i ? -6 : 0)], [LEAVE - t(200), p(-5, i ? -6 : 0), EASE.inOut], [LEAVE, p(0, 0)]);
      animate(el, keys);
    });

    // Eyes: glance towards the middle of the screen, go wide on waking.
    for (const e of eyes) {
      const look = (x: number, y = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
      const g: Key[] = [[SETTLED - t(120), look(0), EASE.out], [SETTLED, look(toMiddle * 6, -1)], [DROWSY + t(60), look(toMiddle * 6, -1), EASE.inOut], [DROWSY + t(300), look(0, 3)], [bs[0].at - t(150), look(0, 3), EASE.out], [bs[0].at, look(0)]];
      animate(e.gaze, g);
      const wide = (v: number): Keyframe => ({ transform: `scale(${v})` });
      const pk: Key[] = [[0, wide(1)]];
      if (o.ruffle) pk.push([WAKE, wide(1.1), EASE.out], [WAKE + t(90), wide(0.62), EASE.inOut], [AWAKE + t(100), wide(1)]);
      if (o.headTilt) pk.push([TILT, wide(1), EASE.back], [TILTED, wide(1.25)]);
      animate(e.pupil, pk);
      const ek: Key[] = [[0, wide(1)]];
      if (o.ruffle) ek.push([WAKE, wide(1), EASE.back], [WAKE + t(110), wide(1.12)], [AWAKE - t(100), wide(1.12), EASE.inOut], [AWAKE + t(60), wide(1)]);
      animate(e.el, ek);
    }

    // Crest feathers flop after every head move.
    crest.forEach((el, i) => {
      const lag = t(i * 28);
      const r = (d: number): Keyframe => ({ transform: `rotate(${d}deg)` });
      const k = [-1, 1, 0.5][i];
      const keys: Key[] = [[LAND, r(k * -14), EASE.out], [LAND + t(130) + lag, r(k * 22), EASE.back], [SETTLED + t(160) + lag, r(0)]];
      if (o.ruffle) keys.push([NOD - t(60), r(0), EASE.in], [NOD + t(40) + lag, r(toMiddle * 16), EASE.out], [WAKE + t(150) + lag, r(k * 34), EASE.inOut], [WAKE + t(300) + lag, r(-18), EASE.inOut], [WAKE + t(420) + lag, r(13), EASE.back], [AWAKE + t(60) + lag, r(0)]);
      for (const b of bs) keys.push([b.at + t(40) + lag, r(0), EASE.inOut], [b.shut + t(110) + lag, r(k * 13), EASE.inOut], [b.reopen + lag, r(k * 13), EASE.back], [b.done + t(40) + lag, r(0)]);
      if (o.headTilt) keys.push([TILT + t(120) + lag, r(0), EASE.out], [TILTED - t(40) + lag, r(-toMiddle * 24), EASE.back], [TILTED + t(200) + lag, r(0)]);
      animate(el, keys);
    });

    // Wings lift off the body, and the ruffle rolls down through the bars.
    wings.forEach((el, i) => {
      const dir = i ? 1 : -1;
      const r = (d: number): Keyframe => ({ transform: `rotate(${-dir * d}deg)` });
      const keys: Key[] = [[0, r(-3), EASE.out], [LAND + t(60), r(15), EASE.back], [SETTLED + t(120), r(0)]];
      if (o.ruffle) keys.push([WAKE, r(0), EASE.out], [WAKE + t(140), r(20), EASE.inOut], [WAKE + t(250), r(9), EASE.inOut], [WAKE + t(360), r(16), EASE.inOut], [AWAKE + t(60), r(0)]);
      for (const b of bs) keys.push([b.at, r(0), EASE.inOut], [b.shut + t(100), r(4)], [b.reopen, r(4), EASE.inOut], [b.done, r(0)]);
      keys.push([LEAVE, r(0), EASE.out], [LEAVE + t(170), r(18), EASE.in], [LEAVE + t(330), r(2)]);
      animate(el, keys);
    });
    if (o.ruffle) {
      const puff = (sx: number, sy = 1): Keyframe => ({ transform: `scale(${sx}, ${sy})` });
      animate(body, [
        [WAKE, puff(1), EASE.out], [WAKE + t(130), puff(1.1, 1.05), EASE.inOut], [WAKE + t(230), puff(1.05), EASE.inOut],
        [WAKE + t(330), puff(1.09, 1.03), EASE.inOut], [AWAKE + t(80), puff(1)],
      ]);
      rows.forEach((el, r) => {
        const at = WAKE + t(60 + r * 50);
        const x = (v: number): Keyframe => ({ transform: `translate(${v}px, ${-Math.abs(v)}px)` });
        animate(el, [[at, x(0), EASE.inOut], [at + t(70), x(6), EASE.inOut], [at + t(140), x(-6), EASE.inOut], [at + t(210), x(3), EASE.back], [at + t(300), x(0)]]);
      });
      down.forEach(({ el, dx, dy }, i) => {
        const at = WAKE + t(110 + i * 35), dir = Math.sign(dx);
        const p = (x: number, y: number, r: number, opacity: number): Keyframe => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg)`, opacity });
        animate(el, [
          [at, p(0, 0, 0, 0), EASE.out], [at + t(200), p(dx * 0.8, dy, dir * 70, 1), EASE.inOut],
          [at + t(620), p(dx * 1.25, dy + 34, dir * 20, 1), EASE.inOut], [at + t(1040), p(dx * 0.85, dy + 76, dir * 75, 0.9), EASE.inOut],
          [at + t(1450), p(dx * 1.1, dy + 112, dir * 30, 0)],
        ]);
      });
    }
    // Feet plop on the edge once the bird has landed, one after the other.
    feet.forEach((el, i) => {
      const at = LAND - t(60) + i * t(80);
      animate(el, [
        [at, { transform: "translateY(24px)", opacity: 0 }, EASE.back], [at + t(180), { transform: "translateY(0)", opacity: 1 }],
        [LEAVE + t(150), { transform: "translateY(0)", opacity: 1 }],
      ]);
    });

    await s.run(total);
  },
};
