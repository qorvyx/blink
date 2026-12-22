/** Keeps a number (or anything coercible to one) within [lo, hi]; NaN becomes lo. */
export const clamp = (v: unknown, lo: number, hi: number) => Math.min(Math.max(Number(v) || 0, lo), hi);

/** The `blinks` option as a whole number of blinks, 1–3. */
export const blinkCount = (v: unknown) => Math.round(clamp(v, 1, 3));

/** The `count` option of the eyes: 1 or 2. */
export const eyeCount = (v: unknown) => Math.round(clamp(v, 1, 2));

/** A number with one decimal, for path data and transforms. */
export const n1 = (v: number) => v.toFixed(1);

/**
 * Repeatable "random" numbers in [0, 1). Drawings use this instead of
 * Math.random so a hand-tuned picture looks the same on every play.
 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
