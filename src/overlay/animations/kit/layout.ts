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

/** Places an absolutely positioned element at one of the screen spots above. */
export function place(el: HTMLElement | SVGElement, position: Position, margin = "6vh") {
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

/** Pins an element to the bottom edge: left, centre or right. */
export function pinBottom(el: HTMLElement | SVGElement, side: "left" | "center" | "right", margin = "4vw") {
  el.style.position = "absolute";
  el.style.bottom = "0";
  if (side === "center") {
    el.style.left = "50%";
    el.style.translate = "-50% 0";
  } else {
    el.style[side] = margin;
  }
}
