import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, choiceMenu, clamp, colorMenu, darker, div, fadeTrack, fitWidth, gradient, hinged, lighter, mix, n1,
  nextId, place, positionMenu, seeded, sizeMenu, starPath, svg, whileShut, type Key, type Position,
} from "./kit";
import "./eclipse.css";

export interface EclipseOptions {
  position: Position;
  /** Width of the eye in px, without its glow. */
  size: number;
  blinks: number;
  /** How dark the day gets while the eye is shut (0–1; 0 = the screen stays as it is). */
  darkness: number;
  /** The iris. */
  sunColor: string;
  /** Light around the eye, and the rays that flare when it shuts. */
  coronaColor: string;
  /** The white of the eye. */
  skyColor: string;
  /** The moon that closes over the eye, the pupil, and the dimmed day. */
  moonColor: string;
  /** Stars that come out around the eye while it is shut. */
  stars: boolean;
  speed: number;
}

// Drawing box 400×300; the eye is 260 wide, the rest is room for the corona.
const CX = 200, CY = 146;
const EYE = "M70 150 C114 88 158 70 200 70 C240 70 288 90 330 150 C288 202 244 216 200 216 C156 216 112 200 70 150 Z";
/** The moon that acts as the upper lid. Its lower limb lies along the eye's lower edge when shut. */
const MOON = { x: 200, y: -6, r: 221 };
const LIFTED = -168;

type Pt = [number, number];

/** The eye's outline as points with outward normals, for rays that follow its shape. */
function outline(steps: number): { p: Pt; n: Pt; low: boolean }[] {
  const parts: [Pt, Pt, Pt, Pt][] = [
    [[70, 150], [114, 88], [158, 70], [200, 70]], [[200, 70], [240, 70], [288, 90], [330, 150]],
    [[330, 150], [288, 202], [244, 216], [200, 216]], [[200, 216], [156, 216], [112, 200], [70, 150]],
  ];
  return parts.flatMap(([a, b, c, d], part) => Array.from({ length: steps }, (_, i) => {
    const t = (i + 0.5) / steps, u = 1 - t;
    const at = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
    const slope = (k: 0 | 1) => u * u * (b[k] - a[k]) + 2 * u * t * (c[k] - b[k]) + t * t * (d[k] - c[k]);
    const dx = slope(0), dy = slope(1), len = Math.hypot(dx, dy);
    return { p: [at(0), at(1)] as Pt, n: [dy / len, -dx / len] as Pt, low: part > 1 };
  }));
}

/**
 * The sky looks at you. A sun for an iris, a small moon for a pupil; then a
 * bigger moon slides down over it like a lid, the day goes dark, the corona
 * flares and one last bead of sun sparkles on the edge: an eclipse is a blink.
 * The glow is drawn with gradients, not filters, so nothing has to be blurred
 * again while it moves.
 */
