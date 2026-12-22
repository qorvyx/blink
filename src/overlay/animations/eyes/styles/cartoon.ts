import { eyeAnimation } from "../engine";
import { inked, nextId, segments, svg } from "../../kit";
import { ALMOND, CLOSED_CURVE, LOWER_LASHES, UPPER_LASHES } from "../shapes";

/** Almond eyes with lashes and a violet iris that looks around. */
export const cartoon = eyeAnimation({
  id: "eyes",
  name: "Cartoon eyes",
  mode: "squash",
  haloColor: "rgba(18, 12, 24, 0.4)",
  // `eyebrow` lifts and dips with the eye.
  defaults: { inkColor: "#f7f3fb", outlineColor: "#2a1f33", irisColor: "#7a5ca3", lashes: true, eyebrow: false },
  colors: [
    ["Violet", { inkColor: "#f7f3fb", outlineColor: "#2a1f33", irisColor: "#7a5ca3" }],
    ["Ocean", { inkColor: "#f3faff", outlineColor: "#12304a", irisColor: "#2680c2" }],
    ["Forest", { inkColor: "#f8fbf0", outlineColor: "#21351f", irisColor: "#4c9a3c" }],
    ["Hazel", { inkColor: "#fff8ec", outlineColor: "#3c2414", irisColor: "#b3691f" }],
  ],
  build(o) {
    const clip = nextId("cartoon");
    const pupil = svg("g", {}, [
      svg("circle", { cx: 60, cy: 40, r: 15, fill: o.irisColor }),
      svg("circle", { cx: 60, cy: 40, r: 7, fill: "#120d17" }),
      svg("circle", { cx: 65.5, cy: 34.5, r: 3.5, fill: "#fff" }),
    ]);
    const open = svg("g", {}, [
      svg("defs", {}, [svg("clipPath", { id: clip }, [svg("path", { d: ALMOND })])]),
      ...(o.lashes ? inked("path", { d: segments(UPPER_LASHES) }, 4, o.inkColor, o.outlineColor) : []),
      svg("path", { d: ALMOND, fill: o.inkColor }),
      svg("g", { "clip-path": `url(#${clip})` }, [pupil]),
      svg("path", { d: ALMOND, fill: "none", stroke: o.outlineColor, "stroke-width": 2.5, "stroke-linejoin": "round" }),
    ]);
    const closed = svg("g", {}, [
      ...inked("path", { d: CLOSED_CURVE + (o.lashes ? segments(LOWER_LASHES) : "") }, 4.5, o.inkColor, o.outlineColor),
    ]);
    const brow = o.eyebrow ? svg("g", {}, inked("path", { d: "M22 -4 Q56 -24 98 -5" }, 7, o.inkColor, o.outlineColor, 4)) : undefined;
    return { el: svg("svg", { viewBox: "0 0 120 80" }, [open, closed, ...(brow ? [brow] : [])]), open, closed, pupil, brow, glance: 13 };
  },
});
