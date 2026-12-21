// The list of animations. See README.md in this folder for how to add,
// remove or change one.
import type { BlinkAnimation } from "./types";
import { cat } from "./cat";
import { oneEye } from "./eyes/one-eye";
import { peek } from "./peek";
import { darkEyes } from "./dark-eyes";
import { tv } from "./tv";
import { dots } from "./dots";
import { eyelids } from "./eyelids";
import { cartoon } from "./eyes/styles/cartoon";
import { line } from "./eyes/styles/line";
import { cute } from "./eyes/styles/cute";
import { pixel } from "./eyes/styles/pixel";

// The order here is the order in the tray's Animation menu. Animations with
// a `group` are listed together in a submenu ("Eye icons").
const list: BlinkAnimation<any>[] = [
  cat, oneEye, peek, darkEyes, tv, dots, eyelids,
  cartoon, line, cute, pixel,
];

/** The animation used when settings name one that no longer exists. */
export const DEFAULT_ANIMATION = cat.id;

export const animations: Record<string, BlinkAnimation<any>> = Object.fromEntries(list.map((a) => [a.id, a]));

/** Mistakes that would break settings or the tray; reported in development only. */
export function problems(all: BlinkAnimation<any>[] = list): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const a of all) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id)) out.push(`"${a.id}": ids are lowercase words joined by dashes`);
    if (seen.has(a.id)) out.push(`"${a.id}": the id is used twice`);
    seen.add(a.id);
    if (!("speed" in a.defaults)) out.push(`"${a.id}": add a "speed" option (1 = normal)`);
    for (const m of a.menus ?? []) {
      for (const item of m.items) {
        for (const key of Object.keys(item.options)) {
          if (!(key in a.defaults)) out.push(`"${a.id}": menu "${m.title}" sets "${key}", which is not in defaults`);
        }
      }
    }
  }
  return out;
}

if (import.meta.env.DEV) {
  for (const p of problems()) console.error(`[animations] ${p}`);
}
