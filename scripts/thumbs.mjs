// Makes the pictures in the settings window's animation picker:
// public/thumbs/<id>.webp for every animation in src/overlay/animations/index.ts.
//
//   pnpm thumbs              all animations (and removes pictures of deleted ones)
//   pnpm thumbs cat owl      only these
//   pnpm thumbs cat@0.4      choose the moment by hand (0 = start, 1 = end)
//
// Needs Playwright with Chromium, which is not a dependency of this project:
//   PLAYWRIGHT_MODULE  path to a playwright or playwright-core package, if it
//                      isn't installed where Node finds it
//   CHROMIUM_PATH      browser to use, if Playwright's own isn't installed
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "public/thumbs");
const SIZE = { width: 192, height: 144 };
/** Where in the animation to look for the best moment. */
const MOMENTS = Array.from({ length: 23 }, (_, i) => 0.08 + i * 0.036);

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const name of [process.env.PLAYWRIGHT_MODULE, "playwright-core", "playwright"]) {
    if (!name) continue;
    try {
      return require(name);
    } catch (e) {
      if (name === process.env.PLAYWRIGHT_MODULE) throw e;
    }
  }
  throw new Error("Playwright not found. Set PLAYWRIGHT_MODULE to the path of a playwright-core package.");
}

/**
 * Runs in the page: starts an animation and stops its clock, so any moment can
 * be shown. Returns its length, and the moment it asks for, if any.
 */
async function startPaused(id) {
  const { animations } = await import("/src/overlay/animations/index.ts");
  const stage = document.getElementById("stage");
  for (const a of stage.getAnimations({ subtree: true })) a.cancel();
  await new Promise((done) => setTimeout(done, 50)); // the cancelled run cleans up
  stage.replaceChildren();
  const anim = animations[id];
  anim.play(stage, { ...anim.defaults }, false).catch(() => {}); // rejects when cancelled
  const all = stage.getAnimations({ subtree: true });
  all.forEach((a) => a.pause());
  // Endless loops (a swishing tail) don't count towards the length.
  const length = Math.max(1, ...all.map((a) => Number(a.effect.getComputedTiming().endTime)).filter(Number.isFinite));
  return { length, pictureAt: anim.pictureAt ?? null };
}

/** Runs in the page: how much there is to see (sum of edges). */
async function measure(png) {
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const w = 300, h = 225;
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const at = (x, y, c) => (data[(y * w + x) * 4 + c] * data[(y * w + x) * 4 + 3]) / 255;
  let edges = 0;
  for (let y = 1; y < h; y++) {
    for (let x = 1; x < w; x++) {
      for (let c = 0; c < 3; c++) edges += Math.abs(at(x, y, c) - at(x - 1, y, c)) + Math.abs(at(x, y, c) - at(x, y - 1, c));
      const a = (y * w + x) * 4 + 3;
      edges += Math.abs(data[a] - data[a - 4]) + Math.abs(data[a] - data[a - 4 * w]);
    }
  }
  return edges;
}

