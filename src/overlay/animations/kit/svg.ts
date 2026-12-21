// Building SVG from code.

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
