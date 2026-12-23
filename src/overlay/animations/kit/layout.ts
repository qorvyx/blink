/** A new <div> with a class, appended to `parent` if given. */
export function div(className: string, parent?: Element): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  parent?.append(el);
  return el;
}

export type Position =
  | "center"
  | "top"
  | "bottom"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

/** Where on the bottom edge. */
export type Side = "left" | "center" | "right";

/** Every position with its label, in the order of the tray menu. */
export const POSITIONS: [label: string, position: Position][] = [
  ["Center", "center"], ["Top", "top"], ["Bottom", "bottom"],
  ["Top left", "top-left"], ["Top right", "top-right"],
  ["Bottom left", "bottom-left"], ["Bottom right", "bottom-right"],
];

/** Every side with its label and the position it amounts to. */
export const SIDES: [label: string, side: Side, position: Position][] = [
  ["Bottom left", "left", "bottom-left"], ["Bottom center", "center", "bottom"], ["Bottom right", "right", "bottom-right"],
];

/** Places an absolutely positioned element at one of the screen spots above. */
export function place(el: HTMLElement | SVGElement, position: Position) {
  const margin = "6cqh";
  const [v, h] = position === "center" ? ["center", "center"]
    : position === "top" || position === "bottom" ? [position, "center"]
    : (position.split("-") as [string, string]);
  el.style.position = "absolute";
  el.style.top = v === "top" ? margin : v === "center" ? "50%" : "";
  el.style.bottom = v === "bottom" ? margin : "";
  el.style.left = h === "left" ? margin : h === "center" ? "50%" : "";
  el.style.right = h === "right" ? margin : "";
  el.style.translate = `${h === "center" ? "-50%" : "0"} ${v === "center" ? "-50%" : "0"}`;
}

/**
 * CSS width for a drawing `px` wide, shrunk if it would not fit the screen.
 * Leaves room for the margin of `place`, also on portrait screens.
 * `ratio` is the drawing's width divided by its height.
 */
export const fitWidth = (px: number, ratio: number) => `min(${px}px, 94cqw, 100cqw - 12cqh, ${(94 * ratio).toFixed(1)}cqh)`;

/** Pins an element to the bottom edge: left, centre or right. */
export function pinBottom(el: HTMLElement | SVGElement, side: Side, margin = "4cqw") {
  el.style.position = "absolute";
  el.style.bottom = "0";
  if (side === "center") {
    el.style.left = "50%";
    el.style.translate = "-50% 0";
  } else {
    el.style[side] = margin;
  }
}
