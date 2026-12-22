// The settings page's side of the preview: keeps the iframe scaled to its box
// and asks it to play.
import { VIRTUAL_SCREEN, onMessage, post, type FromFrame, type ToFrame } from "./protocol";

export class Preview {
  private last: ToFrame | null = null;
  private timer: number | undefined;

  constructor(private frame: HTMLIFrameElement, box: HTMLElement) {
    frame.style.width = `${VIRTUAL_SCREEN.width}px`;
    frame.style.height = `${VIRTUAL_SCREEN.height}px`;
    new ResizeObserver(([entry]) => {
      frame.style.transform = `scale(${entry.contentRect.width / VIRTUAL_SCREEN.width})`;
    }).observe(box);
    // A frame that isn't listening yet drops what it is sent, and says when it
    // is ready: ask again then. (If it was ready first, the first ask worked.)
    onMessage<FromFrame>(() => frame.contentWindow, "blink-preview:ready", () => this.send());
  }

  /** Plays after `delayMs`; a newer call replaces one still waiting. */
  play(animation: string, options: Record<string, unknown>, delayMs = 0) {
    this.last = { type: "blink-preview:play", animation, options };
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.send(), delayMs);
  }

  private send() {
    if (this.last && this.frame.contentWindow) post(this.frame.contentWindow, this.last);
  }
}
