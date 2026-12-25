// Building SVG from code.
import { n1 } from "./math";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Creates an SVG element with attributes and children. */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  children: SVGElement[] = [],
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

let uid = 0;
/** Unique id for SVG defs (clip paths, gradients): every copy of a drawing needs its own. */
export const nextId = (prefix: string) => `${prefix}-${++uid}`;

/**
 * Sets the point an SVG part rotates and scales around, relative to its own
 * bounding box ("50% 50%" = its centre, "50% 100%" = middle of its bottom edge).
 * Without this, SVG parts transform around the top-left of the whole drawing.
 */
export function pivot<E extends SVGElement>(el: E, origin = "50% 50%"): E {
  el.style.transformBox = "fill-box";
  el.style.transformOrigin = origin;
  return el;
}

/**
 * Makes an SVG part rotate and scale around the point (x, y) of the drawing.
 * pivot() takes a point of the part's own box instead; hinged() does the same
 * for loose parts, by wrapping them in a group.
 */
export function hinge<E extends SVGElement>(el: E, x: number, y: number): E {
  el.style.transformOrigin = `${x}px ${y}px`;
  return el;
}

/**
 * Wraps parts in a group that turns and scales around the point (x, y) of the
 * drawing. Use it instead of pivot() when the point is a joint (a petal's
 * base, a stem's foot) and not a corner of the part's own bounding box.
 * Put `el` in the drawing and animate `move`.
 */
export function hinged(x: number, y: number, children: SVGElement[]): { el: SVGGElement; move: SVGGElement } {
  const move = svg("g", {}, [svg("g", { transform: `translate(${-x} ${-y})` }, children)]);
  return { el: svg("g", { transform: `translate(${x} ${y})` }, [move]), move };
}

/** A gradient from [offset 0–1, colour, opacity?] stops. Radial unless given x1/x2/y1/y2. */
export function gradient(id: string, stops: [number, string, number?][], attrs: Record<string, string | number> = {}): SVGElement {
  const linear = ["x1", "x2", "y1", "y2"].some((k) => k in attrs);
  return svg(linear ? "linearGradient" : "radialGradient", { id, ...attrs },
    stops.map(([offset, color, opacity = 1]) => svg("stop", { offset, "stop-color": color, "stop-opacity": opacity })));
}

/**
 * A line drawn twice: a wider outline underneath, then the ink on top.
 * Light ink with a dark outline stays readable on light and dark screens.
 */
export function inked(
  tag: "path" | "line" | "circle" | "ellipse",
  attrs: Record<string, string | number>,
  width: number,
  ink: string,
  outline: string,
  outlineExtra = 3,
): SVGElement[] {
  const common = { fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round", ...attrs };
  return [
    svg(tag, { ...common, stroke: outline, "stroke-width": width + outlineExtra }),
    svg(tag, { ...common, stroke: ink, "stroke-width": width }),
  ];
}

/** Line segments [x1, y1, x2, y2] as path data. */
export const segments = (ls: number[][]) => ls.map((l) => `M${l[0]} ${l[1]}L${l[2]} ${l[3]}`).join("");

/** A path through points: "M… L… L…". */
export const polyline = (points: [number, number][]) => points.map(([x, y], i) => `${i ? "L" : "M"}${n1(x)} ${n1(y)}`).join("");

/** A four-pointed star around (0, 0): how far its points reach up and sideways, and how thick its waist is. */
export const starPath = (long: number, short: number, waist: number) =>
  `M0 ${-long} Q${waist} ${-waist} ${short} 0 Q${waist} ${waist} 0 ${long} Q${-waist} ${waist} ${-short} 0 Q${-waist} ${-waist} 0 ${-long} Z`;
