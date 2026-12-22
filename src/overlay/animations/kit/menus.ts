// Ready-made tray menus. Every menu item applies the option values it lists.
import type { OptionMenu } from "../types";
import { POSITIONS, SIDES, type Position, type Side } from "./layout";

const SIZE_NAMES = ["Small", "Medium", "Large", "Extra large"];

/** A menu that sets one option, with [label, value] items. Wrong keys or value types fail to compile. */
export function choiceMenu<O, K extends keyof O & string>(title: string, key: K, items: [string, O[K]][]): OptionMenu<O> {
  return {
    title,
    items: items.map(([name, value]) => {
      const options: Partial<O> = {};
      options[key] = value;
      return { name, options };
    }),
  };
}

/** "Size": Small, Medium, Large, Extra large → four values of one option. */
export function sizeMenu<O, K extends keyof O & string>(key: K, values: [O[K], O[K], O[K], O[K]]): OptionMenu<O> {
  return choiceMenu<O, K>("Size", key, values.map((v, i): [string, O[K]] => [SIZE_NAMES[i], v]));
}

/** "Number of eyes": one or two (sets `count`). */
export function eyeCountMenu<O extends { count: number }>(): OptionMenu<O> {
  return choiceMenu<O, "count">("Number of eyes", "count", [["One eye", 1 as O["count"]], ["Two eyes", 2 as O["count"]]]);
}

/** "Position": the seven screen spots place() knows (sets `position`). */
export function positionMenu<O extends { position: Position }>(): OptionMenu<O> {
  return choiceMenu<O, "position">("Position", "position", POSITIONS);
}

/** "Position" for things pinned to the bottom edge (sets `side`). */
export function sideMenu<O extends { side: Side }>(): OptionMenu<O> {
  return choiceMenu<O, "side">("Position", "side", SIDES.map(([label, side]) => [label, side]));
}

/** "Number of blinks": one to three (sets `blinks`). */
export function blinksMenu<O extends { blinks: number }>(): OptionMenu<O> {
  return choiceMenu<O, "blinks">("Number of blinks", "blinks", [["One", 1 as O["blinks"]], ["Two", 2 as O["blinks"]], ["Three", 3 as O["blinks"]]]);
}

/**
 * "Colors": named palettes that set several options at once. The first one
 * should repeat the defaults, and every palette should set the same options,
 * so switching never leaves a colour behind from the previous one.
 */
export function colorMenu<O>(palettes: [string, Partial<O>][]): OptionMenu<O> {
  return { title: "Colors", items: palettes.map(([name, options]) => ({ name, options })) };
}
