import { eyeAnimation } from "../engine";
import { inked, svg } from "../../kit";

/** Big glossy oval eyes with shine dots and a blush; they close into a happy curve. */
export const cute = eyeAnimation({
  id: "cute-eyes",
  name: "Cute eyes",
  mode: "squash",
  haloColor: "rgba(18, 12, 24, 0.25)",
  defaults: { eyeColor: "#2a1f33", outlineColor: "#ffffff", blushColor: "rgba(255, 128, 160, 0.55)", heartShine: false },
  colors: [
    ["Midnight", { eyeColor: "#2a1f33", outlineColor: "#ffffff", blushColor: "rgba(255, 128, 160, 0.55)" }],
    ["Chocolate", { eyeColor: "#4b2917", outlineColor: "#fff8ec", blushColor: "rgba(255, 146, 104, 0.55)" }],
    ["Blueberry", { eyeColor: "#21408f", outlineColor: "#ffffff", blushColor: "rgba(126, 162, 255, 0.55)" }],
    ["Cherry", { eyeColor: "#93203f", outlineColor: "#fff5f7", blushColor: "rgba(255, 105, 138, 0.6)" }],
  ],
  build(o) {
    // The whole glossy eye drifts a little when it looks around.
    const pupil = svg("g", {}, [
      svg("ellipse", { cx: 40, cy: 40, rx: 17, ry: 23, fill: o.eyeColor, stroke: o.outlineColor, "stroke-width": 3 }),
      // The big shine can be a heart: smitten eyes.
      o.heartShine
        ? svg("path", { d: "M44 40 C32 31 34 21 40.5 21.5 C43 21.7 44 24 44 25.5 C44 24 45.5 21.7 48 21.5 C54.5 21 56 31 44 40 Z", fill: "#fff" })
        : svg("circle", { cx: 46.5, cy: 30, r: 6.5, fill: "#fff" }),
      svg("circle", { cx: 33, cy: 51, r: 3, fill: "#fff" }),
    ]);
    const open = svg("g", {}, [pupil]);
    const closed = svg("g", {}, inked("path", { d: "M22 42 Q40 60 58 42" }, 6.5, o.eyeColor, o.outlineColor, 4));
    const blush = svg("ellipse", { cx: 40, cy: 76, rx: 14, ry: 5.5, fill: o.blushColor });
    return { el: svg("svg", { viewBox: "0 0 80 86" }, [blush, open, closed]), open, closed, pupil, glance: 5 };
  },
});
