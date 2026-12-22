import { eyeAnimation } from "../engine";
import { inked, nextId, segments, svg } from "../../kit";
import { CLOSED_CURVE, LOWER_LASHES, UPPER_LASHES } from "../shapes";

const SHAPE = "M8 40 Q60 2 112 40 Q60 78 8 40 Z";

/** A minimal line drawing: outline, iris ring and pupil, no lashes unless asked. */
export const line = eyeAnimation({
  id: "line-eyes",
  name: "Line eyes",
  mode: "squash",
  haloColor: "rgba(18, 12, 24, 0.3)",
  defaults: { inkColor: "#f7f3fb", outlineColor: "#2a1f33", lashes: false },
  colors: [
    ["White ink", { inkColor: "#f7f3fb", outlineColor: "#2a1f33" }],
    ["Black ink", { inkColor: "#221a2a", outlineColor: "#fbf9fd" }],
    ["Blueprint", { inkColor: "#dceeff", outlineColor: "#14469a" }],
    ["Gold", { inkColor: "#ffdf80", outlineColor: "#4b3207" }],
  ],
  build(o) {
    const clip = nextId("line");
    const pupil = svg("g", {}, [
      ...inked("circle", { cx: 60, cy: 40, r: 14 }, 3.5, o.inkColor, o.outlineColor),
      svg("circle", { cx: 60, cy: 40, r: 6, fill: o.inkColor, stroke: o.outlineColor, "stroke-width": 1.5 }),
    ]);
    const lashes = (lines: number[][]) => (o.lashes ? inked("path", { d: segments(lines) }, 3.5, o.inkColor, o.outlineColor) : []);
    const open = svg("g", {}, [
      ...lashes(UPPER_LASHES),
      svg("defs", {}, [svg("clipPath", { id: clip }, [svg("path", { d: SHAPE })])]),
      svg("g", { "clip-path": `url(#${clip})` }, [pupil]),
      ...inked("path", { d: SHAPE }, 3.5, o.inkColor, o.outlineColor),
    ]);
    const closed = svg("g", {}, [...lashes(LOWER_LASHES), ...inked("path", { d: CLOSED_CURVE }, 3.5, o.inkColor, o.outlineColor)]);
    return { el: svg("svg", { viewBox: "0 0 120 80" }, [open, closed]), open, closed, pupil, glance: 14 };
  },
});
