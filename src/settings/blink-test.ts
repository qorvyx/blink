// The blink test, for working on Blink (BLINK_ENV=dev): a beep asks for a blink,
// in several positions of the head. It shows how many were counted, and saves
// what the counter measured, as numbers without pictures, to improve it.
import { bridge } from "./bridge";
import type { View } from "./camera-view";
import { flash, h, setText } from "./controls";

const POSES = [
  ["Straight", "Look straight at the screen"],
  ["Head to the left", "Tilt your head to the left"],
  ["Head to the right", "Tilt your head to the right"],
  ["Chin up", "Lift your chin a little"],
  ["Chin down", "Lower your chin a little"],
];
const BLINKS = 8;
const PREPARE_SECS = 5;
/** Between beeps. Not regular, or people blink before the beep. */
const EVERY_SECS = { min: 2, max: 3.5 };
/** A blink in this time around the beep is an answer to it. */
const ANSWER_SECS = { before: 0.4, after: 1.5 };
const NOW_MS = 350;
const START = "Test my blinks (2 minutes)";

/** When blinks ended: each is in the count of the first picture after it. */
export const blinkTimes = (views: View[]) => views.filter((v, i) => i > 0 && v.counted > views[i - 1].counted).map((v) => v.time);

export class BlinkTest {
  private button = h("button", { type: "button" }, START);
  private says = h("output");
  private results = h("p", { class: "note" });
  readonly el = h("div", { class: "blink-test" }, this.button,
    h("p", { class: "note" }, "Blink once, as you always do, each time you hear a beep. Saves numbers about your eyes and face on this computer, but no picture."),
    this.says, this.results);
  private pose = -1;
  /** Of this pose: all it measured, and when it beeped. */
  private views: View[] = [];
  private beeps: number[] = [];
  private nextBeep = 0;
  /** Tells the saved runs apart. */
  private run = 0;
  private lines: string[] = [];
  private audio: AudioContext | null = null;

  constructor() {
    this.button.addEventListener("click", () => {
      if (this.pose >= 0) return this.stop();
      this.audio ??= new AudioContext();
      this.lines = [];
      this.run = Math.floor(Date.now() / 1000);
      setText(this.results, "");
      setText(this.button, "Stop the test");
      this.next();
    });
  }

  stop() {
    this.pose = -1;
    this.views = [];
    setText(this.button, START);
    setText(this.says, "");
  }

  private next() {
    this.pose++;
    this.views = [];
    this.beeps = [];
    this.nextBeep = 0;
  }

  /** Every picture leads the test, so that all times are those of the camera. */
  see(view: View) {
    if (this.pose < 0) return;
    this.views.push(view);
    const [name, ask] = POSES[this.pose];
    const time = view.time - this.views[0].time - PREPARE_SECS;
    if (time < 0) return setText(this.says, `${ask}. Starts in ${Math.ceil(-time)}`);
    if (this.beeps.length < BLINKS) {
      if (time < this.nextBeep) return;
      this.nextBeep = time + EVERY_SECS.min + Math.random() * (EVERY_SECS.max - EVERY_SECS.min);
      return this.beep(view.time);
    }
    if (time < this.nextBeep) return;

    const blinks = blinkTimes(this.views);
    const found = this.beeps.filter((beep) => blinks.some((t) => t > beep - ANSWER_SECS.before && t < beep + ANSWER_SECS.after)).length;
    this.lines.push(`${name}: ${found} of ${BLINKS}`);
    setText(this.results, this.lines.join(", "));
    const short = (_: string, value: unknown) => (typeof value === "number" ? Math.round(value * 1e4) / 1e4 : value);
    void bridge.saveBlinkTest(this.run, this.pose, JSON.stringify({ name, beeps: this.beeps, views: this.views }, short))
      .catch((e: unknown) => setText(this.results, `The numbers could not be saved (${e}).`));
    if (this.pose + 1 < POSES.length) return this.next();
    this.stop();
    setText(this.says, "Done, thank you!");
  }

  private beep(at: number) {
    this.beeps.push(at);
    setText(this.says, `Blink! ${this.beeps.length} of ${BLINKS}`);
    flash(this.says, "now", NOW_MS);
    if (!this.audio) return;
    const tone = this.audio.createOscillator(), volume = this.audio.createGain();
    volume.gain.value = 0.15;
    tone.frequency.value = 880;
    tone.connect(volume).connect(this.audio.destination);
    tone.start();
    tone.stop(this.audio.currentTime + 0.12);
  }
}
