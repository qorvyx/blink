import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, clamp, colorMenu, darker, fadeTrack, fitWidth, gradient, hinged, lighter, n1, nextId, pinBottom, sideMenu,
  sizeMenu, svg, whileShut, type Key,
} from "./kit";

export interface OctopusOptions {
  /** Which part of the bottom edge it climbs. */
  side: "left" | "center" | "right";
  /** Width in px, arms included. */
  size: number;
  blinks: number;
  /** Bubbles that slip out in embarrassment. */
  bubbles: boolean;
  /** Freckles on the head. */
  spots: boolean;
  skinColor: string;
  /** The colour it flushes. */
  blushColor: string;
  suckerColor: string;
  eyeColor: string;
  speed: number;
}

const INK = "#1c1433";
// 440 units wide; the screen's bottom edge is at y = 270.
const W = 440, H = 270, CX = 220;
const EYE = { y: 172, r: 30, x: 43 };

// An arm is a chain of seven tapering links. These are their lengths, their
// thickness at each joint, and how far each one curls when it holds the edge.
const LINKS = [42, 24, 21, 18, 16, 14, 12];
const THICK = [17, 15.8, 13.8, 11.7, 9.7, 7.8, 6, 4.4];
const CURL = [2, 24, 35, 40, 42, 44, 46];

/** One link: a capsule from (0, 0) up to (0, -l), thicker at the bottom. */
const link = (l: number, r1: number, r2: number) => `M${-r1} 0A${r1} ${r1} 0 0 0 ${r1} 0L${r2} ${-l}A${r2} ${r2} 0 0 0 ${-r2} ${-l}Z`;

/**
 * Arms curl over the bottom edge one by one, and a shy octopus rises between
 * them. It flushes, gives one slow blink, lets out a few bubbles and slips
 * away; the last arm waves goodbye.
 */
