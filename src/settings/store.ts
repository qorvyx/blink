// What the window shows = the last state from Rust, with the user's own edits
// that Rust hasn't confirmed yet on top. That is why an echo or a tray change
// arriving mid-drag can't pull a slider away from the pointer.
import { bridge, type General, type Options, type Snapshot } from "./bridge";

interface Edits {
  general: Partial<General>;
  options: Record<string, Options>;
}

const noEdits = (): Edits => ({ general: {}, options: {} });
const isEmpty = (e: Edits) => !Object.keys(e.general).length && !Object.keys(e.options).length;

export class Store {
  /** Edits waiting for the debounce, and edits sent but not answered yet. */
  private pending = noEdits();
  private sending = noEdits();
  private timer: number | undefined;
  /** Requests run one after the other, so they reach Rust in order. */
  private queue: Promise<void> = Promise.resolve();
  /** Why the last request was refused, until one succeeds. */
  refused: string | null = null;

  constructor(private server: Snapshot, private changed: () => void) {}

  get general(): General {
    return { ...this.server, ...this.sending.general, ...this.pending.general };
  }
  get idleSupported() {
    return this.server.idleSupported;
  }
  get callsSupported() {
    return this.server.callsSupported;
  }
  get cameraSupported() {
    return this.server.cameraSupported;
  }
  get camera() {
    return this.server.camera;
  }
  get cameraHasModels() {
    return this.server.cameraHasModels;
  }
  get dev() {
    return this.server.dev;
  }
  get saveError() {
    return this.server.saveError;
  }
  /** Saved and edited options of one animation, without its defaults. */
  options(id: string): Options {
    return { ...this.server.animationOptions[id], ...this.sending.options[id], ...this.pending.options[id] };
  }

  /** State from Rust; one we already have (the echo of our own edit) or an older one is dropped. */
  receive(s: Snapshot) {
    if (s.revision <= this.server.revision) return;
    this.server = s;
    this.changed();
  }

  editGeneral(patch: Partial<General>, delayMs = 0) {
    Object.assign(this.pending.general, patch);
    this.schedule(delayMs);
  }
  editOptions(id: string, patch: Options, delayMs = 0) {
    this.pending.options[id] = { ...this.pending.options[id], ...patch };
    this.schedule(delayMs);
  }

  /** Sends waiting edits now. Resolves when Rust has answered everything. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    return this.enqueue(async () => {
      if (isEmpty(this.pending)) return;
      this.sending = this.pending;
      this.pending = noEdits();
      const { general: { paused, autostart, ...rest }, options } = this.sending;
      // One refused request doesn't stop the others: they are independent.
      const requests: (() => Promise<Snapshot>)[] = Object.entries(options).map(([id, o]) => () => bridge.setOptions(id, o));
      if (Object.keys(rest).length) requests.push(() => bridge.update(rest));
      if (paused !== undefined) requests.push(() => bridge.setPaused(paused));
      if (autostart !== undefined) requests.push(() => bridge.setAutostart(autostart));
      await this.run(requests);
    });
  }

  /**
   * Back to the defaults for one animation. Its waiting edits are dropped, not
   * sent first: whatever is edited from here on (Undo) must go out after this.
   */
  reset(id: string): Promise<void> {
    delete this.pending.options[id];
    return this.enqueue(() => this.run([() => bridge.resetOptions(id)]));
  }

  blinkNow = () => this.playNow(bridge.blinkNow);
  breakNow = () => this.playNow(bridge.breakNow);

  /** Plays on the real screen, after waiting edits are saved. */
  private playNow(play: () => Promise<void>): Promise<void> {
    void this.flush();
    return this.enqueue(() => this.run([async () => (await play(), bridge.get())]));
  }

  private schedule(delayMs: number) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), delayMs);
    this.changed();
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(job);
    return this.queue;
  }

  private async run(requests: (() => Promise<Snapshot>)[]) {
    let refused: string | null = null;
    let answer: Snapshot | null = null;
    for (const request of requests) {
      try {
        answer = await request();
      } catch (e) {
        refused = typeof e === "string" ? e : "Blink didn't answer. Close this window and open it again.";
      }
    }
    // Refused edits are dropped here, so the controls go back to what Rust has.
    this.sending = noEdits();
    this.refused = refused;
    if (answer && answer.revision >= this.server.revision) this.server = answer;
    this.changed();
  }
}
