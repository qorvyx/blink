// Ready-made tray menus. Every menu item applies the option values it lists.
import type { OptionMenu } from "../types";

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
