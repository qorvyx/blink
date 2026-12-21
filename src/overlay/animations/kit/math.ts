/** Keeps a number (or anything coercible to one) within [lo, hi]; NaN becomes lo. */
export const clamp = (v: unknown, lo: number, hi: number) => Math.min(Math.max(Number(v) || 0, lo), hi);

/** The `blinks` option as a whole number of blinks, 1–3. */
export const blinkCount = (v: unknown) => Math.round(clamp(v, 1, 3));
