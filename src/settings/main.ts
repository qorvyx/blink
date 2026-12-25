// The settings window. Changes apply and save as they are made; the preview
// plays them here, so nothing plays on the real screen except "Blink now".
import { DEFAULT_ANIMATION, animations, mergedOptions } from "../overlay/animations";
import { bridge, type Camera, type General, type Options } from "./bridge";
import { describe, flash, h, setText, slider, toggle, type Control } from "./controls";
import { DRAG_MS, PICK_MS, buildControls, matches } from "./customize";
import { buildPicker } from "./picker";
import { CameraView } from "./camera-view";
import { Preview } from "./preview/host";
import { Store } from "./store";
import { clockLabel, duration, every, formatClock, nearestStop, parseClock, stopsFrom } from "./values";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const message = $("message");

const QUICK_INTERVALS: [string, number][] = [["20 s", 20], ["1 min", 60], ["5 min", 300], ["20 min", 1200]];
/** A break away from the screen. This and the shortest time between breaks are in src-tauri/src/settings.rs. */
const LONG_BREAK = 300;
const BREAK_STOPS = [10, 15, 20, 25, 30, 40, 50, 60, LONG_BREAK];
const AWAY_BREAK = "Get up and leave the screen. A 20-second animation tells you when; it doesn't stay for 5 minutes. In two workplace studies, extra 5-minute breaks slightly reduced eye soreness.";
const QUICK_BREAKS: [text: string, everySecs: number, secs: number][] = [["20 s every 20 min", 1200, 20], ["5 min every hour", 3600, LONG_BREAK]];
/** How often to blink at least, per minute; the same limits as in src-tauri/src/settings.rs. */
const BLINKS = { min: 5, max: 20 };
/** How long a setting stays marked after a link led to it. */
const FOUND_MS = 1800;
/** Where this page remembers whether the smart mode section is open. */
const SMART_OPEN = "smart-open";
/** Let a drag settle before replaying, or only the first frames would show. */
const REPLAY_MS = 180;
/** On closing, wait at most this long for the last change to be saved. */
const CLOSE_WAIT_MS = 1500;

/** `SESSION_END` in src-tauri/src/smart.rs, in seconds. */
const SESSION_END = 300;
/** How long you must be gone for a fresh countdown: the same rule as `was_a_rest` there. */
const restSecs = (g: General) => Math.max(g.idleAfterSecs, Math.min(g.intervalSecs, SESSION_END));

