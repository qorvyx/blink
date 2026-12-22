import type { BlinkAnimation } from "./types";
import {
  EASE, Scene, blinkCount, choiceMenu, clamp, colorMenu, darker, fadeTrack, gradient, hinged, inked, mix, nextId,
  pinBottom, pivot, sideMenu, sizeMenu, svg, type Key,
} from "./kit";

export interface CatOptions {
  /** Which part of the bottom edge the cat rises from. */
  side: "left" | "center" | "right";
  /** Width in px. */
  size: number;
  /** Slow blinks per reminder (1–3). */
  blinks: number;
  furColor: string;
  /** Muzzle, blaze, chest and paws. */
  creamColor: string;
  eyeColor: string;
  /** The curve of the shut eye; must stand out from the fur. */
  closedEyeColor: string;
  /** Tabby markings on the head, back and tail. */
  stripes: boolean;
  /** A collar with a bell that swings. */
  collar: boolean;
  collarColor: string;
  /** Light rim around the cat so a dark cat shows on dark screens. */
  rimColor: string;
  speed: number;
}

// Drawing, in a 280×214 box centred on x = 120 (so it can be mirrored).
const HEAD =
  "M120 50 C160 50 190 66 194 104 C196 120 192 132 186 140 L202 147 L184 151 L196 161 L175 158 " +
  "C162 172 140 177 120 177 C100 177 78 172 65 158 L44 161 L56 151 L38 147 L54 140 " +
  "C48 132 44 120 46 104 C50 66 80 50 120 50 Z";
const MUZZLE =
  "M120 92 Q115 104 116 124 C106 120 92 126 94 141 C96 156 112 160 120 154 " +
  "C128 160 144 156 146 141 C148 126 134 120 124 124 Q125 104 120 92 Z";
const BODY = "M30 216 C32 172 68 150 120 150 C172 150 208 172 210 216 Z";
const TAIL = "M196 206 C228 202 246 176 238 146 C234 130 244 116 254 122";
const EAR = { left: "M56 86 L49 26 Q50 17 58 20 L104 56 Z", right: "M184 86 L191 26 Q190 17 182 20 L136 56 Z" };
const INNER_EAR = { left: "M61 74 L57 33 L92 58 Z", right: "M179 74 L183 33 L148 58 Z" };
const INK = "#16101c";

/**
 * A tuxedo cat rises from the bottom edge, notices you, and gives a slow
 * blink. Among cats a slow blink is a friendly signal, and people tend to
 * return it, which is exactly what this reminder wants.
 */
