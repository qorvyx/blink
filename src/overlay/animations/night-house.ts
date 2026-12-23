import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, clamp, colorMenu, darker, delayed, fadeTrack, fitWidth, gradient, hinged, lighter, mix, n1, nextId,
  pinBottom, seeded, sideMenu, sizeMenu, starPath, svg, whileShut, type Key,
} from "./kit";

export interface NightHouseOptions {
  /** Which part of the bottom edge the house grows from. */
  side: "left" | "center" | "right";
  /** Width of the scene in px. */
  size: number;
  blinks: number;
  wallColor: string;
  roofColor: string;
  /** Door, shutters and blinds. */
  trimColor: string;
  /** Lamplight in the windows. */
  lightColor: string;
  /** The evening sky behind the house. */
  skyColor: string;
  /** Moon and stars. */
  stars: boolean;
  smoke: boolean;
  /** A cat on the roof, awake for once. */
  cat: boolean;
  speed: number;
}

// The bottom of the box is the edge of the screen; the weather vane needs room above 0.
const W = 400, H = 430, TOP = -26;
const GROUND = 396;
/** Everything drawn below the edge, so nothing shows a cut end while it bounces. */
const DEEP = 70;
const EYES = [{ x: 144, y: 247, tilt: -3 }, { x: 251, y: 244, tilt: 3 }];
/** Half width of a window, its straight part above and below the middle. */
const HALF = 33, RISE = 8, DROP = 36;
const spin = (r: number, x = 1, y = x): Keyframe => ({ transform: `rotate(${r}deg) scale(${x}, ${y})` });
const shift = (x: number, y = 0): Keyframe => ({ transform: `translate(${n1(x)}px, ${n1(y)}px)` });

/** A round-topped opening around (0, 0), grown by `m` on every side. */
const arch = (m = 0) => `M${-HALF - m} ${DROP + m} V${-RISE} A${HALF + m} ${HALF + m} 0 0 1 ${HALF + m} ${-RISE} V${DROP + m} Z`;

/**
 * A crooked little house grows out of the bottom edge at dusk. Someone stands
 * at each lit window, and together they look like two eyes: they look about,
 * the blinds drop, the light goes out, and then it all comes on again.
 * The glow and the dusk are gradients, so nothing is blurred live.
 */
