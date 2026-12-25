// The only file that talks to the Rust core (src-tauri/src/control.rs).
import { invoke } from "@tauri-apps/api/core";
import { TauriEvent, listen } from "@tauri-apps/api/event";

export type Options = Record<string, unknown>;

/** Settings that aren't about one animation. */
export interface General {
  animation: string;
  intervalSecs: number;
  pauseWhenIdle: boolean;
  idleAfterSecs: number;
  paused: boolean;
  autostart: boolean;
  /** Play a different animation each time. */
  rotate: boolean;
  /** Ids of the animations that take turns; all of them if empty. */
  favorites: string[];
  quietHours: boolean;
  /** 24-hour "HH:MM". */
  quietFrom: string;
  quietTo: string;
  /** Hold a reminder back while the user is typing or moving the mouse. */
  waitForPause: boolean;
  quietInCalls: boolean;
  /** Start the countdown again after being away. */
  freshStart: boolean;
  longSessions: boolean;
  breakReminder: boolean;
  breakEverySecs: number;
  /** 10 to 60, or 300: a break away from the screen, with only a short animation. */
  breakSecs: number;
  /** Count blinks with the webcam, and remind as soon as there is none for a minute divided by `blinksPerMinute`. */
  countBlinks: boolean;
  blinksPerMinute: number;
}

/** What the camera is doing; `error` is a sentence. */
export type Camera =
  | { state: "off" | "downloading" | "starting" | "counting" | "tooSlow" | "tooDark" | "cameraInUse" | "noCamera" }
  | { state: "failed"; error: string };

/** Everything Rust knows; sent with every answer and after every change. */
export interface Snapshot extends General {
  /** Grows with every change. */
  revision: number;
  animationOptions: Record<string, Options>;
  /** False if this system doesn't report keyboard and mouse use, so not when you're away either. */
  idleSupported: boolean;
  /** False if this system can't tell about calls and videos. */
  callsSupported: boolean;
  /** False if blinks can't be counted on this system. */
  cameraSupported: boolean;
  camera: Camera;
  /** The face model is on this computer already. */
  cameraHasModels: boolean;
  /** Offer the blink test in the camera view: Blink was started with BLINK_ENV=dev. */
  dev: boolean;
  /** Why the last save failed; the change still applies until Blink quits. */
  saveError: string | null;
}

// Listening as this window (not "any") is what makes Tauri leave closing to us.
const target = { kind: "WebviewWindow", label: "settings" } as const;

export const bridge = {
  get: () => invoke<Snapshot>("settings_get"),
  update: (patch: Partial<Omit<General, "paused" | "autostart">>) => invoke<Snapshot>("settings_update", { patch }),
  setOptions: (animation: string, options: Options) => invoke<Snapshot>("settings_set_options", { animation, options }),
  resetOptions: (animation: string) => invoke<Snapshot>("settings_reset_options", { animation }),
  setPaused: (paused: boolean) => invoke<Snapshot>("settings_set_paused", { paused }),
  setAutostart: (on: boolean) => invoke<Snapshot>("settings_set_autostart", { on }),
  blinkNow: () => invoke<void>("settings_blink_now"),
  breakNow: () => invoke<void>("settings_break_now"),
  viewCamera: (on: boolean) => invoke<void>("settings_view_camera", { on }),
  cameraPicture: () => invoke<ArrayBuffer>("settings_camera_picture"),
  saveBlinkTest: (run: number, part: number, data: string) => invoke<void>("settings_save_blink_test", { run, part, data }),
  close: () => invoke<void>("settings_close"),
  onChanged: (handle: (s: Snapshot) => void) => listen<Snapshot>("settings://changed", (e) => handle(e.payload), { target }),
  onCloseRequested: (handle: () => void) => listen(TauriEvent.WINDOW_CLOSE_REQUESTED, handle, { target }),
};
