/**
 * Every reminder animation implements this. To add one: create a file in
 * this folder that exports a BlinkAnimation, then add it to index.ts.
 * README.md in this folder walks through it; kit/ has the building blocks.
 */
export interface BlinkAnimation<O extends object = Record<string, unknown>> {
  /** Stable id, used in settings.json ("animation": "<id>"). */
  id: string;
  /** Human-readable name for menus and the settings window. */
  name: string;
  /** The moment its picture shows, 0–1 of its length; only if `pnpm thumbs` picks a bad moment. */
  pictureAt?: number;
  /** Optional tray submenu to list it under (e.g. "Eye icons"). */
  group?: string;
  /**
   * Default options; settings.json values are merged on top. Keep option
   * names stable: renaming one resets users' saved value to the default.
   * Include `speed` (1 = normal) so every animation can be slowed down.
   */
  defaults: O;
  /** Quick-choice menus shown in the tray for this animation (e.g. Size). */
  menus?: OptionMenu<O>[];
  /**
   * Play once inside `stage` (a full-screen, transparent, click-through layer)
   * and resolve when finished. Must leave the stage visually empty afterwards.
   * Only animate transform/opacity so the GPU compositor does the work.
   * With `reducedMotion`, replace movement with fades. Use kit/Scene: it
   * handles speed, timing and cleanup.
   */
  play(stage: HTMLElement, options: O, reducedMotion: boolean): Promise<void>;
}

/** A tray submenu: picking an item applies its option values. */
export interface OptionMenu<O> {
  title: string;
  items: { name: string; options: Partial<O> }[];
}