export const nightHouse: BlinkAnimation<NightHouseOptions> = {
  id: "night-house",
  name: "House at night",
  pictureAt: 0.47,
  defaults: {
    side: "left", size: 330, blinks: 1,
    wallColor: "#e6cfa6", roofColor: "#a63d40", trimColor: "#2f7d73", lightColor: "#ffc64a", skyColor: "#2b2c5e",
    stars: true, smoke: true, cat: true, speed: 1,
  },
  menus: [
    sizeMenu("size", [220, 330, 450, 600]),
    sideMenu(),
    colorMenu([
      ["Dusk", { wallColor: "#e6cfa6", roofColor: "#a63d40", trimColor: "#2f7d73", lightColor: "#ffc64a", skyColor: "#2b2c5e" }],
      ["Harbor", { wallColor: "#dfe8ea", roofColor: "#34597d", trimColor: "#d0603a", lightColor: "#ffdc7a", skyColor: "#123c4a" }],
      ["Witch hour", { wallColor: "#8d7aa8", roofColor: "#3c2f58", trimColor: "#6aa84f", lightColor: "#b9f25c", skyColor: "#4a1f4f" }],
      ["Gingerbread", { wallColor: "#c98147", roofColor: "#fbe9dd", trimColor: "#c8374f", lightColor: "#ffe08a", skyColor: "#24483a" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const h = drawHouse(o);
    const art = svg("svg", { viewBox: `0 ${TOP} ${W} ${H - TOP}` }, [h.el]);
    art.style.width = fitWidth(clamp(o.size, 80, 1000), W / (H - TOP));
    pinBottom(art, o.side, "2cqw");
    s.add(art);

    // Timeline (ms at speed 1).
    const DUSK = t(330), UP = t(620), SET = t(900), LIT = t(960), LOOK = t(1180);
    const bs = s.beats(LOOK + t(980), o.blinks, { close: 150, hold: 210, open: 330, gap: 420 });
    const LAST = bs[bs.length - 1];
    const BED = LAST.done + t(330), DARK = BED + t(190), SINK = DARK + t(150);
    const total = SINK + t(560);

    if (reducedMotion) {
      animate(art, fadeTrack(t(350), LAST.done + t(400), LAST.done + t(750)));
      const night: Key[] = [[0, { opacity: 0 }]], day: Key[] = [[0, { opacity: 1 }]];
      night.push(...whileShut(bs));
      for (const b of bs) {
        day.push([b.at, { opacity: 1 }], [b.shut, { opacity: 0 }], [b.reopen, { opacity: 0 }], [b.done, { opacity: 1 }]);
      }
      for (const w of h.windows) { animate(w.blind, night); animate(w.dark, night); }
      for (const el of h.glows) animate(el, day);
      animate(h.gloom, night.map(([ms, v]): Key => [ms, { opacity: Number(v.opacity) * 0.42 }]));
      return s.run(LAST.done + t(750));
    }

    // --- Dusk falls: the sky disc rises like a moon, then the hill, then the house. ---
    const grow = (x: number, y = x, up = 0): Keyframe => ({ transform: `translateY(${up}px) scale(${x}, ${y})` });
    animate(h.sky, [
      [0, grow(0.2, 0.2, 90), EASE.out], [DUSK, grow(1.05), EASE.inOut], [DUSK + t(160), grow(1)],
      [SINK + t(120), grow(1), EASE.anticipate], [total, grow(0.15, 0.15, 120)],
    ]);
    for (const el of h.hill) animate(el, [
      [t(60), shift(0, 90), EASE.out], [DUSK + t(20), shift(0, -7), EASE.inOut], [DUSK + t(170), shift(0)],
      [SINK + t(230), shift(0), EASE.in], [total, shift(0, 110)],
    ]);
    h.stars.forEach((el, i) => {
      const lag = (i % 5) * t(60);
      const keys: Key[] = [[DUSK + lag, spin(-60, 0), EASE.back], [DUSK + t(220) + lag, spin(0, 1.15), EASE.inOut], [DUSK + t(400) + lag, spin(0, 0.8)]];
      // They answer the dark windows by shining brighter.
      for (const b of bs) keys.push([b.at + lag * 0.3, spin(0, 0.8), EASE.inOut], [b.shut + lag * 0.3, spin(30, 1.5)], [b.reopen + lag * 0.3, spin(30, 1.5), EASE.inOut], [b.done + lag * 0.3, spin(0, 0.8)]);
      keys.push([DARK + lag, spin(0, 0.8), EASE.inOut], [DARK + t(130) + lag, spin(30, 1.35)]);
      animate(el, keys);
    });

    // --- The house shoots up, wobbles like jelly, and flinches with every blink. ---
    const pose = (y: number, x = 1, sy = 1, r = 0): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg) scale(${x}, ${sy})` });
    const RISEN = t(250);
    const houseKeys: Key[] = [
      [RISEN - t(40), pose(500, 0.8, 0.9), EASE.out], [UP - t(60), pose(-18, 0.93, 1.13, 1.2), EASE.inOut], [UP + t(60), pose(0, 1.07, 0.9, -1.4), EASE.inOut],
      [UP + t(180), pose(0, 0.97, 1.05, 0.8), EASE.inOut], [SET, pose(0, 1.01, 0.985, -0.3), EASE.inOut], [SET + t(110), pose(0)],
      [LOOK + t(140), pose(0, 1, 1, -1), EASE.inOut], [LOOK + t(520), pose(0, 1, 1, 1), EASE.inOut], [LOOK + t(780), pose(0)],
    ];
    const roofKeys: Key[] = [
      [UP - t(60), spin(-3, 1, 1.05), EASE.inOut], [UP + t(90), spin(3.5, 1.03, 0.92), EASE.inOut], [UP + t(230), spin(-1.6, 1, 1.05), EASE.inOut], [SET + t(60), spin(0.5), EASE.inOut], [LIT + t(80), spin(0)],
    ];
    for (const b of bs) {
      houseKeys.push([b.at - t(90), pose(0), EASE.inOut], [b.at, pose(0, 0.98, 1.035), EASE.close], [b.shut + t(30), pose(0, 1.035, 0.945)], [b.reopen, pose(0, 1.03, 0.95), EASE.back], [b.done, pose(0)]);
      // The roof comes down on the windows like a brow, a beat late.
      roofKeys.push([b.at, spin(0), EASE.inOut], [b.at + t(40), spin(-0.8, 1, 1.04), EASE.close], [b.shut + t(70), spin(1.2, 1.02, 0.93)], [b.reopen + t(20), spin(1, 1.02, 0.94), EASE.back], [b.done + t(70), spin(0)]);
    }
    houseKeys.push([SINK, pose(0), EASE.inOut], [SINK + t(110), pose(-8, 0.96, 1.06), EASE.in], [SINK + t(430), pose(500, 0.9, 0.95)]);
    animate(h.house, houseKeys);
    animate(h.roof, roofKeys);

    // --- Windows. -----------------------------------------------------------------------
    h.windows.forEach((w, i) => {
      const dir = i ? 1 : -1, lag = i * t(28);
      const blinks = delayed(bs, lag);
      // The blind, drawn down. It never rolls up quite all the way: a lid at rest.
      const REST = -58, WIDE = -78;
      const blind = (y: number): Keyframe => ({ transform: `translateY(${y}px)`, opacity: 1 });
      const keys: Key[] = [[LIT + lag, blind(0), EASE.inOut], [LIT + t(70) + lag, blind(5), EASE.out], [LIT + t(240) + lag, blind(WIDE), EASE.inOut], [LOOK + lag, blind(REST)]];
      for (const b of blinks) {
        keys.push(
          [b.at - t(90), blind(REST), EASE.inOut], [b.at, blind(WIDE), EASE.close], [b.shut, blind(3), EASE.out], [b.shut + t(60), blind(-2), EASE.inOut], [b.shut + t(120), blind(0)],
          [b.reopen, blind(0), EASE.open], [b.reopen + (b.done - b.reopen) * 0.6, blind(WIDE), EASE.inOut], [b.done, blind(REST)],
        );
      }
      keys.push([BED + lag, blind(REST), EASE.inOut], [BED + t(60) + lag, blind(REST - 8), EASE.in], [DARK + lag, blind(0)]);
      animate(w.blind, keys);
      // Its fringe swings on, like lashes.
      const fringe: Key[] = [[LIT, spin(0)]];
      for (const b of blinks) fringe.push([b.at, spin(0), EASE.close], [b.shut - t(30), spin(0, 1, 0.55), EASE.out], [b.shut + t(60), spin(0, 1.02, 1.35), EASE.inOut], [b.shut + t(140), spin(0, 1, 0.95), EASE.inOut], [b.reopen, spin(0), EASE.out], [b.reopen + t(110), spin(0, 1, 1.4), EASE.inOut], [b.done, spin(0)]);
      animate(w.fringe, fringe);

      // Lamplight: out as the blind lands, and it flickers when it comes back.
      const dark: Key[] = [[LIT - t(20), { opacity: 1 }], [LIT + t(40), { opacity: 0.2 }], [LIT + t(80), { opacity: 0.6 }], [LIT + t(130), { opacity: 0 }]];
      for (const b of blinks) dark.push([b.shut - t(50), { opacity: 0 }], [b.shut + t(10), { opacity: 1 }], [b.reopen - t(50), { opacity: 1 }], [b.reopen - t(10), { opacity: 0.35 }], [b.reopen + t(30), { opacity: 0.7 }], [b.reopen + t(80), { opacity: 0 }]);
      dark.push([DARK - t(40) + lag, { opacity: 0 }], [DARK + t(20) + lag, { opacity: 1 }]);
      animate(w.dark, dark);

      // Whoever lives here walks from side to side to look out, and leans closer to see you.
      const at = (x: number, y = 0, r = 0, k = 1): Keyframe => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${k})` });
      const gaze: Key[] = [
        [LIT + t(100), at(0, 34), EASE.back], [LOOK, at(0)], [LOOK + t(60), at(0), EASE.inOut], [LOOK + t(180), at(-13, 0, -7)], [LOOK + t(350), at(-13, 0, -7), EASE.inOut],
        [LOOK + t(500), at(13, 0, 7)], [LOOK + t(660), at(13, 0, 7), EASE.inOut], [LOOK + t(800), at(0, 0, 0, 1.06)],
      ];
      for (const b of blinks) gaze.push([b.shut, at(0, 0, 0, 1.06)], [b.reopen, at(0, 2, 0, 1.06), EASE.back], [b.done, at(0, 0, 0, 1.12)]);
      gaze.push([BED - t(60), at(0, 0, 0, 1.12), EASE.inOut], [BED + t(110), at(0, 3, 0, 1)]);
      animate(w.pupil, gaze);

      // Little roofs over the windows do the work of eyebrows.
      const brow = (y: number, r = 0): Keyframe => ({ transform: `translateY(${y}px) rotate(${r * dir}deg)` });
      const brows: Key[] = [[LIT, brow(3), EASE.back], [LIT + t(240), brow(-8, 5), EASE.inOut], [LOOK, brow(0)], [LOOK + t(680), brow(0), EASE.back], [LOOK + t(820), brow(-5, 5)]];
      for (const b of blinks) brows.push([b.at - t(60), brow(-5, 5), EASE.inOut], [b.at, brow(-8, 6), EASE.close], [b.shut + t(20), brow(7, -4)], [b.reopen, brow(7, -4), EASE.back], [b.done, brow(-5, 5)]);
      brows.push([BED, brow(-3, 3), EASE.inOut], [DARK, brow(5, -3)]);
      animate(w.brow, brows);

      // The shutters flap in the draught of it.
      w.shutters.forEach((el, side) => {
        const flap = (x: number, r = 0): Keyframe => ({ transform: `scaleX(${x}) skewY(${(side ? -1 : 1) * r}deg)` });
        const late = lag + side * t(20);
        const ks: Key[] = [[SET + late, flap(0.25, 6), EASE.back], [LIT + t(260) + late, flap(1), EASE.inOut]];
        for (const b of bs) ks.push([b.at + late, flap(1.04), EASE.close], [b.shut + t(20) + late, flap(0.55, 7), EASE.inOut], [b.reopen - t(20) + late, flap(0.7, 4), EASE.out], [b.reopen + t(120) + late, flap(1.12, -2), EASE.inOut], [b.reopen + t(240) + late, flap(0.9, 2), EASE.inOut], [b.done + t(60) + late, flap(1)]);
        ks.push([BED + late, flap(1), EASE.inOut], [DARK + t(60) + late, flap(0.4, 6)]);
        animate(el, ks);
      });
    });

    // Light spilling out of the windows, on the wall and on the hill.
    const spill: Key[] = [[LIT, { opacity: 0 }], [LIT + t(160), { opacity: 1 }]];
    for (const b of bs) spill.push([b.shut - t(50), { opacity: 1 }], [b.shut + t(20), { opacity: 0 }], [b.reopen, { opacity: 0 }], [b.reopen + t(100), { opacity: 1 }]);
    spill.push([DARK - t(50), { opacity: 1 }], [DARK + t(20), { opacity: 0 }]);
    for (const el of h.glows) animate(el, spill);
    animate(h.gloom, spill.map(([ms, v, e]): Key => [ms, { opacity: (1 - Number(v.opacity)) * 0.42 }, e]));

    // The step smiles once the lights are on again.
    const step = (x: number, y = 1): Keyframe => ({ transform: `scale(${x}, ${y})` });
    animate(h.step, [
      [LIT, step(0.9), EASE.back], [LIT + t(220), step(1)],
      ...bs.flatMap((b): Key[] => [[b.at, step(1), EASE.close], [b.shut, step(0.9, 0.9)], [b.reopen, step(0.9, 0.9), EASE.back], [b.done, step(1.06, 1.12)]]),
    ]);

    // --- Small touches. -------------------------------------------------------------------
    // Weather vane: creaks round in the wind, and spins with the draught of each blink.
    const vane: Key[] = [[UP, step(1), EASE.inOut], [SET, step(-0.7), EASE.inOut], [LOOK, step(0.85), EASE.inOut], [LOOK + t(420), step(0.4), EASE.inOut], [LOOK + t(800), step(1)]];
    for (const b of bs) vane.push([b.shut - t(60), step(1), EASE.inOut], [b.shut + t(70), step(-1), EASE.inOut], [b.reopen, step(1), EASE.inOut], [b.reopen + t(160), step(-1), EASE.inOut], [b.done + t(20), step(1)]);
    animate(h.vane, vane);

    // Smoke curls up all the while. Each puff takes its turn, over and over.
    h.smoke.forEach((p, i) => {
      const life = t(1150), wait = (i * life) / h.smoke.length;
      const puff = (x: number, y: number, k: number, opacity: number): Keyframe => ({ transform: `translate(${x}px, ${y}px) scale(${k})`, opacity });
      const keys: Key[] = [[0, puff(0, 0, 0.2, 0)]];
      for (let ms = SET + wait; ms + life < SINK + t(80); ms += life) {
        keys.push([ms, puff(0, 0, 0.2, 0)], [ms + life * 0.18, puff(-3, -13, 0.55, 0.95)], [ms + life * 0.45, puff(6, -34, 0.85, 0.9)], [ms + life * 0.72, puff(0, -56, 1.1, 0.6)], [ms + life * 0.97, puff(12, -78, 1.4, 0)]);
      }
      animate(p, keys);
    });

    if (o.cat) {
      const pop = (y: number, x = 1, sy = 1): Keyframe => ({ transform: `translateY(${y}px) scale(${x}, ${sy})` });
      animate(h.cat, [
        [LIT, pop(46), EASE.back], [LIT + t(260), pop(0), EASE.inOut],
        ...bs.flatMap((b): Key[] => [[b.at, pop(0), EASE.close], [b.shut + t(50), pop(1, 1.08, 0.88)], [b.reopen, pop(1, 1.08, 0.88), EASE.back], [b.done, pop(0)]]),
        [SINK - t(140), pop(0), EASE.in], [SINK + t(60), pop(46)],
      ]);
      const tail: Key[] = [];
      for (let ms = LIT, i = 0; ms < SINK; ms += t(330), i++) tail.push([ms, spin(i % 2 ? 16 : -14), EASE.inOut]);
      animate(h.catTail, tail);
      // It blinks along, a moment after the house.
      const lids: Key[] = [[0, step(1, 1)]];
      for (const b of delayed(bs, t(60))) lids.push([b.at, step(1, 1), EASE.close], [b.shut, step(1, 0.08)], [b.reopen, step(1, 0.08), EASE.open], [b.done, step(1, 1)]);
      animate(h.catEyes, lids);
    }
    await s.run(total);
  },
};

