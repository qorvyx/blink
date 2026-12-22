import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, blinkCount, clamp, colorMenu, delayed, div, fadeTrack, gradient, hinge, nextId, sideMenu, sizeMenu, svg,
  whileShut, type Beat, type Key,
} from "./kit";
import "./frog.css";

export interface FrogOptions {
  /** Where along the water the frog surfaces. */
  side: "left" | "center" | "right";
  /** Width of the frog in px; the water's depth follows. */
  size: number;
  /** Blinks with both eyes together (1–3). */
  blinks: number;
  /** First a lazy blink, one eye after the other. */
  lazyBlink: boolean;
  /** A dragonfly visits, and the frog can't help following it. */
  dragonfly: boolean;
  /** Rings on the water. */
  ripples: boolean;
  /** Lily pads drifting by. */
  lilyPads: boolean;
  skinColor: string;
  /** Lips and throat. */
  bellyColor: string;
  spotColor: string;
  eyeColor: string;
  waterColor: string;
  speed: number;
}

const INK = "#14211d";
// The drawing is 400 units wide with the waterline at y = 200 and the bottom
// of the screen at y = 262.
const LINE = 200;
const BOTTOM = 262;
const EYE = { y: 104, r: 34 };

const move = (x: number, y: number): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });

/**
 * The bottom edge of the screen fills with water. A frog's eyes break the
 * surface, look about, and blink the way frogs do: the eyeballs sink into the
 * head as the lids meet.
 */
