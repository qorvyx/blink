// Turning option names and values into something a person can read and adjust.
// Everything here goes by option name, never by animation, so new animations
// get sensible controls without changes. Unknown names get a safe fallback.
import { POSITIONS, SIDES, type Position } from "../overlay/animations/kit";

export interface Range {
  min: number;
  max: number;
  step: number;
  /** How to show the value; plain number if missing. */
  unit?: "px" | "%" | "x";
}

const FRACTION: Range = { min: 0, max: 1, step: 0.01, unit: "%" };

const RANGES: Record<string, Range> = {
  size: { min: 80, max: 700, step: 10, unit: "px" },
  eyeSize: { min: 30, max: 300, step: 5, unit: "px" },
  blinks: { min: 1, max: 3, step: 1 },
  count: { min: 1, max: 2, step: 1 },
  petals: { min: 5, max: 12, step: 1 },
  speed: { min: 0.25, max: 3, step: 0.05, unit: "x" },
  coverage: { min: 0.04, max: 0.5, step: 0.01, unit: "%" },
  darkness: FRACTION,
  opacity: FRACTION,
  rim: FRACTION,
};

/** The slider range for a number option, wide enough for its default and menu values. */
export function rangeFor(key: string, fallback: number, menuValues: number[] = []): Range {
  const known = RANGES[key];
  const values = [fallback, ...menuValues];
  const lo = Math.min(...values), hi = Math.max(...values);
  if (known) return { ...known, min: Math.min(known.min, lo), max: Math.max(known.max, hi) };
  if (lo >= 0 && hi <= 1 && !values.every(Number.isInteger)) return FRACTION;
  const whole = values.every(Number.isInteger);
  const max = Math.max(hi * 2, whole ? 10 : 1);
  return { min: Math.min(0, lo * 2), max, step: whole ? Math.max(1, Math.round(max / 100)) : max / 100 };
}

export function formatNumber(value: number, unit?: Range["unit"]): string {
  if (unit === "%") return `${Math.round(value * 100)}%`;
  const text = String(Math.round(value * 100) / 100);
  return unit === "px" ? `${text} px` : unit === "x" ? `${text}×` : text;
}

const LABELS: Record<string, string> = {
  eyeSize: "Eye size",
  blinks: "Number of blinks",
  count: "Number of eyes",
  lookAround: "Look around",
  rim: "Edge highlight",
  opacity: "Strength",
  side: "Position",
  // Colors, listed under a "Colors" heading, so without that word.
  color: "Main",
  inkColor: "Lines",
  haloColor: "Halo",
  furColor: "Fur",
  creamColor: "Light fur",
  rimColor: "Edge",
};

/** "irisColor" → "Iris", "tailLength" → "Tail length". */
export function labelFor(key: string, isColor = false): string {
  if (LABELS[key]) return LABELS[key];
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").toLowerCase();
  const text = isColor ? words.replace(/ colou?r$/, "") : words;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A place on the small screen of the position picker. */
export interface Spot {
  value: string;
  label: string;
  at: Position;
}

/** Positions as they lie on the screen, row by row; the tray menu has its own order. */
const ON_SCREEN: Position[] = ["top-left", "top", "top-right", "center", "bottom-left", "bottom", "bottom-right"];

/** Options that place something on the screen, with every value they can have. */
const SPOTS: Record<string, Spot[]> = {
  position: ON_SCREEN.map((at) => ({ value: at, label: POSITIONS.find(([, position]) => position === at)![0], at })),
  // Things pinned to the bottom edge.
  side: SIDES.map(([label, value, at]) => ({ value, label, at })),
};

/**
 * The spots to offer for an option: those in its menu, or all of them without
 * one. Null if it isn't a place on the screen, or has a value with no known spot.
 */
export function spotsFor(key: string, fallback: string, menuValues: string[] = []): Spot[] | null {
  const spots = Object.hasOwn(SPOTS, key) ? SPOTS[key] : [];
  if (![fallback, ...menuValues].every((v) => spots.some((s) => s.value === v))) return null;
  return menuValues.length ? spots.filter((s) => menuValues.includes(s.value)) : spots;
}

// ---- Colors -----------------------------------------------------------------

export interface Color {
  /** "#rrggbb", what a color input needs. */
  hex: string;
  /** 0–1, or null if the text had no alpha: then none is added. */
  alpha: number | null;
}

/** Reads #rgb, #rrggbb, #rrggbbaa, rgb() and rgba(). Null for anything else. */
export function parseColor(text: string): Color | null {
  const t = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
    return { hex: `#${full.slice(0, 6)}`, alpha: full.length === 8 ? parseInt(full.slice(6), 16) / 255 : null };
  }
  const parts = /^rgba?\(([^()]+)\)$/.exec(t)?.[1].split(/[\s,/]+/).filter(Boolean);
  if (!parts || parts.length < 3 || parts.length > 4) return null;
  const rgb = parts.slice(0, 3).map(Number);
  const alpha = parts.length === 4 ? (parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : Number(parts[3])) : null;
  if (rgb.some((n) => !Number.isFinite(n)) || (alpha !== null && !Number.isFinite(alpha))) return null;
  const byte = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return { hex: `#${rgb.map(byte).join("")}`, alpha: alpha === null ? null : Math.min(1, Math.max(0, alpha)) };
}

export function formatColor({ hex, alpha }: Color): string {
  if (alpha === null) return hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 100) / 100})`;
}

// ---- Time -------------------------------------------------------------------

/** Slider stops in seconds: fine steps when short, coarse when long. */
const STOPS = [
  5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 90, 120, 150, 180, 240, 300, 360, 420, 480, 540, 600,
  720, 900, 1200, 1500, 1800, 2100, 2400, 2700, 3000, 3300, 3600,
];
export const stopsFrom = (min: number) => STOPS.filter((s) => s >= min);

/** Index of the stop closest to `secs` (by ratio, as the stops are spaced). */
export function nearestStop(stops: number[], secs: number): number {
  const distance = (s: number) => Math.abs(Math.log(s / Math.max(1, secs)));
  return stops.reduce((best, s, i) => (distance(s) < distance(stops[best]) ? i : best), 0);
}

/** "22:10" → 1330 minutes after midnight, and back. */
export function parseClock(text: string): number {
  const [hours, minutes] = text.split(":").map(Number);
  return hours * 60 + minutes;
}
export function formatClock(minutes: number): string {
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
/** Minutes after midnight the way the user writes a time: "22:10" or "10:10 PM". */
export const clockLabel = (minutes: number) => CLOCK.format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));

/** 90 → "1 minute 30 seconds". */
export function duration(secs: number): string {
  const part = (n: number, word: string) => (n ? [`${n} ${word}${n === 1 ? "" : "s"}`] : []);
  return [...part(Math.floor(secs / 3600), "hour"), ...part(Math.floor((secs % 3600) / 60), "minute"), ...part(secs % 60, "second")].join(" ");
}

/** "Every minute", "Every 20 seconds". */
export function every(secs: number): string {
  return `Every ${duration(secs).replace(/^1 (hour|minute|second)$/, "$1")}`;
}
