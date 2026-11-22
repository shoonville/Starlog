import type { SkyTheme } from "@workspace/api-client-react";
import { hexToRgb } from "./sky";
import { Backdrop, backdropFor, skyShouldBeStill } from "./sky-backdrop";

const THEME_FADE_MS = 900;

type Dot = { x: number; y: number; r: number; a: number; c: string };
type Twinkler = Dot & { sp: number; ph: number };
type Layer = { depth: number; dots: Dot[]; tile: HTMLCanvasElement | null };

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const mod = (v: number, m: number) => ((v % m) + m) % m;

/** Mostly plain white, with a slight mix of cool blue-white and warm white. */
function tint(r: () => number) {
  const k = r();
  if (k < 0.24) return "#d4e0ff";
  if (k < 0.42) return "#fff0dc";
  if (k < 0.5) return "#e6ecff";
  return "#ffffff";
}

/**
 * A background dot: mostly small and faint, some medium, a few brighter.
 * Radii stay well under the smallest journal star (2.2px + glow), and there is no glow,
 * so they never read as something to tap.
 */
function dot(r: () => number, far: boolean): Dot {
  const k = r();
  const x = r(), y = r(), c = tint(r);
  if (far) {
    if (k < 0.9) return { x, y, r: 0.45 + r() * 0.15, a: 0.14 + r() * 0.16, c };
    return { x, y, r: 0.65 + r() * 0.2, a: 0.3 + r() * 0.15, c };
  }
  if (k < 0.72) return { x, y, r: 0.5 + r() * 0.2, a: 0.18 + r() * 0.17, c };
  if (k < 0.95) return { x, y, r: 0.8 + r() * 0.25, a: 0.34 + r() * 0.18, c };
  return { x, y, r: 1.1 + r() * 0.25, a: 0.62 + r() * 0.2, c };
}

/**
 * Decorative starfield over the chosen sky theme (true black by default).
 * Dots are rendered once into offscreen tiles (one per depth layer) and blitted with a
 * parallax offset each frame; only a handful of slow twinklers are drawn per frame.
 * Positions are normalized (0..1) so the field keeps its layout across resizes.
 */
export class Starfield {
  private layers: Layer[];
  private twinklers: Twinkler[];
  private w = 0;
  private h = 0;
  private dpr = 0;
  private backdrop: Backdrop = backdropFor("black");
  /** The previous theme while the new one fades in. */
  private fadeFrom: Backdrop | null = null;
  private fadeStart = 0;

  /** Switches the sky behind the stars, crossfading unless `instant`. */
  setTheme(theme: SkyTheme, instant = false) {
    if (theme === this.backdrop.theme) return;
    this.fadeFrom = instant ? null : this.backdrop;
    this.fadeStart = performance.now();
    this.backdrop = backdropFor(theme);
  }

  constructor(seed = 7) {
    const r = rng(seed);
    // Generated for up to 4,000,000 CSS px²; the viewport area decides how many are used.
    const far: Dot[] = Array.from({ length: 600 }, () => dot(r, true));
    const near: Dot[] = Array.from({ length: 300 }, () => dot(r, false));
    this.layers = [
      { depth: 0.5, dots: far, tile: null },
      { depth: 0.72, dots: near, tile: null },
    ];
    this.twinklers = Array.from({ length: 40 }, () => ({
      x: r(),
      y: r(),
      r: 0.7 + r() * 0.45,
      a: 0.4 + r() * 0.3,
      c: tint(r),
      sp: (Math.PI * 2) / (7 + r() * 8), // one slow breath every 7–15s
      ph: r() * Math.PI * 2,
    }));
  }

