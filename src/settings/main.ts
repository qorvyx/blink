// The settings window. Changes apply and save as they are made; the preview
// plays them here, so nothing plays on the real screen except "Blink now".
import { DEFAULT_ANIMATION, animations, mergedOptions } from "../overlay/animations";
import { bridge, type Options } from "./bridge";
import { h, slider, toggle, type Control } from "./controls";
import { DRAG_MS, PICK_MS, buildControls, matches } from "./customize";
import { buildPicker } from "./picker";
import { Preview } from "./preview/host";
import { Store } from "./store";
import { clockLabel, duration, every, formatClock, nearestStop, parseClock, stopsFrom } from "./values";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const message = $("message");

const QUICK_INTERVALS: [string, number][] = [["20 s", 20], ["1 min", 60], ["5 min", 300], ["20 min", 1200]];
/** Let a drag settle before replaying, or only the first frames would show. */
const REPLAY_MS = 180;
/** On closing, wait at most this long for the last change to be saved. */
const CLOSE_WAIT_MS = 1500;

function showMessage(text: string | null) {
  // Set only when it changes, so screen readers don't repeat it.
  if (message.textContent !== (text ?? "")) message.textContent = text;
  message.hidden = text === null;
}

/** A slider over a list of time stops, so short and long times are both easy to set. */
function timeSlider(label: string, stops: number[], format: (secs: number) => string, change: (secs: number) => void) {
  return slider({
    label, min: 0, max: stops.length - 1, step: 1, format,
    toPosition: (secs) => nearestStop(stops, secs),
    fromPosition: (i) => stops[i],
  }, change);
}

/** A slider over the day in half hours. A time in between, typed in the file, is shown as it is. */
function clockSlider(label: string, change: (time: string) => void) {
  const step = 30, last = (24 * 60) / step - 1;
  return slider({
    label, min: 0, max: last, step: 1, format: clockLabel,
    toPosition: (minutes) => Math.min(last, Math.round(minutes / step)),
    fromPosition: (i) => i * step,
  }, (minutes) => change(formatClock(minutes)));
}

