// The camera view: the camera's picture with the points on the eyelids, how far
// the eyes are open, and the blinks counted. The camera is on while it's open,
// also in quiet hours and the like. Nothing of it is saved.
import { bridge } from "./bridge";
import { BlinkTest, blinkTimes } from "./blink-test";
import { flash, h, setText } from "./controls";
import { formatClock } from "./values";

/** `View` in src-tauri/src/camera/mod.rs; its picture follows as pixels. */
export interface View {
  width: number;
  height: number;
  /** In seconds. */
  time: number;
  openness: number | null;
  /** The eyes count as closed below this, and while they are closed, as open again above it. */
  limit: number;
  closed: boolean;
  /** Blinks since the counter started. */
  counted: number;
  /** Points on the eyelids; the picture goes from 0 to 1. */
  lids: [x: number, y: number][];
  /** Numbers for the blink test. */
  mesh: number[];
  light: number[];
}

/** Pictures come 15 times a second. */
const ASK_EVERY_MS = 40;
const GRAPH_SECS = 10;
/** Without a picture for this long, say what the camera is doing instead. */
const STALE_MS = 1000;
const FLASH_MS = 250;

export class CameraView {
  readonly button = h("button", { type: "button" }, "See what the camera sees");
  private picture = h("canvas", { class: "picture-of-you", width: 640, height: 480 });
  private graph = h("canvas", { width: 1040, height: 200, role: "img", "aria-label": "How far your eyes are open, over the last 10 seconds" });
  private count = h("strong");
  private state = h("span");
  private dialog: HTMLDialogElement;
  private views: View[] = [];
  /** Where counting began for this view: the counter may run for longer. */
  private from: View | null = null;
  /** The time of the last blink. */
  private blinked: number | null = null;
  private status = "";
  private dark = false;
  private arrived = 0;

  private test: BlinkTest | null;

  /** `dev`: with the blink test. */
  constructor(dev: boolean) {
    this.test = dev ? new BlinkTest() : null;
    const close = h("button", { type: "button" }, "Close");
    close.addEventListener("click", () => this.dialog.close());
    this.dialog = h("dialog", { class: "camera-view", "aria-labelledby": "camera-view-title" },
      h("div", { class: "section-head" }, h("h2", { id: "camera-view-title" }, "What the camera sees"), close),
      this.picture,
      h("div", { class: "camera-count" }, this.count, this.state),
      this.graph,
      ...(this.test ? [this.test.el] : []),
      h("p", { class: "note" }, "The green line shows how far your eyes are open. A blink is counted when it drops below the dashed line and comes back above it, or when your eyes stay shut. The pictures are never saved or sent."));
    document.body.append(this.dialog);
    void bridge.viewCamera(false); // it was open if the page got reloaded
    this.button.addEventListener("click", () => void this.open());
    this.dialog.addEventListener("close", () => {
      this.test?.stop();
      void bridge.viewCamera(false);
    });
  }

  /** What the camera is doing, whether it's too dark for it, and whether it may be looked through. */
  set(status: string, dark: boolean, possible: boolean) {
    this.status = status;
    this.dark = dark;
    this.button.disabled = !possible;
    if (!possible) this.dialog.close();
  }

  private async open() {
    this.views = [];
    this.from = null;
    this.blinked = null;
    this.arrived = 0;
    this.picture.getContext("2d")!.clearRect(0, 0, this.picture.width, this.picture.height);
    this.draw();
    setText(this.count, "0 blinks");
    this.dialog.showModal();
    await bridge.viewCamera(true);
    while (this.dialog.open) {
      const data = await bridge.cameraPicture();
      if (data.byteLength) this.show(data);
      else if (performance.now() - this.arrived > STALE_MS) setText(this.state, this.status);
      await new Promise((done) => setTimeout(done, ASK_EVERY_MS));
    }
  }

  private show(data: ArrayBuffer) {
    const bytes = new Uint8Array(data);
    const end = bytes.indexOf(10); // the line's end
    const view = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end))) as View;
    const last = this.views.at(-1);
    // The counter started again.
    if (last && view.counted < last.counted) this.from = null;
    this.from ??= view;
    this.arrived = performance.now();
    this.test?.see(view);
    this.views = [...this.views.filter((v) => v.time > view.time - GRAPH_SECS && v.time <= view.time), view];

    if (last && view.counted > last.counted) {
      this.blinked = view.time;
      flash(this.picture, "blinked", FLASH_MS);
    }
    const blinks = view.counted - this.from.counted;
    setText(this.count, `${blinks} ${blinks === 1 ? "blink" : "blinks"} in ${formatClock(Math.floor(view.time - this.from.time))}`);
    setText(this.state, view.openness === null ? (this.dark ? "Not enough light to see your face" : "No face") : `Last blink ${(view.time - (this.blinked ?? this.from.time)).toFixed(1)} s ago`);
    this.drawPicture(view, new Uint8ClampedArray(data, end + 1));
    this.draw();
  }

  /** Like a mirror, as people know themselves. */
  private drawPicture(view: View, pixels: Uint8ClampedArray<ArrayBuffer>) {
    const { width, height } = this.picture;
    const small = new OffscreenCanvas(view.width, view.height);
    small.getContext("2d")!.putImageData(new ImageData(pixels, view.width, view.height), 0, 0);
    const c = this.picture.getContext("2d")!;
    c.save();
    c.translate(width, 0);
    c.scale(-1, 1);
    c.drawImage(small, 0, 0, width, height);
    c.fillStyle = view.closed ? "#ffb21a" : "#7dffb0";
    for (const [x, y] of view.lids) c.fillRect(x * width - 2, y * height - 2, 4, 4);
    c.restore();
  }

  private draw() {
    const { width, height } = this.graph;
    const c = this.graph.getContext("2d")!;
    c.clearRect(0, 0, width, height);
    const now = this.views.at(-1);
    if (!now) return;
    const top = Math.max(0.4, ...this.views.map((v) => v.openness ?? 0)) * 1.1;
    const x = (time: number) => width * (1 - (now.time - time) / GRAPH_SECS);
    const y = (openness: number) => height * (1 - openness / top);
    const line = (color: string, dash: number[], value: (v: View) => number | null) => {
      c.beginPath();
      c.strokeStyle = color;
      c.setLineDash(dash);
      c.lineWidth = 3;
      let drawing = false;
      for (const v of this.views) {
        const at = value(v);
        if (at === null) drawing = false;
        else if (drawing) c.lineTo(x(v.time), y(at));
        else {
          c.moveTo(x(v.time), y(at));
          drawing = true;
        }
      }
      c.stroke();
    };
    // Counted blinks: a bar at the moment each one ended.
    c.fillStyle = "#b497dc88";
    for (const time of blinkTimes(this.views)) c.fillRect(x(time) - 5, 0, 10, height);
    line("#9a8fa8", [8, 8], (v) => (v.openness === null ? null : v.limit));
    line("#7dffb0", [], (v) => v.openness);
  }
}
