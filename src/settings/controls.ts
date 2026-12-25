// Small form controls. Each one reports the user's changes through `change`
// and is brought up to date with `set`, which never reports anything back.
import { formatColor, formatNumber, parseColor, type Spot } from "./values";

export interface Control<T> {
  el: HTMLElement;
  set(value: T): void;
}

type Attrs = Record<string, string | number | boolean>;

/** An element with attributes and children; `true` = attribute without a value, `false` = left out. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== false) el.setAttribute(k, v === true ? "" : String(v));
  el.append(...children);
  return el;
}

let ids = 0;
const nextId = () => `c${++ids}`;

export interface SliderSpec {
  label: string;
  min: number;
  max: number;
  step: number;
  /** The value as shown and as read by screen readers. */
  format(value: number): string;
  /** For uneven scales: between the value and the slider's own position. */
  toPosition?(value: number): number;
  fromPosition?(position: number): number;
}

export function slider(spec: SliderSpec, change: (value: number) => void): Control<number> & { input: HTMLInputElement } {
  const id = nextId();
  const input = h("input", { type: "range", id, min: spec.min, max: spec.max, step: spec.step });
  const value = h("output", { for: id });
  const show = (v: number) => {
    value.textContent = spec.format(v);
    input.setAttribute("aria-valuetext", spec.format(v));
    // The filled part of the track.
    input.style.setProperty("--fill", String((Number(input.value) - spec.min) / (spec.max - spec.min || 1)));
  };
  input.addEventListener("input", () => {
    const v = spec.fromPosition ? spec.fromPosition(Number(input.value)) : Number(input.value);
    show(v);
    change(v);
  });
  return {
    el: h("div", { class: "field" }, h("div", { class: "field-head" }, h("label", { for: id }, spec.label), value), input),
    input,
    set(v) {
      const position = String(spec.toPosition ? spec.toPosition(v) : v);
      if (input.value !== position) input.value = position;
      show(v);
    },
  };
}

export function toggle(label: string, change: (on: boolean) => void): Control<boolean> & { input: HTMLInputElement } {
  const input = h("input", { type: "checkbox", role: "switch" });
  input.addEventListener("change", () => change(input.checked));
  return {
    el: h("label", { class: "field toggle" }, h("span", {}, label), input),
    input,
    set: (on) => void (input.checked = on),
  };
}

/** For status texts: set only when it changes, so screen readers don't repeat it. */
export function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

/** Marks an element with a class for a moment. */
export function flash(el: HTMLElement, name: string, ms: number) {
  el.classList.add(name);
  setTimeout(() => el.classList.remove(name), ms);
}

/** A line of text about one or more controls, also read out with them. */
export function describe(text: string | (Node | string)[], ...inputs: HTMLInputElement[]): HTMLParagraphElement {
  const note = h("p", { class: "note", id: nextId() }, ...[text].flat());
  for (const input of inputs) input.setAttribute("aria-describedby", [input.getAttribute("aria-describedby"), note.id].filter(Boolean).join(" "));
  return note;
}

export type Choice<T> = [label: string, value: T];

/** Buttons for a few choices (radio buttons underneath): one row if they fit, else several even ones. */
export function choice<T extends string | number>(label: string, choices: Choice<T>[], change: (value: T) => void): Control<T> {
  const name = nextId();
  const inputs = choices.map(([, value]) => {
    const input = h("input", { type: "radio", name });
    input.addEventListener("change", () => change(value));
    return input;
  });
  const lengths = choices.map(([text]) => text.length);
  const oneRow = choices.length <= 4 && lengths.reduce((a, b) => a + b, 0) <= 26;
  const perRow = oneRow ? choices.length : choices.length === 4 || Math.max(...lengths) > 10 ? 2 : 3;
  const row = h("div", { class: "segments" }, ...choices.map(([text], i) => h("label", {}, inputs[i], h("span", {}, text))));
  row.style.setProperty("--per-row", String(perRow));
  return {
    el: h("fieldset", { class: "field" }, h("legend", {}, label), row),
    set: (value) => inputs.forEach((input, i) => (input.checked = choices[i][1] === value)),
  };
}

