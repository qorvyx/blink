// Shared eye geometry for the eye styles, in a 120×80 box.

/** The almond outline of an open eye. */
export const ALMOND = "M10 40 Q60 0 110 40 Q60 80 10 40 Z";
/** A closed eye: the lower half of the almond. */
export const CLOSED_CURVE = "M10 40 Q60 70 110 40";
/** Lash segments [x1, y1, x2, y2] for the upper and lower lid. */
export const UPPER_LASHES = [[30, 27.2, 24, 17], [45, 21.8, 42, 11], [60, 20, 60, 9], [75, 21.8, 78, 11], [90, 27.2, 96, 17]];
export const LOWER_LASHES = [[30, 49.6, 25, 59], [45, 53.7, 42, 64], [60, 55, 60, 66], [75, 53.7, 78, 64], [90, 49.6, 95, 59]];