async function start() {
  const store = new Store(await bridge.get(), () => render());
  // Listen before anything else, then catch up on changes made in between.
  await bridge.onChanged((s) => store.receive(s));
  await bridge.onCloseRequested(async () => {
    // A color code being typed counts as a change once its field loses focus.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await Promise.race([store.flush(), new Promise((done) => setTimeout(done, CLOSE_WAIT_MS))]);
    await bridge.close();
  });

  const current = () => animations[store.general.animation] ?? animations[DEFAULT_ANIMATION];
  const options = () => mergedOptions(current(), store.options(current().id));

  // ---- Preview ----
  const preview = new Preview($<HTMLIFrameElement>("preview"), $("screen"));
  /** What the preview played last, to replay on any change, wherever it was made. */
  let played = "";
  const playIfChanged = () => {
    const key = JSON.stringify([current().id, options()]);
    if (key === played) return;
    const switched = !played.startsWith(`["${current().id}"`);
    played = key;
    preview.play(current().id, options(), switched ? 0 : REPLAY_MS);
  };
  const replay = () => preview.play(current().id, options());
  $("replay").addEventListener("click", replay);
  $("screen").addEventListener("click", replay);
  $("blink-now").addEventListener("click", () => void store.blinkNow());

  // ---- Animation and its options ----
  const picker = buildPicker(Object.values(animations), {
    pick: (animation) => store.editGeneral({ animation }, PICK_MS),
    rotate: (rotate) => store.editGeneral({ rotate }),
    // From the store, so hearts clicked before the last one is saved all count.
    favorite: (id, on) => {
      const others = store.general.favorites.filter((f) => f !== id);
      store.editGeneral({ favorites: on ? [...others, id] : others });
    },
  });
  $("picker").append(picker.el);

  let controls: Control<Options> | null = null;
  let controlsFor = "";
  const note = $("reset-note");
  const showControls = () => {
    const anim = current();
    if (controlsFor !== anim.id) {
      controlsFor = anim.id;
      note.replaceChildren();
      controls = buildControls(anim, (patch, delay) => {
        note.replaceChildren();
        store.editOptions(anim.id, patch, delay);
      });
      $("options").replaceChildren(controls.el);
      $("animation-name").textContent = anim.name;
    }
    controls?.set(options());
  };

  $("reset").addEventListener("click", () => {
    const anim = current();
    const before = options();
    if (matches(before, anim.defaults)) {
      note.textContent = "Already at the default settings.";
      return;
    }
    const undo = h("button", { type: "button", class: "quiet" }, "Undo");
    undo.addEventListener("click", () => {
      store.editOptions(anim.id, before);
      note.replaceChildren();
      $("reset").focus();
    });
    note.replaceChildren("Default settings restored. ", undo);
    void store.reset(anim.id);
  });

  // ---- Timing ----
  // The shortest times, here and for "Away after", are the limits in src-tauri/src/settings.rs.
  const interval = timeSlider("Remind me", stopsFrom(5), every, (intervalSecs) => store.editGeneral({ intervalSecs }, DRAG_MS));
  const quick = QUICK_INTERVALS.map(([text, secs]) => {
    const button = h("button", { type: "button", "aria-label": every(secs) }, text);
    button.addEventListener("click", () => store.editGeneral({ intervalSecs: secs }));
    return { button, secs };
  });
  $("timing").append(interval.el, h("div", { class: "quick", role: "group", "aria-label": "Common intervals" }, ...quick.map((q) => q.button)));

  const quiet = toggle("Quiet hours", (quietHours) => store.editGeneral({ quietHours }));
  const quietFrom = clockSlider("From", (time) => store.editGeneral({ quietFrom: time }, DRAG_MS));
  const quietTo = clockSlider("Until", (time) => store.editGeneral({ quietTo: time }, DRAG_MS));
  const quietNote = h("p", { class: "note", role: "status" });
  $("timing").append(quiet.el, quietFrom.el, quietTo.el, quietNote);

  // ---- Behavior ----
  const paused = toggle("Pause reminders", (on) => store.editGeneral({ paused: on }));
  const idle = toggle("Pause when I'm away", (on) => store.editGeneral({ pauseWhenIdle: on }));
  const idleAfter = timeSlider("Away after", stopsFrom(10), duration, (idleAfterSecs) => store.editGeneral({ idleAfterSecs }, DRAG_MS));
  const autostart = toggle("Start at login", (on) => store.editGeneral({ autostart: on }));
  $("behavior").append(paused.el, idle.el, idleAfter.el, autostart.el);
  if (!store.idleSupported) {
    idle.input.disabled = true;
    idle.el.after(h("p", { class: "note" }, "This system doesn't tell Blink when you're away."));
  }

  function render() {
    const g = store.general;
    picker.set({ animation: current().id, rotate: g.rotate, favorites: g.favorites });
    showControls();
    interval.set(g.intervalSecs);
    for (const { button, secs } of quick) button.setAttribute("aria-pressed", String(secs === g.intervalSecs));
    quiet.set(g.quietHours);
    quietFrom.set(parseClock(g.quietFrom));
    quietTo.set(parseClock(g.quietTo));
    quietFrom.input.disabled = quietTo.input.disabled = !g.quietHours;
    const quietText = g.quietHours && g.quietFrom === g.quietTo ? "Both times are the same, so there are no quiet hours." : "";
    if (quietNote.textContent !== quietText) quietNote.textContent = quietText;
    paused.set(g.paused);
    idle.set(g.pauseWhenIdle);
    idleAfter.set(g.idleAfterSecs);
    idleAfter.input.disabled = !g.pauseWhenIdle || !store.idleSupported;
    autostart.set(g.autostart);
    showMessage(store.refused ?? (store.saveError
      ? `Your settings could not be saved (${store.saveError}). They work until Blink quits; Blink tries to save again with your next change.`
      : null));
    playIfChanged();
  }
  render();
  store.receive(await bridge.get());
}

start().catch((e: unknown) => {
  console.error(e);
  showMessage("The settings could not be loaded. Close this window and open it again from the Blink tray icon.");
});