interface DrawnHouse {
  el: SVGElement;
  sky: SVGElement;
  /** Behind the house and in front of it. */
  hill: SVGElement[];
  stars: SVGElement[];
  house: SVGElement;
  roof: SVGElement;
  windows: {
    blind: SVGElement;
    fringe: SVGElement;
    /** Night in the room, over the light and the figure. */
    dark: SVGElement;
    pupil: SVGElement;
    brow: SVGElement;
    shutters: SVGElement[];
  }[];
  glows: SVGElement[];
  /** Night over the walls, for when the lamps are out. */
  gloom: SVGElement;
  step: SVGElement;
  vane: SVGElement;
  smoke: SVGElement[];
  cat: SVGElement;
  catTail: SVGElement;
  catEyes: SVGElement;
}

function drawHouse(o: NightHouseOptions): DrawnHouse {
  const random = seeded(8);
  const id = (name: string) => nextId(`house-${name}`);
  const ids = { sky: id("sky"), hill: id("hill"), wall: id("wall"), roof: id("roof"), light: id("light"), halo: id("halo"), pool: id("pool"), pane: id("pane"), roofClip: id("roofclip"), door: id("door"), blind: id("blind"), wallClip: id("wallclip"), disc: id("disc"), brick: id("brick") };
  const night = darker(o.skyColor, 66);
  const ink = darker(mix(o.skyColor, o.roofColor, 25), 72);
  const line = { stroke: ink, "stroke-width": 4, "stroke-linejoin": "round", "stroke-linecap": "round" };
  const lit = lighter(o.lightColor, 55);
  const defs: SVGElement[] = [];
  const glows: SVGElement[] = [];
  const glow = (el: SVGElement) => { glows.push(el); return el; };

  // --- Evening sky: a disc with a hard edge, like a picture-book vignette. --------------
  const SKY = { x: 200, y: 232, r: 186 };
  defs.push(
    gradient(ids.sky, [[0, darker(o.skyColor, 28)], [0.45, o.skyColor], [0.8, mix(o.skyColor, "#d9657a", 48)], [1, mix(o.skyColor, "#ffb27a", 72)]], { x1: 0, x2: 0, y1: 0, y2: 0.95 }),
    svg("clipPath", { id: ids.disc }, [svg("circle", { cx: SKY.x, cy: SKY.y, r: SKY.r })]),
  );
  const stars: SVGElement[] = [];
  const star = (x: number, y: number, r: number) => {
    const el = svg("path", { d: starPath(r, r, Number(n1(r * 0.16))), fill: "#fff6d8" });
    stars.push(el);
    return svg("g", { transform: `translate(${x} ${y})` }, [el]);
  };
  const cloud = (x: number, y: number, k: number) => svg("path", {
    d: "M-46 0 Q-44 -12 -28 -11 Q-20 -24 -4 -18 Q10 -28 20 -13 Q40 -14 44 0 Z", transform: `translate(${x} ${y}) scale(${k})`, fill: mix(o.skyColor, "#ffd0b0", 42), opacity: 0.6,
  });
  const skyParts = hinged(SKY.x, GROUND, [
    svg("circle", { cx: SKY.x, cy: SKY.y, r: SKY.r, fill: `url(#${ids.sky})`, stroke: "#fff4e2", "stroke-width": 5 }),
    svg("circle", { cx: SKY.x, cy: SKY.y, r: SKY.r + 3.5, fill: "none", stroke: night, "stroke-width": 2.5 }),
    svg("g", { "clip-path": `url(#${ids.disc})` }, [cloud(64, 250, 1), cloud(352, 214, 1.15), cloud(330, 318, 0.9)]),
    ...(o.stars ? [
      svg("circle", { cx: 88, cy: 142, r: 34, fill: "#fff1c4", opacity: 0.16 }),
      svg("path", { d: "M98 116 A27 27 0 1 0 113 158 A22 22 0 0 1 98 116 Z", fill: "#fff1c4", stroke: mix("#fff1c4", o.skyColor, 45), "stroke-width": 1.6 }),
      star(58, 200, 6), star(104, 84, 7), star(306, 104, 9), star(352, 166, 6), star(262, 66, 5.5), star(44, 262, 5), star(334, 262, 5.5),
    ] : []),
  ]);

  // --- Hill, path and the light on them. -------------------------------------------------
  const grass = mix(o.skyColor, "#2f7a52", 58);
  defs.push(
    gradient(ids.hill, [[0, lighter(grass, 14)], [1, darker(grass, 45)]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
    gradient(ids.pool, [[0, lit, 0.75], [0.5, o.lightColor, 0.35], [1, o.lightColor, 0]]),
    gradient(ids.halo, [[0, lit, 0.95], [0.45, o.lightColor, 0.5], [1, o.lightColor, 0]]),
  );
  let blades = "";
  for (let i = 0; i < 26; i++) {
    const x = 24 + i * 14 + random() * 6, y = GROUND + 6 - Math.sin(((x - 10) / 380) * Math.PI) * 14 + random() * 14;
    blades += `M${n1(x)} ${n1(y)}q${n1(-2 + random() * 4)} -5 ${n1(-3 + random() * 6)} ${n1(-7 - random() * 5)}`;
  }
  const hill = svg("g", {}, [
    svg("path", { d: `M-6 ${H + DEEP + 60} V${GROUND + 24} C60 ${GROUND - 12} 130 ${GROUND - 16} 200 ${GROUND - 16} S346 ${GROUND - 10} ${W + 6} ${GROUND + 24} V${H + DEEP + 60} Z`, fill: `url(#${ids.hill})`, stroke: "#fff4e2", "stroke-width": 9, "stroke-linejoin": "round" }),
    svg("path", { d: `M-6 ${H + DEEP + 60} V${GROUND + 24} C60 ${GROUND - 12} 130 ${GROUND - 16} 200 ${GROUND - 16} S346 ${GROUND - 10} ${W + 6} ${GROUND + 24} V${H + DEEP + 60} Z`, fill: `url(#${ids.hill})`, ...line }),
    svg("path", { d: blades, fill: "none", stroke: lighter(grass, 32), "stroke-width": 2.4, "stroke-linecap": "round", opacity: 0.8 }),
  ]);
  // The near side of the hill: the house stands, and sinks, behind it.
  const near = `M-6 ${H + DEEP + 60} V${GROUND + 25} C60 ${GROUND + 14} 130 ${GROUND + 12} 200 ${GROUND + 13} S346 ${GROUND + 14} ${W + 6} ${GROUND + 25} V${H + DEEP + 60} Z`;
  let tufts = "";
  for (const x of [92, 104, 112, 268, 278, 292, 305]) tufts += `M${x} ${GROUND + 15}q-1 -7 -5 -11M${x + 2} ${GROUND + 15}q1 -8 5 -13`;
  const front = svg("g", {}, [
    svg("path", { d: tufts, fill: "none", stroke: ink, "stroke-width": 6, "stroke-linecap": "round" }),
    svg("path", { d: near, fill: mix(grass, "#000", 22), ...line }),
    svg("path", { d: tufts, fill: "none", stroke: lighter(grass, 28), "stroke-width": 2.8, "stroke-linecap": "round" }),
    svg("path", { d: `M158 ${GROUND + 14} C152 ${GROUND + 22} 134 ${GROUND + 30} 124 ${H + DEEP} H262 C256 ${GROUND + 34} 240 ${GROUND + 22} 236 ${GROUND + 14} Z`, fill: mix(o.wallColor, o.skyColor, 45), stroke: ink, "stroke-width": 3 }),
    glow(svg("ellipse", { cx: 197, cy: GROUND + 24, rx: 130, ry: 20, fill: `url(#${ids.pool})` })),
  ]);

  // --- Walls: leaning outwards, timber and plaster. ----------------------------------------
  const WALL = `M112 ${H + DEEP} C116 ${GROUND - 40} 106 290 92 168 L304 162 C294 290 284 ${GROUND - 30} 288 ${H + DEEP} Z`;
  defs.push(
    gradient(ids.wall, [[0, darker(o.wallColor, 30)], [0.22, o.wallColor], [0.7, o.wallColor], [1, darker(mix(o.wallColor, o.skyColor, 25), 18)]], { x1: 0, x2: 1, y1: 0, y2: 0.1 }),
    svg("clipPath", { id: ids.wallClip }, [svg("path", { d: WALL })]),
    gradient(ids.brick, [[0, "#000", 0.5], [1, "#000", 0]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
  );
  const timber = darker(mix(o.trimColor, "#5a3a28", 72), 25);
  const stone = (x: number, y: number, w: number) => svg("path", { d: `M${x} ${y} q${n1(w * 0.1)} -8 ${n1(w * 0.5)} -8 t${n1(w * 0.5)} 8 q-1 7 ${n1(-w * 0.5)} 7 t${n1(-w * 0.5)} -7 Z`, fill: mix(o.wallColor, o.skyColor, 42), stroke: ink, "stroke-width": 2 });
  const walls = [
    svg("path", { d: WALL, fill: `url(#${ids.wall})`, ...line, "stroke-width": 5 }),
    svg("g", { "clip-path": `url(#${ids.wallClip})` }, [
      ...[...EYES].map((e) => glow(svg("circle", { cx: e.x, cy: e.y, r: 72, fill: `url(#${ids.halo})`, opacity: 0.8 }))),
      svg("path", { d: `M98 313 L296 307 M104 172 C112 260 116 330 114 ${H + DEEP} M291 166 C284 260 280 330 282 ${H + DEEP}`, fill: "none", stroke: ink, "stroke-width": 15 }),
      svg("path", { d: `M98 313 L296 307 M104 172 C112 260 116 330 114 ${H + DEEP} M291 166 C284 260 280 330 282 ${H + DEEP}`, fill: "none", stroke: timber, "stroke-width": 10 }),
      svg("path", { d: "M130 316 L118 372 M262 312 L276 366", stroke: ink, "stroke-width": 12 }),
      svg("path", { d: "M130 316 L118 372 M262 312 L276 366", stroke: timber, "stroke-width": 7.5 }),
      svg("rect", { x: 80, y: 158, width: 240, height: 34, fill: `url(#${ids.brick})` }),
    ]),
    stone(122, GROUND - 10, 24), stone(136, GROUND - 1, 28), stone(256, GROUND - 4, 26), stone(248, GROUND - 14, 20),
  ];

  const gloom = svg("path", { d: WALL, fill: night, opacity: 0 });

  // --- Door and step: nose and mouth. ---------------------------------------------------------
  defs.push(gradient(ids.door, [[0, lighter(o.trimColor, 14)], [1, darker(o.trimColor, 30)]], { x1: 0, x2: 0, y1: 0, y2: 1 }));
  const doorPath = (m: number) => `M${174 - m} ${GROUND - 8} V348 A${22.5 + m} ${26 + m} 0 0 1 ${219 + m} 348 V${GROUND - 8} Z`;
  const door = [
    svg("path", { d: doorPath(6), fill: timber, ...line }),
    svg("path", { d: doorPath(0), fill: `url(#${ids.door})`, stroke: ink, "stroke-width": 2.6 }),
    svg("path", { d: `M185 332 V${GROUND - 9} M196.5 326 V${GROUND - 9} M208 332 V${GROUND - 9}`, stroke: ink, "stroke-width": 1.8, opacity: 0.5 }),
    svg("circle", { cx: 196.5, cy: 345, r: 6.5, fill: o.lightColor, stroke: ink, "stroke-width": 2.4 }),
    svg("circle", { cx: 211, cy: 364, r: 3, fill: lit, stroke: ink, "stroke-width": 1.6 }),
  ];
  const stepParts = hinged(196.5, GROUND - 6, [
    svg("path", { d: `M144 ${GROUND - 15} Q196 ${GROUND + 1} 249 ${GROUND - 15} Q256 ${GROUND - 4} 242 ${GROUND + 5} Q196 ${GROUND + 20} 151 ${GROUND + 5} Q137 ${GROUND - 4} 144 ${GROUND - 15} Z`, fill: mix(o.wallColor, "#8f97a8", 45), ...line }),
    svg("path", { d: `M153 ${GROUND - 5} Q196 ${GROUND + 9} 240 ${GROUND - 5}`, fill: "none", stroke: "#fff", "stroke-width": 3, "stroke-linecap": "round", opacity: 0.5 }),
  ]);

  // --- Windows. ---------------------------------------------------------------------------------
  defs.push(
    gradient(ids.light, [[0, lighter(o.lightColor, 78)], [0.55, lighter(o.lightColor, 18)], [1, mix(o.lightColor, o.roofColor, 38)]], { cx: 0.5, cy: 0.42, r: 0.72 }),
    svg("clipPath", { id: ids.pane }, [svg("path", { d: arch() })]),
    gradient(ids.blind, [[0, darker(o.trimColor, 58)], [0.6, darker(o.trimColor, 34)], [1, darker(o.trimColor, 10)]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
  );
  const windows: DrawnHouse["windows"] = [];
  const windowEls = EYES.map((e, i) => {
    // A round head and shoulders against the light: a person, and a pupil.
    const pupil = svg("g", {}, [svg("g", { transform: "translate(0 2)" }, [
      svg("path", { d: "M-21 50 C-21 24 -11 17 0 17 C11 17 21 24 21 50 Z", fill: ink }),
      svg("circle", { r: 17, fill: ink }),
      // Two neighbours: one with a topknot, one with a nightcap.
      i
        ? svg("path", { d: "M-16 -7 C-12 -26 8 -27 15 -13 C24 -14 27 -4 23 2 C21 -5 17 -6 14 -5 Z", fill: ink })
        : svg("circle", { cx: 2, cy: -19, r: 6.5, fill: ink }),
      svg("circle", { cx: 6, cy: -6, r: 5, fill: "#fff" }),
      svg("circle", { cx: -6, cy: 6, r: 2.2, fill: "#fff", opacity: 0.8 }),
    ])]);
    const curtain = [-1, 1].map((d) => svg("path", { d: `M${d * 36} -46 C${d * 17} -38 ${d * 24} -14 ${d * 30} 4 C${d * 27} 14 ${d * 29} 28 ${d * 26} 40 H${d * 40} Z`, fill: mix(o.trimColor, o.lightColor, 45), stroke: darker(o.trimColor, 30), "stroke-width": 1.8, opacity: 0.9 }));
    const dark = svg("path", { d: arch(2), fill: night, opacity: 0 });
    // Drawn down; a curved hem with a fringe, like the edge of an eyelid.
    const HEM = 27;
    const stripes = [-24, -8, 8, 24].map((x) => `M${x} -60 V${HEM + 12}`).join("");
    const fringe = hinged(0, HEM + 6, [svg("path", { d: [-28, -19, -9.5, 0, 9.5, 19, 28].map((x) => { const y = HEM + 9 - (x * x) / 92; return `M${x} ${n1(y)}l${n1(x * 0.1)} 8`; }).join(""), stroke: lit, "stroke-width": 3.4, "stroke-linecap": "round" })]);
    const blind = svg("g", { opacity: 0 }, [
      fringe.el,
      svg("path", { d: `M-40 -130 H40 V${HEM - 2} Q0 ${HEM + 22} -40 ${HEM - 2} Z`, fill: `url(#${ids.blind})` }),
      svg("path", { d: stripes, stroke: lighter(o.trimColor, 30), "stroke-width": 5, opacity: 0.4 }),
      svg("path", { d: `M-40 ${HEM - 2} Q0 ${HEM + 22} 40 ${HEM - 2}`, fill: "none", stroke: ink, "stroke-width": 6.5 }),
      svg("path", { d: `M-40 ${HEM - 7} Q0 ${HEM + 17} 40 ${HEM - 7}`, fill: "none", stroke: lit, "stroke-width": 2.6 }),
    ]);
    const shutters: SVGElement[] = [];
    const shutter = (d: number) => {
      // The inner pair is slimmer: the windows sit close together, as eyes do.
      const x = d * (HALF + 7), wide = d === (i ? 1 : -1) ? 16 : 8;
      const p = hinged(x, 0, [
        svg("path", { d: `M${x} ${-RISE - 22} L${x + d * wide} ${-RISE - 22 + wide} V${DROP + 3} H${x} Z`, fill: o.trimColor, ...line, "stroke-width": 3.2 }),
        svg("path", { d: [-14, -4, 6, 16, 26].map((y) => `M${x + d * 3.5} ${y}h${d * (wide - 7)}`).join(""), stroke: darker(o.trimColor, 48), "stroke-width": 2.6, "stroke-linecap": "round" }),
      ]);
      shutters.push(p.move);
      return p.el;
    };
    const brow = svg("g", {}, [
      svg("path", { d: `M-47 -27 C-40 -56 -18 -65 0 -65 C18 -65 40 -56 47 -27 C40 -36 24 -51 0 -51 C-24 -51 -40 -36 -47 -27 Z`, fill: o.roofColor, ...line, "stroke-width": 3.6 }),
      svg("path", { d: "M-30 -50 C-20 -58 -8 -60 4 -60", fill: "none", stroke: "#fff", "stroke-width": 2.6, "stroke-linecap": "round", opacity: 0.5 }),
    ]);
    windows.push({ blind, fringe: fringe.move, dark, pupil, brow, shutters });
    return svg("g", { transform: `translate(${e.x} ${e.y}) rotate(${e.tilt}) scale(1.1)` }, [
      shutter(-1), shutter(1),
      svg("path", { d: arch(6), fill: timber, ...line }),
      svg("g", { "clip-path": `url(#${ids.pane})` }, [
        svg("path", { d: arch(1), fill: `url(#${ids.light})` }),
        svg("path", { d: `M0 -44 V40 M-36 10 H36`, stroke: mix(o.lightColor, o.roofColor, 40), "stroke-width": 3, opacity: 0.55 }),
        pupil, ...curtain, dark, blind,
      ]),
      svg("path", { d: arch(), fill: "none", stroke: ink, "stroke-width": 3 }),
      // Sill with a flower box: the lower lid.
      svg("path", { d: `M-43 ${DROP + 4} Q0 ${DROP + 10} 43 ${DROP + 4} L40 ${DROP + 14} Q0 ${DROP + 20} -40 ${DROP + 14} Z`, fill: mix(o.wallColor, "#ffffff", 35), ...line, "stroke-width": 3.2 }),
      brow,
    ]);
  });

  // --- Roof: a bent witch's hat of shingles. -------------------------------------------------------
  const ROOF = "M62 212 C96 190 128 142 152 92 C164 66 182 44 214 28 C222 24 230 30 226 38 C218 58 226 92 250 126 C274 160 306 188 338 200 C342 208 336 214 328 214 C246 196 148 200 74 222 C64 224 58 218 62 212 Z";
  defs.push(
    gradient(ids.roof, [[0, lighter(o.roofColor, 26)], [0.45, o.roofColor], [1, darker(o.roofColor, 42)]], { x1: 0.1, x2: 0.9, y1: 0.1, y2: 0.8 }),
    svg("clipPath", { id: ids.roofClip }, [svg("path", { d: ROOF })]),
  );
  let tiles = "", shine = "";
  for (let row = 0; row < 10; row++) {
    const y = 60 + row * 16;
    for (let i = 0; i < 20; i++) {
      const x = 50 + i * 16 + (row % 2) * 8, lift = Math.abs(x - 200) * 0.03;
      tiles += `M${x} ${n1(y + lift)}q8 11 16 0`;
      if (random() < 0.16) shine += `M${x + 1.5} ${n1(y + lift + 1)}q6.5 8 13 0v-9h-13Z`;
    }
  }
  const chimney = [
    svg("path", { d: "M262 150 L264 92 L294 90 L296 178 Z", fill: mix(o.roofColor, o.wallColor, 48), ...line }),
    svg("path", { d: "M264 108 h14 M280 118 h14 M264 129 h12 M282 138 h12 M268 118 v10 M284 98 v9 M286 128 v9", stroke: ink, "stroke-width": 2, opacity: 0.45, "stroke-linecap": "round" }),
    svg("path", { d: "M258 82 h41 v11 h-41 Z", fill: mix(o.roofColor, o.wallColor, 65), ...line }),
  ];
  // Cockerel on an arrow, drawn over the tip of the roof.
  const vane = svg("g", {}, [
    svg("path", { d: "M-22 0 H20 M-22 0 l-7 -6 M-22 0 l-7 6 M14 -5 L23 0 L14 5 Z", fill: lit, stroke: ink, "stroke-width": 5.5, "stroke-linejoin": "round", "stroke-linecap": "round" }),
    svg("path", { d: "M-22 0 H20 M-22 0 l-7 -6 M-22 0 l-7 6 M14 -5 L23 0 L14 5 Z", fill: o.lightColor, stroke: o.lightColor, "stroke-width": 2.2, "stroke-linejoin": "round", "stroke-linecap": "round" }),
    svg("path", { d: "M-15 -16 C-20 -12 -16 -4 -4 -4 C6 -4 9 -10 9 -17 L14 -18 L9 -21 C8 -25 3 -25 2 -20 C1 -14 -4 -12 -8 -13 C-10 -18 -14 -20 -15 -16 Z", fill: o.lightColor, stroke: ink, "stroke-width": 2.2, "stroke-linejoin": "round" }),
  ]);

  // A cat, only a silhouette with two bright eyes.
  const catTail = hinged(131, 128, [
    svg("path", { d: "M131 128 C116 130 108 118 112 104", fill: "none", stroke: mix(o.skyColor, "#ffffff", 62), "stroke-width": 11, "stroke-linecap": "round" }),
    svg("path", { d: "M131 128 C116 130 108 118 112 104", fill: "none", stroke: ink, "stroke-width": 7, "stroke-linecap": "round" }),
  ]);
  const catEyes = hinged(140, 93, [svg("ellipse", { cx: 135.5, cy: 93, rx: 2.6, ry: 3.4, fill: o.lightColor }), svg("ellipse", { cx: 144.5, cy: 93, rx: 2.6, ry: 3.4, fill: o.lightColor })]);
  const cat = hinged(140, 142, [
    catTail.el,
    svg("path", { d: "M126 142 C122 120 130 108 131 102 C126 96 127 86 128 78 L135 84 Q140 82 145 84 L152 78 C153 86 154 96 149 102 C151 108 156 116 154 136 Z", fill: ink, stroke: mix(o.skyColor, "#ffffff", 62), "stroke-width": 2.2, "stroke-linejoin": "round" }),
    catEyes.el,
  ]);

  const smoke: SVGElement[] = o.smoke ? Array.from({ length: 4 }, (_, i) => svg("g", { opacity: 0 }, [
    svg("path", { d: "M-14 5 C-20 0 -16 -9 -9 -8 C-7 -15 5 -16 7 -9 C15 -11 19 -2 13 4 C10 10 -8 11 -14 5 Z", fill: i % 2 ? "#f3e9ee" : "#ddd3e2", stroke: mix(o.skyColor, "#ffffff", 30), "stroke-width": 2 }),
  ])) : [];

  const roof = hinged(200, 186, [svg("g", { transform: "translate(0 -22)" }, [
    ...smoke.map((p) => svg("g", { transform: "translate(279 74)" }, [p])),
    ...chimney,
    svg("path", { d: "M219 30 V-2", stroke: ink, "stroke-width": 7, "stroke-linecap": "round" }),
    svg("path", { d: "M219 30 V-2", stroke: o.lightColor, "stroke-width": 2.4 }),
    ...(o.cat ? [cat.el] : []),
    svg("path", { d: ROOF, fill: `url(#${ids.roof})`, ...line, "stroke-width": 5 }),
    svg("g", { "clip-path": `url(#${ids.roofClip})` }, [
      svg("path", { d: shine, fill: lighter(o.roofColor, 30), opacity: 0.45 }),
      svg("path", { d: tiles, fill: "none", stroke: ink, "stroke-width": 2.4, opacity: 0.5 }),
      svg("path", { d: "M60 216 C140 194 246 190 340 208", fill: "none", stroke: ink, "stroke-width": 9, opacity: 0.35 }),
    ]),
    svg("path", { d: "M84 200 C118 176 142 130 162 88 C172 68 186 54 204 43", fill: "none", stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round", opacity: 0.45 }),
    svg("g", { transform: "translate(219 2)" }, [vane]),
  ])]);

  const house = hinged(198, GROUND, [...walls, ...door, gloom, stepParts.el, ...windowEls, roof.el]);
  return {
    el: svg("g", {}, [svg("defs", {}, defs), skyParts.el, hill, house.el, front]),
    sky: skyParts.move, hill: [hill, front], stars, house: house.move, roof: roof.move, windows, glows, gloom, step: stepParts.move, vane, smoke,
    cat: cat.move, catTail: catTail.move, catEyes: catEyes.move,
  };
}