export const cat: BlinkAnimation<CatOptions> = {
  id: "cat",
  name: "Cat slow blink",
  defaults: {
    side: "right",
    size: 240,
    blinks: 1,
    furColor: "#2e2536",
    creamColor: "#f4eef6",
    eyeColor: "#e9c64a",
    closedEyeColor: "#f4eef6",
    stripes: false,
    collar: false,
    collarColor: "#d64550",
    rimColor: "rgba(247, 243, 251, 0.85)",
    speed: 1,
  },
  menus: [
    sizeMenu("size", [160, 240, 340, 480]),
    sideMenu(),
    choiceMenu("Collar", "collar", [["No collar", false], ["Collar with bell", true]]),
    colorMenu([
      ["Tuxedo", { furColor: "#2e2536", creamColor: "#f4eef6", eyeColor: "#e9c64a", closedEyeColor: "#f4eef6", rimColor: "rgba(247, 243, 251, 0.85)", stripes: false }],
      ["Ginger", { furColor: "#d47a2a", creamColor: "#fff3e2", eyeColor: "#9cc04c", closedEyeColor: "#4a2208", rimColor: "rgba(255, 246, 234, 0.9)", stripes: true }],
      ["Grey", { furColor: "#75808e", creamColor: "#eef1f4", eyeColor: "#f0a83a", closedEyeColor: "#ffffff", rimColor: "rgba(245, 248, 251, 0.9)", stripes: true }],
      ["White", { furColor: "#f1ece6", creamColor: "#ffffff", eyeColor: "#58aee2", closedEyeColor: "#4a3f47", rimColor: "rgba(98, 84, 94, 0.85)", stripes: false }],
    ]),
  ],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const n = blinkCount(o.blinks);
    const irisId = nextId("cat-iris");
    const fur = { fill: o.furColor, stroke: o.rimColor, "stroke-width": 3, "stroke-linejoin": "round" };

    // --- Eyes: lemon-shaped, tilted up at the outer corners. -----------------
    const iris = gradient(irisId, [[0, mix(o.eyeColor, "#fffee6", 80)], [0.55, o.eyeColor], [1, mix(o.eyeColor, "#672200", 50)]], { cx: "50%", cy: "45%", r: "60%" });
    const eye = (cx: number, tilt: number) => {
      const cy = 108;
      const clip = nextId("cat-eye");
      const pupil = pivot(svg("ellipse", { cx, cy, rx: 3.4, ry: 12, fill: INK }));
      const upper = pivot(svg("rect", { x: cx - 24, y: cy - 20, width: 48, height: 35, fill: o.furColor }), "50% 0");
      const lower = pivot(svg("rect", { x: cx - 24, y: cy, width: 48, height: 18, fill: o.furColor }), "50% 100%");
      const closed = svg("path", {
        d: `M${cx - 18} ${cy + 1} Q${cx} ${cy + 12} ${cx + 18} ${cy + 1}`,
        fill: "none", stroke: o.closedEyeColor, "stroke-width": 3.2, "stroke-linecap": "round", opacity: 0,
      });
      // Dark "eyeliner": defines the open eye and hides the clip's soft edge.
      const liner = svg("ellipse", { cx, cy, rx: 18, ry: 14, fill: "none", stroke: INK, "stroke-width": 2.4 });
      const g = svg("g", { transform: `rotate(${tilt} ${cx} ${cy})` }, [
        svg("clipPath", { id: clip }, [svg("ellipse", { cx, cy, rx: 18, ry: 14 })]),
        svg("g", { "clip-path": `url(#${clip})` }, [
          svg("ellipse", { cx, cy, rx: 18, ry: 14, fill: `url(#${irisId})` }),
          pupil,
          svg("circle", { cx: cx + 6, cy: cy - 5, r: 3, fill: "#fff" }),
          svg("circle", { cx: cx - 6, cy: cy + 5, r: 1.3, fill: "#fff", opacity: 0.8 }),
          upper,
          lower,
        ]),
        liner,
        closed,
      ]);
      return { g, pupil, upper, lower, closed, liner };
    };
    const eyes = [eye(88, 10), eye(152, -10)];

    // --- Head parts. -----------------------------------------------------------
    const ear = (side: "left" | "right") =>
      pivot(svg("g", {}, [
        svg("path", { d: EAR[side], ...fur }),
        svg("path", { d: INNER_EAR[side], fill: "#e7a3b8", opacity: 0.6 }),
      ]), side === "left" ? "70% 100%" : "30% 100%");
    const ears = [ear("left"), ear("right")];
    const whiskers = (side: "left" | "right") => {
      const d = side === "left"
        ? "M97 140 L48 130 M97 145 L46 147 M99 150 L52 161"
        : "M143 140 L192 130 M143 145 L194 147 M141 150 L188 161";
      return pivot(svg("path", { d, fill: "none", stroke: o.rimColor, "stroke-width": 1.6, "stroke-linecap": "round" }),
        side === "left" ? "100% 50%" : "0% 50%");
    };
    const whiskerPair = [whiskers("left"), whiskers("right")];
    const markings = (d: string, width: number) =>
      o.stripes ? [svg("path", { d, fill: "none", stroke: darker(o.furColor, 34), "stroke-width": width, "stroke-linecap": "round" })] : [];
    const head = pivot(svg("g", {}, [
      ...ears,
      svg("path", { d: HEAD, ...fur }),
      ...markings("M120 55 V76 M106 56 Q105 68 110 78 M134 56 Q135 68 130 78 M52 112 Q60 113 65 117 M51 127 Q59 126 65 128 M188 112 Q180 113 175 117 M189 127 Q181 126 175 128", 5),
      svg("path", { d: MUZZLE, fill: o.creamColor }),
      ...eyes.map((e) => e.g),
      svg("path", { d: "M113 134 Q120 130 127 134 Q123 142 120 142 Q117 142 113 134 Z", fill: "#e48aa6" }),
      svg("path", { d: "M120 142 Q117 150 110 148 M120 142 Q123 150 130 148", fill: "none", stroke: INK, "stroke-width": 2, "stroke-linecap": "round" }),
      ...whiskerPair,
    ]), "50% 100%");

    // --- Body, paws and tail. ---------------------------------------------------
    const tail = pivot(svg("g", {}, [
      ...inked("path", { d: TAIL }, 12, o.furColor, o.rimColor, 5),
      ...markings("M224 185 l8 9 M236 170 l11 5 M234 152 l12 -2 M236 133 l10 5", 4.5),
    ]), "0% 100%");
    const paw = (cx: number) =>
      pivot(svg("g", {}, [
        svg("ellipse", { cx, cy: 205, rx: 21, ry: 12, fill: o.creamColor, stroke: o.rimColor, "stroke-width": 2 }),
        svg("path", { d: `M${cx - 7} 197 v7 M${cx} 196 v8 M${cx + 7} 197 v7`, stroke: "#b8a9c2", "stroke-width": 1.6, "stroke-linecap": "round" }),
      ]), "50% 100%");
    const paws = [paw(86), paw(154)];

    const bell = hinged(120, 189, [
      svg("circle", { cx: 120, cy: 196, r: 7, fill: "#f2c14e", stroke: "#7a5312", "stroke-width": 1.8 }),
      svg("path", { d: "M114 196 H126 M120 197 V202", stroke: "#7a5312", "stroke-width": 1.8, "stroke-linecap": "round" }),
      svg("circle", { cx: 117.5, cy: 192.5, r: 1.6, fill: "#fff" }),
    ]);
    const collar = o.collar ? [
      ...inked("path", { d: "M76 172 Q120 202 164 172" }, 7.5, o.collarColor, darker(o.collarColor, 50), 3),
      bell.el,
    ] : [];

    const mirror = o.side === "right"; // the tail points toward the middle of the screen
    const art = svg("svg", { viewBox: "-20 0 280 214" }, [
      svg("defs", {}, [iris]),
      svg("g", mirror ? { transform: "translate(240 0) scale(-1 1)" } : {}, [
        tail,
        svg("path", { d: BODY, ...fur }),
        ...markings("M42 184 Q54 188 66 184 M36 200 Q48 204 62 200 M198 184 Q186 188 174 184 M204 200 Q192 204 178 200", 5),
        svg("ellipse", { cx: 120, cy: 204, rx: 34, ry: 40, fill: o.creamColor }),
        ...collar,
        head,
        ...paws,
      ]),
    ]);
    art.style.width = `${clamp(o.size, 60, 900)}px`;
    pinBottom(art, o.side);
    s.add(art);

    // --- Timeline (ms at speed 1). ----------------------------------------------
    const LAND = t(470), SETTLED = t(650), NOTICE = t(720), START = t(1150);
    // One slow blink: squint, close, hold, half open, open.
    const CYCLE = { squint: 350, squintHold: 150, close: 330, shut: 420, half: 380, halfHold: 120, open: 260, gap: 160 };
    const cycleLen = t(Object.values(CYCLE).reduce((a, b) => a + b, 0));
    const blinks = Array.from({ length: n }, (_, i) => {
      let at = START + i * cycleLen;
      const mark = (ms: number) => (at += t(ms));
      const b = { start: at, squinted: mark(CYCLE.squint), closing: mark(CYCLE.squintHold), shut: mark(CYCLE.close) };
      return { ...b, opening: mark(CYCLE.shut), half: mark(CYCLE.half), finishing: mark(CYCLE.halfHold), open: mark(CYCLE.open) };
    });
    const LEAVE = blinks[n - 1].open + t(250);
    const total = LEAVE + t(560);

    // Rise with an overshoot, sink away after a little wind-up.
    animate(art, reducedMotion
      ? fadeTrack(SETTLED, LEAVE, total)
      : [
          [0, { transform: "translateY(105%)" }, EASE.out],
          [LAND, { transform: "translateY(-4%)" }, EASE.inOut],
          [SETTLED, { transform: "translateY(0)" }],
          [LEAVE, { transform: "translateY(0)" }, EASE.out],
          [LEAVE + t(150), { transform: "translateY(-3%)" }, EASE.in],
          [total, { transform: "translateY(105%)" }],
        ]);

    // Lids: squint, close, half open, open — the slow blink itself.
    for (const e of eyes) {
      const up: Key[] = [[0, { transform: "scaleY(0)" }]];
      const low: Key[] = [[0, { transform: "scaleY(0)" }]];
      const shut: Key[] = [[0, { opacity: 0 }]];
      for (const b of blinks) {
        up.push(
          [b.start, { transform: "scaleY(0)" }, EASE.inOut],
          [b.squinted, { transform: "scaleY(0.42)" }],
          [b.closing, { transform: "scaleY(0.42)" }, EASE.inOut],
          [b.shut, { transform: "scaleY(1)" }],
          [b.opening, { transform: "scaleY(1)" }, EASE.out],
          [b.half, { transform: "scaleY(0.38)" }],
          [b.finishing, { transform: "scaleY(0.38)" }, EASE.out],
          [b.open, { transform: "scaleY(0)" }],
        );
        low.push(
          [b.start, { transform: "scaleY(0)" }, EASE.inOut],
          [b.squinted, { transform: "scaleY(0.32)" }],
          [b.finishing, { transform: "scaleY(0.3)" }, EASE.out],
          [b.open, { transform: "scaleY(0)" }],
        );
        shut.push(
          [b.shut - t(120), { opacity: 0 }],
          [b.shut, { opacity: 1 }],
          [b.opening, { opacity: 1 }],
          [b.opening + t(140), { opacity: 0 }],
        );
      }
      animate(e.upper, up);
      animate(e.lower, low);
      animate(e.closed, shut);
      // On light fur an outline left around a shut eye would look like spectacles.
      animate(e.liner, shut.map(([ms, k, ease]): Key => [ms, { opacity: k.opacity === 1 ? 0 : 1 }, ease]));
    }

    if (!reducedMotion) {
      // Landing squash, then a content tilt while the eyes are shut.
      const pose = (r: number, sx: number, sy: number): Keyframe => ({ transform: `rotate(${r}deg) scale(${sx}, ${sy})` });
      const headKeys: Key[] = [
        [LAND, pose(0, 1, 1), EASE.out],
        [LAND + t(90), pose(0, 1.04, 0.94), EASE.back],
        [SETTLED + t(60), pose(0, 1, 1)],
      ];
      for (const b of blinks) {
        headKeys.push(
          [b.closing, pose(0, 1, 1), EASE.inOut],
          [b.shut + t(80), pose(-6, 1, 1)],
          [b.opening, pose(-6, 1, 1), EASE.inOut],
          [b.finishing, pose(0, 1, 1)],
        );
      }
      animate(head, headKeys);

      // Pupils widen when the cat notices you, and relax as it squints.
      for (const e of eyes) {
        const pupil: Key[] = [
          [0, { transform: "scaleX(1)" }],
          [NOTICE, { transform: "scaleX(1)" }, EASE.back],
          [NOTICE + t(220), { transform: "scaleX(2.5)" }],
        ];
        for (const b of blinks) pupil.push([b.start, { transform: "scaleX(2.5)" }, EASE.inOut], [b.closing, { transform: "scaleX(1.7)" }]);
        animate(e.pupil, pupil);
      }

      // Ears: flick from the landing, one twitch, and drag behind on the way down.
      ears.forEach((ear, i) => {
        const dir = i === 0 ? -1 : 1;
        const keys: Key[] = [
          [LAND, { transform: "rotate(0deg)" }, EASE.out],
          [LAND + t(90), { transform: `rotate(${dir * 12}deg)` }, EASE.back],
          [SETTLED + t(80), { transform: "rotate(0deg)" }],
          [LEAVE + t(150), { transform: "rotate(0deg)" }, EASE.out],
          [LEAVE + t(320), { transform: `rotate(${-dir * 10}deg)` }],
        ];
        if (i === 0) {
          const tw = NOTICE + t(260);
          keys.push(
            [tw, { transform: "rotate(0deg)" }, EASE.out],
            [tw + t(50), { transform: "rotate(-18deg)" }, EASE.inOut],
            [tw + t(110), { transform: "rotate(0deg)" }, EASE.out],
            [tw + t(160), { transform: "rotate(-13deg)" }, EASE.back],
            [tw + t(260), { transform: "rotate(0deg)" }],
          );
        }
        animate(ear, keys);
      });

      // Whiskers twitch as it notices you.
      whiskerPair.forEach((w, i) => {
        const r = i === 0 ? 7 : -7;
        const at = NOTICE + t(380);
        animate(w, [
          [at, { transform: "rotate(0deg)" }, EASE.out],
          [at + t(70), { transform: `rotate(${r}deg)` }, EASE.inOut],
          [at + t(150), { transform: `rotate(${-r * 0.5}deg)` }, EASE.back],
          [at + t(260), { transform: "rotate(0deg)" }],
        ]);
      });

      // Paws plop down one after the other.
      paws.forEach((p, i) => {
        const at = LAND - t(90) + i * t(90);
        animate(p, [
          [at, { transform: "translateY(26px) scaleY(1)", opacity: 0 }, EASE.back],
          [at + t(200), { transform: "translateY(0) scaleY(1)", opacity: 1 }, EASE.out],
          [at + t(260), { transform: "translateY(0) scaleY(0.88)", opacity: 1 }, EASE.back],
          [at + t(360), { transform: "translateY(0) scaleY(1)", opacity: 1 }],
        ]);
      });

      // The bell swings from the landing, and tinkles as the head tilts back up.
      const swing = (from: number, r: number): Key[] => [
        [from, { transform: "rotate(0deg)" }, EASE.out], [from + t(90), { transform: `rotate(${r}deg)` }, EASE.inOut],
        [from + t(240), { transform: `rotate(${-r * 0.7}deg)` }, EASE.inOut], [from + t(390), { transform: `rotate(${r * 0.35}deg)` }, EASE.inOut],
        [from + t(520), { transform: "rotate(0deg)" }],
      ];
      animate(bell.move, [...swing(LAND, 26), ...blinks.flatMap((b) => swing(b.opening, 18))]);

      // The tail swishes the whole time.
      const swish: Key[] = [[0, { transform: "rotate(-6deg)" }, EASE.inOut]];
      for (let at = t(420), i = 0; at < total; at += t(i % 2 ? 640 : 520), i++) {
        swish.push([at, { transform: `rotate(${i % 2 ? -7 : 11}deg)` }, EASE.inOut]);
      }
      animate(tail, swish);
    }

    await s.run(total);
  },
};
