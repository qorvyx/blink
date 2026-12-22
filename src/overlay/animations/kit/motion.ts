// Motion building blocks: easing curves, keys timed in ms, and blinks with
// anticipation and overshoot. Times are in ms on the scene's clock
// (use scene.t() to scale design times by the speed option).

export const EASE = {
  /** Fast start, soft landing. */
  out: "cubic-bezier(.2,.8,.2,1)",
  /** Slow start, fast end (leaving). */
  in: "cubic-bezier(.55,0,.9,.45)",
  inOut: "cubic-bezier(.65,0,.35,1)",
  /** Goes a little past the target, then settles: a spring in one curve. */
  back: "cubic-bezier(.34,1.56,.64,1)",
  /** Pulls back a little before going: anticipation in one curve. */
  anticipate: "cubic-bezier(.36,0,.66,-.56)",
  /** A real eyelid: closes fast, accelerating. */
  close: "cubic-bezier(.5,0,.9,.5)",
  /** A real eyelid: opens quickly, then eases in. */
  open: "cubic-bezier(.1,.6,.3,1)",
};

/** A key at a time in ms: [ms, values, easing towards the next key]. */
export type Key = [number, Keyframe, string?];

/**
 * Turns keys timed in ms into Web Animations keyframes over `total` ms.
 * Keys may come in any order. The first and last values hold to the ends.
 */
export function track(total: number, list: Key[]): Keyframe[] {
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const out: Keyframe[] = [];
  const first = sorted[0], last = sorted[sorted.length - 1];
  if (first[0] > 0) out.push({ ...first[1], offset: 0 });
  for (const [ms, values, easing] of sorted) {
    out.push({ ...values, offset: Math.min(1, Math.max(0, ms / total)), ...(easing ? { easing } : {}) });
  }
  if (last[0] < total) out.push({ ...last[1], offset: 1 });
  return out;
}

/** The same keys played `n` times, one round every `cycle` ms. */
export const repeated = (keys: Key[], n: number, cycle: number): Key[] =>
  Array.from({ length: n }, (_, i) => keys.map(([ms, values, ease]): Key => [ms + i * cycle, values, ease])).flat();

/** One blink, in ms. */
export interface Beat {
  /** Lid starts moving. */
  at: number;
  /** Fully shut. */
  shut: number;
  /** Starts opening. */
  reopen: number;
  /** Fully open again (overshoot included). */
  done: number;
}

/** Phase lengths of a blink, in ms. */
export interface BlinkRhythm {
  close: number;
  hold: number;
  open: number;
  /** Pause before the next blink. */
  gap: number;
}

/** A natural blink at speed 1: fast close, short hold, slower open. */
export const NATURAL: BlinkRhythm = { close: 110, hold: 90, open: 260, gap: 280 };

/** `n` blinks starting at `start` ms. Give a rhythm already scaled to the scene's speed. */
export function beats(start: number, n: number, r: BlinkRhythm): Beat[] {
  const out: Beat[] = [];
  let at = start;
  for (let i = 0; i < n; i++) {
    out.push({ at, shut: at + r.close, reopen: at + r.close + r.hold, done: at + r.close + r.hold + r.open });
    at += r.close + r.hold + r.open + r.gap;
  }
  return out;
}

/** Moves every beat later by `ms` (e.g. one eye trailing the other). */
export const delayed = (bs: Beat[], ms: number): Beat[] =>
  bs.map((b) => ({ at: b.at + ms, shut: b.shut + ms, reopen: b.reopen + ms, done: b.done + ms }));

/**
 * Keys for a lively blink: a short anticipation just before closing
 * (`antic`), a fast close, a hold, and an opening that overshoots (`over`)
 * before it settles on `open`. Add your own keys before or after; track()
 * holds the first value back to the start.
 */
export function blinkTrack(bs: Beat[], open: Keyframe, closed: Keyframe, antic?: Keyframe, over?: Keyframe): Key[] {
  const keys: Key[] = [];
  for (const b of bs) {
    const lead = Math.min(90, (b.shut - b.at) * 0.8);
    if (antic) keys.push([b.at - lead, open, EASE.inOut], [b.at, antic, EASE.close]);
    else keys.push([b.at, open, EASE.close]);
    keys.push([b.shut, closed], [b.reopen, closed, EASE.open]);
    if (over) keys.push([b.reopen + (b.done - b.reopen) * 0.6, over, EASE.inOut], [b.done, open]);
    else keys.push([b.done, open]);
  }
  return keys;
}

/** Keys for a "closed eye" drawing: shown only around each shut moment. */
export function shutTrack(bs: Beat[], shown: Keyframe = { opacity: 1 }, hidden: Keyframe = { opacity: 0 }): Key[] {
  const keys: Key[] = [];
  for (const b of bs) {
    keys.push(
      [b.at + (b.shut - b.at) * 0.55, hidden],
      [b.shut, shown],
      [b.reopen, shown],
      [b.reopen + (b.done - b.reopen) * 0.35, hidden],
    );
  }
  return keys;
}

/**
 * Keys for something seen only while the eye is shut: it fades in from `from`
 * until fully shut, and out from the reopening until `to`.
 */
export function whileShut(bs: Beat[], from = (b: Beat) => b.at, to = (b: Beat) => b.done): Key[] {
  return bs.flatMap((b): Key[] => [[from(b), { opacity: 0 }], [b.shut, { opacity: 1 }], [b.reopen, { opacity: 1 }], [to(b), { opacity: 0 }]]);
}

/** Fade in until `shown`, stay, fade out from `leave` until `total`. */
export function fadeTrack(shown: number, leave: number, total: number): Key[] {
  return [[0, { opacity: 0 }, EASE.out], [shown, { opacity: 1 }], [leave, { opacity: 1 }, EASE.in], [total, { opacity: 0 }]];
}

/**
 * Look left, then right, then back to the middle, within `span` ms from
 * `start`. `dx` is the distance (px, or user units inside an SVG).
 */
export function glanceTrack(start: number, span: number, dx: number, ease = EASE.inOut): Key[] {
  const at = (f: number) => start + span * f;
  const x = (v: number): Keyframe => ({ transform: `translateX(${v}px)` });
  return [
    [at(0), x(0), ease], [at(0.15), x(-dx)],
    [at(0.45), x(-dx), ease], [at(0.6), x(dx)],
    [at(0.85), x(dx), ease], [at(1), x(0)],
  ];
}