function showMessage(text: string | null) {
  setText(message, text ?? "");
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

/** Buttons that set common values at once. */
function quickButtons(label: string, className: string, choices: { text: string; says: string; patch: Partial<General> }[], change: (patch: Partial<General>) => void) {
  const buttons = choices.map(({ text, says, patch }) => {
    const button = h("button", { type: "button", "aria-label": says }, text);
    button.addEventListener("click", () => change(patch));
    return { button, patch: Object.entries(patch) as [keyof General, unknown][] };
  });
  return {
    el: h("div", { class: className, role: "group", "aria-label": label }, ...buttons.map((b) => b.button)),
    set(g: General, disabled = false) {
      for (const { button, patch } of buttons) {
        button.disabled = disabled;
        button.setAttribute("aria-pressed", String(patch.every(([key, value]) => g[key] === value)));
      }
    },
  };
}

/** Turns off what can't work on this system, and says why. */
function unsupported(why: string, ...controls: { input: HTMLInputElement }[]) {
  for (const { input } of controls) input.disabled = true;
  return describe(why, ...controls.map((c) => c.input));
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

/** What the camera is doing, while blinks are counted. */
function cameraText(camera: Camera): string {
  switch (camera.state) {
    case "off": return "The camera is off right now. It is on while you're at the computer and reminders may come.";
    case "downloading": return "Downloading the face model…";
    case "starting": return "Starting the camera…";
    case "counting": return "The camera is on, and your blinks are counted.";
    case "tooSlow": return "The camera is on, but it gives too few pictures to count blinks. More light may help. Reminders come as usual.";
    case "tooDark": return "Not enough light: the camera can't see your face. Turn on a light to have your blinks counted. Until then, reminders come as usual.";
    case "cameraInUse": return "Another program uses the camera. Reminders come as usual; Blink tries again in a few minutes.";
    case "noCamera": return "No camera found that Blink can use. Reminders come as usual; Blink tries again in a few minutes.";
    case "failed": return `${camera.error} Reminders come as usual; Blink tries again in a few minutes.`;
  }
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
  const quick = quickButtons("Common intervals", "quick",
    QUICK_INTERVALS.map(([text, intervalSecs]) => ({ text, says: every(intervalSecs), patch: { intervalSecs } })), (patch) => store.editGeneral(patch));
  $("timing").append(interval.el, quick.el);

  const quiet = toggle("Quiet hours", (quietHours) => store.editGeneral({ quietHours }));
  const quietFrom = clockSlider("From", (time) => store.editGeneral({ quietFrom: time }, DRAG_MS));
  const quietTo = clockSlider("Until", (time) => store.editGeneral({ quietTo: time }, DRAG_MS));
  const quietNote = h("p", { class: "note", role: "status" });
  $("timing").append(quiet.el, quietFrom.el, quietTo.el, quietNote);

  // ---- Smart mode ----
  const smartSection = $<HTMLDetailsElement>("smart-section");
  smartSection.open = localStorage.getItem(SMART_OPEN) === "true";
  smartSection.addEventListener("toggle", () => localStorage.setItem(SMART_OPEN, String(smartSection.open)));
  const wait = toggle("Wait for a pause", (waitForPause) => store.editGeneral({ waitForPause }));
  const calls = toggle("Quiet during calls and videos", (quietInCalls) => store.editGeneral({ quietInCalls }));
  const fresh = toggle("Fresh countdown when I'm back", (freshStart) => store.editGeneral({ freshStart }));
  // The time in it leads to the slider that sets it.
  const freshBefore = h("span"), freshAfter = h("span");
  const freshTime = h("button", { type: "button", class: "quiet" });
  const freshNote = describe([freshBefore, freshTime, freshAfter], fresh.input);
  const long = toggle("More often in long sessions", (longSessions) => store.editGeneral({ longSessions }));
  const rest = toggle("Remind me to take a break", (breakReminder) => store.editGeneral({ breakReminder }));

  const quickBreaks = quickButtons("Common breaks", "quick breaks",
    QUICK_BREAKS.map(([text, breakEverySecs, breakSecs]) => ({ text, says: `${duration(breakSecs)}, ${every(breakEverySecs).toLowerCase()}`, patch: { breakEverySecs, breakSecs } })),
    (patch) => store.editGeneral(patch));
  const breakEvery = timeSlider("Every", stopsFrom(300), duration, (breakEverySecs) => store.editGeneral({ breakEverySecs }, DRAG_MS));
  const breakFor = timeSlider("For", BREAK_STOPS, duration, (breakSecs) => store.editGeneral({ breakSecs }, DRAG_MS));
  const awayNote = h("p", { class: "note", role: "status" });
  const showBreak = h("button", { type: "button", title: "Plays once on your real screen" }, "Show it now");
  showBreak.addEventListener("click", () => void store.breakNow());

  const count = toggle("Count my blinks (camera)", (countBlinks) => store.editGeneral({ countBlinks }));
  const countNote = describe("", count.input);
  const often = slider({ label: "Blink at least", ...BLINKS, step: 1, format: (n) => `${n} times a minute` }, (blinksPerMinute) => store.editGeneral({ blinksPerMinute }, DRAG_MS));
  const cameraNote = h("p", { class: "note", role: "status" });

  const cameraView = store.cameraSupported ? new CameraView(store.dev) : null;

  $("smart").append(
    fresh.el, freshNote,
    long.el, describe("After 30 minutes at the screen, the time between reminders slowly gets shorter, down to two thirds after 2 hours.", long.input),
    rest.el, describe("A longer animation. Look at something far away and blink slowly a few times. Eye-care organizations commonly recommend this; the evidence that it helps is limited.", rest.input),
    h("div", { class: "stack", role: "group", "aria-label": "Break" },
      quickBreaks.el, breakEvery.el, breakFor.el, awayNote, showBreak),
    count.el, countNote,
    often.el, cameraNote,
    ...(cameraView ? [cameraView.button] : []),
    wait.el, describe([h("strong", {}, "Not recommended:"), " you blink least when you're busy, and that is when this holds reminders back. They wait until you stop typing and moving the mouse for 3 seconds, but at most 5 minutes."], wait.input),
    calls.el, describe([h("strong", {}, "Not recommended:"), " you blink least when you're busy, as in a call. No reminders while an app keeps the screen on, or while Do Not Disturb is on."], calls.input),
  );
  if (!store.idleSupported) $("smart").prepend(unsupported("This system doesn't tell Blink about keyboard and mouse use, so four of these switches can't work here.", wait, fresh, long, rest));
  if (!store.callsSupported) calls.el.nextElementSibling!.after(unsupported("This system doesn't tell Blink about calls and videos.", calls));
  if (!store.cameraSupported) count.el.nextElementSibling!.after(unsupported("Blink can't use the camera on this system yet.", count));

  // ---- Behavior ----
  const paused = toggle("Pause reminders", (on) => store.editGeneral({ paused: on }));
  const idle = toggle("Pause when I'm away", (on) => store.editGeneral({ pauseWhenIdle: on }));
  const idleAfter = timeSlider("Away after", stopsFrom(10), duration, (idleAfterSecs) => store.editGeneral({ idleAfterSecs }, DRAG_MS));
  const autostart = toggle("Start at login", (on) => store.editGeneral({ autostart: on }));
  $("behavior").append(paused.el, idle.el, idleAfter.el, autostart.el);
  if (!store.idleSupported) idle.el.after(unsupported("This system doesn't tell Blink when you're away.", idle));

  freshTime.addEventListener("click", () => {
    const g = store.general;
    // A short interval that is still longer than "Away after" decides instead.
    const { el, input } = restSecs(g) === g.idleAfterSecs || g.intervalSecs >= SESSION_END ? idleAfter : interval;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    input.focus({ preventScroll: true });
    el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    flash(el, "found", FOUND_MS);
  });

  function render() {
    const g = store.general;
    picker.set({ animation: current().id, rotate: g.rotate, favorites: g.favorites });
    showControls();
    interval.set(g.intervalSecs);
    quick.set(g);
    quiet.set(g.quietHours);
    quietFrom.set(parseClock(g.quietFrom));
    quietTo.set(parseClock(g.quietTo));
    quietFrom.input.disabled = quietTo.input.disabled = !g.quietHours;
    setText(quietNote, g.quietHours && g.quietFrom === g.quietTo ? "Both times are the same, so there are no quiet hours." : "");
    wait.set(g.waitForPause);
    calls.set(g.quietInCalls);
    fresh.set(g.freshStart);
    const counts = g.countBlinks && store.cameraSupported;
    setText(freshBefore, `If you don't touch the keyboard or mouse${counts ? " and the camera doesn't see your face" : ""} for `);
    setText(freshTime, `${duration(restSecs(g))} (change)`);
    setText(freshAfter, `, Blink takes it that you left. When you're back, the next reminder comes ${duration(g.intervalSecs)} later, not right away.`);
    long.set(g.longSessions);
    rest.set(g.breakReminder);
    const noBreaks = !g.breakReminder || !store.idleSupported;
    quickBreaks.set(g, noBreaks);
    breakEvery.set(g.breakEverySecs);
    breakFor.set(g.breakSecs);
    breakEvery.input.disabled = breakFor.input.disabled = noBreaks;
    setText(awayNote, g.breakSecs === LONG_BREAK && !noBreaks ? AWAY_BREAK : "");
    count.set(g.countBlinks);
    const secs = Math.round(600 / g.blinksPerMinute) / 10;
    setText(countNote, `Reminds you after ${duration(secs)} without a blink. The time under "Remind me" is only used when the camera can't see your eyes. The camera and its light stay on while you're at the computer, and while it sees your face, you don't count as away. Pictures are never saved or sent.${store.cameraHasModels ? "" : " Downloads a 5 MB face model once."}`);
    const on = [g.waitForPause, g.quietInCalls, g.freshStart, g.longSessions, g.breakReminder, g.countBlinks].filter(Boolean).length;
    setText($("smart-count"), on ? `${on} on` : "Off");
    often.set(g.blinksPerMinute);
    often.input.disabled = !counts;
    setText(cameraNote, counts ? cameraText(store.camera) : "");
    cameraNote.classList.toggle("warning", counts && ["tooDark", "tooSlow"].includes(store.camera.state));
    cameraView?.set(cameraText(store.camera), store.camera.state === "tooDark", counts || store.dev);
    paused.set(g.paused);
    idle.set(g.pauseWhenIdle);
    idleAfter.set(g.idleAfterSecs);
    idleAfter.input.disabled = !store.idleSupported || !(g.pauseWhenIdle || g.freshStart || counts);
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
