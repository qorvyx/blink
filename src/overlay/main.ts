// The overlay page. It sits in a hidden, transparent, click-through window
// over all monitors and does nothing until the Rust core asks it to play an animation.
// No timers or animation loops run here between reminders. The core loads it
// for a reminder and unloads it a little after, so it keeps no state.
import { Channel, invoke } from "@tauri-apps/api/core";
import { animations, DEFAULT_ANIMATION, mergedOptions } from "./animations";
import { breakTime } from "./animations/break";
import "./overlay.css";

interface PlayRequest {
  animation: string;
  options: Record<string, unknown>;
  /** Where each monitor is in the window, in parts of its size (0 to 1). */
  screens: { left: number; top: number; width: number; height: number }[];
  /** Run number from the Rust core; sent back with overlay_done. */
  generation: number;
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
/** Id of the run playing now, or null. A run only clears state it owns. */
let activeRun: number | null = null;
let nextRun = 0;

/** The first frame of a new page is slow (WebKit sets up its graphics). Draw it empty, so it doesn't swallow the start of the animation. */
const warmUp = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** A stage that covers one monitor. */
function addStage(at: PlayRequest["screens"][number]) {
  const stage = document.createElement("div");
  stage.className = "stage";
  const percent = (part: number) => `${part * 100}%`;
  Object.assign(stage.style, { inset: "auto", left: percent(at.left), top: percent(at.top), width: percent(at.width), height: percent(at.height) });
  document.body.append(stage);
  return stage;
}

async function play(req: PlayRequest) {
  if (activeRun !== null) {
    // The core only asks again after its watchdog gave up on the run still
    // here, e.g. one stalled while the window was hidden (WebKitGTK stops
    // animation timelines then). Cancel it: its Scene.run() rejects, removes
    // its own nodes, and it reports its old generation, which the core ignores.
    document.getAnimations().forEach((a) => a.cancel());
  }
  const run = ++nextRun;
  activeRun = run;
  const anim = req.animation === breakTime.id ? breakTime : animations[req.animation] ?? animations[DEFAULT_ANIMATION];
  const started = performance.now();
  let error: string | null = null;
  const stages = req.screens.map(addStage);
  try {
    if (run === 1) await warmUp();
    // All of them to the end, even if one fails: the window hides after this.
    const plays = await Promise.allSettled(stages.map(async (stage) => anim.play(stage, mergedOptions(anim, req.options), reducedMotion.matches)));
    const failed = plays.find((p) => p.status === "rejected");
    if (failed) error = String(failed.reason);
  } catch (err) {
    error = String(err);
  } finally {
    stages.forEach((stage) => stage.remove());
    if (activeRun === run) activeRun = null;
    await invoke("overlay_done", { elapsedMs: performance.now() - started, error, generation: req.generation });
  }
}

await invoke("overlay_ready", {
  onPlay: new Channel<PlayRequest>(play),
  animations: Object.values(animations).map((a) => ({ id: a.id, name: a.name, group: a.group ?? null, defaults: a.defaults, menus: a.menus ?? [] })),
});