export const frog: BlinkAnimation<FrogOptions> = {
  id: "frog",
  name: "Pond frog",
  pictureAt: 0.5,
  defaults: {
    side: "center",
    size: 340,
    blinks: 1,
    lazyBlink: true,
    dragonfly: true,
    ripples: true,
    lilyPads: true,
    skinColor: "#6cb33f",
    bellyColor: "#e6efa3",
    spotColor: "#3d7d32",
    eyeColor: "#f3b53a",
    waterColor: "#2f94a3",
    speed: 1,
  },
  menus: [
    sizeMenu("size", [220, 340, 480, 660]),
    sideMenu(),
    colorMenu([
      ["Pond green", { skinColor: "#6cb33f", bellyColor: "#e6efa3", spotColor: "#3d7d32", eyeColor: "#f3b53a", waterColor: "#2f94a3" }],
      ["Strawberry", { skinColor: "#e0523f", bellyColor: "#ffd3b0", spotColor: "#8f2436", eyeColor: "#ffd766", waterColor: "#35629c" }],
      ["Blue dart", { skinColor: "#2f8fd8", bellyColor: "#bfe9f2", spotColor: "#173a74", eyeColor: "#ff9b45", waterColor: "#2e8a76" }],
      ["Marsh gold", { skinColor: "#d8a32e", bellyColor: "#fbedbb", spotColor: "#7d5419", eyeColor: "#e2622e", waterColor: "#5d8056" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const n = blinkCount(o.blinks);
    const size = clamp(o.size, 80, 1000);
    const k = size / 400;
    const W = stage.clientWidth || window.innerWidth;
    const depth = (BOTTOM - LINE) * k;
    const mid = o.side === "center" ? W / 2 : o.side === "left" ? W * 0.05 + size / 2 : W * 0.95 - size / 2;
    const rim = { stroke: INK, "stroke-width": 4, "stroke-linejoin": "round" };
    const id = { skin: nextId("frog-skin"), iris: nextId("frog-iris"), blend: nextId("frog-blend"), water: nextId("frog-water") };

    // --- Frog. -------------------------------------------------------------------
    const eye = (cx: number, dir: number) => {
      const { y: cy, r } = EYE;
      const clip = nextId("frog-eye");
      const pupil = hinge(svg("path", { d: `M${cx - 18} ${cy} Q${cx - 13} ${cy - 11} ${cx} ${cy - 11} Q${cx + 13} ${cy - 11} ${cx + 18} ${cy} Q${cx + 13} ${cy + 11} ${cx} ${cy + 11} Q${cx - 13} ${cy + 11} ${cx - 18} ${cy} Z`, fill: INK }), cx, cy);
      const gaze = svg("g", {}, [
        svg("circle", { cx, cy, r: 28, fill: `url(#${id.iris})` }),
        svg("path", {
          d: Array.from({ length: 22 }, (_, i) => {
            const a = (i / 22) * Math.PI * 2, r2 = 24 + (i % 3) * 1.4;
            return `M${(cx + Math.cos(a) * 19).toFixed(1)} ${(cy + Math.sin(a) * 15).toFixed(1)}L${(cx + Math.cos(a) * r2).toFixed(1)} ${(cy + Math.sin(a) * r2).toFixed(1)}`;
          }).join(""),
          stroke: "#6b3a10", "stroke-width": 1.4, opacity: 0.45,
        }),
        svg("circle", { cx, cy, r: 28, fill: "none", stroke: "#6b3a10", "stroke-width": 2.6, opacity: 0.6 }),
        pupil,
      ]);
      // The lids meet a little below the middle.
      const seam = `M${cx - 42} ${cy + 4} Q${cx} ${cy + 26} ${cx + 42} ${cy + 4}`;
      const upper = svg("g", {}, [
        svg("path", { d: `${seam} V${cy - 60} H${cx - 42} Z`, fill: o.skinColor }),
        svg("path", { d: `M${cx - 24} ${cy - 16} Q${cx - 4} ${cy - 27} ${cx + 16} ${cy - 21}`, fill: "none", stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", opacity: 0.4 }),
        svg("path", { d: seam, fill: "none", stroke: INK, "stroke-width": 5 }),
      ]);
      const under = `${seam} V${cy + 60} H${cx - 42} Z`;
      const lower = svg("g", {}, [
        svg("path", { d: under, fill: o.skinColor }),
        svg("path", { d: under, fill: o.spotColor, opacity: 0.35 }),
      ]);
      const crease = svg("path", {
        d: `M${cx - 33} ${cy + 7} Q${cx} ${cy + 26} ${cx + 33} ${cy + 7} M${cx + dir * 30} ${cy + 9} l${dir * 9} 5`,
        fill: "none", stroke: INK, "stroke-width": 5.5, "stroke-linecap": "round", opacity: 0,
      });
      const el = hinge(svg("g", {}, [
        svg("circle", { cx, cy, r: r + 10, fill: o.skinColor, ...rim }),
        // Blends the foot of the bulge into the head.
        svg("ellipse", { cx, cy: cy + 49, rx: 42, ry: 17, fill: `url(#${id.blend})` }),
        svg("path", { d: `M${cx - 32} ${cy - 24} Q${cx} ${cy - 54} ${cx + 32} ${cy - 24}`, fill: "none", stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round", opacity: 0.35 }),
        svg("clipPath", { id: clip }, [svg("circle", { cx, cy, r })]),
        svg("circle", { cx, cy, r, fill: "#fffbe8" }),
        svg("g", { "clip-path": `url(#${clip})` }, [
          gaze,
          svg("ellipse", { cx, cy: cy - 32, rx: 38, ry: 15, fill: INK, opacity: 0.22 }),
          svg("circle", { cx: cx - 11, cy: cy - 14, r: 7.5, fill: "#fff" }),
          svg("circle", { cx: cx + 12, cy: cy + 13, r: 3.4, fill: "#fff", opacity: 0.8 }),
          lower,
          upper,
        ]),
        svg("circle", { cx, cy, r, fill: "none", stroke: INK, "stroke-width": 3.6 }),
        crease,
      ]), cx, cy + r + 10);
      return { el, gaze, pupil, upper, lower, crease };
    };
    const eyes = [eye(126, -1), eye(274, 1)];

    const HEAD = "M42 330 C10 250 40 166 98 142 C130 129 166 134 200 134 C234 134 270 129 302 142 C360 166 390 250 358 330 Z";
    const headClip = nextId("frog-head");
    const throat = hinge(svg("path", { d: "M0 196 L56 192 Q200 250 344 192 L400 196 V340 H0 Z", fill: o.bellyColor }), 200, 210);
    const smile = svg("path", {
      d: "M56 192 Q64 200 74 203 Q200 236 326 203 Q336 200 344 192",
      fill: "none", stroke: INK, "stroke-width": 5, "stroke-linecap": "round",
    });
    const head = hinge(svg("g", {}, [
      svg("clipPath", { id: headClip }, [svg("path", { d: HEAD })]),
      svg("path", { d: HEAD, fill: o.skinColor }),
      svg("g", { "clip-path": `url(#${headClip})` }, [
        svg("path", { d: HEAD, fill: `url(#${id.skin})` }),
        throat,
        ...[[66, 178, 13, 9], [90, 160, 8, 6], [334, 178, 13, 9], [310, 160, 8, 6], [200, 146, 11, 6], [180, 157, 6, 4], [221, 158, 7, 4], [96, 190, 6, 4], [304, 190, 6, 4]]
          .map(([cx, cy, rx, ry]) => svg("ellipse", { cx, cy, rx, ry, fill: o.spotColor, opacity: 0.75 })),
      ]),
      svg("path", { d: HEAD, fill: "none", ...rim }),
      svg("path", { d: "M152 143 Q176 139 200 139.5", fill: "none", stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round", opacity: 0.45 }),
      svg("path", { d: "M182 176 q3 -5 7 -3 M218 176 q-3 -5 -7 -3", fill: "none", stroke: INK, "stroke-width": 4.5, "stroke-linecap": "round" }),
      smile,
      ...eyes.map((e) => e.el),
    ]), 200, 230);
    // Drops running off the freshly surfaced head.
    const drops = reducedMotion ? [] : [[92, 132, 0], [308, 134, 90], [160, 144, 50]].map(([x, y, wait]) => ({
      wait, el: svg("path", { d: `M${x} ${y - 9} Q${x + 7} ${y + 1} ${x} ${y + 5} Q${x - 7} ${y + 1} ${x} ${y - 9} Z`, fill: "#e9fbff", stroke: o.waterColor, "stroke-width": 2, opacity: 0 }),
    }));
    const diver = svg("g", {}, [head, ...drops.map((d) => d.el)]);
    const art = svg("svg", { viewBox: `0 0 400 ${BOTTOM}`, class: "frog-art" }, [
      svg("defs", {}, [
        gradient(id.iris, [[0.2, "#ffe9a0"], [0.6, o.eyeColor], [1, o.eyeColor]]),
        gradient(id.blend, [[0.55, o.skinColor], [1, o.skinColor, 0]]),
        gradient(id.skin, [[0, "#fff", 0.22], [0.35, "#fff", 0], [0.6, o.spotColor, 0.4]], { x1: 0, y1: 0, x2: 0, y2: 1 }),
      ]),
      diver,
    ]);

    // --- Water: a far edge behind the frog and a nearer, see-through one over it.
    const wave = (y: number, amp: number, length: number) => {
      let d = `M${-length} ${y}`;
      for (let x = -length; x < W + length; x += length) d += `q${length / 4} ${-amp} ${length / 2} 0t${length / 2} 0`;
      return d;
    };
    const sheet = (lift: number, amp: number, length: number, shaded: boolean, opacity: number, foam: number) => {
      const top = 20 * k, h = depth + lift * k + top;
      const d = wave(top, amp * k, length * k);
      const body = `${d}V${h + 40 * k}H${-length * k}Z`;
      const moving = svg("g", {}, [
        svg("path", { d: body, fill: shaded ? `url(#${id.water})` : o.waterColor, opacity }),
        // Dark under light: the surface shows on any background.
        svg("path", { d, fill: "none", stroke: INK, "stroke-width": 5 * k, opacity: 0.4 }),
        svg("path", { d, fill: "none", stroke: "#eafcff", "stroke-width": 2.8 * k, opacity: foam }),
      ]);
      const el = svg("svg", { width: W, height: h, viewBox: `0 0 ${W} ${h}`, class: "frog-water" }, [
        ...(shaded ? [svg("defs", {}, [
          gradient(id.water, [[0, o.waterColor, 0.62], [1, o.waterColor, 0.94]], { gradientUnits: "userSpaceOnUse", x1: 0, y1: top, x2: 0, y2: h }),
        ])] : []),
        moving,
      ]);
      return { el, moving, length: length * k };
    };
    const far = sheet(17, 5, 170, false, 0.8, 0.75);
    const near = sheet(0, 7, 230, true, 1, 0.95);

    // Lily pads float between the two edges, one of them in flower.
    const pad = (x: number, scale: number, flower: boolean) => {
      const petals = [-58, 58, -30, 30, 0].map((a) => svg("path", { d: "M0 -8 Q-9 -22 0 -36 Q9 -22 0 -8 Z", fill: a % 58 ? "#ffc4d8" : "#fff0f5", stroke: "#8c3b5e", "stroke-width": 2, transform: `rotate(${a} 0 -8)` }));
      const el = svg("g", {}, [
        svg("path", { d: "M-46 0 C-46 -11 -20 -14 4 -13 L-4 -4 L24 -11 C40 -8 48 -4 46 1 C44 11 -44 11 -46 0 Z", fill: "#57974a", stroke: INK, "stroke-width": 3, "stroke-linejoin": "round" }),
        svg("path", { d: "M-4 -3 L-34 -2 M-4 -3 L-14 5 M-4 -3 L20 4 M-4 -3 L36 -2", stroke: "#a9d587", "stroke-width": 2, "stroke-linecap": "round" }),
        ...(flower ? [svg("g", { transform: "translate(-10 0)" }, [...petals, svg("circle", { cx: 0, cy: -9, r: 5, fill: "#ffd35c" })])] : []),
      ]);
      return { el, node: svg("g", { transform: `translate(${x} ${40 * k}) scale(${scale * k})` }, [el]) };
    };
    const padDir = o.side === "right" ? -1 : 1;
    const pads = o.lilyPads ? [pad(mid + padDir * size * 0.68, 1.05, true), pad(mid - padDir * size * 0.66, 0.72, false)] : [];
    const padLayer = svg("svg", { width: W, height: depth + 46 * k, viewBox: `0 0 ${W} ${depth + 46 * k}`, class: "frog-water" }, pads.map((p) => p.node));

    // Rings spread on the surface around whatever breaks it.
    const rings = o.ripples ? Array.from({ length: 6 }, () => {
      const el = hinge(svg("g", { opacity: 0 }, [
        svg("ellipse", { cx: 0, cy: 0, rx: 100, ry: 11, fill: "none", stroke: INK, "stroke-width": 4.5, opacity: 0.3 }),
        svg("ellipse", { cx: 0, cy: 0, rx: 100, ry: 11, fill: "none", stroke: "#f2feff", "stroke-width": 2.4 }),
      ]), 0, 0);
      return el;
    }) : [];
    const ringLayer = svg("svg", { width: size, height: depth, viewBox: `-200 ${LINE} 400 ${BOTTOM - LINE}`, class: "frog-rings" }, [
      svg("g", { transform: `translate(0 ${LINE + 2})` }, rings),
    ]);

    // --- Dragonfly (drawn nose to the right, around 0,0). -----------------------
    const wingPath = (back: number) => `M0 0 C${-6 + back} -18 ${-20 + back} -46 ${-8 + back} -56 C${8 + back} -54 ${12 + back} -22 4 0 Z`;
    const flyWings = [-20, 6].map((back) => hinge(svg("path", { d: wingPath(back), fill: "#e8fbff", "fill-opacity": 0.8, stroke: INK, "stroke-width": 2 }), 2, 0));
    const fly = svg("g", {}, [
      svg("path", { d: "M-4 0 Q-30 -5 -62 3", fill: "none", stroke: INK, "stroke-width": 9, "stroke-linecap": "round" }),
      svg("path", { d: "M-4 0 Q-30 -5 -62 3", fill: "none", stroke: "#ff7a59", "stroke-width": 5, "stroke-linecap": "round", "stroke-dasharray": "9 6" }),
      ...flyWings,
      svg("ellipse", { cx: 3, cy: 0, rx: 11, ry: 7.5, fill: "#ff7a59", stroke: INK, "stroke-width": 2.4 }),
      svg("circle", { cx: 16, cy: -2, r: 6.5, fill: "#8b2f4d", stroke: INK, "stroke-width": 2.4 }),
      svg("circle", { cx: 18, cy: -4, r: 2, fill: "#fff" }),
      svg("path", { d: "M-2 7 l-3 6 M4 7 l0 7 M9 6 l3 6", stroke: INK, "stroke-width": 2, "stroke-linecap": "round" }),
    ]);
    const flyArt = svg("svg", { viewBox: `0 0 400 ${BOTTOM}`, class: "frog-fly" }, [fly]);

    const pond = div("frog-pond");
    pond.append(far.el, padLayer, art, near.el, ringLayer);
    if (o.dragonfly && !reducedMotion) pond.append(flyArt);
    for (const el of [art, ringLayer, flyArt]) { el.style.width = `${size}px`; el.style.left = `${mid - size / 2}px`; }
    s.add(pond);

    // --- Timeline (ms at speed 1). ----------------------------------------------
    const FILL = t(380), PEEK = t(330), PEEKED = t(640);   // water in, then only the eyes
    const LOOK = t(720), RISE = t(1180), UP = t(1520);     // a look round, then the whole head
    const VISIT = t(1050), PERCH = t(1700);                // the dragonfly comes and sits down
    const LAZY = o.dragonfly ? t(1960) : t(1680);
    const lazyRhythm = { close: 130, hold: 90, open: 220, gap: 0 };
    const TRAIL = t(190);
    const lazy = o.lazyBlink ? s.beats(LAZY, 1, lazyRhythm) : [];
    const START = o.lazyBlink ? lazy[0].done + TRAIL + t(240) : LAZY + t(100);
    const bs = s.beats(START, n, { close: 130, hold: 260, open: 300, gap: 240 });
    const LEAVE = bs[n - 1].done + t(320);
    const SUNK = LEAVE + t(520), DRAIN = LEAVE + t(560);
    const total = DRAIN + t(440);
    // Heights of the frog, as offsets: gone, eyes only, smile clear of the water.
    const HIDDEN = 215, EYES = 72, UPPER = -24;

    if (reducedMotion) {
      diver.style.transform = `translateY(${UPPER}px)`;
      animate(pond, fadeTrack(t(400), LEAVE, LEAVE + t(500)));
      // The lids fade in over the eyes; the lazy blink would only blur the cue.
      for (const e of eyes) for (const el of [e.upper, e.lower, e.crease]) {
        animate(el, whileShut(bs));
      }
      await s.run(LEAVE + t(500));
      return;
    }

    // Water wells up past its level, settles, and drains last.
    const level = (el: Element, wait: number) => animate(el, [
      [wait, { transform: "translateY(115%)" }, EASE.out], [FILL + wait, { transform: "translateY(-6%)" }, EASE.inOut],
      [FILL + wait + t(200), { transform: "translateY(0)" }], [DRAIN - wait, { transform: "translateY(0)" }, EASE.in], [total - wait, { transform: "translateY(115%)" }],
    ]);
    level(far.el, 0); level(padLayer, t(30)); level(near.el, t(50));
    // The two edges drift against each other.
    animate(far.moving, [[0, move(-far.length * 0.7, 0)], [total, move(0, 0)]]);
    animate(near.moving, [[0, move(0, 0)], [total, move(-near.length * 0.9, 0)]]);
    pads.forEach((p, i) => {
      const keys: Key[] = [];
      for (let at = 0, j = 0; at < total + t(400); at += t(430), j++) keys.push([Math.min(at, total), { transform: `translate(${(i ? 1 : -1) * j * 2.2}px, ${j % 2 ? 2 : -2}px) rotate(${j % 2 ? 2.5 : -2.5}deg)` }, EASE.inOut]);
      animate(p.el, keys);
    });

    // Frog: eyes first, a pause, then the head; a gulp before it sinks.
    animate(diver, [
      [PEEK, move(0, HIDDEN), EASE.out], [PEEKED - t(80), move(0, EYES - 9), EASE.inOut], [PEEKED + t(80), move(0, EYES)],
      [RISE - t(110), move(0, EYES), EASE.inOut], [RISE, move(0, EYES + 9), EASE.out],
      [UP - t(110), move(0, UPPER - 10), EASE.inOut], [UP + t(30), move(0, UPPER + 4), EASE.inOut], [UP + t(180), move(0, UPPER)],
      [LEAVE, move(0, UPPER), EASE.out], [LEAVE + t(130), move(0, UPPER - 8), EASE.in], [SUNK, move(0, HIDDEN)],
    ]);

    // Head squashes with the landing and with every full blink.
    const sq = (sx: number, sy: number, r = 0): Keyframe => ({ transform: `rotate(${r}deg) scale(${sx}, ${sy})` });
    const headKeys: Key[] = [
      [RISE, sq(1.03, 0.94), EASE.out], [UP - t(130), sq(0.96, 1.07), EASE.inOut], [UP + t(20), sq(1.04, 0.95), EASE.back], [UP + t(190), sq(1, 1)],
      [LEAVE, sq(1, 1), EASE.out], [LEAVE + t(130), sq(0.97, 1.05), EASE.in], [SUNK, sq(1, 1)],
    ];
    for (const b of lazy) headKeys.push([b.at, sq(1, 1), EASE.inOut], [b.shut, sq(1, 0.99, -2.2), EASE.inOut], [b.shut + TRAIL, sq(1, 0.99, 2.2), EASE.inOut], [b.done + TRAIL, sq(1, 1)]);
    for (const b of bs) headKeys.push([b.at - t(80), sq(1, 1), EASE.inOut], [b.at, sq(0.985, 1.025), EASE.close], [b.shut + t(40), sq(1.035, 0.94)], [b.reopen, sq(1.035, 0.94), EASE.back], [b.done, sq(1, 1)]);
    animate(head, headKeys);

    // Eyes: lids meet while the eyeballs pull down into the head.
    eyes.forEach((e, i) => {
      const mine: { b: Beat; deep: number }[] = [
        ...delayed(lazy, i * TRAIL).map((b) => ({ b, deep: 0.45 })),
        ...bs.map((b) => ({ b, deep: 1 })),
      ];
      const lid = (y: number): Keyframe => ({ transform: `translateY(${y}px)` });
      const REST = -43, WIDE = -60; // relaxed lids show a little; surprise hides them
      const up: Key[] = [[0, lid(-24)], [PEEKED, lid(-24), EASE.inOut], [PEEKED + t(120), lid(REST)]];
      if (o.dragonfly) up.push([VISIT + t(150), lid(REST), EASE.back], [VISIT + t(260), lid(WIDE)], [LAZY - t(80), lid(WIDE)]);
      const low: Key[] = [[0, lid(40)]];
      const bulge: Key[] = [
        [PEEKED - t(120), sq(0.94, 1.1), EASE.inOut], [PEEKED + t(30), sq(1.05, 0.92), EASE.back], [PEEKED + t(170), sq(1, 1)],
      ];
      const crease: Key[] = [[0, { opacity: 0 }], ...whileShut(mine.map((m) => m.b), (b) => b.shut - t(35), (b) => b.reopen + t(60))];
      const sink = (d: number): Keyframe => ({ transform: `translateY(${22 * d}px) scale(${1 + 0.05 * d}, ${1 - 0.16 * d})` });
      const flat = sink(0);
      for (const { b, deep } of mine) {
        up.push([b.at, lid(o.dragonfly && deep < 1 && i === 0 ? WIDE : REST), EASE.close], [b.shut, lid(0)], [b.reopen, lid(0), EASE.open], [b.reopen + (b.done - b.reopen) * 0.7, lid(WIDE), EASE.inOut], [b.done, lid(REST)]);
        low.push([b.at, lid(40), EASE.close], [b.shut, lid(0)], [b.reopen, lid(0), EASE.open], [b.done, lid(40)]);
        bulge.push([b.at, flat, EASE.close], [b.shut + t(30), sink(deep)], [b.reopen, sink(deep), EASE.open], [b.reopen + (b.done - b.reopen) * 0.6, sink(-0.3 * deep), EASE.inOut], [b.done + t(40), flat]);
      }
      // Eyes half shut as the water closes over them.
      up.push([LEAVE + t(130), lid(REST), EASE.in], [SUNK, lid(-20)]);
      animate(e.upper, up);
      animate(e.lower, low);
      animate(e.el, bulge);
      animate(e.crease, crease);

      // Gaze: left, right, then up at the visitor (a little cross-eyed).
      const inward = i === 0 ? 1 : -1;
      const g: Key[] = [
        [LOOK, move(0, 0), EASE.out], [LOOK + t(100), move(-9, 0)], [LOOK + t(210), move(-9, 0), EASE.out], [LOOK + t(320), move(9, 0)],
      ];
      if (o.dragonfly) {
        g.push([VISIT + t(150), move(9, 0), EASE.out], [VISIT + t(270), move(10, -7), EASE.inOut], [VISIT + t(480), move(-7, -9), EASE.inOut], [PERCH, move(inward * 11, 1)]);
        g.push([bs[0].shut, move(inward * 11, 1)], [bs[0].reopen, move(0, 0)], [bs[n - 1].done, move(0, 0), EASE.out], [bs[n - 1].done + t(120), move(padDir * 9, -8)], [LEAVE + t(60), move(padDir * 9, -8)]);
      } else g.push([RISE, move(9, 0), EASE.inOut], [UP, move(0, 0)]);
      animate(e.gaze, g);
      const wide = (v: number): Keyframe => ({ transform: `scale(${v}, ${v})` });
      animate(e.pupil, [[RISE, wide(1)], ...(o.dragonfly ? [[PERCH - t(60), wide(1), EASE.back], [PERCH + t(140), wide(1.25)]] as Key[] : []), [bs[0].shut, wide(o.dragonfly ? 1.25 : 1)], [bs[0].reopen, wide(1.2), EASE.inOut], [bs[0].done, wide(1)]]);
    });

    // Throat puffs, as frogs do.
    const puff: Key[] = [];
    for (let at = UP, j = 0; at < LEAVE; at += t(190), j++) puff.push([at, { transform: `scale(1, ${j % 2 ? 1.12 : 1})` }, EASE.inOut]);
    animate(throat, puff);

    for (const { el, wait } of drops) {
      const at = UP - t(60) + t(wait * 1.5);
      animate(el, [[at, { transform: "translateY(0)", opacity: 0 }], [at + t(40), { transform: "translateY(2px)", opacity: 1 }, EASE.in], [at + t(400), { transform: "translateY(58px)", opacity: 1 }], [at + t(430), { transform: "translateY(60px)", opacity: 0 }]]);
    }

    // Rings: when the eyes break the surface, when the head does, when it sinks.
    rings.forEach((el, i) => {
      const at = [PEEKED - t(180), PEEKED - t(20), UP - t(200), UP - t(20), SUNK - t(260), SUNK - t(90)][i];
      const wideTo = i % 2 ? 2.1 : 2.7;
      const start = i === 2 || i === 3 ? 1.6 : 1.15; // clear of whatever breaks the surface
      animate(el, [
        [at, { transform: `scale(${start * 0.8}, 0.8)`, opacity: 0 }, EASE.out], [at + t(110), { transform: `scale(${start}, 1.2)`, opacity: 0.95 }, EASE.out],
        [Math.min(at + t(850), total), { transform: `scale(${wideTo}, 1.7)`, opacity: 0 }],
      ]);
    });

    if (o.dragonfly) {
      // Comes in on a wobbly line, sits between the eyes, and is flicked off by the blink.
      const p = (x: number, y: number, r: number, flip = 1): Keyframe => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${flip * 0.86}, 0.86)` });
      const OFF = bs[0].at + t(60);
      const away = padDir;
      // Drawing units from the frog's middle to just past the screen's right and left edges.
      const toRight = (W - mid) / k + 90, toLeft = mid / k + 90;
      const from = p(200 + toRight, -60, 0, -1);
      animate(fly, [
        [0, from], [VISIT - t(300), from, EASE.out],
        [VISIT + t(230), p(330, 10, -14, -1), EASE.inOut], [VISIT + t(330), p(310, -4, 6, -1), EASE.inOut],
        [VISIT + t(500), p(130, 18, -10, -1), EASE.inOut], [PERCH - t(80), p(198, 74, -20, -1), EASE.in], [PERCH, p(194, 95, -44, -1), EASE.out],
        [PERCH + t(80), p(194, 92, -60, -1), EASE.inOut], [PERCH + t(200), p(194, 95, -50, -1)],
        [OFF, p(194, 97, -50, -1), EASE.out], [OFF + t(170), p(200 + away * 26, 40, -away * 24, away), EASE.inOut],
        [OFF + t(420), p(200 + away * 110, 26, away * 6, away), EASE.inOut], [OFF + t(640), p(200 + away * 210, -30, -away * 14, away), EASE.in],
        [OFF + t(1350), p(200 + away * (away > 0 ? toRight : toLeft), -330, -away * 20, away)],
      ]);
      // Wings blur in the air and only tick over while it sits.
      flyWings.forEach((el, i) => {
        const w = (y: number, r: number): Keyframe => ({ transform: `rotate(${r}deg) scaleY(${y})` });
        const keys: Key[] = [];
        for (let at = 0, j = i; at < total; j++) {
          const sitting = at > PERCH && at < OFF - t(60);
          keys.push([at, sitting ? w(j % 2 ? 0.86 : 1, -24) : w(j % 2 ? -0.45 : 1, 0), EASE.inOut]);
          at += t(sitting ? 120 : 45);
        }
        animate(el, keys);
      });
    }

    await s.run(total);
  },
};
