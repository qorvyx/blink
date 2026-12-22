import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, clamp, colorMenu, darker, fadeTrack, gradient, hinge, hinged, lighter, n1, nextId, pinBottom, sideMenu,
  sizeMenu, starPath, svg, whileShut, type Key,
} from "./kit";

export interface SnailOptions {
  /** Where along the bottom edge it stops. */
  side: "left" | "center" | "right";
  /** Width in px. */
  size: number;
  blinks: number;
  /** A shiny trail that dries up behind it. */
  trail: boolean;
  /** Stripes across the shell. */
  stripes: boolean;
  bodyColor: string;
  shellColor: string;
  stripeColor: string;
  irisColor: string;
  trailColor: string;
  speed: number;
}

const INK = "#2a1a2e";
// 380 units wide; the screen's bottom edge is at y = 250. It faces right.
const W = 380, H = 250;
const EYE = 26;
/** The two halves of an eye stalk. */
const LOW = 37, HIGH = 36;

// A real snail shell is a logarithmic spiral: each turn is 0.6 times the last.
const SHELL = { x: 160, y: 121, r: 100, lip: 55, shrink: 0.6 };
/** The point `turn` degrees into the shell from its lip, `k` of the way out from the centre line. */
function coil(turn: number, k = 1): [number, number] {
  const r = SHELL.r * SHELL.shrink ** (turn / 360) * k, a = ((SHELL.lip + turn) * Math.PI) / 180;
  return [SHELL.x + r * Math.cos(a), SHELL.y + r * Math.sin(a)];
}
function coilPath(from: number, to: number, k = 1): string {
  let d = "";
  for (let a = from; a <= to; a += 8) { const [x, y] = coil(a, k); d += `${d ? "L" : "M"}${n1(x)} ${n1(y)}`; }
  return d;
}

/**
 * A snail glides in along the bottom edge and peers at you with two eyes on
 * long, wobbly stalks. To blink it shuts them and pulls the stalks in, and they
 * spring back out. Then it tucks itself into its shell and drops out of sight.
 */
