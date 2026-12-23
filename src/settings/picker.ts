// Every animation as a picture with its name. Native radio buttons, so the
// arrow keys move through them. Above them: whether several take turns, and
// then a heart on each picture to say which.
import type { BlinkAnimation } from "../overlay/animations/types";
import type { General } from "./bridge";
import { h, toggle, type Control } from "./controls";

type Picked = Pick<General, "animation" | "rotate" | "favorites">;

interface Changes {
  pick(id: string): void;
  rotate(on: boolean): void;
  favorite(id: string, on: boolean): void;
}

const HEART = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20.5C5 15.5 2.5 12 2.5 8.4 2.5 5.6 4.6 3.5 7.2 3.5c2 0 3.7 1.1 4.8 2.9 1.1-1.8 2.8-2.9 4.8-2.9 2.6 0 4.7 2.1 4.7 4.9 0 3.6-2.5 7.1-9.5 12.1z"/></svg>`;

function rotationNote(favorites: number): string {
  if (favorites === 0) return "All animations take turns. Click the hearts to pick favorites.";
  return favorites === 1 ? "Only 1 favorite: it plays every time." : `${favorites} favorites take turns.`;
}

export function buildPicker(list: BlinkAnimation<any>[], changes: Changes): Control<Picked> {
  const inputs = new Map<string, HTMLInputElement>();
  const hearts = new Map<string, HTMLButtonElement>();
  const tile = (a: BlinkAnimation<any>) => {
    const input = h("input", { type: "radio", name: "animation", value: a.id });
    input.addEventListener("change", () => changes.pick(a.id));
    inputs.set(a.id, input);
    // Made by scripts/thumbs.mjs. Without one, the tile shows only its name.
    const img = h("img", { src: `/thumbs/${a.id}.webp`, alt: "", width: 192, height: 144, draggable: "false" });
    const label = h("label", { class: "tile" }, input, h("span", { class: "picture" }, img), h("span", { class: "name" }, a.name));
    img.addEventListener("error", () => label.classList.add("no-picture"));

    const heart = h("button", { type: "button", class: "heart", "aria-label": `Favorite: ${a.name}`, hidden: true });
    heart.innerHTML = HEART;
    heart.addEventListener("click", () => changes.favorite(a.id, heart.getAttribute("aria-pressed") !== "true"));
    hearts.set(a.id, heart);
    // Beside the label, not in it: a click on the heart must not pick the tile.
    return h("div", { class: "tile-box" }, label, heart);
  };

  // Ungrouped animations first, then one light heading per group.
  const groups = new Map<string, HTMLElement[]>();
  for (const a of list) {
    const key = a.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), tile(a)]);
  }
  const loose = groups.get("") ?? [];
  groups.delete("");

  const rotate = toggle("Play a different one each time", (on) => changes.rotate(on));
  const note = h("p", { class: "note", role: "status" });
  const el = h("div", {},
    h("div", { class: "rotate" }, rotate.el, note),
    h("div", { role: "radiogroup", "aria-label": "Animation" }, h("div", { class: "tiles" }, ...loose),
      ...[...groups].map(([name, tiles]) => h("div", { role: "group", "aria-label": name }, h("h3", {}, name), h("div", { class: "tiles" }, ...tiles)))));

  let shown: string | null = null;
  return {
    el,
    set(now) {
      rotate.set(now.rotate);
      const favorites = new Set(now.favorites);
      let count = 0;
      for (const [id, heart] of hearts) {
        const on = favorites.has(id);
        if (on) count++;
        heart.hidden = !now.rotate;
        heart.setAttribute("aria-pressed", String(on));
      }
      const text = now.rotate ? rotationNote(count) : "";
      if (note.textContent !== text) note.textContent = text;

      const input = inputs.get(now.animation);
      for (const i of inputs.values()) i.checked = i === input;
      // Only when it changes, so the list isn't scrolled away from the user.
      if (now.animation !== shown) input?.closest("label")?.scrollIntoView({ block: "nearest" });
      shown = now.animation;
    },
  };
}
