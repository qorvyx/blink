import type { BlinkAnimation } from "./types";
import { EASE, Scene, clamp, div, sizeMenu, svg, type Key } from "./kit";
import "./eyelids.css";

export interface EyelidOptions {
  /** How far each lid travels in, as a fraction of screen height (0–0.5). */
  coverage: number;
  /** Lid opacity at full close (0–1). */
  opacity: number;
  /** Lid color. A deep shadow tone reads as an eyelid, pure black as a glitch. */
  color: string;
  /** Strength of the light rim at the lid edge (0 = off). Keeps the lid
   *  visible on dark screens, where the dark body barely shows. */
  rim: number;
  /** Rim color. */
  rimColor: string;
  /** Draw eyelashes along the lid edges, so the lids read as eyelids. */
  lashes: boolean;
  /** Lash color. */
  lashColor: string;
  /** Speed multiplier: 1 = natural blink (~450 ms), 2 = twice as fast. */
  speed: number;
}

// Timings follow a real blink: fast close, brief hold, slower open,
// after a short drowsy droop that sets it up.
const DROOP_MS = 200;
const LIFT_MS = 110;
const CLOSE_MS = 120;
const HOLD_MS = 110;
const OPEN_MS = 300;

/**
 * Lashes along the lid's curved edge. The CSS edge is half an ellipse
 * (border-radius 50% / 100%) with rx = W/2 and ry = H, so lashes are placed
 * on that ellipse and point along its outward normal, splaying toward the
 * corners like real lashes. Upper lid: longer, denser; lower lid: short, sparse.
 */
function lashes(edge: "top" | "bottom", W: number, H: number, color: string): SVGSVGElement {
  const top = edge === "top";
  const count = top ? 46 : 30;
  const base = Math.max(10, Math.min(W, 4000) * (top ? 0.011 : 0.006));
  const rx = W / 2, ry = H;
  const paths: SVGElement[] = [];
  for (let i = 1; i < count; i++) {
    const th = (Math.PI * i) / count; // 0..π along the edge
    const x = rx + rx * Math.cos(th);
    const y = top ? ry * Math.sin(th) : H - ry * Math.sin(th);
    let nx = Math.cos(th) / rx, ny = (top ? 1 : -1) * Math.sin(th) / ry;
    const n = Math.hypot(nx, ny);
    nx /= n; ny /= n;
    const center = 1 - Math.abs(Math.cos(th)); // 1 in the middle, 0 at corners
    const len = base * (0.65 + 0.5 * center);
    const splay = Math.cos(th) * 0.5; // tilt outward toward the corners
    const ex = x + (nx + splay) * len, ey = y + ny * len;
    const cx = x + nx * len * 0.6, cy = y + ny * len * 0.6;
    paths.push(svg("path", { d: `M${x.toFixed(1)} ${y.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}` }));
  }
  return svg("svg", {
    class: "lashes", width: W, height: H, viewBox: `0 0 ${W} ${H}`,
    fill: "none", stroke: color, "stroke-width": top ? 2.6 : 2, "stroke-linecap": "round",
  }, paths);
}

export const eyelids: BlinkAnimation<EyelidOptions> = {
  id: "eyelids",
  name: "Soft eyelids",
  defaults: { coverage: 0.18, opacity: 0.5, color: "#1b1420", rim: 0.55, rimColor: "#e9def5", lashes: true, lashColor: "#1b1420", speed: 1 },

  menus: [sizeMenu("coverage", [0.1, 0.18, 0.28, 0.4])],

  async play(stage, o, reducedMotion) {
    const s = new Scene(stage, o.speed);
    const t = s.t;
    const layer = s.add(div("eyelids"));
    layer.style.setProperty("--lid-color", o.color);
    layer.style.setProperty("--lid-depth", `${clamp(o.coverage, 0.02, 0.5) * 100}vh`);
    layer.style.setProperty("--lid-rim", String(clamp(o.rim, 0, 1)));
    layer.style.setProperty("--lid-rim-color", o.rimColor);

    const top = div("lid lid-top");
    const bottom = div("lid lid-bottom");
    layer.append(top, bottom);
    if (o.lashes) {
      const W = top.offsetWidth, H = top.offsetHeight;
      top.append(lashes("top", W, H, o.lashColor));
      bottom.append(lashes("bottom", W, H, o.lashColor));
    }

    // Drowsy droop, a little lift (anticipation), a fast close that presses
    // a touch past shut (squash), a hold, and a slower open that settles.
    const DROOPED = t(DROOP_MS), LIFTED = DROOPED + t(LIFT_MS), SHUT = LIFTED + t(CLOSE_MS);
    const PRESSED = SHUT + t(50), REOPEN = SHUT + t(HOLD_MS), OPEN = REOPEN + t(OPEN_MS), total = OPEN + t(60);
    const op = clamp(o.opacity, 0, 1);

    const keys = (dir: 1 | -1): Key[] => {
      const y = (pct: number) => `translateY(${-pct * dir}%)`;
      return reducedMotion
        ? [[0, { opacity: 0, transform: "translateY(0)" }], [SHUT, { opacity: op }], [REOPEN, { opacity: op }], [total, { opacity: 0 }]]
        : [
            [0, { opacity: 0, transform: y(100) }, "cubic-bezier(.3,0,.5,1)"],
            [DROOPED, { opacity: op * 0.7, transform: y(78) }, EASE.inOut],
            [LIFTED, { opacity: op * 0.7, transform: y(88) }, "cubic-bezier(.5,0,.9,.6)"],
            [SHUT, { opacity: op, transform: y(-3) }],
            [PRESSED, { opacity: op, transform: y(0) }],
            [REOPEN, { opacity: op, transform: y(0) }, EASE.open],
            [OPEN, { opacity: op * 0.4, transform: y(104) }, "ease-out"],
            [total, { opacity: 0, transform: y(100) }],
          ];
    };
    s.animate(top, keys(1));
    s.animate(bottom, keys(-1));
    await s.run(total);
  },
};
