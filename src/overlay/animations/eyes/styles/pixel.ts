import { eyeAnimation } from "../engine";
import { svg } from "../../kit";

// 12×8 pixel art. # outline, w white, i iris, p pupil, h shine.
const OPEN = [
  "....####....",
  "..##wwww##..",
  ".#wwiiiiww#.",
  "#wwiiphiiww#",
  "#wwiippiiww#",
  ".#wwiiiiww#.",
  "..##wwww##..",
  "....####....",
];
const HALF = [
  "............",
  "............",
  "..########..",
  "##wwiiiiww##",
  "#wwiippiiww#",
  ".##wwwwww##.",
  "...######...",
  "............",
];
const CLOSED = [
  "............",
  "............",
  "............",
  "............",
  "############",
  ".#..#..#..#.",
  "............",
  "............",
];

/** 8-bit eyes that blink frame by frame. */
export const pixel = eyeAnimation({
  id: "pixel-eyes",
  name: "Pixel eyes",
  mode: "frames",
  // A light halo so the dark pixels still read on dark screens.
  haloColor: "rgba(255, 255, 255, 0.85)",
  filter: "drop-shadow(1.5px 0 0 var(--halo)) drop-shadow(-1.5px 0 0 var(--halo)) drop-shadow(0 1.5px 0 var(--halo)) drop-shadow(0 -1.5px 0 var(--halo))",
  defaults: { outlineColor: "#2a1f33", whiteColor: "#f7f3fb", irisColor: "#7a5ca3" },
  colors: [
    ["Violet", { outlineColor: "#2a1f33", whiteColor: "#f7f3fb", irisColor: "#7a5ca3" }],
    ["Handheld green", { outlineColor: "#14351a", whiteColor: "#cfe07a", irisColor: "#5a8f2f" }],
    ["Arcade red", { outlineColor: "#13204f", whiteColor: "#fffbe8", irisColor: "#e23b3b" }],
    ["Ice cave", { outlineColor: "#123b52", whiteColor: "#effcff", irisColor: "#26a6d4" }],
  ],
  build(o) {
    const colors: Record<string, string> = {
      "#": o.outlineColor, w: o.whiteColor, i: o.irisColor, p: "#120d17", h: "#ffffff",
    };
    const frame = (rows: string[], only?: string, swap: Record<string, string> = {}) =>
      svg("g", {}, rows.flatMap((row, y) =>
        [...row].flatMap((raw, x) => {
          const c = swap[raw] ?? raw;
          if (!colors[c] || (only && !only.includes(c))) return [];
          return [svg("rect", { x: x * 10, y: y * 10, width: 10.4, height: 10.4, fill: colors[c] })];
        }),
      ));
    // The open frame is drawn as white eyeball plus a separate iris layer,
    // so the iris can jump a pixel left and right when it looks around.
    const pupil = frame(OPEN, "iph");
    const open = svg("g", {}, [frame(OPEN, undefined, { i: "w", p: "w", h: "w" }), pupil]);
    const half = frame(HALF), closed = frame(CLOSED);
    half.setAttribute("opacity", "0");
    closed.setAttribute("opacity", "0");
    return {
      el: svg("svg", { viewBox: "0 0 120 80", "shape-rendering": "crispEdges" }, [open, half, closed]),
      open, half, closed, pupil, glance: 10,
    };
  },
});