export const octopus: BlinkAnimation<OctopusOptions> = {
  id: "octopus",
  name: "Shy octopus",
  pictureAt: 0.44,
  defaults: {
    side: "right", size: 380, blinks: 1, bubbles: true, spots: true,
    skinColor: "#7c5cd6", blushColor: "#ff8db4", suckerColor: "#ffd6e6", eyeColor: "#ffc93c",
    speed: 1,
  },
  menus: [
    sizeMenu("size", [240, 380, 540, 700]),
    sideMenu(),
    colorMenu([
      ["Violet", { skinColor: "#7c5cd6", blushColor: "#ff8db4", suckerColor: "#ffd6e6", eyeColor: "#ffc93c" }],
      ["Tangerine", { skinColor: "#ee7430", blushColor: "#d92f4b", suckerColor: "#ffe7c2", eyeColor: "#9fdcc0" }],
      ["Lagoon", { skinColor: "#1d8fa6", blushColor: "#8fe08a", suckerColor: "#d8f7ee", eyeColor: "#ff9f5a" }],
      ["Deep sea", { skinColor: "#4a5b99", blushColor: "#37c5d9", suckerColor: "#b9c8f5", eyeColor: "#ff7d7d" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const rim = { stroke: INK, "stroke-width": 4, "stroke-linejoin": "round", "stroke-linecap": "round" };
    const ids = { skin: nextId("octopus-skin"), blush: nextId("octopus-blush"), iris: nextId("octopus-iris"), arm: nextId("octopus-arm"), bubble: nextId("octopus-bubble"), head: nextId("octopus-head") };
    const shade = darker(o.skinColor, 34);

    // --- Arms. Each is drawn twice with the same motion: all the outlines first,
    // then the skin over them, so no line crosses a joint. ----------------------------
    const chain = (dir: number, skin: boolean) => {
      const joints: SVGElement[] = [];
      let inner: SVGElement | undefined;
      for (let j = LINKS.length - 1; j >= 0; j--) {
        const l = LINKS[j], r1 = THICK[j], r2 = THICK[j + 1];
        const parts: SVGElement[] = [];
        if (skin) {
          parts.push(svg("path", { d: link(l, r1, r2), fill: `url(#${ids.arm})` }));
          parts.push(svg("path", { d: `M${n1(-dir * r1 * 0.5)} -2L${n1(-dir * r2 * 0.5)} ${-l + 2}`, stroke: lighter(o.skinColor, 45), "stroke-width": n1(r2 * 0.32), "stroke-linecap": "round", opacity: 0.7 }));
          // Suckers line the inside of the curl.
          for (const f of j ? [0.24, 0.74] : [0.2, 0.5, 0.8]) {
            const r = (r1 + (r2 - r1) * f) * 0.36;
            parts.push(svg("ellipse", { cx: n1(dir * (r1 + (r2 - r1) * f) * 0.56), cy: n1(-l * f), rx: n1(r * 0.86), ry: n1(r), fill: o.suckerColor, stroke: shade, "stroke-width": 1.6 }));
            if (r > 3.4) parts.push(svg("ellipse", { cx: n1(dir * (r1 + (r2 - r1) * f) * 0.58), cy: n1(-l * f), rx: n1(r * 0.36), ry: n1(r * 0.46), fill: shade, opacity: 0.55 }));
          }
        } else parts.push(svg("path", { d: link(l, r1 + 3.4, r2 + 3.4), fill: INK }));
        // The next link lies under this one's suckers, on top of its skin.
        if (inner) parts.splice(skin ? 2 : 1, 0, svg("g", { transform: `translate(0 ${-l})` }, [inner]));
        inner = svg("g", {}, parts);
        joints[j] = inner;
      }
      return { el: inner!, joints };
    };
    const arm = (x: number, dir: number, k: number, lean: number) => {
      const under = chain(dir, false), over = chain(dir, true);
      const lift = svg("g", {}, [under.el, over.el]);
      return { dir, lean, lift, layers: [under.joints, over.joints], el: svg("g", { transform: `translate(${x} ${H + 24}) scale(${k})` }, [lift]) };
    };
    // Listed from back to front.
    const arms = [arm(48, -1, 0.92, -4), arm(392, 1, 0.92, 4), arm(100, -1, 1.16, -7), arm(340, 1, 1.16, 7), arm(138, -1, 0.82, -4), arm(302, 1, 0.82, 4)];

    // --- Head. ---------------------------------------------------------------------
    const HEAD = "M112 330 C116 288 150 262 146 226 C142 204 122 186 121 146 C119 88 162 54 220 54 C278 54 321 88 319 146 C318 186 298 204 294 226 C290 262 324 288 328 330 Z";
    const freckles = [[176, 86, 9, 7], [196, 72, 5, 4], [262, 82, 10, 7], [284, 104, 6, 5], [152, 116, 6, 7], [234, 70, 4, 3], [220, 98, 6, 4], [296, 128, 5, 6]];
    const flush = svg("g", { opacity: 0 }, [svg("path", { d: HEAD, fill: `url(#${ids.blush})` })]);
    const mantle = hinged(CX, 214, [
      svg("path", { d: HEAD, fill: `url(#${ids.skin})` }),
      flush,
      ...(o.spots ? freckles.map(([cx, cy, rx, ry]) => svg("ellipse", { cx, cy, rx, ry, fill: shade, opacity: 0.55 })) : []),
      svg("path", { d: HEAD, fill: "none", ...rim }),
      svg("path", { d: "M141 118 C146 92 166 74 190 68", fill: "none", stroke: "#fff", "stroke-width": 8, "stroke-linecap": "round", opacity: 0.55 }),
      svg("circle", { cx: 139, cy: 136, r: 4.4, fill: "#fff", opacity: 0.55 }),
    ]);
    const eye = (dir: number) => {
      const cx = CX + dir * EYE.x, { y: cy, r } = EYE, clip = nextId("octopus-eye");
      // Octopus pupils are level bars.
      const pupil = svg("g", {}, [svg("path", { d: "M-17 0 Q-17 -6 -11 -6 Q0 -4.5 11 -6 Q17 -6 17 0 Q17 6.5 10 6.5 H-10 Q-17 6.5 -17 0 Z", fill: INK })]);
      const gaze = svg("g", {}, [svg("g", { transform: `translate(${cx} ${cy})` }, [
        svg("circle", { r: 24, fill: `url(#${ids.iris})`, stroke: darker(o.eyeColor, 48), "stroke-width": 2.4 }),
        pupil,
        svg("circle", { cx: 10, cy: -14.5, r: 5.4, fill: "#fff" }),
        svg("circle", { cx: -10, cy: 12, r: 2.8, fill: "#fff", opacity: 0.85 }),
      ])]);
      const seam = `M${cx - 38} ${cy + 1} Q${cx} ${cy + 21} ${cx + 38} ${cy + 1}`;
      const upper = svg("g", {}, [
        svg("path", { d: `${seam} V${cy - 50} H${cx - 38} Z`, fill: lighter(o.skinColor, 30) }),
        svg("path", { d: `M${cx - 18} ${cy - 13} Q${cx - 3} ${cy - 22} ${cx + 13} ${cy - 17}`, fill: "none", stroke: "#fff", "stroke-width": 4.5, "stroke-linecap": "round", opacity: 0.45 }),
        svg("path", { d: seam, fill: "none", stroke: INK, "stroke-width": 5 }),
      ]);
      const lower = svg("g", {}, [svg("path", { d: `${seam} V${cy + 50} H${cx - 38} Z`, fill: lighter(o.skinColor, 6) })]);
      const crease = svg("path", {
        d: `M${cx - 27} ${cy + 5} Q${cx} ${cy + 19} ${cx + 27} ${cy + 5} M${cx + dir * 24} ${cy + 7} l${dir * 10} 7 M${cx + dir * 14} ${cy + 10} l${dir * 6} 10`,
        fill: "none", stroke: INK, "stroke-width": 6, "stroke-linecap": "round", opacity: 0,
      });
      const ball = hinged(cx, cy + 6, [
        svg("circle", { cx, cy, r: r + 7, fill: o.skinColor, ...rim, "stroke-width": 3.4 }),
        svg("clipPath", { id: clip }, [svg("circle", { cx, cy, r })]),
        svg("circle", { cx, cy, r, fill: "#fffdf4" }),
        svg("g", { "clip-path": `url(#${clip})` }, [gaze, svg("ellipse", { cx, cy: cy - r + 2, rx: r, ry: 11, fill: INK, opacity: 0.18 }), lower, upper]),
        svg("circle", { cx, cy, r, fill: "none", stroke: INK, "stroke-width": 3 }),
        crease,
      ]);
      return { el: ball.el, ball: ball.move, gaze, pupil, upper, lower, crease };
    };
    const eyes = [eye(-1), eye(1)];
    const cheeks = svg("g", { opacity: 0 }, [-1, 1].map((d) => svg("ellipse", { cx: CX + d * 56, cy: 219, rx: 15, ry: 8, fill: o.blushColor, opacity: 0.95 })));
    // The siphon, on the side that faces the middle of the screen.
    const inward = o.side === "right" ? -1 : 1;
    const siphon = hinged(CX + inward * 82, 212, [svg("g", { transform: `translate(${CX + inward * 74} 218) scale(${inward} 1)` }, [
      svg("path", { d: "M-4 -13 C10 -16 18 -18 28 -23 L37 -5 C27 2 16 11 0 13", fill: o.skinColor, ...rim, "stroke-width": 3.4 }),
      svg("ellipse", { cx: 32.5, cy: -14, rx: 5, ry: 10.5, fill: INK, transform: "rotate(-26 32.5 -14)" }),
    ])]);
    const mouth = hinged(CX, 219, [svg("path", { d: `M${CX - 11} 217 Q${CX - 5} 224 ${CX} 219 Q${CX + 5} 224 ${CX + 11} 217`, fill: "none", stroke: INK, "stroke-width": 4, "stroke-linecap": "round", "stroke-linejoin": "round" })]);
    const face = svg("g", {}, [cheeks, ...eyes.map((e) => e.el), mouth.el]);
    const head = hinged(CX, 290, [siphon.el, mantle.el, face]);
    const diver = svg("g", {}, [head.el]);

    const bubbles = o.bubbles && !reducedMotion ? [[9, 26, 118, 0], [14, 58, 150, 90], [6, 40, 176, 150], [11, 82, 104, 230], [7, 68, 186, 300], [5, 20, 160, 360]].map(([r, dx, rise, wait]) => ({
      dx: dx * inward, rise, wait, el: svg("g", { opacity: 0 }, [
        svg("circle", { r, fill: `url(#${ids.bubble})`, stroke: "#3a6f96", "stroke-width": 2 }),
        svg("path", { d: `M${n1(-r * 0.55)} ${n1(-r * 0.1)}Q${n1(-r * 0.5)} ${n1(-r * 0.55)} ${n1(-r * 0.05)} ${n1(-r * 0.6)}`, fill: "none", stroke: "#fff", "stroke-width": n1(Math.max(1.6, r * 0.24)), "stroke-linecap": "round" }),
      ]),
    })) : [];

    const art = svg("svg", { viewBox: `0 0 ${W} ${H}` }, [
      svg("defs", {}, [
        gradient(ids.skin, [[0, lighter(o.skinColor, 22)], [0.45, o.skinColor], [1, darker(o.skinColor, 26)]], { cx: "42%", cy: "26%", r: "74%" }),
        gradient(ids.blush, [[0, o.blushColor], [0.42, o.blushColor, 0.75], [0.66, o.blushColor, 0]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
        gradient(ids.iris, [[0, lighter(o.eyeColor, 55)], [0.65, o.eyeColor], [1, darker(o.eyeColor, 14)]]),
        // In the arm's own units, so neighbouring links match where they meet.
        gradient(ids.arm, [[0, lighter(o.skinColor, 10)], [0.5, o.skinColor], [1, darker(o.skinColor, 12)]], { gradientUnits: "userSpaceOnUse", x1: -17, x2: 17, y1: 0, y2: 0 }),
        gradient(ids.bubble, [[0, "#ffffff", 0.1], [0.7, "#bfe9ff", 0.45], [1, "#8fd0f5", 0.85]]),
      ]),
      diver,
      ...arms.map((a) => a.el),
      svg("g", { transform: `translate(${CX + inward * 110} 204)` }, bubbles.map((b) => b.el)),
    ]);
    art.style.width = fitWidth(clamp(o.size, 80, 1200), W / H);
    pinBottom(art, o.side, "3cqw");
    s.add(art);

    const turn = (a: { dir: number; lean: number }, j: number, curl: number, extra = 0): Keyframe =>
      ({ transform: `rotate(${n1((j ? 0 : a.lean) + a.dir * (CURL[j] * curl + extra))}deg)` });

    // --- Timeline (ms at speed 1). ----------------------------------------------
    const PEEK = t(720), PEEKED = t(1040), LOOK = t(1100), RISE = t(1620), UP = t(1900);
    const bs = s.beats(t(2200), o.blinks, { close: 260, hold: 300, open: 380, gap: 240 });
    const last = bs[bs.length - 1];
    const SHY = last.done + t(40), SINK = SHY + t(430);
    const total = SINK + t(900);

    if (reducedMotion) {
      for (const a of arms) for (const joints of a.layers) joints.forEach((el, j) => { el.style.transform = String(turn(a, j, 1).transform); });
      const calm = s.beats(t(900), o.blinks, { close: 240, hold: 340, open: 320, gap: 300 });
      const leave = calm[calm.length - 1].done + t(450);
      for (const e of eyes) for (const el of [e.upper, e.lower, e.crease]) {
        animate(el, whileShut(calm));
      }
      for (const el of [flush, cheeks]) animate(el, [[calm[0].at, { opacity: 0 }], [calm[0].done, { opacity: 1 }]]);
      animate(art, fadeTrack(t(350), leave, leave + t(350)));
      await s.run(leave + t(350));
      return;
    }

    // Arms: reach up straight, then curl from the root to the tip and grip.
    // The order hops from side to side; the one that waves is the last to go.
    const waver = inward < 0 ? 0 : 1;
    const arrival = [3, 0, 1, 4, 5, 2];
    arms.forEach((a, i) => {
      const from = t(arrival[i] * 105);
      const waves = i === waver;
      const out = waves ? SINK + t(520) : SINK + t(60 + ((arrival[i] * 5) % 6) * 38);
      const y = (v: number): Keyframe => ({ transform: `translateY(${v}px)` });
      const lift: Key[] = [[from, y(190), EASE.out], [from + t(250), y(-14), EASE.inOut], [from + t(390), y(4), EASE.inOut], [from + t(500), y(0)]];
      for (const b of bs) lift.push([b.at, y(0), EASE.inOut], [b.shut, y(6)], [b.reopen, y(6), EASE.back], [b.done, y(0)]);
      if (waves) lift.push([SINK, y(0), EASE.out], [SINK + t(150), y(-22)]);
      lift.push([out, y(waves ? -22 : 0), EASE.in], [out + t(waves ? 360 : 270), y(200)]);
      animate(a.lift, lift);

      for (const joints of a.layers) joints.forEach((el, j) => {
        const lag = t(j * 22);
        const keys: Key[] = [
          [from, turn(a, j, -0.12), EASE.inOut], [from + t(170), turn(a, j, -0.08, j ? 2 : -7), EASE.inOut],
          [from + t(330) + lag, turn(a, j, 1.18, j ? 0 : 5), EASE.inOut], [from + t(450) + lag, turn(a, j, 0.92), EASE.inOut], [from + t(570) + lag, turn(a, j, 1)],
        ];
        // Never quite still: a slow swell runs out along each arm.
        for (let ms = from + t(840), h = i; ms < bs[0].at - t(200); ms += t(270), h++) keys.push([ms + lag, turn(a, j, 1, (h % 2 ? 1 : -1) * (1.5 + j * 1.1)), EASE.inOut]);
        for (const b of bs) keys.push([b.at - t(60), turn(a, j, 1), EASE.inOut], [b.shut + lag * 0.6, turn(a, j, 1.13, j ? 0 : -3)], [b.reopen + lag * 0.3, turn(a, j, 1.13, j ? 0 : -3), EASE.out], [b.reopen + t(200) + lag, turn(a, j, 0.82), EASE.inOut], [b.done + lag * 0.4, turn(a, j, 1)]);
        if (waves) {
          // Uncurls and waves, each link a little behind the one below it.
          keys.push([SINK + lag * 0.5, turn(a, j, 1), EASE.inOut]);
          [1, -1, 1, -1].forEach((h, m) => keys.push([SINK + t(170 + m * 115) + lag, turn(a, j, 0.1, h * (j ? 11 : 6)), EASE.inOut]));
          keys.push([out + t(260) + lag, turn(a, j, 0.1, 6)]);
        } else keys.push([out + lag * 0.3, turn(a, j, 1), EASE.inOut], [out + t(220) + lag * 0.3, turn(a, j, 0.35)]);
        animate(el, keys);
      });
    });

    // Head: only the eyes at first; then all of it; at the end it sinks blushing.
    const pos = (y: number, x = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
    const GONE = 300, EYES = 72;
    animate(diver, [
      [PEEK, pos(GONE), EASE.out], [PEEKED - t(60), pos(EYES - 12), EASE.inOut], [PEEKED + t(80), pos(EYES)],
      [RISE - t(110), pos(EYES), EASE.inOut], [RISE, pos(EYES + 14), EASE.out], [UP - t(60), pos(-10), EASE.inOut], [UP + t(80), pos(3), EASE.inOut], [UP + t(190), pos(0)],
      [SHY, pos(0), EASE.inOut], [SHY + t(220), pos(16, -inward * 5), EASE.inOut], [SINK, pos(12, -inward * 5), EASE.out], [SINK + t(90), pos(4, -inward * 4), EASE.in], [SINK + t(400), pos(GONE)],
    ]);
    const sq = (sx: number, sy: number, r = 0): Keyframe => ({ transform: `rotate(${r}deg) scale(${sx}, ${sy})` });
    const bodyKeys: Key[] = [
      [PEEK, sq(0.94, 1.08), EASE.out], [PEEKED, sq(1.04, 0.95), EASE.inOut], [PEEKED + t(150), sq(1, 1)],
      [RISE - t(110), sq(1, 1), EASE.inOut], [RISE, sq(1.06, 0.92), EASE.out], [UP - t(120), sq(0.94, 1.08), EASE.inOut], [UP + t(60), sq(1.04, 0.96), EASE.inOut], [UP + t(210), sq(1, 1)],
    ];
    for (const b of bs) bodyKeys.push([b.at - t(120), sq(1, 1), EASE.inOut], [b.at, sq(0.98, 1.03), EASE.inOut], [b.shut + t(60), sq(1.05, 0.92)], [b.reopen, sq(1.05, 0.92), EASE.back], [b.done, sq(1, 1)]);
    bodyKeys.push([SHY, sq(1, 1), EASE.inOut], [SHY + t(220), sq(1, 0.98, -inward * 4)], [SINK, sq(1, 0.98, -inward * 4), EASE.in], [SINK + t(380), sq(0.92, 1.1, 0)]);
    animate(head.move, bodyKeys);

    // The mantle is a soft bag: it wobbles after the face has stopped.
    const bag: Key[] = [
      [PEEKED, sq(0.97, 1.05), EASE.inOut], [PEEKED + t(130), sq(1.04, 0.95), EASE.inOut], [PEEKED + t(260), sq(1, 1)],
      [LOOK + t(90), sq(1, 1), EASE.inOut], [LOOK + t(240), sq(1, 1, 3), EASE.inOut], [LOOK + t(440), sq(1, 1, -3), EASE.inOut],
      [RISE, sq(1, 1), EASE.inOut], [UP - t(80), sq(0.97, 1.06), EASE.inOut], [UP + t(90), sq(1.05, 0.93), EASE.inOut], [UP + t(200), sq(0.98, 1.03), EASE.inOut], [UP + t(290), sq(1, 1)],
    ];
    for (const b of bs) bag.push([b.at, sq(1, 1), EASE.inOut], [b.shut + t(110), sq(1.05, 0.93)], [b.reopen + t(20), sq(1.05, 0.93), EASE.out], [b.reopen + t(170), sq(0.96, 1.07), EASE.inOut], [b.reopen + t(290), sq(1.02, 0.98), EASE.inOut], [b.done + t(30), sq(1, 1)]);
    bag.push([SHY + t(60), sq(1, 1), EASE.inOut], [SHY + t(280), sq(1, 0.98, -inward * 4), EASE.inOut], [SINK + t(200), sq(0.95, 1.08, inward * 4)]);
    animate(mantle.move, bag);

    animate(flush, [[RISE, { opacity: 0 }, EASE.inOut], [bs[0].at, { opacity: 0.4 }, EASE.inOut], [bs[0].shut, { opacity: 0.6 }], [last.reopen, { opacity: 0.6 }, EASE.inOut], [SHY + t(150), { opacity: 1 }]]);
    animate(cheeks, [[UP, { opacity: 0 }, EASE.inOut], [bs[0].shut, { opacity: 0.75 }], [last.reopen, { opacity: 0.75 }, EASE.inOut], [SHY + t(100), { opacity: 1 }]]);
    animate(mouth.move, [[last.reopen, sq(1, 1), EASE.inOut], [SHY + t(80), sq(0.55, 1.35), EASE.inOut], [SINK, sq(0.7, 1.1)]]);
    const puffs: Key[] = [];
    for (let ms = last.reopen + t(40), j = 0; j < 5; ms += t(95), j++) puffs.push([ms, sq(j % 2 ? 1.12 : 0.9, j % 2 ? 1.1 : 0.92), EASE.inOut]);
    animate(siphon.move, [...puffs, [SINK, sq(1, 1)]]);

    eyes.forEach((e, i) => {
      const lag = i * t(12); // one lid a hair behind the other
      const lid = (y: number): Keyframe => ({ transform: `translateY(${y}px)` });
      const REST = -39, WIDE = -54;
      const up: Key[] = [[0, lid(-24)], [PEEKED, lid(-24), EASE.inOut], [PEEKED + t(130), lid(REST)], [RISE, lid(REST), EASE.out], [UP - t(40), lid(WIDE), EASE.inOut], [UP + t(220), lid(REST)]];
      const low: Key[] = [[0, lid(38)]];
      const crease: Key[] = [[0, { opacity: 0 }], ...whileShut(bs, (b) => b.shut - t(40), (b) => b.reopen + t(70))];
      const ball: Key[] = [[RISE, sq(1, 1), EASE.back], [UP, sq(1.07, 1.07), EASE.inOut], [UP + t(220), sq(1, 1)]];
      for (const b of bs) {
        up.push([b.at + lag, lid(REST), EASE.inOut], [b.shut + lag, lid(0)], [b.reopen + lag, lid(0), EASE.inOut], [b.reopen + t(270) + lag, lid(WIDE), EASE.inOut], [b.done + lag, lid(REST)]);
        low.push([b.at + lag, lid(38), EASE.inOut], [b.shut + lag, lid(0)], [b.reopen + lag, lid(0), EASE.inOut], [b.reopen + t(250) + lag, lid(38)]);
        ball.push([b.at, sq(1, 1), EASE.inOut], [b.shut + t(40), sq(1.06, 0.9)], [b.reopen, sq(1.06, 0.9), EASE.back], [b.done, sq(1, 1)]);
      }
      // Embarrassed: looks away under half-lowered lids.
      up.push([SHY, lid(REST), EASE.inOut], [SHY + t(200), lid(-19)], [SINK + t(80), lid(-19), EASE.in], [SINK + t(300), lid(-6)]);
      low.push([SHY, lid(38), EASE.inOut], [SHY + t(200), lid(24)]);
      animate(e.upper, up);
      animate(e.lower, low);
      animate(e.crease, crease);
      animate(e.ball, ball);
      const look = (x: number, y = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
      animate(e.gaze, [
        [LOOK, look(0), EASE.out], [LOOK + t(110), look(-8, -1)], [LOOK + t(250), look(-8, -1), EASE.out], [LOOK + t(370), look(8, -1)], [LOOK + t(480), look(8, -1), EASE.inOut], [RISE + t(60), look(0)],
        [last.done, look(0), EASE.inOut], [SHY + t(170), look(-inward * 9, 5)], [SINK, look(-inward * 9, 5)],
      ]);
      animate(e.pupil, [[PEEKED, sq(1, 0.8), EASE.inOut], [RISE, sq(1, 0.8), EASE.back], [UP + t(40), sq(1.05, 1.28), EASE.inOut], [bs[0].at, sq(1, 1.15)],
        ...bs.flatMap((b): Key[] => [[b.reopen, sq(1, 1.1), EASE.back], [b.reopen + t(260), sq(1.08, 1.4), EASE.inOut], [b.done, sq(1, 1.2)]]), [SINK, sq(0.95, 1)]]);
    });

    // Bubbles leave the siphon fast, then wobble up and pop.
    for (const { el, dx, rise, wait } of bubbles) {
      const at = last.reopen + t(110 + wait);
      const p = (x: number, y: number, k: number, opacity: number): Keyframe => ({ transform: `translate(${n1(x)}px, ${n1(y)}px) scale(${k})`, opacity });
      animate(el, [
        [at, p(0, 0, 0.2, 0), EASE.out], [at + t(170), p(dx * 0.7, -rise * 0.18, 1.08, 1), EASE.inOut], [at + t(430), p(dx * 1.15, -rise * 0.5, 0.96, 1), EASE.inOut],
        [at + t(690), p(dx * 0.85, -rise * 0.8, 1.04, 1), EASE.inOut], [at + t(850), p(dx, -rise, 1, 1), EASE.out], [at + t(930), p(dx, -rise - 2, 1.45, 0)],
      ]);
    }
    await s.run(total);
  },
};
