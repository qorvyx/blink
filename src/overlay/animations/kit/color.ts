// Shades of the user's colours, so one colour option can paint a whole
// shaded surface. CSS does the mixing: any colour a user types works.

/** `color` with `percent` (0–100) of `other` mixed in. */
export const mix = (color: string, other: string, percent: number) =>
  `color-mix(in srgb, ${other} ${percent}%, ${color})`;

export const darker = (color: string, percent: number) => mix(color, "#000", percent);
export const lighter = (color: string, percent: number) => mix(color, "#fff", percent);

/** The same colour, `percent` (0–100) opaque. */
export const faded = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
