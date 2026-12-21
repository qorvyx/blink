import { sizeMenu } from "../kit";
import { eyeAnimation, type BaseEyeOptions } from "./engine";
import { cartoonStyle } from "./styles/cartoon";

/**
 * One big cartoon eye, listed on its own in the Animation menu (not in the
 * Eye icons submenu). Keep it there: the user asked for it to be easy to find.
 * Every eye icon style can also show one eye through its "Number of eyes" menu.
 */
export const oneEye = eyeAnimation(cartoonStyle, {
  id: "one-eye",
  name: "One eye",
  group: null,
  defaults: { count: 1, eyeSize: 160 },
  menus: [sizeMenu<BaseEyeOptions, "eyeSize">("eyeSize", [90, 160, 240, 340])],
});
