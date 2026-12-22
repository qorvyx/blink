// The overlay page. It sits in a hidden, transparent, click-through window
// and does nothing until the Rust core asks it to play an animation.
// No timers or animation loops run here between reminders.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { animations, DEFAULT_ANIMATION, mergedOptions } from "./animations";
import "./overlay.css";

interface PlayRequest {
  animation: string;
  options: Record<string, unknown>;
  /** Run number from the Rust core; sent back with overlay_done. */
  generation: number;
}

const stage = document.getElementById("stage")!;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
/** Id of the run playing now, or null. A run only clears state it owns. */
let activeRun: number | null = null;
let nextRun = 0;

async function play(req: PlayRequest) {
  if (activeRun !== null) {
    // The core only asks again after its watchdog gave up on the run still
    // here, e.g. one stalled while the window was hidden (WebKitGTK stops
    // animation timelines then). Cancel it: its Scene.run() rejects, removes
    // its own nodes, and it reports its old generation, which the core ignores.
    stage.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  }
  const run = ++nextRun;
  activeRun = run;
  const anim = animations[req.animation] ?? animations[DEFAULT_ANIMATION];
  const started = performance.now();
  let error: string | null = null;
  try {
    await anim.play(stage, mergedOptions(anim, req.options), reducedMotion.matches);
  } catch (err) {
    error = String(err);
  } finally {
    if (activeRun === run) activeRun = null;
    await invoke("overlay_done", { elapsedMs: performance.now() - started, error, generation: req.generation });
  }
}

await listen<PlayRequest>("blink://play", (e) => play(e.payload));
await invoke("overlay_ready", {
  animations: Object.values(animations).map((a) => ({ id: a.id, name: a.name, group: a.group ?? null, defaults: a.defaults, menus: a.menus ?? [] })),
});
