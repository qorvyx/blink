// The page inside the preview iframe: a sample desktop with the real animation
// code on top, at a fixed virtual screen size. The settings page scales it down.
import { animations, mergedOptions } from "../../overlay/animations";
import "../../overlay/overlay.css";
import { onMessage, post, type FromFrame, type ToFrame } from "./protocol";

const stage = document.getElementById("stage")!;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
/** How long a cancelled run gets to clean up after itself. */
const CANCEL_GRACE_MS = 300;

let running: Promise<void> | null = null;
/** The newest request; an older one still waiting its turn gives up. */
let latest = 0;

async function play({ animation, options }: ToFrame) {
  const request = ++latest;
  if (running) {
    // Cancelling makes the run's Scene reject and remove its own nodes.
    stage.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    await Promise.race([running, new Promise((done) => setTimeout(done, CANCEL_GRACE_MS))]);
    if (request !== latest) return;
  }
  const anim = animations[animation];
  if (!anim) return;
  stage.replaceChildren();
  // `play` may throw at once or reject later; both end here. A cancelled run
  // rejects with AbortError, which is expected.
  const run = (async () => anim.play(stage, mergedOptions(anim, options), reducedMotion.matches))().catch((e: unknown) => {
    if (!(e instanceof DOMException && e.name === "AbortError")) console.error(`preview of "${animation}" failed:`, e);
  });
  running = run;
  await run;
  if (running === run) running = null;
}

onMessage<ToFrame>(() => window.parent, "blink-preview:play", (m) => void play(m));
if (window.parent !== window) post(window.parent, { type: "blink-preview:ready" } satisfies FromFrame);