export const eclipse: BlinkAnimation<EclipseOptions> = {
  id: "eclipse",
  name: "Eclipse",
  defaults: {
    position: "center", size: 320, blinks: 1, darkness: 0.45,
    sunColor: "#ffa51f", coronaColor: "#ffc94d", skyColor: "#a5d8f3", moonColor: "#14233f",
    stars: true, speed: 1,
  },
  menus: [
    sizeMenu("size", [200, 320, 460, 640]),
    positionMenu(),
    choiceMenu("Darkness", "darkness", [["None", 0], ["Dusk", 0.25], ["Dark", 0.45], ["Night", 0.75]]),
    colorMenu([
      ["Golden sun", { sunColor: "#ffa51f", coronaColor: "#ffc94d", skyColor: "#a5d8f3", moonColor: "#14233f" }],
      ["Blood moon", { sunColor: "#f2542d", coronaColor: "#ff8a5c", skyColor: "#ffe3cf", moonColor: "#3a1016" }],
      ["Blue star", { sunColor: "#3aa8f0", coronaColor: "#7fd8ff", skyColor: "#ecf8ff", moonColor: "#0c1b33" }],
      ["Green flash", { sunColor: "#3fbf7f", coronaColor: "#f4d35e", skyColor: "#f1fbe3", moonColor: "#12312e" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const random = seeded(5);
    const id = (name: string) => nextId(`eclipse-${name}`);
    const ids = { sky: id("sky"), sun: id("sun"), moon: id("moon"), halo: id("halo"), clip: id("clip"), flash: id("flash") };
    const ink = darker(o.moonColor, 25);

    // --- Light around the eye. ----------------------------------------------------
    const halo = hinged(CX, CY, [svg("ellipse", { cx: CX, cy: CY, rx: 198, ry: 140, fill: `url(#${ids.halo})` })]);
    /** Tapering rays that stand on the eye's outline. `lash` stretches the lower ones, so the shut eye has lashes of light. */
    const rays = (steps: number, length: number, width: number, lash: number, spread: number) => {
      const wide: string[] = [];
      outline(steps).forEach(({ p: [x, y], n: [nx, ny], low }, i) => {
        const side = Math.abs(x - CX) / 130;
        const l = length * (i % 2 ? 0.55 : 1) * (0.8 + random() * 0.4) * (low ? lash : 1) * (1 - 0.25 * side);
        const lean = ((x - CX) / 130) * spread;
        const w = width * (i % 2 ? 0.6 : 1), len = Math.hypot(nx + lean, ny), ux = (nx + lean) / len, uy = ny / len;
        const bx = x - ux * 4, by = y - uy * 4;
        wide.push(`M${n1(bx + uy * w)} ${n1(by - ux * w)} L${n1(x + ux * l)} ${n1(y + uy * l)} L${n1(bx - uy * w)} ${n1(by + ux * w)} Z`);
      });
      return wide.join("");
    };
    const glimmer = hinged(CX, CY, [svg("path", { d: rays(9, 25, 4.6, 1, 0.3), fill: o.coronaColor, stroke: mix(o.coronaColor, o.sunColor, 60), "stroke-width": 0.8 })]);
    const flare = hinged(CX, CY, [
      svg("path", { d: rays(9, 40, 6.5, 1.35, 0.45), fill: mix(o.coronaColor, o.sunColor, 45) }),
      svg("path", { d: rays(9, 30, 3.6, 1.4, 0.45), fill: lighter(o.coronaColor, 45) }),
    ]);

    // --- Inside the eye: sky, sun, pupil moon. ----------------------------------------
    const wedge = (n: number, r0: number, r1: number, half: number, jitter: number) => Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2, to = r1 * (1 - jitter * random());
      const p = (r: number, da: number) => `${n1(r * Math.cos(a + da))} ${n1(r * Math.sin(a + da))}`;
      return `M${p(r0, -half)}L${p(to, 0)}L${p(r0, half)}Z`;
    }).join("");
    const beams = svg("g", {}, [
      svg("path", { d: wedge(16, 48, 80, 0.13, 0.12), fill: o.coronaColor }),
      svg("path", { d: wedge(16, 48, 68, 0.1, 0.12), fill: o.sunColor, transform: "rotate(11)" }),
    ]);
    const grain = svg("g", {}, [
      svg("path", { d: wedge(34, 51, 26, 0.05, 0.3), fill: darker(o.sunColor, 32), opacity: 0.55 }),
      svg("path", { d: wedge(28, 16, 44, 0.1, 0.35), fill: lighter(o.sunColor, 62), opacity: 0.7 }),
    ]);
    const craters = (list: number[][]) => list.flatMap(([x, y, r]) => [
      svg("circle", { cx: x, cy: y, r, fill: darker(o.moonColor, 32) }),
      svg("circle", { cx: x + r * 0.14, cy: y + r * 0.18, r: r * 0.84, fill: mix(o.moonColor, o.skyColor, 9) }),
    ]);
    const pupil = svg("g", {}, [
      svg("circle", { r: 20, fill: lighter(o.sunColor, 70) }),
      svg("circle", { r: 18, fill: o.moonColor }),
      ...craters([[-6, 5, 4.5], [5, 9, 2.6], [7, -4, 3.2]]),
    ]);
    const look = svg("g", {}, [svg("g", { transform: `translate(${CX} ${CY - 3})` }, [
      beams,
      svg("circle", { r: 52, fill: `url(#${ids.sun})`, stroke: darker(o.sunColor, 40), "stroke-width": 2.4 }),
      grain,
      pupil,
      svg("circle", { cx: 19, cy: -21, r: 8.5, fill: "#fff" }),
      svg("circle", { cx: -20, cy: 20, r: 3.6, fill: "#fff", opacity: 0.8 }),
    ])]);

    // --- The big moon: an upper lid with craters and a sunlit limb. --------------------
    const moon = svg("g", {}, [
      svg("circle", { cx: MOON.x, cy: MOON.y, r: MOON.r, fill: `url(#${ids.moon})` }),
      ...craters([[128, 142, 15], [160, 176, 8], [212, 116, 24], [262, 160, 13], [240, 190, 6], [184, 196, 4.5], [292, 128, 9], [168, 98, 9], [104, 164, 5], [286, 172, 4]]),
      svg("path", { d: "M70 104 Q200 216 330 104", fill: "none", stroke: mix(o.moonColor, o.skyColor, 34), "stroke-width": 1.8, opacity: 0.35 }),
      svg("circle", { cx: MOON.x, cy: MOON.y, r: MOON.r, fill: "none", stroke: o.coronaColor, "stroke-width": 9, opacity: 0.55 }),
      svg("circle", { cx: MOON.x, cy: MOON.y, r: MOON.r, fill: "none", stroke: lighter(o.coronaColor, 65), "stroke-width": 3.6 }),
    ]);

    // --- Rims: the lash line, a crease above it, and the bright seam of the shut eye. ----
    const crease = svg("g", {}, [svg("path", { d: "M92 104 C130 62 164 48 202 48 C240 48 276 64 310 106 C274 74 240 56 202 56 C164 56 130 72 92 104 Z", fill: ink, stroke: o.coronaColor, "stroke-width": 1.6, "stroke-linejoin": "round" })]);
    const seam = svg("g", { opacity: 0 }, [
      svg("path", { d: "M70 150 C112 200 156 216 200 216 C244 216 288 202 330 150", fill: "none", stroke: o.coronaColor, "stroke-width": 11, "stroke-linecap": "round", opacity: 0.6 }),
      svg("path", { d: "M70 150 C112 200 156 216 200 216 C244 216 288 202 330 150", fill: "none", stroke: lighter(o.coronaColor, 75), "stroke-width": 5, "stroke-linecap": "round" }),
    ]);

    // The diamond ring: the last bead of sunlight on the moon's edge.
    const diamond = svg("g", { opacity: 0 }, [
      svg("circle", { r: 46, fill: `url(#${ids.flash})` }),
      svg("path", { d: starPath(24, 24, 3), fill: lighter(o.coronaColor, 40), transform: "rotate(45)" }),
      svg("path", { d: starPath(43, 34, 3.6), fill: "#fff" }),
      svg("circle", { r: 9, fill: "#fff" }),
    ]);
    const twinkles = (o.stars ? [[36, 60, 9], [92, 22, 6], [318, 28, 10], [372, 84, 6], [22, 176, 5], [384, 190, 9], [70, 262, 7], [338, 262, 6], [206, 4, 6]] : []).map(([x, y, r]) => {
      const el = svg("g", { opacity: 0 }, [svg("path", { d: starPath(r, r, r * 0.12), fill: "#fff", stroke: o.coronaColor, "stroke-width": 0.8 })]);
      return { el, at: svg("g", { transform: `translate(${x} ${y})` }, [el]) };
    });

    // The first and last thing to be seen: a horizon of light.
    const horizon = hinged(CX, CY + 4, [
      svg("path", { d: "M52 150 Q200 135 348 150 Q200 165 52 150 Z", fill: o.sunColor }),
      svg("path", { d: "M72 150 Q200 142 328 150 Q200 158 72 150 Z", fill: lighter(o.coronaColor, 70) }),
    ]);

    const eye = hinged(CX, CY + 4, [
      crease,
      svg("path", { d: EYE, fill: ink, stroke: ink, "stroke-width": 9, "stroke-linejoin": "round" }),
      svg("g", { "clip-path": `url(#${ids.clip})` }, [
        svg("path", { d: EYE, fill: `url(#${ids.sky})` }),
        // High thin clouds, so the white of the eye is a sky.
        svg("path", { d: "M86 148 Q104 142 126 144 M98 158 Q118 154 140 157 M264 140 Q286 134 308 139 M272 151 Q292 148 312 151", fill: "none", stroke: "#fff", "stroke-width": 4.5, "stroke-linecap": "round", opacity: 0.7 }),
        look,
        moon,
        // Light spilling over the rim.
        svg("path", { d: EYE, fill: "none", stroke: o.coronaColor, "stroke-width": 9, opacity: 0.85 }),
      ]),
      seam,
    ]);
    const art = svg("svg", { viewBox: "0 0 400 300" }, [
      svg("defs", {}, [
        svg("clipPath", { id: ids.clip }, [svg("path", { d: EYE })]),
        gradient(ids.halo, [[0, o.coronaColor, 0.9], [0.5, o.coronaColor, 0.6], [0.66, o.coronaColor, 0.34], [0.82, o.sunColor, 0.1], [1, o.sunColor, 0]]),
        gradient(ids.sky, [[0, "#fff"], [0.4, lighter(o.skyColor, 55)], [0.85, o.skyColor], [1, darker(o.skyColor, 14)]]),
        gradient(ids.sun, [[0, lighter(o.sunColor, 80)], [0.45, lighter(o.sunColor, 32)], [0.8, o.sunColor], [1, darker(o.sunColor, 24)]]),
        gradient(ids.moon, [[0, darker(o.moonColor, 35)], [0.55, o.moonColor], [0.9, mix(o.moonColor, o.skyColor, 16)], [1, mix(o.moonColor, o.skyColor, 42)]]),
        gradient(ids.flash, [[0, "#fff", 0.95], [0.4, o.coronaColor, 0.5], [1, o.coronaColor, 0]]),
      ]),
      halo.el, flare.el, glimmer.el, eye.el, horizon.el,
      svg("g", { transform: "translate(262 201)" }, [diamond]),
      ...twinkles.map((w) => w.at),
    ]);
    art.style.width = fitWidth((clamp(o.size, 60, 1100) * 400) / 260, 400 / 300);
    place(art, o.position);
    const shade = div("eclipse-shade");
    shade.style.background = darker(o.moonColor, 60);
    s.add(shade, art);

    // --- Timeline (ms at speed 1). ----------------------------------------------------
    const DAWN = t(230), RISEN = t(620), LOOK = t(760);
    const bs = s.beats(LOOK + t(860), o.blinks, { close: 260, hold: 430, open: 400, gap: 420 });
    const SET = bs[bs.length - 1].done + t(330), DOWN = SET + t(270);
    const total = DOWN + t(430);
    const dark = clamp(o.darkness, 0, 1);

    const day: Key[] = [[0, { opacity: 0 }]];
    for (const b of bs) {
      day.push([b.at, { opacity: 0 }, EASE.inOut], [b.shut + t(60), { opacity: dark }], [b.reopen, { opacity: dark }, EASE.out], [b.done, { opacity: 0 }]);
    }
    animate(shade, day);

    // Everything that shines only while the eye is shut.
    const shine = (rest: Keyframe, peak: Keyframe, settle: Keyframe): Key[] => {
      const keys: Key[] = [];
      for (const b of bs) keys.push([b.at + (b.shut - b.at) * 0.7, rest, EASE.out], [b.shut + t(110), peak, EASE.inOut], [b.reopen, settle, EASE.inOut], [b.reopen + t(230), rest]);
      return keys;
    };

    if (reducedMotion) {
      horizon.move.setAttribute("opacity", "0");
      animate(art, fadeTrack(DAWN, SET, SET + t(400)));
      const shut: Key[] = [[0, { opacity: 0 }]];
      shut.push(...whileShut(bs));
      for (const el of [moon, seam, flare.move, diamond, ...twinkles.map((w) => w.el)]) animate(el, shut);
      return s.run(SET + t(400));
    }

    // Dawn: a line of light, then the eye opens from it. Dusk: it folds back into the line.
    const lids = (x: number, y: number, opacity = 1): Keyframe => ({ transform: `scale(${x}, ${y})`, opacity });
    const eyeKeys: Key[] = [
      [DAWN, lids(1.04, 0.05, 0)],
      [DAWN + t(70), lids(1.04, 0.05), EASE.out],
      [DAWN + t(270), lids(0.97, 1.1), EASE.inOut],
      [RISEN, lids(1, 1)],
    ];
    for (const b of bs) {
      eyeKeys.push(
        [b.at - t(130), lids(1, 1), EASE.inOut], [b.at, lids(0.97, 1.07), EASE.close],
        [b.shut, lids(1.05, 0.88), EASE.back], [b.shut + t(160), lids(1.03, 0.92)],
        [b.reopen, lids(1.03, 0.92), EASE.out], [b.reopen + t(180), lids(0.97, 1.08), EASE.inOut], [b.done, lids(1, 1)],
      );
    }
    eyeKeys.push([DOWN, lids(1, 1), EASE.in], [DOWN + t(170), lids(1.04, 0.05)], [DOWN + t(200), lids(1.04, 0.05, 0)]);
    animate(eye.move, eyeKeys);
    animate(horizon.move, [
      [0, lids(0, 0.4), EASE.out], [DAWN, lids(1.04, 0.8), EASE.inOut], [DAWN + t(90), lids(1.04, 1.5)], [DAWN + t(170), lids(1, 1, 0)],
      [DOWN + t(110), lids(1, 1, 0)], [DOWN + t(170), lids(1.04, 1.5), EASE.in], [DOWN + t(340), lids(0, 0.4)],
    ]);

    // The moon slides over as the lid, a little from the side, and presses past the edge.
    const slide = (x: number, y: number): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
    // At rest its edge shows at the top, like the lid of a relaxed eye.
    const REST = -124;
    const moonKeys: Key[] = [
      [DAWN + t(60), slide(0, 0), EASE.inOut], [DAWN + t(330), slide(26, LIFTED), EASE.inOut], [RISEN + t(80), slide(20, REST)],
    ];
    for (const b of bs) {
      moonKeys.push(
        [b.at - t(130), slide(20, REST), EASE.inOut], [b.at, slide(26, LIFTED), EASE.close],
        [b.shut, slide(0, 3), EASE.out], [b.shut + t(120), slide(0, 0)],
        [b.reopen, slide(0, 0), EASE.open], [b.reopen + t(250), slide(-22, LIFTED), EASE.inOut], [b.done, slide(20, REST)],
      );
    }
    moonKeys.push([SET, slide(20, REST), EASE.inOut], [DOWN, slide(0, 0)]);
    animate(moon, moonKeys);
    const creaseY = (y: number): Keyframe => ({ transform: `translateY(${y}px)` });
    const creaseKeys: Key[] = [[0, creaseY(8)], [DAWN + t(200), creaseY(8), EASE.back], [RISEN, creaseY(0)]];
    for (const b of bs) creaseKeys.push([b.at - t(130), creaseY(0), EASE.inOut], [b.at, creaseY(-6), EASE.close], [b.shut, creaseY(10)], [b.reopen, creaseY(10), EASE.back], [b.done, creaseY(0)]);
    animate(crease, creaseKeys);

    animate(seam, [
      [0, { opacity: 1 }], [DAWN + t(70), { opacity: 1 }], [DAWN + t(200), { opacity: 0 }],
      ...whileShut(bs, (b) => b.shut - t(50), (b) => b.reopen + t(90)),
      [DOWN - t(60), { opacity: 0 }], [DOWN, { opacity: 1 }],
    ]);

    // Gaze and pupil: looks to both sides, then finds you; the pupil widens as the light goes.
    const gaze = (x: number, y = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
    animate(look, [
      [0, gaze(0, 40)], [DAWN + t(100), gaze(0, 40), EASE.back], [RISEN, gaze(0)],
      [LOOK, gaze(0), EASE.out], [LOOK + t(130), gaze(-37, 4)], [LOOK + t(320), gaze(-37, 4), EASE.inOut],
      [LOOK + t(480), gaze(37, -2)], [LOOK + t(620), gaze(37, -2), EASE.back], [LOOK + t(760), gaze(0)],
    ]);
    const wide = (k: number): Keyframe => ({ transform: `scale(${k})` });
    const pupilKeys: Key[] = [
      // The pupil moon arrives from the side and settles in the middle of the sun.
      [0, { transform: "translateX(76px) scale(0.7)" }], [DAWN + t(210), { transform: "translateX(76px) scale(0.7)" }, EASE.back], [RISEN + t(40), { transform: "translateX(0px) scale(1)" }],
      [LOOK + t(620), wide(1), EASE.back], [LOOK + t(780), wide(1.18)],
    ];
    for (const b of bs) pupilKeys.push([b.at - t(130), wide(1.18), EASE.inOut], [b.shut, wide(1.6)], [b.reopen + t(90), wide(1.6), EASE.out], [b.reopen + t(290), wide(0.82), EASE.inOut], [b.done + t(80), wide(1.12)]);
    animate(pupil, pupilKeys);
    animate(beams, [[0, { transform: "rotate(0deg)" }], [total, { transform: "rotate(70deg)" }]]);
    animate(grain, [[0, { transform: "rotate(0deg)" }], [total, { transform: "rotate(-34deg)" }]]);

    // Halo and rays breathe, then flare at totality.
    const glow = (k: number, opacity: number): Keyframe => ({ transform: `scale(${k})`, opacity });
    animate(halo.move, [
      [0, glow(0.3, 0), EASE.out], [RISEN, glow(0.9, 0.6), EASE.inOut],
      ...shine(glow(0.9, 0.6), glow(1.12, 1), glow(1.06, 0.95)), [DOWN, glow(0.9, 0.6), EASE.in], [total, glow(0.3, 0)],
    ]);
    animate(glimmer.move, [
      [DAWN + t(150), glow(0.72, 0), EASE.back], [RISEN, glow(1, 0.95), EASE.inOut], [LOOK + t(400), glow(1.03, 0.75), EASE.inOut],
      ...shine(glow(1, 0.95), glow(0.9, 0), glow(0.9, 0)), [DOWN, glow(1, 0.95), EASE.in], [DOWN + t(170), glow(0.72, 0)],
    ]);
    animate(flare.move, [[0, glow(0.7, 0)], ...shine(glow(0.72, 0), glow(1.07, 1), glow(1, 0.9)), [total, glow(0.7, 0)]]);

    const gleam = (k: number, r: number, opacity: number): Keyframe => ({ transform: `translate(0px, 0px) rotate(${r}deg) scale(${k})`, opacity });
    // The same star, moved to the middle of the eye.
    const glint = (k: number, r: number): Keyframe => ({ transform: `translate(-62px, -51px) rotate(${r}deg) scale(${k})`, opacity: 1 });
    const diamondKeys: Key[] = [[0, gleam(0, -40, 0)]];
    for (const b of bs) {
      diamondKeys.push([b.shut - t(10), gleam(0, -40, 0), EASE.back], [b.shut + t(170), gleam(1.25, 6, 1), EASE.inOut], [b.shut + t(290), gleam(0.9, 12, 1), EASE.inOut], [b.reopen, gleam(1.1, 20, 1), EASE.in], [b.reopen + t(120), gleam(0, 45, 0)]);
    }
    // One last glint as the line of light goes out.
    diamondKeys.push([DOWN + t(180), glint(0, -40), EASE.out], [DOWN + t(310), glint(0.75, 0), EASE.in], [total, glint(0, 40)]);
    animate(diamond, diamondKeys);
    twinkles.forEach(({ el }, i) => {
      const lag = (i * 5 % 9) * t(22);
      const keys: Key[] = [[0, gleam(0, 0, 0)]];
      for (const b of bs) keys.push([b.shut + lag, gleam(0, 0, 0), EASE.back], [b.shut + lag + t(150), gleam(1.2, 20, 1), EASE.inOut], [b.reopen, gleam(0.8, 30, 0.9), EASE.in], [b.reopen + t(150), gleam(0, 50, 0)]);
      animate(el, keys);
    });
    await s.run(total);
  },
};
