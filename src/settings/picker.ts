// Every animation as a picture with its name. Native radio buttons, so the
// arrow keys move through them.
import type { BlinkAnimation } from "../overlay/animations/types";
import { h, type Control } from "./controls";

export function buildPicker(list: BlinkAnimation<any>[], change: (id: string) => void): Control<string> {
  const inputs = new Map<string, HTMLInputElement>();
  const tile = (a: BlinkAnimation<any>) => {
    const input = h("input", { type: "radio", name: "animation", value: a.id });
    input.addEventListener("change", () => change(a.id));
    inputs.set(a.id, input);
    // Made by scripts/thumbs.mjs. Without one, the tile shows only its name.
    const img = h("img", { src: `/thumbs/${a.id}.webp`, alt: "", width: 192, height: 144, draggable: "false" });
    const label = h("label", { class: "tile" }, input, h("span", { class: "picture" }, img), h("span", { class: "name" }, a.name));
    img.addEventListener("error", () => label.classList.add("no-picture"));
    return label;
  };

  // Ungrouped animations first, then one light heading per group.
  const groups = new Map<string, HTMLElement[]>();
  for (const a of list) {
    const key = a.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), tile(a)]);
  }
  const loose = groups.get("") ?? [];
  groups.delete("");
  const el = h("div", { role: "radiogroup", "aria-label": "Animation" }, h("div", { class: "tiles" }, ...loose),
    ...[...groups].map(([name, tiles]) => h("div", { role: "group", "aria-label": name }, h("h3", {}, name), h("div", { class: "tiles" }, ...tiles))));

  let shown: string | null = null;
  return {
    el,
    set(id) {
      const input = inputs.get(id);
      for (const i of inputs.values()) i.checked = i === input;
      // Only when it changes, so the list isn't scrolled away from the user.
      if (id !== shown) input?.closest("label")?.scrollIntoView({ block: "nearest" });
      shown = id;
    },
  };
}