/** Spots on a small screen, with the name of the chosen one beside it. */
export function positionPicker(label: string, spots: Spot[], change: (value: string) => void): Control<string> {
  const name = nextId();
  const current = h("output");
  const inputs = spots.map((spot) => {
    const input = h("input", { type: "radio", name, value: spot.value, "aria-label": spot.label, title: spot.label, "data-spot": spot.at });
    input.addEventListener("change", () => {
      current.textContent = spot.label;
      change(spot.value);
    });
    return input;
  });
  return {
    el: h("fieldset", { class: "field" }, h("legend", {}, label),
      h("div", { class: "position" }, h("div", { class: "position-screen" }, ...inputs), current)),
    set(value) {
      inputs.forEach((input) => (input.checked = input.value === value));
      current.textContent = spots.find((s) => s.value === value)?.label ?? value;
    },
  };
}

export function textField(label: string, change: (value: string) => void): Control<string> {
  const id = nextId();
  const input = h("input", { type: "text", id, maxlength: 200, spellcheck: "false" });
  input.addEventListener("change", () => change(input.value));
  return {
    el: h("div", { class: "field" }, h("label", { for: id }, label), input),
    set(value) {
      if (document.activeElement !== input) input.value = value;
    },
  };
}

/** Any other color CSS knows ("tomato", hsl()), rewritten by the browser as one `parseColor` reads. */
function browserColor(text: string): string {
  const canvas = document.createElement("canvas").getContext("2d");
  if (!canvas) return "";
  canvas.fillStyle = text;
  return canvas.fillStyle;
}

/** A color with its hex code, plus opacity if the default has one. */
export function colorField(label: string, hasAlpha: boolean, change: (value: string) => void): Control<string> {
  const id = nextId();
  let color = { hex: "#000000", alpha: hasAlpha ? 1 : null as number | null };
  const swatch = h("input", { type: "color", id });
  const code = h("input", { type: "text", class: "code", "aria-label": `${label}, color code`, maxlength: 30, spellcheck: "false" });
  const opacity = hasAlpha
    ? slider({ label: `${label} opacity`, min: 0, max: 1, step: 0.01, format: (v) => formatNumber(v, "%") }, (alpha) => {
        color = { ...color, alpha };
        change(formatColor(color));
      })
    : null;
  swatch.addEventListener("input", () => {
    color = { ...color, hex: swatch.value };
    code.value = color.hex;
    change(formatColor(color));
  });
  code.addEventListener("change", () => {
    const typed = parseColor(code.value) ?? parseColor(`#${code.value.trim()}`);
    if (typed) {
      color = { hex: typed.hex, alpha: hasAlpha ? typed.alpha ?? color.alpha : null };
      change(formatColor(color));
    }
    // Shows the result, or puts the old code back if this wasn't a color.
    swatch.value = code.value = color.hex;
    if (color.alpha !== null) opacity?.set(color.alpha);
  });
  // `set` leaves the code alone while it is being typed in; catch up afterwards.
  code.addEventListener("blur", () => (code.value = color.hex));
  return {
    el: h("div", { class: "field color" }, h("div", { class: "color-row" }, swatch, h("label", { for: id }, label), code), ...(opacity ? [opacity.el] : [])),
    set(value) {
      const parsed = parseColor(value) ?? parseColor(browserColor(value));
      if (!parsed) return;
      color = { hex: parsed.hex, alpha: hasAlpha ? parsed.alpha ?? 1 : null };
      swatch.value = color.hex;
      if (document.activeElement !== code) code.value = color.hex;
      if (color.alpha !== null) opacity?.set(color.alpha);
    },
  };
}
