// Messages between the settings page and the preview iframe. Both sides only
// accept messages from each other: same origin and the expected window.

/** The iframe's own size: a typical screen, whatever size it is shown at. */
export const VIRTUAL_SCREEN = { width: 1600, height: 900 };

export type ToFrame = { type: "blink-preview:play"; animation: string; options: Record<string, unknown> };
export type FromFrame = { type: "blink-preview:ready" };

/** Listens for messages of one type from one window of this same origin. */
export function onMessage<M extends { type: string }>(from: () => Window | null, type: M["type"], handle: (message: M) => void) {
  window.addEventListener("message", (e: MessageEvent) => {
    if (e.origin !== window.origin || e.source === null || e.source !== from()) return;
    if (typeof e.data === "object" && e.data !== null && e.data.type === type) handle(e.data as M);
  });
}

export function post(to: Window, message: ToFrame | FromFrame) {
  // "/" = only if the receiver has this page's origin. Spelling the origin out
  // is less certain for the app's own tauri:// scheme.
  to.postMessage(message, "/");
}
