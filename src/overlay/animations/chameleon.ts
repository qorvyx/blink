import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, clamp, colorMenu, darker, fadeTrack, gradient, hinged, lighter, mix, n1, nextId, positionMenu, seeded,
  sizeMenu, svg, whileShut, type Key, type Position,
} from "./kit";
import "./chameleon.css";

export interface ChameleonOptions {
  /** The branch reaches in from the nearer side edge; the middle spots use the right one. */
  position: Position;
  /** Width of the chameleon with its perch, in px. */
  size: number;
  blinks: number;
  skinColor: string;
  /** Stripes, crest and warts. */
  stripeColor: string;
  /** The colour that washes over the skin with the blink. */
  waveColor: string;
  eyeColor: string;
  leafColor: string;
  /** A fly that gets eaten after the blink. */
  fly: boolean;
  speed: number;
}

// Drawn facing left, with the branch running off to the right.
const W = 500, H = 350;
const EYE = { x: 136, y: 128 };
/** Radius of the opening between the lids, and of the cone's tip around it. */
const HOLE = 25, TIP = 41;
const MOUTH = { x: 98, y: 184 };
const BRANCH_Y = 262;
const move = (x: number, y = 0): Keyframe => ({ transform: `translate(${n1(x)}px, ${n1(y)}px)` });
const turn = (r: number, x = 1, y = x): Keyframe => ({ transform: `rotate(${r}deg) scale(${x}, ${y})` });

const BODY =
  "M58 160 C62 138 82 118 108 98 C136 72 168 48 206 30 C216 50 218 74 214 94 C246 70 306 70 344 104 C370 130 384 164 398 196 " +
  "C396 216 384 226 366 228 C330 244 272 246 230 232 C206 224 192 214 170 208 C134 206 98 198 74 184 C60 178 55 170 58 160 Z";
const JAW = "M60 170 C94 184 134 187 178 173 C186 184 184 200 172 209 C134 207 98 199 74 186 C64 181 58 176 60 170 Z";

/** Tail joints: [length, width, bend when rolled up, bend when relaxed]. */
const TAIL = [
  [28, 30, 0, 0], [27, 27, 16, 8], [25, 24, 24, 12], [23, 21, 32, 15], [21, 18.5, 38, 20], [19, 16, 44, 26],
  [17, 14, 50, 33], [15, 12, 54, 40], [13, 10, 58, 48], [11, 8.5, 60, 54],
] as const;

/**
 * A chameleon rides in on its branch. Its cone of an eye wanders about by
 * itself, finds you, and as a wave of colour runs up the skin the round lid
 * screws shut to a pinpoint. When it opens, the colour drains to the tail.
 */
