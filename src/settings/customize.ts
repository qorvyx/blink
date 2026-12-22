// Builds the controls for one animation from its `defaults` and `menus`.
// Nothing here knows any particular animation.
import type { BlinkAnimation, OptionMenu } from "../overlay/animations/types";
import type { Options } from "./bridge";
import { choice, colorField, h, positionPicker, slider, textField, toggle, type Choice, type Control } from "./controls";
import { formatNumber, labelFor, parseColor, rangeFor, spotsFor } from "./values";

type AnyAnimation = BlinkAnimation<any>;
type Edit = (patch: Options, delayMs: number) => void;

/** Sliders and color pickers send many changes a second; wait for a pause. */
export const DRAG_MS = 250;
/** Arrow keys walk through choices one by one; skip the ones passed over. */
export const PICK_MS = 120;

export const matches = (options: Options, patch: Options) => Object.entries(patch).every(([k, v]) => options[k] === v);

/** The one option a menu sets, or null if it sets several at once. */
function singleKey(items: OptionMenu<Options>["items"]): string | null {
  const keys = new Set(items.flatMap((i) => Object.keys(i.options)));
  return keys.size === 1 ? [...keys][0] : null;
}

/** Buttons that set several options at once, like a color theme. */
function presets({ title, items }: OptionMenu<Options>, edit: Edit): Control<Options> {
  const buttons = items.map(({ name, options }) => {
    const colors = Object.values(options).flatMap((v) => (typeof v === "string" && parseColor(v) ? [v] : []));
    const dots = [...new Set(colors)].slice(0, 4).map((c) => {
      const dot = h("i");
      dot.style.background = c;
      return dot;
    });
    const button = h("button", { type: "button", class: "preset" }, ...(dots.length ? [h("span", { class: "dots" }, ...dots)] : []), name);
    button.addEventListener("click", () => edit(options, 0));
    return button;
  });
  const id = `presets-${title.replace(/\W+/g, "-")}`;
  return {
    el: h("div", { class: "field", role: "group", "aria-labelledby": id }, h("div", { id }, title), h("div", { class: "presets" }, ...buttons)),
    set: (options) => buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(matches(options, items[i].options)))),
  };
}

export function buildControls(anim: AnyAnimation, edit: Edit): Control<Options> {
  const main: HTMLElement[] = [];
  const colors: HTMLElement[] = [];
  const updates: ((options: Options) => void)[] = [];
  const add = <T>(key: string, control: Control<T>, list = main) => {
    list.push(control.el);
    updates.push((o) => control.set(o[key] as T));
  };

  const menuOf = new Map<string, OptionMenu<Options>>();
  const themes: Control<Options>[] = [];
  for (const menu of (anim.menus ?? []) as OptionMenu<Options>[]) {
    const key = singleKey(menu.items);
    // A choice of one color is a set of swatches too, not a list of codes.
    if (key && !(typeof anim.defaults[key] === "string" && parseColor(anim.defaults[key]))) menuOf.set(key, menu);
    else themes.push(presets(menu, edit));
  }

  for (const [key, fallback] of Object.entries(anim.defaults as Options)) {
    const menu = menuOf.get(key);
    const label = menu?.title ?? labelFor(key);
    const set = (delay: number) => (value: unknown) => edit({ [key]: value }, delay);

    if (typeof fallback === "boolean") {
      add(key, toggle(label, set(0)));
    } else if (typeof fallback === "number") {
      const values = (menu?.items ?? []).map((i) => i.options[key]).filter((v) => typeof v === "number");
      const range = rangeFor(key, fallback, values);
      const span = range.max - range.min;
      if (range.step === 1 && span <= 3) {
        // Two to four whole numbers: buttons are quicker than a slider.
        const numbers = Array.from({ length: span + 1 }, (_, i): Choice<number> => [String(range.min + i), range.min + i]);
        add(key, choice(label, numbers, set(PICK_MS)));
      } else {
        add(key, slider({ ...range, label, format: (v) => formatNumber(v, range.unit) }, set(DRAG_MS)));
      }
    } else if (typeof fallback === "string") {
      const color = parseColor(fallback);
      const spots = spotsFor(key, fallback, menu?.items.map((i) => String(i.options[key])));
      if (color) {
        add(key, colorField(labelFor(key, true), color.alpha !== null, set(DRAG_MS)), colors);
      } else if (spots) {
        add(key, positionPicker(label, spots, set(PICK_MS)));
      } else if (menu) {
        add(key, choice(label, menu.items.map((i): Choice<string> => [i.name, String(i.options[key])]), set(PICK_MS)));
      } else {
        add(key, textField(label, set(0)));
      }
    }
  }

  // Color themes sit with the main controls; single colors are tucked away.
  for (const t of themes) {
    main.push(t.el);
    updates.push(t.set);
  }
  if (colors.length) {
    main.push(h("details", { class: "colors" }, h("summary", {}, themes.length ? "Adjust each color" : "Colors"), h("div", { class: "stack" }, ...colors)));
  }
  return {
    el: h("div", { class: "stack" }, ...main),
    set: (options) => updates.forEach((update) => update(options)),
  };
}
