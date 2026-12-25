// Browser playground: `pnpm dev`, then open http://localhost:1420/preview.html.
// Edit an animation file and it hot-reloads here; no app rebuild needed.
import { animations as listed, mergedOptions } from "./animations";
import { breakTime } from "./animations/break";
import "./overlay.css";

/** Those people can pick, and the one of a break. */
const animations = { ...listed, [breakTime.id]: breakTime };
const stage = document.getElementById("stage")!;
const picker = document.getElementById("animation") as HTMLSelectElement;
const optionsBox = document.getElementById("options") as HTMLTextAreaElement;
const button = document.getElementById("play") as HTMLButtonElement;

const dark = document.getElementById("dark") as HTMLInputElement;
dark.addEventListener("change", () => document.body.classList.toggle("dark", dark.checked));

for (const a of Object.values(animations)) picker.add(new Option(a.name, a.id));

const showDefaults = () => {
  optionsBox.value = JSON.stringify(animations[picker.value].defaults, null, 2);
};
picker.addEventListener("change", showDefaults);
showDefaults();

button.addEventListener("click", async () => {
  const anim = animations[picker.value];
  let opts = anim.defaults;
  try {
    opts = mergedOptions(anim, JSON.parse(optionsBox.value));
  } catch {
    optionsBox.setCustomValidity("Options must be valid JSON");
    optionsBox.reportValidity();
    return;
  }
  optionsBox.setCustomValidity("");
  button.disabled = true;
  const reduced = (document.getElementById("reduced") as HTMLInputElement).checked;
  try {
    await anim.play(stage, opts, reduced);
  } catch (e) {
    console.error("animation failed:", e);
    // Shown on the options box, where the cause usually is; cleared on the next Play.
    optionsBox.setCustomValidity(`Animation failed: ${e instanceof Error ? e.message : String(e)}`);
    optionsBox.reportValidity();
  } finally {
    button.disabled = false;
  }
});