export const chameleon: BlinkAnimation<ChameleonOptions> = {
  id: "chameleon",
  name: "Chameleon",
  pictureAt: 0.38,
  defaults: {
    position: "bottom-right", size: 460, blinks: 1,
    skinColor: "#16a99a", stripeColor: "#f6e05e", waveColor: "#ef4a81", eyeColor: "#ffb21a", leafColor: "#5f9e3a",
    fly: true, speed: 1,
  },
  menus: [
    sizeMenu("size", [320, 460, 640, 860]),
    positionMenu(),
    colorMenu([
      ["Reef", { skinColor: "#16a99a", stripeColor: "#f6e05e", waveColor: "#ef4a81", eyeColor: "#ffb21a", leafColor: "#5f9e3a" }],
      ["Ember", { skinColor: "#e4572e", stripeColor: "#ffd9a0", waveColor: "#3a86c8", eyeColor: "#8fd694", leafColor: "#7c8f3a" }],
      ["Orchid", { skinColor: "#8a5cc7", stripeColor: "#f7b8d8", waveColor: "#ffa62b", eyeColor: "#58d6c9", leafColor: "#4d8f6d" }],
      ["Canopy", { skinColor: "#86b52f", stripeColor: "#f4f1bb", waveColor: "#1c8fc4", eyeColor: "#ff8f3f", leafColor: "#2f7d5b" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const sw = stage.clientWidth || window.innerWidth, sh = stage.clientHeight || window.innerHeight;
    const px = Math.min(clamp(o.size, 80, 1200), sw * 0.94, (sh * 0.94 * W) / H);
    const k = px / W;
    const left = o.position.endsWith("left");
    const middle = !left && !o.position.endsWith("right");
    /** Branch beyond the drawing, in drawing units, so it always reaches past the edge. */
    const reach = (middle ? (sw - px) / 2 / k : 0) + 70;

    const c = drawChameleon(o, reach);
    const art = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chameleon" }, [
      svg("g", left ? { transform: `translate(${W} 0) scale(-1 1)` } : {}, [c.el]),
    ]);
    art.style.width = `${px}px`;
    art.style[left ? "left" : "right"] = middle ? `${(sw - px) / 2}px` : "0";
    if (o.position.startsWith("top")) art.style.top = "5cqh";
    else if (o.position.startsWith("bottom")) art.style.bottom = "5cqh";
    else art.style.top = `${(sh - (px * H) / W) / 2}px`;
    s.add(art);

    // Timeline (ms at speed 1).
    const HERE = t(520), CALM = t(860), LOOK = t(800), FOUND = t(1500);
    const bs = s.beats(FOUND + t(430), o.blinks, { close: 200, hold: 170, open: 380, gap: 460 });
    const LAST = bs[bs.length - 1];
    const AIM = LAST.done + t(110), SHOOT = AIM + t(190), HIT = SHOOT + t(80), BACK = HIT + t(170);
    const LEAVE = o.fly ? BACK + t(330) : LAST.done + t(380);
    const total = LEAVE + t(520);

    if (reducedMotion) {
      c.flyFade.style.opacity = "0"; // there is no hunt, so no fly
      animate(art, fadeTrack(t(350), LAST.done + t(400), LAST.done + t(750)));
      // A second lid, already shut, fades in over the open eye.
      const shut = c.lid.cloneNode(true) as SVGElement;
      shut.style.transform = "scale(0.085)";
      c.lid.after(shut);
      // The copy is only seen shut, when the wave's colour is on.
      shut.querySelectorAll("[opacity='0']").forEach((el) => el.setAttribute("opacity", "1"));
      TAIL.forEach(([, , , loose], i) => c.tail[i].forEach((el) => { el.style.transform = `rotate(${loose}deg)`; }));
      const keys: Key[] = [[0, { opacity: 0 }]];
      keys.push(...whileShut(bs));
      for (const el of [shut, c.closed, ...c.wave.map((w) => w.el)]) animate(el, keys);
      return s.run(LAST.done + t(750));
    }

    // --- The perch: swings in from the edge, dips under the weight, and settles. ---
    const far = W + reach;
    // The same drop at the head whatever the branch's length.
    const bend = (deg: number, x = 0): Keyframe => ({ transform: `translateX(${n1(x)}px) rotate(${((deg * W) / far).toFixed(2)}deg)` });
    animate(c.perch, [
      [0, bend(9, far), EASE.out], [HERE, bend(-5, -12), EASE.inOut], [t(700), bend(2.6, 5), EASE.inOut],
      [CALM, bend(-1.2), EASE.inOut], [t(1030), bend(0)],
      ...bs.flatMap((b): Key[] => [[b.at, bend(0), EASE.inOut], [b.shut + t(60), bend(-1.7)], [b.reopen, bend(-1.7), EASE.inOut], [b.reopen + t(230), bend(1.3), EASE.inOut], [b.done + t(90), bend(0)]]),
      ...(o.fly ? [[SHOOT, bend(0), EASE.out], [HIT + t(40), bend(1.6), EASE.inOut], [BACK + t(110), bend(-0.8), EASE.inOut], [BACK + t(260), bend(0)]] as Key[] : []),
      [LEAVE, bend(0), EASE.anticipate], [total, bend(7, far)],
    ]);

    // The hesitant back-and-forth rock of a chameleon that hopes to pass for a leaf.
    const rock = (x: number, r = 0, sy = 1): Keyframe => ({ transform: `translateX(${x}px) rotate(${r}deg) scale(1, ${sy})` });
    const rockKeys: Key[] = [
      [HERE - t(100), rock(10, 3), EASE.inOut], [HERE + t(110), rock(-11, -3.5), EASE.inOut], [CALM, rock(6, 1.6), EASE.inOut],
      [LOOK + t(260), rock(-4, -1), EASE.inOut], [LOOK + t(460), rock(3, 1), EASE.inOut], [FOUND, rock(-3, -0.6), EASE.back], [FOUND + t(220), rock(-7, -2.2, 1.015)],
    ];
    for (const b of bs) {
      rockKeys.push([b.at - t(70), rock(-7, -2.2, 1.015), EASE.inOut], [b.at + t(20), rock(-9, -3, 1.03), EASE.close], [b.shut + t(40), rock(5, 2.2, 0.955)], [b.reopen, rock(5, 2.2, 0.955), EASE.back], [b.done, rock(-7, -2.2, 1.015)]);
    }
    if (o.fly) rockKeys.push([AIM, rock(-7, -2.2, 1.015), EASE.inOut], [SHOOT - t(20), rock(11, 2), EASE.out], [HIT, rock(-15, -2.5), EASE.inOut], [BACK, rock(4, 1.5, 0.98), EASE.inOut], [BACK + t(150), rock(-2, 0, 1.02), EASE.inOut]);
    rockKeys.push([LEAVE - t(20), rock(0)]);
    animate(c.body, rockKeys);

    // --- Eye. Rings of the cone follow the gaze by different amounts, which turns it in space. ---
    const looks: [number, number, number, string?][] = [
      [LOOK, 12, 7, EASE.out], [LOOK + t(130), -15, 9], [LOOK + t(250), -15, 9, EASE.out], [LOOK + t(370), 13, -12],
      [LOOK + t(500), 13, -12, EASE.out], [LOOK + t(610), -4, -15, EASE.inOut], [FOUND - t(40), 0, 0],
    ];
    for (const b of bs) looks.push([b.shut, 0, 0]);
    if (o.fly) looks.push([LAST.done, 0, 0, EASE.out], [AIM, -17, -3], [HIT, -17, -3, EASE.inOut], [BACK, -8, 11, EASE.inOut], [BACK + t(230), 0, 0]);
    looks.push([LEAVE, 0, 0, EASE.inOut], [LEAVE + t(170), 14, 2]);
    c.cone.forEach(({ el, follow }) => animate(el, looks.map(([ms, x, y, e]): Key => [ms, move(x * follow, y * follow), e])));

    // The lid's scales shrink towards the middle at every size, so scaling it
    // looks like skin being drawn in, not like a picture getting smaller.
    const SHUT = 0.085;
    const lidKeys: Key[] = [
      [0, turn(24, 0.42)], [LOOK - t(120), turn(24, 0.42), EASE.back], [LOOK + t(90), turn(0, 0.92)],
      [FOUND - t(60), turn(0, 0.92), EASE.back], [FOUND + t(150), turn(-6, 1.1), EASE.inOut],
    ];
    for (const b of bs) {
      lidKeys.push(
        [b.at - t(80), turn(-4, 1.04), EASE.inOut], [b.at, turn(-9, 1.16), EASE.close], [b.shut, turn(64, SHUT)], [b.reopen, turn(70, SHUT), EASE.open],
        [b.reopen + (b.done - b.reopen) * 0.6, turn(-8, 1.17), EASE.inOut], [b.done, turn(0, 1)],
      );
    }
    if (o.fly) lidKeys.push([AIM, turn(0, 1), EASE.inOut], [SHOOT, turn(12, 0.74), EASE.back], [HIT + t(60), turn(-6, 1.14), EASE.inOut], [BACK, turn(20, 0.55), EASE.inOut], [BACK + t(200), turn(0, 0.95)]);
    lidKeys.push([LEAVE, turn(0, 0.95), EASE.inOut], [LEAVE + t(180), turn(14, 0.6)]);
    animate(c.lid, lidKeys);
    // The whole cone draws in with the lid and pops back out.
    const tipKeys: Key[] = [[0, turn(0)]];
    const creaseKeys: Key[] = [[0, { opacity: 0 }], ...whileShut(bs, (b) => b.shut - t(50), (b) => b.reopen + t(70))];
    for (const b of bs) {
      tipKeys.push([b.at - t(80), turn(0), EASE.inOut], [b.at, turn(0, 1.06), EASE.close], [b.shut + t(20), turn(0, 0.86)], [b.reopen, turn(0, 0.88), EASE.back], [b.done, turn(0)]);
    }
    animate(c.tip, tipKeys);
    animate(c.closed, creaseKeys);
    animate(c.pupil, [
      [FOUND - t(60), turn(0, 0.8), EASE.back], [FOUND + t(170), turn(0, 1.18)],
      ...bs.flatMap((b): Key[] => [[b.shut, turn(0, 1.18)], [b.reopen + t(120), turn(0, 1.4), EASE.inOut], [b.done + t(60), turn(0, 1)]]),
    ]);

    // --- Colour: runs from the tail to the eye, holds while it is shut, then drains back. ---
    for (const w of c.wave) {
      const keys: Key[] = [[0, { opacity: 0 }]];
      for (const b of bs) {
        const come = b.at - t(330) + (1 - w.far) * t(250), go = b.reopen + t(20) + w.far * t(330);
        keys.push([come, { opacity: 0 }, EASE.inOut], [come + t(140), { opacity: 1 }], [go, { opacity: 1 }, EASE.inOut], [go + t(140), { opacity: 0 }]);
      }
      animate(w.el, keys);
    }

    // --- Tail: rolled tight, lets itself down while it looks about, snaps tight on the blink. ---
    TAIL.forEach(([, , rolled, loose], i) => {
      if (!i) return;
      const curl = (f: number): Keyframe => ({ transform: `rotate(${n1(loose + (rolled - loose) * f)}deg)` });
      const lag = i * t(16);
      const keys: Key[] = [[0, curl(1.08)], [HERE + lag, curl(1.08), EASE.inOut], [LOOK + t(150) + lag, curl(-0.25), EASE.inOut], [LOOK + t(480) + lag, curl(0.2), EASE.inOut], [FOUND + t(120) + lag, curl(0)]];
      for (const b of bs) keys.push([b.at + lag * 0.4, curl(-0.05), EASE.inOut], [b.shut + t(60) + lag * 0.4, curl(1.05)], [b.reopen + lag * 0.4, curl(1.05), EASE.inOut], [b.done + lag, curl(-0.22), EASE.inOut], [b.done + t(180) + lag, curl(0)]);
      keys.push([LEAVE + lag * 0.3, curl(0), EASE.inOut], [LEAVE + t(330) + lag * 0.3, curl(1.1)]);
      for (const el of c.tail[i]) animate(el, keys);
    });

    // --- Leaves tremble after everything that shakes the branch. ---
    c.leaves.forEach((el, i) => {
      const w = (i % 4) * t(35), dir = i % 2 ? 1 : -1;
      const keys: Key[] = [[0, turn(dir * 20)], [HERE + w, turn(dir * -16), EASE.inOut], [t(740) + w, turn(dir * 10), EASE.inOut], [t(930) + w, turn(dir * -5), EASE.inOut], [t(1120) + w, turn(0)]];
      for (const b of bs) keys.push([b.at + w, turn(0), EASE.inOut], [b.shut + w, turn(dir * 7), EASE.inOut], [b.reopen + t(150) + w, turn(dir * -11), EASE.inOut], [b.done + w, turn(dir * 5), EASE.inOut], [b.done + t(90) + w, turn(0)]);
      keys.push([LEAVE + w, turn(0), EASE.inOut], [total, turn(dir * -18)]);
      animate(el, keys);
    });

    // --- Lunch. ---
    if (o.fly) {
      const at = { x: -62, y: 179 }; // where it hovers when the tongue comes
      const dx = at.x - MOUTH.x, dy = at.y - MOUTH.y;
      const spot = (x: number, y: number, r = 0, z = 1): Keyframe => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${z})` });
      const flyKeys: Key[] = [
        [0, spot(-250, -60)], [LOOK, spot(-250, -60), EASE.out], [LOOK + t(250), spot(-50, 200, 14), EASE.inOut], [LOOK + t(420), spot(30, 40, -20), EASE.inOut], [FOUND - t(60), spot(-70, 70, 8), EASE.inOut],
      ];
      for (let ms = FOUND + t(110), i = 0; ms < SHOOT - t(60); ms += t(190), i++) flyKeys.push([ms, spot(at.x + [9, -10, 4, -6][i % 4], at.y - 16 + [0, 13, -9, 6][i % 4], [8, -9][i % 2]), EASE.inOut]);
      flyKeys.push([SHOOT, spot(at.x, at.y)], [HIT, spot(at.x, at.y), EASE.in], [BACK, spot(MOUTH.x + 10, MOUTH.y + 6, 40, 0.5)]);
      animate(c.fly, flyKeys);
      animate(c.flyFade, [[0, { opacity: 0 }], [LOOK, { opacity: 0 }], [LOOK + t(100), { opacity: 1 }], [BACK - t(20), { opacity: 1 }], [BACK, { opacity: 0 }]]);
      const wingKeys: Key[] = [];
      for (let ms = 0, i = 0; ms < BACK; ms += t(38), i++) wingKeys.push([ms, { transform: `scaleY(${i % 2 ? 0.35 : 1})` }]);
      animate(c.wings, wingKeys);

      const angle = (Math.atan2(dy, dx) * 180) / Math.PI, length = Math.hypot(dx, dy);
      const tongue = (f: number): Keyframe => ({ transform: `rotate(${n1(angle)}deg) scaleX(${f})` });
      animate(c.tongue, [[SHOOT, tongue(0), EASE.out], [HIT, tongue(length / 100), EASE.in], [BACK, tongue(0)]]);
      animate(c.pad, [[SHOOT, move(0), EASE.out], [HIT, move(dx, dy), EASE.in], [BACK, move(0)]]);
      animate(c.mouthful, [[SHOOT - t(30), { opacity: 0 }], [SHOOT - t(10), { opacity: 1 }], [BACK, { opacity: 1 }], [BACK + t(20), { opacity: 0 }]]);
      const jaw = (r: number): Keyframe => ({ transform: `rotate(${r}deg)` });
      animate(c.jaw, [[AIM, jaw(0), EASE.inOut], [SHOOT, jaw(-11)], [BACK - t(30), jaw(-11), EASE.in], [BACK + t(30), jaw(1), EASE.inOut], [BACK + t(120), jaw(-3.5), EASE.inOut], [BACK + t(210), jaw(0.5), EASE.inOut], [BACK + t(290), jaw(0)]]);
    }
    await s.run(total);
  },
};

interface DrawnChameleon {
  el: SVGElement;
  /** Branch, leaves and animal together; turns around the far end of the branch. */
  perch: SVGElement;
  /** The animal, rocking over its feet. */
  body: SVGElement;
  jaw: SVGElement;
  cone: { el: SVGElement; follow: number }[];
  tip: SVGElement;
  lid: SVGElement;
  /** The seam of the shut lid. */
  closed: SVGElement;
  pupil: SVGElement;
  /** Overlays in the wave's colour; far: 0 at the eye … 1 at the tip of the tail. */
  wave: { el: SVGElement; far: number }[];
  /** Per joint: the outline's and the skin's copy of it. */
  tail: SVGElement[][];
  leaves: SVGElement[];
  tongue: SVGElement;
  pad: SVGElement;
  mouthful: SVGElement;
  fly: SVGElement;
  flyFade: SVGElement;
  wings: SVGElement;
}

function drawChameleon(o: ChameleonOptions, reach: number): DrawnChameleon {
  const random = seeded(5);
  const id = (name: string) => nextId(`chameleon-${name}`);
  const ids = { skin: id("skin"), body: id("body"), iris: id("iris"), tip: id("tip"), cone: id("cone"), bark: id("bark"), leaf: id("leaf"), jaw: id("jaw") };
  const ink = darker(o.skinColor, 76);
  const shade = darker(o.skinColor, 34);
  const light = mix(o.skinColor, o.stripeColor, 55);
  const wave: DrawnChameleon["wave"] = [];
  const washed = (el: SVGElement, far: number) => { el.setAttribute("opacity", "0"); wave.push({ el, far }); return el; };
  const defs: SVGElement[] = [
    gradient(ids.skin, [[0, lighter(o.skinColor, 30)], [0.4, o.skinColor], [1, darker(o.skinColor, 32)]], { x1: 0.3, y1: 0, x2: 0.45, y2: 1 }),
    gradient(ids.cone, [[0, lighter(o.skinColor, 34)], [0.55, o.skinColor], [1, darker(o.skinColor, 36)]], { cx: 0.38, cy: 0.3, r: 0.75 }),
    gradient(ids.iris, [[0, lighter(o.eyeColor, 55)], [0.5, o.eyeColor], [1, darker(o.eyeColor, 50)]]),
    svg("clipPath", { id: ids.body }, [svg("path", { d: BODY })]),
    svg("clipPath", { id: ids.jaw }, [svg("path", { d: JAW })]),
    svg("clipPath", { id: ids.tip }, [svg("circle", { r: TIP })]),
  ];

  // --- Branch and leaves. ---------------------------------------------------------
  const end = W + reach, bark = "#7d5a3c", barkInk = "#2f1e14";
  defs.push(gradient(ids.bark, [[0, lighter(bark, 26)], [0.45, bark], [1, darker(bark, 42)]], { x1: 0, x2: 0, y1: 0, y2: 1 }));
  let top = `M112 ${BRANCH_Y + 9} C150 ${BRANCH_Y - 4} 210 ${BRANCH_Y + 4} 260 ${BRANCH_Y} S400 ${BRANCH_Y - 8} ${W} ${BRANCH_Y - 4}`, grain = "";
  let low = "";
  for (let x = W; x < end; x += 120) {
    top += ` q60 ${n1(-9 + random() * 5)} 120 0`;
    low = ` q-60 ${n1(5 + random() * 7)} -120 0${low}`;
    grain += `M${n1(x + 12)} ${BRANCH_Y + 6}q40 -5 84 0`;
  }
  const stop = W + Math.ceil(reach / 120) * 120;
  const branch = svg("g", {}, [
    svg("path", { d: `M300 ${BRANCH_Y + 16} Q322 ${BRANCH_Y + 34} 316 ${BRANCH_Y + 58}`, fill: "none", stroke: barkInk, "stroke-width": 13, "stroke-linecap": "round" }),
    svg("path", { d: `M300 ${BRANCH_Y + 16} Q322 ${BRANCH_Y + 34} 316 ${BRANCH_Y + 58}`, fill: "none", stroke: bark, "stroke-width": 8, "stroke-linecap": "round" }),
    svg("path", { d: `${top} L${stop} ${BRANCH_Y + 26}${low} C400 ${BRANCH_Y + 34} 330 ${BRANCH_Y + 22} 262 ${BRANCH_Y + 24} S150 ${BRANCH_Y + 28} 110 ${BRANCH_Y + 17} Q104 ${BRANCH_Y + 12} 112 ${BRANCH_Y + 9} Z`, fill: `url(#${ids.bark})`, stroke: barkInk, "stroke-width": 3.4, "stroke-linejoin": "round" }),
    svg("path", { d: `M140 ${BRANCH_Y + 10} q50 -7 92 1 M250 ${BRANCH_Y + 15} q36 -5 70 0 M352 ${BRANCH_Y + 7} q40 -5 80 1 M390 ${BRANCH_Y + 17} q20 -4 44 0${grain}`, fill: "none", stroke: barkInk, "stroke-width": 1.8, "stroke-linecap": "round", opacity: 0.55 }),
  ]);
  defs.push(gradient(ids.leaf, [[0, darker(o.leafColor, 22)], [1, lighter(o.leafColor, 24)]], { x1: 0, x2: 1, y1: 1, y2: 0 }));
  const leaves: SVGElement[] = [];
  const leaf = (x: number, y: number, angle: number, l: number) => {
    const w = l * 0.36;
    const el = svg("g", {}, [
      svg("path", { d: `M0 0 C${n1(l * 0.22)} ${n1(-w)} ${n1(l * 0.66)} ${n1(-w * 1.05)} ${l} 0 C${n1(l * 0.66)} ${n1(w * 0.9)} ${n1(l * 0.24)} ${n1(w * 0.85)} 0 0 Z`, fill: `url(#${ids.leaf})`, stroke: darker(o.leafColor, 66), "stroke-width": 2.8, "stroke-linejoin": "round" }),
      svg("path", { d: `M2 0 Q${n1(l * 0.5)} ${n1(-l * 0.05)} ${n1(l * 0.88)} 0 M${n1(l * 0.28)} -1 l${n1(l * 0.12)} ${n1(-w * 0.5)} M${n1(l * 0.5)} -1 l${n1(l * 0.12)} ${n1(-w * 0.42)} M${n1(l * 0.3)} 0 l${n1(l * 0.13)} ${n1(w * 0.42)} M${n1(l * 0.52)} 0 l${n1(l * 0.12)} ${n1(w * 0.34)}`, fill: "none", stroke: lighter(o.leafColor, 58), "stroke-width": 1.6, "stroke-linecap": "round", opacity: 0.8 }),
    ]);
    leaves.push(el);
    return svg("g", { transform: `translate(${n1(x)} ${n1(y)}) rotate(${angle})` }, [el]);
  };
  const behind = [leaf(114, BRANCH_Y + 13, 196, 50), leaf(120, BRANCH_Y + 16, 150, 44), leaf(402, BRANCH_Y - 4, -64, 58)];
  const front = [leaf(316, BRANCH_Y + 56, 62, 46), leaf(314, BRANCH_Y + 50, 138, 42), leaf(152, BRANCH_Y + 22, 74, 40)];
  for (let x = W + 60, i = 0; x < end - 60; x += 105, i++) front.push(leaf(x, BRANCH_Y + (i % 2 ? 22 : 0), (i % 2 ? 58 : -62) + random() * 24, 46 + random() * 14));

  // --- Tail: a chain of joints, drawn once as outline and once as skin. ---------------
  const tail: SVGElement[][] = TAIL.map(() => []);
  const chain = (skin: boolean) => {
    let inner: SVGElement[] = [];
    for (let i = TAIL.length - 1; i >= 0; i--) {
      const [l, w] = TAIL[i], w2 = TAIL[i + 1]?.[1] ?? w * 0.8;
      const shape = `M0 ${n1(-w / 2)} L${l} ${n1(-w2 / 2)} A${n1(w2 / 2)} ${n1(w2 / 2)} 0 0 1 ${l} ${n1(w2 / 2)} L0 ${n1(w / 2)} A${n1(w / 2)} ${n1(w / 2)} 0 0 1 0 ${n1(-w / 2)} Z`;
      const parts = skin
        ? [
          svg("path", { d: shape, fill: o.skinColor }),
          // The inside of the curl lies in shade; the back carries on the stripes.
          svg("path", { d: `M0 ${n1(w * 0.16)} L${l} ${n1(w2 * 0.16)} V${n1(w2 / 2)} L0 ${n1(w / 2)} Z`, fill: shade, opacity: 0.6 }),
          washed(svg("path", { d: shape, fill: o.waveColor }), 0.62 + (i / TAIL.length) * 0.38),
          svg("path", { d: `M${n1(l * 0.55)} ${n1(-w * 0.44)} Q${n1(l * 0.75)} 0 ${n1(l * 0.55)} ${n1(w * 0.3)}`, fill: "none", stroke: o.stripeColor, "stroke-width": n1(w * 0.2), "stroke-linecap": "round", opacity: 0.8 }),
        ]
        : [svg("path", { d: shape, fill: ink, stroke: ink, "stroke-width": 7, "stroke-linejoin": "round" })];
      const joint = svg("g", {}, [...parts, ...inner]);
      tail[i].push(joint);
      inner = [svg("g", { transform: `translate(${i ? TAIL[i - 1][0] : 0} 0)` }, [joint])];
    }
    return svg("g", { transform: "translate(372 200) rotate(34)" }, inner);
  };
  const tailEl = svg("g", {}, [chain(false), chain(true)]);

  // --- Legs: mitten feet that close round the branch. ----------------------------------
  const leg = (d: string, foot: number, near: boolean, far: number) => {
    const line = (color: string, width: number) => svg("path", { d, fill: "none", stroke: color, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round" });
    const toes = `M${foot - 13} ${BRANCH_Y - 6} C${foot - 17} ${BRANCH_Y + 10} ${foot - 14} ${BRANCH_Y + 24} ${foot - 7} ${BRANCH_Y + 25} C${foot - 1} ${BRANCH_Y + 25} ${foot - 2} ${BRANCH_Y + 12} ${foot} ${BRANCH_Y + 5} C${foot + 2} ${BRANCH_Y + 12} ${foot + 3} ${BRANCH_Y + 27} ${foot + 9} ${BRANCH_Y + 26} C${foot + 16} ${BRANCH_Y + 25} ${foot + 17} ${BRANCH_Y + 8} ${foot + 12} ${BRANCH_Y - 6} Z`;
    const skin = near ? o.skinColor : shade;
    return svg("g", {}, [
      line(ink, 27), svg("path", { d: toes, fill: ink, stroke: ink, "stroke-width": 7, "stroke-linejoin": "round" }),
      line(skin, 20.5), svg("path", { d: toes, fill: skin }),
      washed(svg("g", {}, [line(o.waveColor, 20.5), svg("path", { d: toes, fill: o.waveColor })]), far),
      ...(near ? [svg("path", { d, fill: "none", stroke: o.stripeColor, "stroke-width": 13, "stroke-dasharray": "5 13", "stroke-dashoffset": -14, opacity: 0.7 })] : []),
      svg("path", { d: `M${foot - 9} ${BRANCH_Y + 20} l1 5 M${foot + 8} ${BRANCH_Y + 21} l1 5`, stroke: lighter(o.stripeColor, 40), "stroke-width": 3, "stroke-linecap": "round" }),
    ]);
  };
  const farLegs = [leg(`M250 214 Q272 232 262 ${BRANCH_Y - 4}`, 262, false, 0.42), leg(`M318 210 Q296 232 302 ${BRANCH_Y - 4}`, 302, false, 0.6)];
  const nearLegs = [leg(`M226 204 Q188 220 208 ${BRANCH_Y - 4}`, 208, true, 0.35), leg(`M340 196 Q382 222 356 ${BRANCH_Y - 4}`, 356, true, 0.66)];

  // --- Body: crest, skin, pattern. ------------------------------------------------------
  // Spikes along the back, following its curve, and a beard of small ones.
  let crest = "";
  const spine: [number, number, number, number][] = [[214, 94, 246, 70], [246, 70, 306, 66], [306, 68, 346, 104], [346, 104, 378, 148]];
  spine.forEach(([x0, y0, x1, y1]) => {
    for (let i = 0; i < 4; i++) {
      const f = i / 4, x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f - Math.sin(f * Math.PI) * 5;
      const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
      crest += `M${n1(x - ux * 2)} ${n1(y - uy * 2 + 6)}L${n1(x + ux * 13 + uy * 15)} ${n1(y + uy * 13 - ux * 15)}L${n1(x + ux * 17)} ${n1(y + uy * 17 + 6)}Z`;
    }
  });
  const beard = [86, 102, 118, 134, 150].map((x, i) => `M${x} ${190 + i * 2.6}l5 ${11 - i * 0.6}l9 ${-9 + i * 0.4}Z`).join("");
  let warts = "", specks = "";
  for (let i = 0; i < 190; i++) {
    const x = 190 + random() * 206, y = 70 + random() * 170, r = 1.3 + random() * 2.3;
    const d = `M${n1(x - r)} ${n1(y)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0Z`;
    if (i % 3) specks += d; else warts += d;
  }
  // Colour bands across the body, each fading into the next, ordered from the eye outwards.
  const bands = Array.from({ length: 7 }, (_, i) => {
    const g = id("band");
    defs.push(gradient(g, [[0, o.waveColor, 0], [0.4, o.waveColor, 0.95], [0.6, o.waveColor, 0.95], [1, o.waveColor, 0]], { x1: 0, x2: 1, y1: 0, y2: 0 }));
    return washed(svg("rect", { x: 10 + i * 52, y: 0, width: 110, height: 260, fill: `url(#${g})`, transform: "skewX(8)" }), 0.08 + i * 0.09);
  });
  const stripes = "M236 84 Q252 128 232 176 Q246 210 240 232 M270 74 Q290 126 268 178 Q276 212 272 238 M306 76 Q328 130 304 184 Q310 212 304 238 M340 100 Q358 146 338 192 Q342 214 334 232 M368 138 Q376 168 364 200";
  const jawParts = hinged(178, 184, [
    svg("path", { d: JAW, fill: mix(o.skinColor, o.stripeColor, 42) }),
    svg("g", { "clip-path": `url(#${ids.jaw})` }, [washed(svg("path", { d: JAW, fill: o.waveColor, "fill-opacity": 0.8 }), 0.1)]),
    svg("path", { d: "M92 188 l1 5 M112 192 l1 5 M132 194 l0 5 M150 194 l0 5", stroke: ink, "stroke-width": 1.6, "stroke-linecap": "round", opacity: 0.4 }),
    svg("path", { d: JAW, fill: "none", stroke: ink, "stroke-width": 3.8, "stroke-linejoin": "round" }),
  ]);
  const trunk = [
    svg("path", { d: crest + beard, fill: light, stroke: ink, "stroke-width": 3, "stroke-linejoin": "round" }),
    washed(svg("path", { d: crest + beard, fill: mix(o.waveColor, o.stripeColor, 45) }), 0.45),
    svg("path", { d: BODY, fill: `url(#${ids.skin})`, stroke: ink, "stroke-width": 7.6, "stroke-linejoin": "round" }),
    svg("g", { "clip-path": `url(#${ids.body})` }, [
      svg("path", { d: BODY, fill: `url(#${ids.skin})` }),
      ...bands,
      svg("path", { d: stripes, fill: "none", stroke: ink, "stroke-width": 15, "stroke-linecap": "round", opacity: 0.22 }),
      svg("path", { d: "M216 146 C262 128 320 134 392 180", fill: "none", stroke: o.stripeColor, "stroke-width": 12, "stroke-linecap": "round", "stroke-dasharray": "26 11", opacity: 0.92 }),
      svg("path", { d: specks, fill: lighter(o.skinColor, 55), opacity: 0.5 }),
      svg("path", { d: warts, fill: o.stripeColor, opacity: 0.75 }),
      svg("path", { d: "M170 212 C220 240 330 256 404 208 V260 H170 Z", fill: "#000", opacity: 0.16 }),
      // Casque: a bony ridge with its own light, and stripes fanning out from the eye.
      svg("path", { d: "M176 86 C188 66 198 50 206 34 C214 54 216 76 210 98 C202 112 192 104 186 98 Z", fill: light, opacity: 0.75 }),
      svg("path", { d: "M184 84 L202 46 M194 92 L208 62 M202 98 L212 82", fill: "none", stroke: ink, "stroke-width": 2, "stroke-linecap": "round", opacity: 0.4 }),
      svg("path", { d: "M184 146 L214 166 M178 160 L198 184 M92 116 L78 134 M88 150 L70 156", fill: "none", stroke: o.stripeColor, "stroke-width": 7, "stroke-linecap": "round", opacity: 0.85 }),
      svg("path", { d: "M80 126 C112 92 160 62 202 38", fill: "none", stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", opacity: 0.4 }),
    ]),
    svg("path", { d: "M72 147 q5 -4 8 1", fill: "none", stroke: ink, "stroke-width": 3.6, "stroke-linecap": "round" }),
  ];

  // Seen only while the jaw is down.
  const throat = svg("path", { d: JAW, fill: "#4a1026" });

  // --- Tongue. ----------------------------------------------------------------------------
  const tongueInk = "#5c1530", flesh = "#ff7d93";
  const tongue = svg("g", {}, [
    svg("path", { d: "M0 0 H100", stroke: tongueInk, "stroke-width": 13 }),
    svg("path", { d: "M0 0 H100", stroke: flesh, "stroke-width": 7.5 }),
  ]);
  tongue.style.transform = "scaleX(0)";
  const pad = svg("g", {}, [
    svg("ellipse", { cx: -5, cy: 0, rx: 16, ry: 12.5, fill: flesh, stroke: tongueInk, "stroke-width": 3 }),
    svg("path", { d: "M-14 -5 q5 -4 10 -3", fill: "none", stroke: "#fff", "stroke-width": 3, "stroke-linecap": "round", opacity: 0.8 }),
  ]);
  const mouthful = svg("g", { opacity: 0 }, [svg("g", { transform: `translate(${MOUTH.x} ${MOUTH.y})` }, [tongue, pad])]);

  // --- Eye: a cone of three rings, then the tip with its round lid. ---------------------------
  const ringScales = (r: number, count: number, phase: number) => Array.from({ length: count }, (_, i) => {
    const a = ((i + phase) / count) * Math.PI * 2;
    return `M${n1(r * Math.cos(a) - 2.6)} ${n1(r * Math.sin(a))}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0Z`;
  }).join("");
  const cone: DrawnChameleon["cone"] = [];
  const ring = (r: number, follow: number, scales: number) => {
    const el = svg("g", {}, [
      svg("circle", { r, fill: `url(#${ids.cone})`, stroke: ink, "stroke-width": 3 }),
      washed(svg("circle", { r: r - 1.5, fill: o.waveColor, "fill-opacity": 0.85 }), 0.04),
      svg("path", { d: ringScales(r - 5, scales, follow), fill: o.stripeColor, opacity: 0.85 }),
    ]);
    cone.push({ el, follow });
    return el;
  };
  const rings = [ring(59, 0.12, 26), ring(50.5, 0.5, 22)];

  const pupil = svg("g", {}, [svg("circle", { r: 9.5, fill: "#160d12" })]);
  const eyeball = svg("g", {}, [
    svg("circle", { r: 29, fill: `url(#${ids.iris})` }),
    svg("path", { d: Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, r = 19 + (i % 3) * 2; return `M${n1(13 * Math.cos(a))} ${n1(13 * Math.sin(a))}L${n1(r * Math.cos(a))} ${n1(r * Math.sin(a))}`; }).join(""), stroke: darker(o.eyeColor, 55), "stroke-width": 1.6, "stroke-linecap": "round", opacity: 0.55 }),
    pupil,
    svg("circle", { cx: 7, cy: -8.5, r: 5.4, fill: "#fff" }),
    svg("circle", { cx: -7, cy: 8, r: 2.4, fill: "#fff", opacity: 0.85 }),
  ]);
  cone.push({ el: eyeball, follow: 0.28 });

  // Rings of scales, each bigger than the last by the same factor, far past the
  // tip: however small the lid is scaled, the tip stays covered.
  const GROW = 1.27, lidParts: SVGElement[] = [];
  for (let r = HOLE, i = 0; r < TIP * 14; r *= GROW, i++) {
    const w = r * (GROW - 1), n = 16;
    let seams = "";
    for (let j = 0; j < n; j++) {
      const a = ((j + (i % 2) / 2) / n) * Math.PI * 2, a2 = a + Math.PI / n, R = r * GROW;
      seams += `M${n1(r * Math.cos(a))} ${n1(r * Math.sin(a))}Q${n1(R * 0.99 * Math.cos(a + 0.04))} ${n1(R * 0.99 * Math.sin(a + 0.04))} ${n1(R * Math.cos(a2))} ${n1(R * Math.sin(a2))}Q${n1(R * 0.99 * Math.cos(a2 + a2 - a - 0.04))} ${n1(R * 0.99 * Math.sin(a2 + a2 - a - 0.04))} ${n1(r * Math.cos(a2 * 2 - a))} ${n1(r * Math.sin(a2 * 2 - a))}`;
    }
    lidParts.push(
      svg("circle", { r: n1(r + w / 2), fill: "none", stroke: i % 2 ? o.skinColor : mix(o.skinColor, o.stripeColor, 26), "stroke-width": n1(w * 1.06) }),
      svg("path", { d: seams, fill: "none", stroke: ink, "stroke-width": n1(r * 0.05), opacity: 0.45 }),
    );
  }
  const outer = TIP * 14 * GROW;
  const lid = svg("g", {}, [
    ...lidParts,
    washed(svg("circle", { r: n1((HOLE + outer) / 2), fill: "none", stroke: o.waveColor, "stroke-width": n1(outer - HOLE), "stroke-opacity": 0.84 }), 0),
    svg("circle", { r: HOLE, fill: "none", stroke: ink, "stroke-width": 4.5 }),
    svg("circle", { r: HOLE + 3.4, fill: "none", stroke: lighter(o.stripeColor, 30), "stroke-width": 2.6, opacity: 0.9 }),
  ]);
  const closed = svg("g", { opacity: 0 }, [
    // The seam of the shut lid with a few lash-like folds, so it reads as an eye at once.
    svg("path", { d: "M-27 -6 Q0 18 27 -6 M-18 4 l-6 10 M0 8 v12 M18 4 l6 10", fill: "none", stroke: ink, "stroke-width": 5, "stroke-linecap": "round" }),
  ]);
  const tip = svg("g", {}, [
    svg("circle", { r: TIP + 1.5, fill: ink }),
    svg("g", { "clip-path": `url(#${ids.tip})` }, [svg("circle", { r: TIP, fill: darker(o.eyeColor, 70) }), eyeball, lid, closed]),
    // Light on the cone, so it bulges.
    svg("path", { d: "M-31 -15 A35 35 0 0 1 -6 -34", fill: "none", stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", opacity: 0.55 }),
    svg("circle", { r: TIP, fill: "none", stroke: ink, "stroke-width": 3.2 }),
  ]);
  const tipHolder = svg("g", {}, [tip]);
  cone.push({ el: tipHolder, follow: 0.95 });
  const eye = svg("g", { transform: `translate(${EYE.x} ${EYE.y})` }, [svg("circle", { r: 63, fill: ink, opacity: 0.2, cx: 3, cy: 5 }), ...rings, tipHolder]);

  // --- Fly: dark with a light rim, so it shows on any screen. ---------------------------------
  const wings = svg("g", {}, [
    svg("ellipse", { cx: 5, cy: -11, rx: 6, ry: 11, transform: "rotate(28)", fill: "#eaf6ff", stroke: "#39424e", "stroke-width": 1.6, "fill-opacity": 0.9 }),
    svg("ellipse", { cx: -4, cy: -11, rx: 6, ry: 11, transform: "rotate(-18)", fill: "#eaf6ff", stroke: "#39424e", "stroke-width": 1.6, "fill-opacity": 0.9 }),
  ]);
  const flyFade = svg("g", {}, [
    wings,
    svg("ellipse", { rx: 11, ry: 7.5, fill: "#39424e", stroke: "#f4f7fa", "stroke-width": 2.2 }),
    svg("path", { d: "M0 -6 V6 M5 -5 V5", stroke: "#93a1b3", "stroke-width": 1.8 }),
    svg("circle", { cx: -10, cy: -1, r: 5, fill: "#c23b4e", stroke: "#f4f7fa", "stroke-width": 1.8 }),
  ]);
  const fly = svg("g", {}, [flyFade]);
  fly.style.transform = "translate(-250px, -60px)";

  // Turns over the front feet; the legs stay planted because they only bend with it a little.
  const body = hinged(280, BRANCH_Y, [tailEl, ...farLegs, ...trunk, throat, mouthful, jawParts.el, ...nearLegs, eye]);
  const perch = hinged(end, BRANCH_Y, [svg("defs", {}, defs), ...behind, branch, body.el, ...front]);
  return {
    el: svg("g", {}, [perch.el, ...(o.fly ? [fly] : [])]),
    perch: perch.move, body: body.move, jaw: jawParts.move, cone, tip, lid, closed, pupil, wave, tail, leaves,
    tongue, pad, mouthful, fly, flyFade, wings,
  };
}