  private build(w: number, h: number, dpr: number) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const area = (w * h) / 1_000_000;
    const W = Math.max(1, Math.round(w * dpr));
    const H = Math.max(1, Math.round(h * dpr));
    for (const layer of this.layers) {
      const tile = layer.tile ?? document.createElement("canvas");
      tile.width = W;
      tile.height = H;
      const g = tile.getContext("2d")!;
      g.clearRect(0, 0, W, H);
      const n = Math.min(layer.dots.length, Math.ceil((layer.dots.length / 4) * Math.max(0.4, area)));
      for (let i = 0; i < n; i++) {
        const d = layer.dots[i];
        const x = Math.round(d.x * W) + 0.5;
        const y = Math.round(d.y * H) + 0.5;
        const rad = d.r * dpr;
        g.globalAlpha = d.a;
        g.fillStyle = d.c;
        // draw wrapped copies near edges so the tile repeats seamlessly
        for (const ox of x < 3 ? [0, W] : x > W - 3 ? [0, -W] : [0]) {
          for (const oy of y < 3 ? [0, H] : y > H - 3 ? [0, -H] : [0]) {
            g.beginPath();
            g.arc(x + ox, y + oy, rad, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
      layer.tile = tile;
    }
  }

  /** Paints the sky theme + starfield. offX/offY are accumulated screen-space pan in CSS px. */
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, t: number, offX = 0, offY = 0) {
    if (w <= 0 || h <= 0) return;
    if (w !== this.w || h !== this.h || dpr !== this.dpr) this.build(w, h, dpr);
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    const still = skyShouldBeStill();
    let k = 1;
    if (this.fadeFrom) {
      const p = (performance.now() - this.fadeStart) / THEME_FADE_MS;
      if (p >= 1) this.fadeFrom = null;
      else {
        k = p * p * (3 - 2 * p);
        this.fadeFrom.draw(ctx, w, h, dpr, offX, offY, t, 1, still);
      }
    }
    this.backdrop.draw(ctx, w, h, dpr, offX, offY, t, k, still);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    for (const layer of this.layers) {
      const tile = layer.tile!;
      // snap to whole device pixels so tiny dots stay crisp while panning
      const ox = Math.round(mod(-offX * layer.depth * dpr, W));
      const oy = Math.round(mod(-offY * layer.depth * dpr, H));
      ctx.drawImage(tile, ox, oy);
      if (ox > 0) ctx.drawImage(tile, ox - W, oy);
      if (oy > 0) ctx.drawImage(tile, ox, oy - H);
      if (ox > 0 && oy > 0) ctx.drawImage(tile, ox - W, oy - H);
    }
    const depth = this.layers[1].depth;
    const n = Math.max(6, Math.min(this.twinklers.length, Math.round((this.twinklers.length / 4) * (w * h) / 1_000_000)));
    for (let i = 0; i < n; i++) {
      const s = this.twinklers[i];
      const x = Math.round(mod(s.x * W - offX * depth * dpr, W)) + 0.5;
      const y = Math.round(mod(s.y * H - offY * depth * dpr, H)) + 0.5;
      // gentle: never fully out, eased so the swell is soft
      const k = 0.5 + 0.5 * Math.sin(t * s.sp + s.ph);
      ctx.globalAlpha = s.a * (0.3 + 0.7 * k * k);
      ctx.fillStyle = s.c;
      ctx.beginPath();
      ctx.arc(x, y, s.r * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

const spriteCache = new Map<string, HTMLCanvasElement>();

/**
 * Soft star sprite tinted with its own color. Draw it at 4x the star's radius:
 * the colored disc fills the inner quarter, the glow fades out to the edge.
 */
const glowCache = new Map<string, HTMLCanvasElement>();

/** A soft colored haze with no core or edge, drawn behind a star (e.g. "something is due here"). `rgb` is "r,g,b". */
export function getGlowSprite(rgb: string) {
  let c = glowCache.get(rgb);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, `rgba(${rgb},0.55)`);
  grd.addColorStop(0.25, `rgba(${rgb},0.36)`);
  grd.addColorStop(0.5, `rgba(${rgb},0.14)`);
  grd.addColorStop(0.75, `rgba(${rgb},0.04)`);
  grd.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  glowCache.set(rgb, c);
  return c;
}

export function getSprite(hex: string) {
  let c = spriteCache.get(hex);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = c.height = 160;
  const g = c.getContext("2d")!;
  const [r, gg, b] = hexToRgb(hex);
  const mix = (k: number) => [r, gg, b].map((v) => Math.round(v + (255 - v) * k)).join(",");
  const grd = g.createRadialGradient(80, 80, 0, 80, 80, 80);
  grd.addColorStop(0, `rgba(${mix(0.62)},1)`);
  grd.addColorStop(0.1, `rgba(${mix(0.32)},1)`);
  grd.addColorStop(0.2, `rgba(${mix(0.08)},0.96)`);
  grd.addColorStop(0.26, `rgba(${r},${gg},${b},0.62)`);
  grd.addColorStop(0.36, `rgba(${r},${gg},${b},0.32)`);
  grd.addColorStop(0.55, `rgba(${r},${gg},${b},0.14)`);
  grd.addColorStop(0.78, `rgba(${r},${gg},${b},0.05)`);
  grd.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 160, 160);
  spriteCache.set(hex, c);
  return c;
}
