import { eyeAnimation } from "../engine";
import { inked, svg } from "../../kit";

/** Big glossy oval eyes with shine dots and a blush; they close into a happy curve. */
export const cute = eyeAnimation({
  id: "cute-eyes",
  name: "Cute eyes",
  mode: "squash",
  haloColor: "rgba(18, 12, 24, 0.25)",
  defaults: { eyeColor: "#2a1f33", outlineColor: "#ffffff", blushColor: "rgba(255, 128, 160, 0.55)" },
  build(o) {
    // The whole glossy eye drifts a little when it looks around.
    const pupil = svg("g", {}, [
      svg("ellipse", { cx: 40, cy: 40, rx: 17, ry: 23, fill: o.eyeColor, stroke: o.outlineColor, "stroke-width": 3 }),
      svg("circle", { cx: 46.5, cy: 30, r: 6.5, fill: "#fff" }),
      svg("circle", { cx: 33, cy: 51, r: 3, fill: "#fff" }),
    ]);
    const open = svg("g", {}, [pupil]);
    const closed = svg("g", {}, inked("path", { d: "M22 42 Q40 60 58 42" }, 6.5, o.eyeColor, o.outlineColor, 4));
    const blush = svg("ellipse", { cx: 40, cy: 76, rx: 14, ry: 5.5, fill: o.blushColor });
    return { el: svg("svg", { viewBox: "0 0 80 86" }, [blush, open, closed]), open, closed, pupil, glance: 5 };
  },
});
