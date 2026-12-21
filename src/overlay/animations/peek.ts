import type { BlinkAnimation } from "./types";
import { EASE, NATURAL, Scene, blinkTrack, clamp, fadeTrack, glanceTrack, inked, nextId, pinBottom, pivot, shutTrack, sizeMenu, svg, type Key } from "./kit";
import "./peek.css";

export interface PeekOptions {
  /** Width in px. */
  size: number;
  blinks: number;
  /** Line color; a light outline under it keeps it readable on dark screens. */
  inkColor: string;
  outlineColor: string;
  /** Face fill. */
  faceColor: string;
  speed: number;
}

/**
 * The old "peeking over the wall" doodle: fingers grip the bottom edge, a
 * face pops up, looks around, blinks, and ducks back down.
 */
export const peek: BlinkAnimation<PeekOptions> = {
  id: "peek",
  name: "Peekaboo",
  defaults: { size: 300, blinks: 2, inkColor: "#2a1f33", outlineColor: "#f7f3fb", faceColor: "#f7f3fb", speed: 1 },
  menus: [sizeMenu("size", [190, 300, 440, 620])],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const { t, animate } = s;
    const stroke = (d: string, w = 3.5) => inked("path", { d }, w, o.inkColor, o.outlineColor);

    const pupils = svg("g", {}, [svg("circle", { cx: 104, cy: 84, r: 6, fill: o.inkColor }), svg("circle", { cx: 136, cy: 84, r: 6, fill: o.inkColor })]);
    const eyesOpen = pivot(svg("g", {}, [
      svg("circle", { cx: 104, cy: 82, r: 13, fill: "#fff", stroke: o.inkColor, "stroke-width": 3 }),
      svg("circle", { cx: 136, cy: 82, r: 13, fill: "#fff", stroke: o.inkColor, "stroke-width": 3 }),
      pupils,
    ]), "50% 50%");
    const eyesClosed = svg("g", { opacity: 0 }, [...stroke("M91 84 Q104 92 117 84"), ...stroke("M123 84 Q136 92 149 84")]);
    const brows = svg("g", {}, [...stroke("M93 62 Q104 56 115 61", 3), ...stroke("M125 61 Q136 56 147 62", 3)]);
    // The face sits behind the wall line and rises from below it.
    const face = pivot(svg("g", {}, [
      svg("path", { d: "M62 112 C62 40 178 40 178 112 Z", fill: o.faceColor }),
      ...stroke("M62 112 C62 40 178 40 178 112"),
      brows,
      eyesOpen,
      eyesClosed,
    ]), "50% 100%");
    const clip = nextId("peek");
    const nose = svg("g", {}, stroke("M120 90 C110 104 110 126 120 134 C130 126 130 104 120 90", 3.5));
    const hand = (x: number) => svg("g", {}, stroke(`M${x} 112 q4 -11 8 0 q4 -11 8 0 q4 -11 8 0`));
    const hands = [hand(26), hand(190)];
    const art = svg("svg", { viewBox: "0 0 240 140", class: "peek" }, [
      svg("defs", {}, [svg("clipPath", { id: clip }, [svg("rect", { x: 0, y: -40, width: 240, height: 152 })])]),
      svg("g", { "clip-path": `url(#${clip})` }, [face]),
      ...stroke("M8 112 H232", 3),
      nose,
      ...hands,
    ]);
    art.style.width = `${clamp(o.size, 80, 1000)}px`;
    pinBottom(art, "center");
    s.add(art);

    // Timeline (ms at speed 1).
    const RISE = t(260), UP = t(560), SETTLED = t(720), LOOK = t(800);
    const bs = s.beats(LOOK + t(760), o.blinks, { ...NATURAL, open: 240 });
    const LEAVE = bs[bs.length - 1].done + t(260);
    const total = LEAVE + t(560);

    animate(art, fadeTrack(t(120), total - t(120), total));
    animate(eyesClosed, shutTrack(bs));

    if (reducedMotion) {
      animate(eyesOpen, blinkTrack(bs, { opacity: 1 }, { opacity: 0 }));
    } else {
      // Fingers grab the edge, one hand after the other, and let go last.
      hands.forEach((h, i) => {
        const grab = i * t(90), drop = LEAVE + t(260) + i * t(70);
        animate(h, [
          [grab, { transform: "translateY(14px)", opacity: 0 }, EASE.back],
          [grab + t(200), { transform: "translateY(0)", opacity: 1 }],
          [drop, { transform: "translateY(0)", opacity: 1 }, EASE.in],
          [drop + t(180), { transform: "translateY(16px)", opacity: 0 }],
        ]);
      });

      // Face: stretches as it pops up, overshoots, squashes as it lands;
      // turns with the eyes; winds up, then ducks.
      const pose = (y: number, sx = 1, sy = 1, r = 0): Keyframe => ({ transform: `translateY(${y}px) rotate(${r}deg) scale(${sx}, ${sy})` });
      const look = (f: number) => LOOK + t(700) * f;
      animate(face, [
        [RISE, pose(76), EASE.out],
        [RISE + t(160), pose(20, 0.94, 1.1), EASE.out],
        [UP, pose(-8, 0.98, 1.04), EASE.inOut],
        [UP + t(80), pose(0, 1.05, 0.93), EASE.back],
        [SETTLED, pose(0)],
        [look(0.05), pose(0), EASE.inOut],
        [look(0.25), pose(0, 1, 1, -4)],
        [look(0.45), pose(0, 1, 1, -4), EASE.inOut],
        [look(0.7), pose(0, 1, 1, 4)],
        [look(0.85), pose(0, 1, 1, 4), EASE.inOut],
        [look(1), pose(0)],
        [LEAVE, pose(0), EASE.out],
        [LEAVE + t(140), pose(-7, 0.96, 1.06), EASE.in],
        [LEAVE + t(380), pose(80, 1.04, 0.92)],
      ]);
      // The nose pokes over the wall, so it moves with the face but outside its clip.
      animate(nose, [
        [RISE, { transform: "translateY(76px)", opacity: 0 }, EASE.out],
        [RISE + t(160), { transform: "translateY(20px)", opacity: 1 }, EASE.out],
        [UP, { transform: "translateY(-8px)", opacity: 1 }, EASE.inOut],
        [SETTLED, { transform: "translateY(0)", opacity: 1 }],
        [LEAVE, { transform: "translateY(0)", opacity: 1 }, EASE.out],
        [LEAVE + t(140), { transform: "translateY(-7px)", opacity: 1 }, EASE.in],
        [LEAVE + t(380), { transform: "translateY(80px)", opacity: 0 }],
      ]);
      // Pupils lead the head turn.
      animate(pupils, glanceTrack(LOOK, t(700), 6, EASE.out));
      // Brows jump up in surprise, then dip with every blink.
      const browKeys: Key[] = [
        [UP, { transform: "translateY(0)" }, EASE.back],
        [UP + t(140), { transform: "translateY(-4px)" }],
        [SETTLED + t(240), { transform: "translateY(-4px)" }, EASE.inOut],
        [LOOK + t(200), { transform: "translateY(0)" }],
      ];
      for (const b of bs) browKeys.push([b.at, { transform: "translateY(0)" }, EASE.close], [b.shut, { transform: "translateY(3px)" }], [b.reopen, { transform: "translateY(3px)" }, EASE.back], [b.done, { transform: "translateY(0)" }]);
      animate(brows, browKeys);
      // Blinks with squash and stretch.
      animate(eyesOpen, blinkTrack(
        bs,
        { transform: "scale(1, 1)", opacity: 1 },
        { transform: "scale(1.08, 0.1)", opacity: 0 },
        { transform: "scale(1, 0.85)", opacity: 1 },
        { transform: "scale(0.98, 1.08)", opacity: 1 },
      ));
    }
    await s.run(total);
  },
};
