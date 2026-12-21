import { blinkCount, clamp } from "./math";
import { NATURAL, beats, track, type Beat, type BlinkRhythm, type Key } from "./motion";

/**
 * One play of an animation. It scales design times by the speed option,
 * collects what to animate, plays it all on one clock, and always cleans up
 * (even if something throws), leaving the stage empty.
 *
 *   const s = new Scene(stage, o.speed);
 *   const eye = s.add(svg("svg", ...));
 *   s.animate(eye, [[0, { opacity: 0 }], [s.t(300), { opacity: 1 }]]);
 *   await s.run();
 */
export class Scene {
  readonly speed: number;
  private tracks: { el: Element; keys: Key[] }[] = [];
  private nodes: Element[] = [];

  constructor(private stage: HTMLElement, speed: unknown) {
    // Same rule as watchdog_for in overlay.rs: anything but a finite number > 0 means 1.
    this.speed = typeof speed === "number" && Number.isFinite(speed) && speed > 0 ? clamp(speed, 0.1, 4) : 1;
  }

  /** A design time (ms at speed 1) on this scene's clock. */
  t = (ms: number) => ms / this.speed;

  /** Puts elements on the stage; they are removed when the scene ends. */
  add<E extends Element>(el: E, ...more: Element[]): E {
    this.stage.append(el, ...more);
    this.nodes.push(el, ...more);
    return el;
  }

  /**
   * Animates `el` along keys timed in ms (scene clock). Several calls on one
   * element are fine if they animate different properties. An arrow function,
   * so it can be destructured: `const { t, animate } = s`.
   */
  animate = (el: Element, keys: Key[]) => {
    if (keys.length) this.tracks.push({ el, keys });
  };

  /**
   * The blinks of this play: the `blinks` option (clamped to 1–3) starting at
   * `start` ms, with a design-time rhythm (ms at speed 1) scaled to the speed.
   */
  beats(start: number, blinks: unknown, rhythm: BlinkRhythm = NATURAL): Beat[] {
    const { close, hold, open, gap } = rhythm;
    return beats(start, blinkCount(blinks), { close: this.t(close), hold: this.t(hold), open: this.t(open), gap: this.t(gap) });
  }

  /** Plays everything. The length is the last key's time unless given. */
  async run(total?: number): Promise<void> {
    const end = total ?? Math.max(1, ...this.tracks.flatMap((tr) => tr.keys.map((k) => k[0])));
    const opts = { duration: end, fill: "both" as const };
    const anims: Animation[] = [];
    try {
      for (const { el, keys } of this.tracks) anims.push(el.animate(track(end, keys), opts));
      await Promise.all(anims.map((a) => a.finished));
    } finally {
      anims.forEach((a) => a.cancel());
      this.nodes.forEach((n) => n.remove());
    }
  }
}