export const snail: BlinkAnimation<SnailOptions> = {
  id: "snail",
  name: "Curious snail",
  pictureAt: 0.35,
  defaults: {
    side: "left", size: 320, blinks: 1, trail: true, stripes: true,
    bodyColor: "#f0c088", shellColor: "#c73e6b", stripeColor: "#ffcf9c", irisColor: "#3f8f5f", trailColor: "#8fdcea",
    speed: 1,
  },
  menus: [
    sizeMenu("size", [200, 320, 460, 640]),
    sideMenu(),
    colorMenu([
      ["Raspberry", { bodyColor: "#f0c088", shellColor: "#c73e6b", stripeColor: "#ffcf9c", irisColor: "#3f8f5f", trailColor: "#8fdcea" }],
      ["Toffee", { bodyColor: "#c9b8a0", shellColor: "#a8642a", stripeColor: "#f6e3bd", irisColor: "#4a78a8", trailColor: "#c7e08a" }],
      ["Sea glass", { bodyColor: "#ffd9c9", shellColor: "#2aa39a", stripeColor: "#d9fff0", irisColor: "#d0643c", trailColor: "#b7a6f0" }],
      ["Blueberry", { bodyColor: "#c5b3ea", shellColor: "#3f52b5", stripeColor: "#9fd3ff", irisColor: "#b8553a", trailColor: "#ffb6d5" }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const size = clamp(o.size, 80, 1000);
    const px = size / W;
    const screen = stage.clientWidth || window.innerWidth;
    const rim = { stroke: INK, "stroke-width": 4, "stroke-linejoin": "round", "stroke-linecap": "round" };
    const ids = { body: nextId("snail-body"), shell: nextId("snail-shell"), iris: nextId("snail-iris"), trail: nextId("snail-trail") };

    // --- Shell. ------------------------------------------------------------------
    const lipEnd = coil(360), lipOut = coil(0), lipMid = coil(-9, 0.86);
    const lip = `Q${n1(lipMid[0])} ${n1(lipMid[1])} ${n1(lipOut[0])} ${n1(lipOut[1])}`;
    const outline = `${coilPath(0, 360)}L${n1(lipEnd[0])} ${n1(lipEnd[1])}${lip}Z`;
    const stripes: SVGElement[] = [];
    if (o.stripes) for (let a = 14, i = 0; a < 900; a += 23, i++) {
      const [x1, y1] = coil(a, 0.94), [x2, y2] = coil(a + 360, 1.03), [cx, cy] = coil(a + 13, 0.8);
      stripes.push(svg("path", { d: `M${n1(x1)} ${n1(y1)}Q${n1(cx)} ${n1(cy)} ${n1(x2)} ${n1(y2)}`, fill: "none", stroke: o.stripeColor, "stroke-width": n1((i % 2 ? 4 : 9) * SHELL.shrink ** (a / 360)), "stroke-linecap": "round", opacity: i % 2 ? 0.55 : 0.85 }));
    }
    const shell = hinged(SHELL.x + 8, 214, [
      svg("path", { d: outline, fill: `url(#${ids.shell})` }),
      ...stripes,
      // The seam between the turns, over a soft shadow that rounds the tube.
      svg("path", { d: coilPath(352, 1500, 0.94), fill: "none", stroke: INK, "stroke-width": 9, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0.18 }),
      svg("path", { d: coilPath(352, 1500), fill: "none", stroke: INK, "stroke-width": 3.6, "stroke-linecap": "round", "stroke-linejoin": "round" }),
      svg("path", { d: coilPath(152, 226, 0.87), fill: "none", stroke: "#fff", "stroke-width": 8, "stroke-linecap": "round", opacity: 0.6 }),
      svg("path", { d: coilPath(240, 250, 0.87), fill: "none", stroke: "#fff", "stroke-width": 8, "stroke-linecap": "round", opacity: 0.6 }),
      svg("path", { d: outline, fill: "none", ...rim }),
      svg("path", { d: `M${n1(lipEnd[0])} ${n1(lipEnd[1])}${lip}`, fill: "none", stroke: INK, "stroke-width": 13, "stroke-linecap": "round" }),
      svg("path", { d: `M${n1(lipEnd[0])} ${n1(lipEnd[1])}${lip}`, fill: "none", stroke: lighter(o.shellColor, 45), "stroke-width": 6.5, "stroke-linecap": "round" }),
    ]);

    // --- Eye stalks: two jointed halves, so they can bend and telescope. They are
    // drawn twice, all outlines first, which hides the joints. ----------------------
    const stalk = (x: number, y: number, eye?: SVGElement) => {
      const width = eye ? 12 : 19, color = eye ? o.bodyColor : INK;
      const tube = (l: number) => svg("g", {}, [svg("path", { d: `M0 0V${-l}`, stroke: color, "stroke-width": width, "stroke-linecap": "round" }),
        ...(eye ? [svg("path", { d: `M-2.5 -3V${-l}`, stroke: "#fff", "stroke-width": 2.6, "stroke-linecap": "round", opacity: 0.45 })] : [])]);
      const low = tube(LOW), high = tube(HIGH);
      const level = svg("g", {}, eye ? [eye] : []);
      const tip = svg("g", {}, [svg("g", { transform: `translate(0 ${-HIGH})` }, [level])]);
      const bend = svg("g", {}, [high, tip]);
      const joint = svg("g", {}, [svg("g", { transform: `translate(0 ${-LOW})` }, [bend])]);
      const base = svg("g", {}, [low, joint]);
      return { el: svg("g", { transform: `translate(${x} ${y})` }, [base]), base, low, joint, bend, high, tip, level };
    };
    const eyeball = () => {
      const r = EYE, clip = nextId("snail-eye");
      const pupil = svg("g", {}, [svg("circle", { r: 9, fill: INK })]);
      const gaze = svg("g", {}, [
        svg("circle", { r: 15.5, fill: `url(#${ids.iris})`, stroke: darker(o.irisColor, 50), "stroke-width": 2 }),
        pupil,
        svg("circle", { cx: 5.5, cy: -6.5, r: 5, fill: "#fff" }),
        svg("circle", { cx: -6, cy: 6, r: 2.2, fill: "#fff", opacity: 0.85 }),
      ]);
      const seam = "M-34 7 Q0 33 34 7";
      const upper = svg("g", {}, [
        svg("path", { d: `${seam} V-40 H-34 Z`, fill: o.bodyColor }),
        svg("path", { d: "M-15 -13 Q-4 -20 9 -17", fill: "none", stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round", opacity: 0.5 }),
        svg("path", { d: seam, fill: "none", stroke: INK, "stroke-width": 4.5 }),
      ]);
      const lower = svg("g", {}, [svg("path", { d: `${seam} V40 H-34 Z`, fill: darker(o.bodyColor, 8) })]);
      const crease = svg("path", { d: "M-23 11 Q0 29 23 11 M-15 17 l-6 9 M0 20 v11 M15 17 l6 9", fill: "none", stroke: INK, "stroke-width": 4.5, "stroke-linecap": "round", opacity: 0 });
      const ball = svg("g", {}, [
        svg("circle", { r: r + 4.5, fill: o.bodyColor, stroke: INK, "stroke-width": 3.6 }),
        svg("clipPath", { id: clip }, [svg("circle", { r })]),
        svg("circle", { r, fill: "#fffdf5" }),
        svg("g", { "clip-path": `url(#${clip})` }, [gaze, svg("ellipse", { cy: -r + 2, rx: r, ry: 9, fill: INK, opacity: 0.14 }), lower, upper]),
        svg("circle", { r, fill: "none", stroke: INK, "stroke-width": 2.4 }),
        crease,
      ]);
      return { ball, gaze, pupil, upper, lower, crease };
    };
    // Both feet of the stalks sit on the crown of the head.
    const stalks = [{ x: 290, y: 146, lean: -15, bend: -5 }, { x: 318, y: 148, lean: 17, bend: 9 }].map((p) => {
      const eye = eyeball();
      return { ...p, eye, under: stalk(p.x, p.y), over: stalk(p.x, p.y, eye.ball) };
    });
    const feelers = [[331, 178, 28], [318, 184, 12]].map(([x, y, r]) => hinged(x, y, [svg("g", { transform: `translate(${x} ${y}) rotate(${90 + r})` }, [
      svg("path", { d: "M0 0V-20", stroke: INK, "stroke-width": 14, "stroke-linecap": "round" }), svg("path", { d: "M0 0V-20", stroke: o.bodyColor, "stroke-width": 7.5, "stroke-linecap": "round" }),
    ])]));

    // --- Body. -------------------------------------------------------------------
    const neck = "M238 236 C256 216 262 188 266 166 C270 142 288 130 308 131 C333 133 347 153 341 174 C336 191 322 197 324 217";
    const front = hinged(268, 236, [
      ...stalks.map((k) => k.under.el),
      ...feelers.map((f) => f.el),
      svg("path", { d: `${neck} L318 238 Z`, fill: `url(#${ids.body})` }),
      svg("path", { d: neck, fill: "none", ...rim }),
      svg("path", { d: "M274 172 C270 192 264 208 256 220", fill: "none", stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", opacity: 0.45 }),
      svg("ellipse", { cx: 294, cy: 174, rx: 9, ry: 6, fill: "#f0567a", opacity: 0.42 }),
      svg("path", { d: "M307 176 Q318 188 331 176", fill: "none", stroke: INK, "stroke-width": 3.8, "stroke-linecap": "round" }),
      ...stalks.map((k) => k.over.el),
    ]);
    const foot = hinged(166, H, [
      svg("path", { d: "M14 247 C58 240 88 216 132 212 L300 212 C324 214 352 226 355 240 Q356 247 346 247 Z", fill: `url(#${ids.body})`, ...rim }),
      svg("path", { d: "M44 241 q14 -7 28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0", fill: "none", stroke: darker(o.bodyColor, 38), "stroke-width": 3, "stroke-linecap": "round", opacity: 0.6 }),
    ]);
    const animal = svg("g", {}, [foot.el, front.el, shell.el]);
    const rider = hinge(svg("g", {}, [animal]), 196, 250);

    // --- Where it comes from, and the trail over that distance. ---------------------
    const edge = o.side === "center" ? 0 : Math.max(screen * 0.02, Math.min(screen * 0.15, (screen - size) / 2));
    const journey = o.side === "center" ? 250 : W + edge / px + 20;
    const PIECES = 9;
    const wet = o.trail ? Array.from({ length: PIECES }, (_, i) => {
      const step = journey / PIECES, x = 40 - journey + (i + 0.5) * step;
      // Neighbours share their end points, so the pieces read as one ribbon.
      const top = `M${n1(x - step / 2)} 243q${n1(step / 4)} -3 ${n1(step / 2)} 0t${n1(step / 2)} 0`;
      const el = svg("g", { opacity: 0 }, [
        svg("path", { d: `${top}V252H${n1(x - step / 2 - 0.6)}V243Z`, fill: `url(#${ids.trail})` }),
        svg("path", { d: top, fill: "none", stroke: darker(o.trailColor, 38), "stroke-width": 1.8, "stroke-linecap": "round" }),
        svg("path", { d: `M${n1(x - step * 0.3)} 246.5H${n1(x + step * (i % 2 ? 0.05 : 0.2))}`, stroke: "#fff", "stroke-width": 2.4, "stroke-linecap": "round" }),
      ]);
      return { el, x, i };
    }) : [];
    const sparkles = reducedMotion ? [] : wet.filter((w) => w.i % 2 === 1).map((w, i) => {
      const star = svg("g", { opacity: 0 }, [svg("path", { d: starPath(12, 12, 1.8), fill: "#fff", stroke: darker(o.trailColor, 45), "stroke-width": 1.8, "stroke-linejoin": "round" })]);
      return { star, w, el: svg("g", { transform: `translate(${n1(w.x)} ${230 - (i % 2) * 12})` }, [star]) };
    });

    const flip = o.side === "right" ? `translate(${W} 0) scale(-1 1)` : "";
    const art = svg("svg", { viewBox: `0 0 ${W} ${H}` }, [
      svg("defs", {}, [
        gradient(ids.body, [[0, lighter(o.bodyColor, 22)], [0.5, o.bodyColor], [1, darker(o.bodyColor, 20)]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
        gradient(ids.shell, [[0, darker(o.shellColor, 24)], [0.45, lighter(o.shellColor, 10)], [0.8, o.shellColor], [1, darker(o.shellColor, 34)]], { cx: "52%", cy: "46%", r: "58%" }),
        gradient(ids.iris, [[0, lighter(o.irisColor, 40)], [1, o.irisColor]]),
        gradient(ids.trail, [[0, lighter(o.trailColor, 45)], [1, o.trailColor]], { x1: 0, x2: 0, y1: 0, y2: 1 }),
      ]),
      svg("g", flip ? { transform: flip } : {}, [...wet.map((w) => w.el), rider, ...sparkles.map((k) => k.el)]),
    ]);
    art.style.width = `${size}px`;
    pinBottom(art, o.side, `${edge}px`);
    s.add(art);

    // --- Timeline (ms at speed 1). ----------------------------------------------
    const STOP = t(1080), PEER = t(1240);
    const bs = s.beats(t(2130), o.blinks, { close: 170, hold: 270, open: 430, gap: 260 });
    const last = bs[bs.length - 1];
    const TUCK = last.done + t(260), HID = TUCK + t(330), DROP = HID + t(190);
    const total = DROP + t(420);

    if (reducedMotion) {
      for (const k of stalks) for (const c of [k.under, k.over]) {
        c.base.style.transform = `rotate(${k.lean}deg)`;
        c.bend.style.transform = `rotate(${k.bend}deg)`;
        c.level.style.transform = `rotate(${n1(-0.75 * (k.lean + k.bend))}deg)`;
      }
      const calm = s.beats(t(900), o.blinks, { close: 220, hold: 320, open: 300, gap: 300 });
      const leave = calm[calm.length - 1].done + t(400);
      for (const { eye } of stalks) for (const el of [eye.upper, eye.lower, eye.crease]) {
        animate(el, whileShut(calm));
      }
      for (const w of wet) w.el.setAttribute("opacity", "1");
      animate(art, fadeTrack(t(350), leave, leave + t(350)));
      await s.run(leave + t(350));
      return;
    }

    // Three glides, each a push and a coast. From the middle it climbs over the edge.
    const glide: [number, number][] = [[0, 1], [t(360), 0.62], [t(720), 0.27], [STOP, 0]];
    const climb = o.side === "center";
    const at = (f: number): Keyframe => {
      const deep = climb ? Math.max(0, f - 0.27) / 0.73 : 0;
      return { transform: `translate(${n1(-journey * f)}px, ${n1(deep * 270)}px) rotate(${n1(-26 * Math.min(1, deep * 1.6))}deg)` };
    };
    animate(rider, [
      ...glide.map(([ms, f], i): Key => [ms, at(f), i === 2 ? EASE.out : "cubic-bezier(.45,.1,.55,.9)"]),
      [DROP, at(0), EASE.in], [total, { transform: "translate(0px, 260px) rotate(0deg)" }],
    ]);

    const sq = (sx: number, sy = 1, r = 0): Keyframe => ({ transform: `rotate(${r}deg) scale(${sx}, ${sy})` });
    // Foot: stretches on each push, gathers on each coast.
    const footKeys: Key[] = [];
    for (const [ms] of glide.slice(0, 3)) footKeys.push([ms, sq(0.95, 1.06), EASE.inOut], [ms + t(180), sq(1.07, 0.92), EASE.inOut]);
    footKeys.push([STOP, sq(0.95, 1.06), EASE.back], [STOP + t(200), sq(1)]);
    for (const b of bs) footKeys.push([b.at, sq(1), EASE.inOut], [b.shut + t(50), sq(0.95, 1.03)], [b.reopen, sq(0.95, 1.03), EASE.back], [b.done, sq(1)]);
    footKeys.push([TUCK + t(90), sq(1.03), EASE.in], [HID, sq(0.3, 0.4)]);
    animate(foot.move, footKeys);
    animate(foot.el, [[HID - t(25), { opacity: 1 }], [HID, { opacity: 0 }]]);

    // Shell: heavy, so it lags, tips back on each push and rolls forward on the stop.
    // Left on its own at the end, it plops down onto the edge.
    const roll = (sx: number, sy = 1, r = 0, y = 0): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg) scale(${sx}, ${sy})` });
    const shellKeys: Key[] = [];
    glide.slice(0, 3).forEach(([ms]) => shellKeys.push([ms + t(40), roll(1, 1, 3), EASE.inOut], [ms + t(220), roll(1.01, 0.985, -5), EASE.inOut]));
    shellKeys.push([STOP + t(50), roll(1.02, 0.98, 8), EASE.inOut], [STOP + t(230), roll(1, 1, -3), EASE.inOut], [STOP + t(400), roll(1, 1, 0)]);
    for (const b of bs) shellKeys.push([b.at - t(120), roll(1), EASE.inOut], [b.at, roll(0.985, 1.02, 1.5), EASE.close], [b.shut + t(60), roll(1.035, 0.955, -3)], [b.reopen, roll(1.035, 0.955, -3), EASE.out], [b.reopen + t(140), roll(0.975, 1.035, 3), EASE.inOut], [b.reopen + t(290), roll(1.01, 0.99, -1.5), EASE.inOut], [b.done, roll(1)]);
    shellKeys.push(
      [TUCK + t(120), roll(1), EASE.inOut], [HID - t(60), roll(1.02, 0.98, -7), EASE.in], [HID + t(30), roll(1.05, 0.93, 0, 30), EASE.out], [HID + t(110), roll(0.98, 1.03, 6, 24), EASE.inOut], [DROP, roll(1, 1, -4, 30)],
    );
    animate(shell.move, shellKeys);

    // Head and neck: lead the glide, rear up to look, slip into the shell at the end.
    const pose = (x: number, y: number, r: number, k = 1): Keyframe => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${k})` });
    const frontKeys: Key[] = [];
    glide.slice(0, 3).forEach(([ms]) => frontKeys.push([ms, pose(-5, 0, 0), EASE.inOut], [ms + t(170), pose(9, 1, 5), EASE.inOut]));
    frontKeys.push([STOP, pose(3, 0, 6), EASE.inOut], [STOP + t(170), pose(-4, 0, -5), EASE.inOut], [PEER + t(180), pose(2, 0, 1), EASE.inOut], [PEER + t(480), pose(0, 0, -3), EASE.inOut], [PEER + t(760), pose(0, 0, 0)]);
    for (const b of bs) frontKeys.push([b.at - t(150), pose(0, 0, 0), EASE.inOut], [b.at, pose(1, 0, 2, 1.03), EASE.close], [b.shut + t(50), pose(-8, 3, -4, 0.95)], [b.reopen, pose(-8, 3, -4, 0.95), EASE.out], [b.reopen + t(150), pose(4, -1, 4, 1.03), EASE.inOut], [b.reopen + t(300), pose(-1, 0, -1), EASE.inOut], [b.done, pose(0, 0, 0)]);
    frontKeys.push([TUCK, pose(0, 0, 0), EASE.inOut], [TUCK + t(110), pose(6, 0, 3), EASE.in], [HID, pose(-92, -14, -16, 0.42)]);
    animate(front.move, frontKeys);
    feelers.forEach((f, i) => {
      const r = (d: number): Keyframe => ({ transform: `rotate(${d}deg)` });
      const keys: Key[] = [];
      for (let ms = 0, j = i; ms < TUCK; ms += t(210), j++) keys.push([ms, r(j % 2 ? 16 : -10), EASE.inOut]);
      animate(f.move, keys);
    });

    // Stalks. Each pose: [ms, lean of the base, bend of the upper half, length, easing].
    stalks.forEach((k, i) => {
      const side = i ? 1 : -1, w = i * t(35);
      const poses: [number, number, number, number, string?][] = [];
      // Dragged behind on every push, flung forward by the stop.
      glide.slice(0, 3).forEach(([ms]) => poses.push([ms + w, 6, 8, 0.94, EASE.inOut], [ms + t(190) + w, -13, -20, 1.03, EASE.inOut]));
      poses.push(
        [STOP + t(30) + w, 16, 12, 0.98, EASE.inOut], [STOP + t(130) + w, 11, 26, 1, EASE.inOut], [STOP + t(290) + w, -8, -14, 1, EASE.inOut],
        // Peers: one eye up and one down, then the other way round.
        [PEER + t(230) + w, side * 3 - 2, side * 5, i ? 0.72 : 1.2, EASE.inOut], [PEER + t(380) + w, side * 3 - 2, side * 5, i ? 0.72 : 1.2, EASE.inOut],
        [PEER + t(610) + w, side * 4 + 1, 0, i ? 1.22 : 0.74, EASE.inOut], [PEER + t(710) + w, side * 4 + 1, 0, i ? 1.22 : 0.74, EASE.inOut],
      );
      for (const b of bs) {
        const ring = b.done - b.reopen;
        poses.push(
          [b.at - t(20), side * -3, side * -2, 1.16, EASE.close], [b.shut + t(40), side * 24, side * 4, 0.42], [b.reopen, side * 27, side * 4, 0.38, EASE.out],
          [b.reopen + ring * 0.36, side * -5, side * -12, 1.34, EASE.inOut], [b.reopen + ring * 0.58, side * 6, side * 18, 0.88, EASE.inOut],
          [b.reopen + ring * 0.8, side * -2, side * -10, 1.08, EASE.inOut], [b.done, side * 1, side * 5, 0.98, EASE.inOut], [b.done + t(110), 0, 0, 1],
        );
      }
      poses.push([TUCK, 0, 0, 1, EASE.inOut], [TUCK + t(70) + w, 0, side * 4, 1.1, EASE.in], [TUCK + t(230) + w, 8, 4, 0.22]);
      const turn = (rest: number, d: number): Keyframe => ({ transform: `rotate(${n1(rest + d)}deg)` });
      for (const c of [k.under, k.over]) {
        animate(c.base, poses.map(([ms, a, , , e]): Key => [ms, turn(k.lean, a), e]));
        animate(c.bend, poses.map(([ms, , b, , e]): Key => [ms, turn(k.bend, b), e]));
        // Tube and what sits on it share times and easings, so they never come apart.
        for (const [tube, rest, l] of [[c.low, c.joint, LOW], [c.high, c.tip, HIGH]] as const) {
          animate(tube, poses.map(([ms, , , len, e]): Key => [ms, { transform: `scaleY(${len})` }, e]));
          animate(rest, poses.map(([ms, , , len, e]): Key => [ms, { transform: `translateY(${n1((1 - len) * l)}px)` }, e]));
        }
      }

      // The eye itself stays nearly upright, however far its stalk leans.
      animate(k.over.level, poses.map(([ms, a, b, , e]): Key => [ms, turn(0, -0.75 * (k.lean + a + k.bend + b)), e]));

      const lid = (y: number): Keyframe => ({ transform: `translateY(${y}px)` });
      const REST = -40, WIDE = -52;
      const up: Key[] = [[0, lid(-24)], [STOP, lid(-24), EASE.inOut], [STOP + t(130), lid(WIDE), EASE.inOut], [PEER + t(200), lid(REST)]];
      const low: Key[] = [[0, lid(34)]];
      const crease: Key[] = [[0, { opacity: 0 }], ...whileShut(bs, (b) => b.shut - t(35), (b) => b.reopen + t(50))];
      const ball: Key[] = [[STOP, sq(1), EASE.inOut], [STOP + t(130), sq(1.06, 1.06), EASE.inOut], [PEER + t(200), sq(1)]];
      for (const b of bs) {
        up.push([b.at, lid(REST), EASE.close], [b.shut, lid(0)], [b.reopen, lid(0), EASE.open], [b.reopen + t(230), lid(WIDE), EASE.inOut], [b.done, lid(REST)]);
        low.push([b.at, lid(34), EASE.close], [b.shut, lid(0)], [b.reopen, lid(0), EASE.open], [b.reopen + t(200), lid(34)]);
        ball.push([b.at, sq(1), EASE.close], [b.shut + t(40), sq(1.1, 0.88)], [b.reopen, sq(1.1, 0.88), EASE.out], [b.reopen + t(150), sq(0.92, 1.12), EASE.inOut], [b.reopen + t(290), sq(1.04, 0.97), EASE.inOut], [b.done, sq(1)]);
      }
      up.push([TUCK, lid(REST), EASE.in], [TUCK + t(200), lid(0)]);
      low.push([TUCK, lid(34), EASE.in], [TUCK + t(200), lid(0)]);
      animate(k.eye.upper, up);
      animate(k.eye.lower, low);
      animate(k.eye.crease, crease);
      animate(k.eye.ball, ball);

      const look = (x: number, y = 0): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
      animate(k.eye.gaze, [
        [0, look(8, 1)], [STOP + t(60), look(8, 1), EASE.out], [STOP + t(200), look(0)], [PEER + t(180), look(0), EASE.out], [PEER + t(290), look(-7, i ? -3 : 3)],
        [PEER + t(480), look(-7, i ? -3 : 3), EASE.out], [PEER + t(600), look(7, i ? 3 : -3)], [PEER + t(730), look(7, i ? 3 : -3), EASE.out], [PEER + t(830), look(0)],
      ]);
      const grow = (v: number): Keyframe => ({ transform: `scale(${v})` });
      animate(k.eye.pupil, [[STOP, grow(0.85), EASE.back], [STOP + t(200), grow(1.15), EASE.inOut], [PEER + t(800), grow(1)],
        ...bs.flatMap((b): Key[] => [[b.reopen, grow(1), EASE.back], [b.reopen + t(180), grow(1.35), EASE.inOut], [b.done, grow(1.1)]])]);
    });

    // The trail appears as the tail leaves it and dries up from the far end.
    const passed = (f: number) => {
      for (let i = 1; i < glide.length; i++) if (f >= glide[i][1]) {
        const [a, b] = [glide[i - 1], glide[i]];
        return a[0] + ((a[1] - f) / (a[1] - b[1])) * (b[0] - a[0]);
      }
      return STOP;
    };
    for (const w of wet) {
      const on = passed(1 - (w.i + 0.6) / PIECES) + t(20);
      const dry = PEER + t(500) + (w.i / PIECES) * (TUCK - PEER - t(100));
      const hidden = climb && w.i < 2 ? 0 : 1; // still under the edge there
      animate(w.el, [[on, { opacity: 0 }, EASE.out], [on + t(120), { opacity: hidden }], [dry, { opacity: hidden }, EASE.inOut], [dry + t(420), { opacity: 0 }]]);
    }
    sparkles.forEach(({ star, w }, i) => {
      const on = STOP + t(60 + i * 170);
      const k = (v: number, r: number, opacity: number): Keyframe => ({ transform: `rotate(${r}deg) scale(${v})`, opacity });
      if (climb && w.i < 2) return;
      animate(star, [[on, k(0, 0, 0), EASE.back], [on + t(170), k(1, 30, 1), EASE.inOut], [on + t(440), k(0, 80, 0)]]);
    });
    await s.run(total);
  },
};
