import { makeRng } from "../core/math.js";

/** Shared procedural textures for the pre-rendered track layer (built once per race). */

/** Square tile of random grain: each pixel black or white with a small random alpha. */
export function grainTile(size: number, seed: number, strength: number, lightShare = 0.2): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const img = g.createImageData(size, size);
  const rng = makeRng(seed);
  for (let i = 0; i < size * size; i++) {
    const r = rng();
    const light = r < lightShare;
    const a = Math.pow(rng(), 2.2) * strength * (light ? 0.6 : 1) * 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = light ? 255 : 0;
    img.data[i * 4 + 3] = a;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Soft blotches (low-frequency variation), tileable by wrapping each blob. */
export function blotchTile(size: number, seed: number, count: number, alpha: number, light = false): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const rng = makeRng(seed);
  for (let n = 0; n < count; n++) {
    const x = rng() * size, y = rng() * size, r = size * (0.04 + rng() * 0.14);
    const a = alpha * (0.4 + rng() * 0.6);
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        const col = light ? "255,255,255" : "0,0,0";
        gr.addColorStop(0, `rgba(${col},${a})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  return c;
}

/** A pattern whose texels map 1:1 onto canvas pixels even though the context is scaled to metres. */
export function pixelPattern(ctx: CanvasRenderingContext2D, tile: HTMLCanvasElement, pxPerM: number, texelsPerPx = 1): CanvasPattern {
  const p = ctx.createPattern(tile, "repeat")!;
  const s = 1 / (pxPerM / texelsPerPx);
  p.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
  return p;
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** Mix two hex colours (t = 0 gives a, 1 gives b). */
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a), B = hexToRgb(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