/** Runs in the page: crops to the drawing, centres it on a transparent canvas, encodes WebP. */
async function crop({ png, width, height }) {
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const full = new OffscreenCanvas(img.width, img.height);
  const ctx = full.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, img.width, img.height);
  /** Smallest box around the pixels that count, or null. */
  const box = (counts) => {
    let [x0, y0, x1, y1] = [img.width, img.height, 0, 0];
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (!counts((y * img.width + x) * 4)) continue;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
      }
    }
    return x1 > x0 ? [x0, y0, x1, y1] : null;
  };
  const visible = box((i) => data[i + 3] >= 40); // faint glows don't count
  if (!visible) return null;
  let [x0, y0, x1, y1] = visible;
  let pad = 4;
  if (x1 - x0 === img.width && y1 - y0 === img.height) {
    // The whole screen is dimmed: crop to what stands out from the dimming.
    const bright = box((i) => data[i + 3] >= 40 && Math.max(data[i] - data[0], data[i + 1] - data[1], data[i + 2] - data[2]) > 60);
    if (bright) [x0, y0, x1, y1] = bright;
    pad = 14;
    // Full-width effects stay whole.
    if (x1 - x0 > img.width * 0.8) [x0, y0, x1, y1, pad] = [0, 0, img.width, img.height, 0];
  } else if (x1 - x0 === img.width) {
    // A character in a full-width strip (the frog's pond): frame the character.
    const topOf = (x) => {
      let y = y0;
      while (y < y1 && data[(y * img.width + x) * 4 + 3] < 40) y++;
      return y;
    };
    const tops = Array.from({ length: img.width }, (_, x) => topOf(x));
    const strip = [...tops].sort((a, b) => a - b)[img.width >> 1];
    const tall = tops.flatMap((y, x) => (y < strip - (y1 - y0) * 0.3 ? [x] : []));
    if (tall.length) [x0, x1] = [tall[0], tall[tall.length - 1] + 1];
  }
  const scale = Math.min((width - 2 * pad) / (x1 - x0), (height - 2 * pad) / (y1 - y0));
  const out = new OffscreenCanvas(width, height);
  const o = out.getContext("2d");
  o.imageSmoothingQuality = "high";
  // The whole screenshot, placed so the box is centred: a halo around the
  // drawing then fades out instead of being cut off at the box.
  o.drawImage(img, width / 2 - ((x0 + x1) / 2) * scale, height / 2 - ((y0 + y1) / 2) * scale, img.width * scale, img.height * scale);
  const bytes = new Uint8Array(await (await out.convertToBlob({ type: "image/webp", quality: 0.86 })).arrayBuffer());
  return btoa(String.fromCharCode(...bytes));
}

const wanted = new Map(process.argv.slice(2).map((arg) => {
  const [id, at] = arg.split("@");
  if (at !== undefined && !(Number(at) >= 0 && Number(at) <= 1)) throw new Error(`"${arg}": the moment must be between 0 and 1`);
  return [id, at === undefined ? null : Number(at)];
}));

const { chromium } = loadPlaywright();
const server = await createServer({ root, logLevel: "error", server: { port: 1430, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  // 4:3 like the pictures, so full-screen effects fill them.
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(`${server.resolvedUrls.local[0]}preview.html`);
  await page.addStyleTag({ content: "html, body.preview { background: transparent !important } main { display: none }" });
  const ids = await page.evaluate(async () => Object.keys((await import("/src/overlay/animations/index.ts")).animations));
  for (const id of wanted.keys()) if (!ids.includes(id)) throw new Error(`no animation "${id}"; there are: ${ids.join(", ")}`);

  await mkdir(outDir, { recursive: true });
  const show = async (time) => {
    await page.evaluate((t) => document.getElementById("stage").getAnimations({ subtree: true }).forEach((a) => (a.currentTime = t)), time);
    return (await page.screenshot({ omitBackground: true })).toString("base64");
  };
  let failed = 0;
  for (const id of ids) {
    if (wanted.size && !wanted.has(id)) continue;
    const { length, pictureAt } = await page.evaluate(startPaused, id);
    let moment = wanted.get(id) ?? pictureAt;
    if (moment === null) {
      // An open eye has the most detail (iris, pupil, highlights), so take the
      // first moment that comes close to the most detailed one.
      const scores = [];
      for (const m of MOMENTS) scores.push(await page.evaluate(measure, await show(m * length)));
      const best = Math.max(...scores);
      moment = MOMENTS[scores.findIndex((s) => s >= best * 0.97)];
    }
    const webp = await page.evaluate(crop, { png: await show(moment * length), ...SIZE });
    if (!webp) {
      console.error(`${id}: nothing visible at ${moment.toFixed(2)}, no picture made`);
      failed++;
      continue;
    }
    const bytes = Buffer.from(webp, "base64");
    await writeFile(resolve(outDir, `${id}.webp`), bytes);
    console.log(`${id}: moment ${moment.toFixed(2)}, ${(bytes.length / 1024).toFixed(1)} KB`);
  }
  if (!wanted.size) {
    for (const file of await readdir(outDir)) {
      if (file.endsWith(".webp") && !ids.includes(file.slice(0, -5))) {
        await rm(resolve(outDir, file));
        console.log(`removed ${file}: no such animation`);
      }
    }
  }
  if (failed) process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
}
