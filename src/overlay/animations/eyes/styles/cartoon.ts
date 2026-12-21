import { eyeAnimation, type EyeStyle } from "../engine";
import { inked, nextId, segments, svg } from "../../kit";
import { ALMOND, CLOSED_CURVE, LOWER_LASHES, UPPER_LASHES } from "../shapes";

interface CartoonOptions {
  inkColor: string;
  outlineColor: string;
  irisColor: string;
}

/** Almond eyes with lashes and a violet iris that looks around. */
export const cartoonStyle: EyeStyle<CartoonOptions> = {
  id: "eyes",
  name: "Cartoon eyes",
  mode: "squash",
  haloColor: "rgba(18, 12, 24, 0.4)",
  defaults: { inkColor: "#f7f3fb", outlineColor: "#2a1f33", irisColor: "#7a5ca3" },
  build(o) {
    const clip = nextId("cartoon");
    const pupil = svg("g", {}, [
      svg("circle", { cx: 60, cy: 40, r: 15, fill: o.irisColor }),
      svg("circle", { cx: 60, cy: 40, r: 7, fill: "#120d17" }),
      svg("circle", { cx: 65.5, cy: 34.5, r: 3.5, fill: "#fff" }),
    ]);
    const open = svg("g", {}, [
      svg("defs", {}, [svg("clipPath", { id: clip }, [svg("path", { d: ALMOND })])]),
      ...inked("path", { d: segments(UPPER_LASHES) }, 4, o.inkColor, o.outlineColor),
      svg("path", { d: ALMOND, fill: o.inkColor }),
      svg("g", { "clip-path": `url(#${clip})` }, [pupil]),
      svg("path", { d: ALMOND, fill: "none", stroke: o.outlineColor, "stroke-width": 2.5, "stroke-linejoin": "round" }),
    ]);
    const closed = svg("g", {}, [
      ...inked("path", { d: CLOSED_CURVE + segments(LOWER_LASHES) }, 4.5, o.inkColor, o.outlineColor),
    ]);
    return { el: svg("svg", { viewBox: "0 0 120 80" }, [open, closed]), open, closed, pupil, glance: 13 };
  },
};

export const cartoon = eyeAnimation(cartoonStyle);
