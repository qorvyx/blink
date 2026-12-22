// The list of animations. See README.md in this folder for how to add,
// remove or change one.
import type { BlinkAnimation } from "./types";
import { cat } from "./cat";
import { owl } from "./owl";
import { moth } from "./moth";
import { frog } from "./frog";
import { peek } from "./peek";
import { dragonEye } from "./dragon-eye";
import { eclipse } from "./eclipse";
import { flower } from "./flower";
import { peacock } from "./peacock";
import { snail } from "./snail";
import { octopus } from "./octopus";
import { chameleon } from "./chameleon";
import { shell } from "./shell";
import { nightHouse } from "./night-house";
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
  cat,
  owl, moth, frog,
  peek,
  dragonEye, eclipse, flower,
  peacock, snail, octopus,
  chameleon, shell, nightHouse,
  darkEyes, tv, eyelids,
  cartoon, line, cute, pixel, dots,
];

/** The animation used when settings name one that no longer exists: the first, the same rule as `sync_animations` in settings.rs. */
export const DEFAULT_ANIMATION = list[0].id;

export const animations: Record<string, BlinkAnimation<any>> = Object.fromEntries(list.map((a) => [a.id, a]));

/** Defaults with the saved options on top. A value of the wrong type (edited by hand) is ignored. */
export function mergedOptions(anim: BlinkAnimation<any>, saved: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...anim.defaults };
  for (const [k, v] of Object.entries(saved)) if (k in out && typeof v === typeof out[k]) out[k] = v;
  return out;
}

/** Mistakes that would break settings or the tray; reported in development only. */
function problems(): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const a of list) {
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
