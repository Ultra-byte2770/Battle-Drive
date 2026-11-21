import { makeRng } from "../core/math.js";
import { Track } from "../track/Track.js";
import type { CityLayout } from "../track/City.js";
import { mix, rgba } from "./textures.js";

/**
 * Scenery around the circuit, painted once into the static track layer.
 * Every track has its own setting; everything here is decoration and never
 * touches the simulation (no collision, no line-of-sight effect).
 */
export type SceneryStyle = "city" | "boulevard" | "forest" | "industrial" | "stadium";

export const SCENERY_BY_TRACK: Record<string, SceneryStyle> = {
  "neon-circuit": "city",
  "velocity-run": "boulevard",
  switchback: "forest",
  ironworks: "industrial",
  "apex-circuit": "stadium",
};

/** Light comes from the top left: shadows fall down and to the right (metres per metre of height). */
export const SHADOW_X = 0.22;
export const SHADOW_Y = 0.3;

/** Fast "how far is this point from the road edge" lookup (spatial hash of centreline samples). */
export class RoadField {
  private cells = new Map<number, number[]>();
  private readonly cell = 12;
  private maxHw = 0;

  constructor(private readonly t: Track) {
    for (let i = 0; i < t.count; i++) {
      const k = this.key(Math.floor(t.px[i] / this.cell), Math.floor(t.py[i] / this.cell));
      let a = this.cells.get(k);
      if (!a) this.cells.set(k, (a = []));
      a.push(i);
      this.maxHw = Math.max(this.maxHw, t.hw[i]);
    }
  }

  private key(cx: number, cy: number): number {
    return (cx + 4096) * 8192 + (cy + 4096);
  }

  /** Distance from (x, y) to the nearest road edge (negative = on the road). Capped at `cap`. */
  clearance(x: number, y: number, cap = 40): number {
    const t = this.t;
    const reach = Math.ceil((cap + this.maxHw) / this.cell);
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    let best = cap;
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        const a = this.cells.get(this.key(cx + dx, cy + dy));
        if (!a) continue;
        for (const i of a) {
          const d = Math.hypot(t.px[i] - x, t.py[i] - y) - t.hw[i];
          if (d < best) best = d;
        }
      }
    }
    return best;
  }
}

/** Simple occupancy test so scenery pieces do not overlap each other. */
export class Occupancy {
  private items: { x: number; y: number; r: number }[] = [];
  private grid = new Map<number, number[]>();
  private readonly cell = 16;

  private key(cx: number, cy: number): number {
    return (cx + 4096) * 8192 + (cy + 4096);
  }

  free(x: number, y: number, r: number): boolean {
    const reach = Math.ceil((r + 30) / this.cell);
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        const a = this.grid.get(this.key(cx + dx, cy + dy));
        if (!a) continue;
        for (const n of a) {
          const o = this.items[n];
          if (Math.hypot(o.x - x, o.y - y) < o.r + r) return false;
        }
      }
    }
    return true;
  }

  add(x: number, y: number, r: number): void {
    const n = this.items.push({ x, y, r }) - 1;
    const k = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell));
    let a = this.grid.get(k);
    if (!a) this.grid.set(k, (a = []));
    a.push(n);
  }
}

export interface SceneArea {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

type Theme = Track["def"]["theme"];

interface Ctx {
  ctx: CanvasRenderingContext2D;
  t: Track;
  th: Theme;
  area: SceneArea;
  field: RoadField;
  occ: Occupancy;
  rng: () => number;
}

// ------------------------------------------------------------------ shared pieces

/** Shadow of an axis-aligned box of the given height (the swept rectangle). */
function boxShadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, height: number, alpha = 0.5): void {
  const sx = height * SHADOW_X, sy = height * SHADOW_Y;
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w + sx, y + sy);
  ctx.lineTo(x + w + sx, y + h + sy);
  ctx.lineTo(x + sx, y + h + sy);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
}

function circleShadow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, height: number, alpha = 0.45): void {
  const sx = height * SHADOW_X, sy = height * SHADOW_Y;
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.arc(x + sx, y + sy, r, 0, Math.PI * 2);
  ctx.fill();
  // Fill the band between the two circles.
  const a = Math.atan2(sy, sx) + Math.PI / 2;
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  ctx.lineTo(x + sx + Math.cos(a) * r, y + sy + Math.sin(a) * r);
  ctx.lineTo(x + sx - Math.cos(a) * r, y + sy - Math.sin(a) * r);
  ctx.lineTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
  ctx.closePath();
  ctx.fill();
}

function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 1): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
  g.addColorStop(0, rgba(color, 0.55 * alpha));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  ctx.fillStyle = rgba("#ffffff", 0.9 * alpha);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Rejection-sample a spot at least `minClear` m from the road and free of other scenery. */
function findSpot(c: Ctx, r: number, minClear: number, maxClear = Infinity, tries = 40): { x: number; y: number } | null {
  const { area } = c;
  for (let n = 0; n < tries; n++) {
    const x = area.x0 + r + c.rng() * (area.w - 2 * r);
    const y = area.y0 + r + c.rng() * (area.h - 2 * r);
    const cl = c.field.clearance(x, y, Math.min(60, maxClear + r + 1));
    if (cl < minClear + r || cl - r > maxClear) continue;
    if (!c.occ.free(x, y, r)) continue;
    return { x, y };
  }
  return null;
}

/** A rooftop: base, parapet, rooftop plant, the odd helipad, and neon trim in an accent colour. */
function building(c: Ctx, x: number, y: number, w: number, h: number, height: number, base: string, accent: string, opts: { helipad?: boolean; trim?: boolean; pool?: boolean } = {}): void {
  const { ctx, rng } = c;
  boxShadow(ctx, x, y, w, h, height, 0.55);
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, mix(base, "#ffffff", 0.07));
  g.addColorStop(1, mix(base, "#000000", 0.25));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // Parapet: a lit top-left edge and a shaded bottom-right edge.
  ctx.lineWidth = 0.45;
  ctx.strokeStyle = mix(base, "#ffffff", 0.22);
  ctx.beginPath();
  ctx.moveTo(x + 0.2, y + h - 0.2);
  ctx.lineTo(x + 0.2, y + 0.2);
  ctx.lineTo(x + w - 0.2, y + 0.2);
  ctx.stroke();
  ctx.strokeStyle = mix(base, "#000000", 0.45);
  ctx.beginPath();
  ctx.moveTo(x + w - 0.2, y + 0.2);
  ctx.lineTo(x + w - 0.2, y + h - 0.2);
  ctx.lineTo(x + 0.2, y + h - 0.2);
  ctx.stroke();

  const inset = 1.6;
  if (opts.pool && w > 10 && h > 8) {
    // Rooftop pool, lit from inside.
    const pw = Math.min(w - 4, 4 + rng() * 6), ph = Math.min(h - 4, 2.5 + rng() * 3);
    const px = x + 2 + rng() * (w - pw - 4), py = y + 2 + rng() * (h - ph - 4);
    const pg = ctx.createLinearGradient(px, py, px + pw, py + ph);
    pg.addColorStop(0, "#38e6ff");
    pg.addColorStop(1, "#0b6a9a");
    ctx.fillStyle = "rgba(220,240,255,0.5)";
    ctx.fillRect(px - 0.4, py - 0.4, pw + 0.8, ph + 0.8);
    ctx.fillStyle = pg;
    ctx.fillRect(px, py, pw, ph);
  } else if (opts.helipad && w > 16 && h > 16) {
    const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) * 0.32;
    ctx.fillStyle = mix(base, "#000000", 0.35);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,216,58,0.75)";
    ctx.lineWidth = 0.35;
    ctx.stroke();
    ctx.fillStyle = "rgba(240,244,250,0.75)";
    const s = r * 0.5;
    ctx.fillRect(cx - s * 0.6, cy - s, s * 0.25, s * 2);
    ctx.fillRect(cx + s * 0.35, cy - s, s * 0.25, s * 2);
    ctx.fillRect(cx - s * 0.6, cy - s * 0.12, s * 1.2, s * 0.24);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      glowDot(ctx, cx + Math.cos(a) * (r + 0.8), cy + Math.sin(a) * (r + 0.8), 0.18, "#7dffb0", 0.8);
    }
  } else {
    // Rooftop plant: air-handling units, vents, a water tank.
    const units = 2 + Math.floor(rng() * 5);
    for (let k = 0; k < units; k++) {
      const uw = 1.4 + rng() * 2.6, uh = 1.2 + rng() * 2;
      if (w - 2 * inset - uw < 0 || h - 2 * inset - uh < 0) continue;
      const ux = x + inset + rng() * (w - 2 * inset - uw), uy = y + inset + rng() * (h - 2 * inset - uh);
      boxShadow(ctx, ux, uy, uw, uh, 1.6, 0.45);
      ctx.fillStyle = mix(base, "#9aa6c0", 0.25);
      ctx.fillRect(ux, uy, uw, uh);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 0.1;
      for (let lx = ux + 0.4; lx < ux + uw - 0.2; lx += 0.4) {
        ctx.beginPath();
        ctx.moveTo(lx, uy + 0.2);
        ctx.lineTo(lx, uy + uh - 0.2);
        ctx.stroke();
      }
      if (rng() < 0.4) {
        // Fan
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.beginPath();
        ctx.arc(ux + uw / 2, uy + uh / 2, Math.min(uw, uh) * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (rng() < 0.45 && w > 9 && h > 9) {
      const r = 1.2 + rng() * 1;
      const tx = x + inset + r + rng() * (w - 2 * inset - 2 * r), ty = y + inset + r + rng() * (h - 2 * inset - 2 * r);
      circleShadow(ctx, tx, ty, r, 3, 0.45);
      const tg = ctx.createRadialGradient(tx - r * 0.4, ty - r * 0.4, 0, tx, ty, r);
      tg.addColorStop(0, "#5a6074");
      tg.addColorStop(1, "#22252f");
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.arc(tx, ty, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (opts.trim !== false && rng() < 0.75) {
    // Neon trim along one or two roof edges.
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 18;
    ctx.lineWidth = 0.28;
    ctx.globalAlpha = 0.85;
    const edges = [
      [x, y, x + w, y],
      [x + w, y, x + w, y + h],
      [x + w, y + h, x, y + h],
      [x, y + h, x, y],
    ];
    const first = Math.floor(rng() * 4);
    const count = rng() < 0.5 ? 1 : 2;
    for (let k = 0; k < count; k++) {
      const e = edges[(first + k) % 4];
      ctx.beginPath();
      ctx.moveTo(e[0], e[1]);
      ctx.lineTo(e[2], e[3]);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Aviation light on tall buildings.
  if (height > 30) glowDot(ctx, x + w - 0.8, y + 0.8, 0.22, "#ff3340", 0.9);
}

function tree(ctx: CanvasRenderingContext2D, rng: () => number, x: number, y: number, r: number, palette: string[]): void {
  const base = palette[Math.floor(rng() * palette.length)];
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, mix(base, "#ffffff", 0.16));
  g.addColorStop(0.7, base);
  g.addColorStop(1, mix(base, "#000000", 0.4));
  ctx.fillStyle = g;
  ctx.beginPath();
  // Lumpy canopy outline.
  const lumps = 7 + Math.floor(rng() * 4);
  for (let k = 0; k <= lumps; k++) {
    const a = (k / lumps) * Math.PI * 2;
    const rr = r * (0.82 + rng() * 0.22);
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (k === 0) ctx.moveTo(px, py);
    else ctx.quadraticCurveTo(x + Math.cos(a - Math.PI / lumps) * r * 1.08, y + Math.sin(a - Math.PI / lumps) * r * 1.08, px, py);
  }
  ctx.closePath();
  ctx.fill();
  // A couple of inner clumps catching the light.
  for (let k = 0; k < 3; k++) {
    const a = rng() * Math.PI * 2, d = r * 0.45 * rng();
    const cr = r * (0.25 + rng() * 0.2);
    ctx.fillStyle = rgba(mix(base, "#d8ffc8", 0.25), 0.25);
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * d - r * 0.15, y + Math.sin(a) * d - r * 0.15, cr, 0, Math.PI * 2);
    ctx.fill();
  }
}

function palm(ctx: CanvasRenderingContext2D, rng: () => number, x: number, y: number, r: number): void {
  // Trunk shadow then fronds radiating from the crown.
  ctx.strokeStyle = "rgba(0,0,0,0.4)";
  ctx.lineWidth = r * 0.22;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 7 * SHADOW_X * 1.4, y + 7 * SHADOW_Y * 1.4);
  ctx.stroke();
  const fronds = 7 + Math.floor(rng() * 3);
  const rot = rng() * Math.PI;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < fronds; k++) {
      const a = rot + (k / fronds) * Math.PI * 2 + (rng() - 0.5) * 0.3;
      const len = r * (0.85 + rng() * 0.3);
      const ox = pass === 0 ? 7 * SHADOW_X * 1.5 : 0, oy = pass === 0 ? 7 * SHADOW_Y * 1.5 : 0;
      const ex = x + ox + Math.cos(a) * len, ey = y + oy + Math.sin(a) * len;
      const nx = -Math.sin(a), ny = Math.cos(a);
      const bend = len * 0.18;
      ctx.fillStyle = pass === 0 ? "rgba(0,0,0,0.35)" : k % 2 ? "#1d4a33" : "#245c3c";
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy);
      ctx.quadraticCurveTo(x + ox + Math.cos(a) * len * 0.5 + nx * (bend + len * 0.12), y + oy + Math.sin(a) * len * 0.5 + ny * (bend + len * 0.12), ex, ey);
      ctx.quadraticCurveTo(x + ox + Math.cos(a) * len * 0.5 + nx * (bend - len * 0.12), y + oy + Math.sin(a) * len * 0.5 + ny * (bend - len * 0.12), x + ox, y + oy);
      ctx.fill();
    }
  }
  ctx.fillStyle = "#4a3a22";
  ctx.beginPath();
  ctx.arc(x, y, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
}

function rock(ctx: CanvasRenderingContext2D, rng: () => number, x: number, y: number, r: number): void {
  const pts: [number, number][] = [];
  const n = 6 + Math.floor(rng() * 4);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const rr = r * (0.7 + rng() * 0.35);
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath();
  pts.forEach(([px, py], k) => (k ? ctx.lineTo(px + r * 0.5, py + r * 0.7) : ctx.moveTo(px + r * 0.5, py + r * 0.7)));
  ctx.fill();
  const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  g.addColorStop(0, "#5d6470");
  g.addColorStop(1, "#262a32");
  ctx.fillStyle = g;
  ctx.beginPath();
  pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.fill();
}

// ------------------------------------------------------------------ grandstands

/** Grandstand following the road between two lap distances, on one side, set back from the barrier. */
function grandstand(c: Ctx, sFrom: number, sTo: number, side: -1 | 1, gap: number, depth: number, roofed: boolean): boolean {
  const { t, ctx, rng, th } = c;
  const iFrom = Math.round(sFrom / t.step), iTo = Math.round(sTo / t.step);
  const idx: number[] = [];
  for (let i = iFrom; i <= iTo; i++) idx.push(((i % t.count) + t.count) % t.count);
  const at = (i: number, off: number): [number, number] => [t.px[i] - t.ty[i] * side * (t.hw[i] + off), t.py[i] + t.tx[i] * side * (t.hw[i] + off)];
  // Must be clear of every other part of the road, and of other scenery.
  for (let k = 0; k < idx.length; k += 6) {
    for (const off of [gap, gap + depth / 2, gap + depth]) {
      const [x, y] = at(idx[k], off);
      if (c.field.clearance(x, y, gap + 2) < gap - 0.5) return false;
      if (!c.occ.free(x, y, 2)) return false;
    }
  }
  const band = (o0: number, o1: number): void => {
    ctx.beginPath();
    idx.forEach((i, k) => {
      const [x, y] = at(i, o0);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    for (let k = idx.length - 1; k >= 0; k--) {
      const [x, y] = at(idx[k], o1);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  };
  // Shadow, structure, tiers of seats with spectators.
  ctx.save();
  ctx.translate(8 * SHADOW_X, 8 * SHADOW_Y);
  band(gap, gap + depth);
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fill();
  ctx.restore();
  band(gap, gap + depth);
  ctx.fillStyle = "#1b1f2b";
  ctx.fill();
  const rows = Math.max(3, Math.floor(depth / 1.1));
  for (let r = 0; r < rows; r++) {
    const o0 = gap + 0.6 + (r * (depth - 1.2)) / rows;
    band(o0, o0 + (depth - 1.2) / rows - 0.25);
    ctx.fillStyle = mix("#2a3042", "#4a5470", r / rows);
    ctx.fill();
  }
  // Spectators: little dots in team colours, thinning toward the back.
  const crowd = ["#ff3b6b", "#22e6ff", "#ffd83a", "#e9edf5", "#b6ff1a", "#a23bff", "#ff8a2a", th.left, th.right];
  for (let k = 0; k < idx.length; k++) {
    for (let r = 0; r < rows; r++) {
      if (rng() < 0.25 + (r / rows) * 0.3) continue;
      const along = rng();
      const i = idx[k];
      const off = gap + 0.6 + ((r + 0.5) * (depth - 1.2)) / rows + (rng() - 0.5) * 0.3;
      const [x, y] = at(i, off);
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x + (along - 0.5) * 0.4 - 0.15, y - 0.15, 0.3, 0.3);
    }
  }
  ctx.globalAlpha = 1;
  if (roofed) {
    // Cantilevered roof over the back half, with truss lines and a lit front edge.
    band(gap + depth * 0.45, gap + depth + 0.6);
    ctx.fillStyle = "rgba(40,46,62,0.94)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 0.15;
    for (let k = 0; k < idx.length; k += 8) {
      const [ax, ay] = at(idx[k], gap + depth * 0.45), [bx, by] = at(idx[k], gap + depth + 0.6);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    ctx.save();
    ctx.strokeStyle = th.glow;
    ctx.shadowColor = th.glow;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 0.25;
    ctx.beginPath();
    idx.forEach((i, k) => {
      const [x, y] = at(i, gap + depth * 0.45);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }
  // Front fence.
  ctx.strokeStyle = "rgba(200,210,230,0.35)";
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  idx.forEach((i, k) => {
    const [x, y] = at(i, gap - 0.2);
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  for (let k = 0; k < idx.length; k += 4) {
    const [x, y] = at(idx[k], gap + depth / 2);
    c.occ.add(x, y, depth / 2 + 1);
  }
  return true;
}

/** Stands along the start straight (both sides where there is room). */
function startStands(c: Ctx, length: number, depth: number, roofed: boolean): void {
  const L = c.t.length;
  for (const side of [-1, 1] as const) {
    // Try a few placements around the line, longest first.
    for (const [a, b] of [[-length * 0.65, length * 0.35], [-length * 0.5, length * 0.2], [-length * 0.3, length * 0.1]]) {
      if (grandstand(c, L + a, L + b, side, 4.2, depth, roofed)) break;
    }
  }
}

// ------------------------------------------------------------------ settings

function city(c: Ctx, dense: number): void {
  const { rng, th } = c;
  const bases = ["#141a2e", "#171d33", "#1a1f30", "#121827"];
  const accents = [th.left, th.right, th.glow, "#8a5bff"];
  for (let n = 0; n < dense; n++) {
    const w = 9 + rng() * 22, h = 9 + rng() * 22;
    const r = Math.hypot(w, h) / 2;
    const spot = findSpot(c, r, 5);
    if (!spot) continue;
    const height = 10 + rng() * (r > 14 ? 60 : 30);
    c.occ.add(spot.x, spot.y, r + 1.5);
    building(c, spot.x - w / 2, spot.y - h / 2, w, h, height, bases[Math.floor(rng() * bases.length)], accents[Math.floor(rng() * accents.length)], { helipad: rng() < 0.3, pool: rng() < 0.08 });
  }
  // Street trees in the gaps.
  for (let n = 0; n < dense * 2; n++) {
    const r = 1.4 + rng() * 1.2;
    const spot = findSpot(c, r, 4, 26, 12);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r);
    circleShadow(c.ctx, spot.x, spot.y, r, 4, 0.4);
    tree(c.ctx, rng, spot.x, spot.y, r, ["#14362a", "#174030", "#11302a"]);
  }
}

function boulevard(c: Ctx): void {
  const { rng, ctx, th } = c;
  // Palms lining the road, low villas with pools, a few towers further out.
  for (let i = 0; i < c.t.count; i += Math.round(11 / c.t.step)) {
    for (const side of [-1, 1] as const) {
      const off = c.t.hw[i] + 6 + rng() * 2;
      const x = c.t.px[i] - c.t.ty[i] * side * off, y = c.t.py[i] + c.t.tx[i] * side * off;
      if (c.field.clearance(x, y, 10) < 4.5 || !c.occ.free(x, y, 2.5)) continue;
      c.occ.add(x, y, 2.5);
      palm(ctx, rng, x, y, 2.6 + rng() * 0.8);
    }
  }
  for (let n = 0; n < 40; n++) {
    const w = 12 + rng() * 14, h = 10 + rng() * 12;
    const r = Math.hypot(w, h) / 2;
    const spot = findSpot(c, r, 8);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r + 2);
    building(c, spot.x - w / 2, spot.y - h / 2, w, h, 6 + rng() * 10, rng() < 0.5 ? "#2a2030" : "#30242a", rng() < 0.5 ? th.left : th.right, { pool: rng() < 0.6, trim: rng() < 0.5 });
  }
  for (let n = 0; n < 14; n++) {
    const w = 14 + rng() * 14, h = 14 + rng() * 14;
    const r = Math.hypot(w, h) / 2;
    const spot = findSpot(c, r, 20);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r + 2);
    building(c, spot.x - w / 2, spot.y - h / 2, w, h, 30 + rng() * 40, "#1d1828", rng() < 0.5 ? th.left : th.glow, { helipad: rng() < 0.4 });
  }
  for (let n = 0; n < 120; n++) {
    const spot = findSpot(c, 2.6, 6, Infinity, 10);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, 2.6);
    palm(ctx, rng, spot.x, spot.y, 2.4 + rng() * 0.9);
  }
}

function forest(c: Ctx): void {
  const { rng, ctx } = c;
  const palette = ["#0f2a1c", "#123222", "#163a27", "#0d2418", "#1a4029"];
  const trees: { x: number; y: number; r: number }[] = [];
  // Clumps: pick a centre, scatter trees around it.
  for (let clump = 0; clump < 70; clump++) {
    const centre = findSpot(c, 4, 4, Infinity, 20);
    if (!centre) continue;
    const n = 4 + Math.floor(rng() * 14);
    for (let k = 0; k < n; k++) {
      const a = rng() * Math.PI * 2, d = rng() * 14;
      const r = 2 + rng() * 2.8;
      const x = centre.x + Math.cos(a) * d, y = centre.y + Math.sin(a) * d;
      if (x < c.area.x0 + r || y < c.area.y0 + r || x > c.area.x0 + c.area.w - r || y > c.area.y0 + c.area.h - r) continue;
      if (c.field.clearance(x, y, r + 5) < r + 3.5) continue;
      if (!c.occ.free(x, y, r * 0.75)) continue;
      c.occ.add(x, y, r * 0.75);
      trees.push({ x, y, r });
    }
  }
  for (let n = 0; n < 30; n++) {
    const r = 1 + rng() * 2.2;
    const spot = findSpot(c, r, 3, 30, 10);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r);
    rock(ctx, rng, spot.x, spot.y, r);
  }
  for (const tr of trees) circleShadow(ctx, tr.x, tr.y, tr.r, 9, 0.35);
  trees.sort((a, b) => a.r - b.r);
  for (const tr of trees) tree(ctx, rng, tr.x, tr.y, tr.r, palette);
  // A ranger's cabin or two, warmly lit.
  for (let n = 0; n < 3; n++) {
    const spot = findSpot(c, 6, 10, 40);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, 6);
    building(c, spot.x - 4, spot.y - 3, 8, 6, 5, "#3a2a20", "#ffb347", { trim: false });
    glowDot(ctx, spot.x + 4.6, spot.y, 0.25, "#ffcf7a");
  }
}

function industrial(c: Ctx): void {
  const { rng, ctx, th } = c;
  const tanks: { x: number; y: number; r: number }[] = [];
  // Storage tanks.
  for (let n = 0; n < 22; n++) {
    const r = 4 + rng() * 6;
    const spot = findSpot(c, r, 7);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r + 2);
    tanks.push({ x: spot.x, y: spot.y, r });
  }
  // Pipes between neighbouring tanks (under everything else).
  ctx.lineCap = "round";
  for (let a = 0; a < tanks.length; a++) {
    for (let b = a + 1; b < tanks.length; b++) {
      const A = tanks[a], B = tanks[b];
      const d = Math.hypot(A.x - B.x, A.y - B.y);
      if (d > 45) continue;
      // Skip pipes that would cross the road.
      let crosses = false;
      for (let k = 1; k < 10; k++) if (c.field.clearance(A.x + ((B.x - A.x) * k) / 10, A.y + ((B.y - A.y) * k) / 10, 3) < 2) crosses = true;
      if (crosses) continue;
      for (const [w, col] of [[1.1, "rgba(0,0,0,0.45)"], [0.8, "#4a4f5c"], [0.25, "rgba(255,255,255,0.18)"]] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        const o = w === 1.1 ? 0.6 : 0;
        ctx.moveTo(A.x + o, A.y + o);
        ctx.lineTo(A.x + o, B.y + o);
        ctx.lineTo(B.x + o, B.y + o);
        ctx.stroke();
      }
    }
  }
  for (const tk of tanks) {
    circleShadow(ctx, tk.x, tk.y, tk.r, 10, 0.5);
    const g = ctx.createRadialGradient(tk.x - tk.r * 0.4, tk.y - tk.r * 0.4, tk.r * 0.1, tk.x, tk.y, tk.r);
    g.addColorStop(0, "#7a7f8c");
    g.addColorStop(1, "#2c2f38");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(tk.x, tk.y, tk.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 0.15;
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(tk.x, tk.y, (tk.r * k) / 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,216,58,0.5)";
    ctx.lineWidth = 0.3;
    ctx.beginPath();
    ctx.arc(tk.x, tk.y, tk.r - 0.3, -0.6, 0.3);
    ctx.stroke();
    glowDot(ctx, tk.x, tk.y, 0.2, th.left, 0.7);
  }
  // Container stacks.
  const colours = ["#7a3b22", "#2f5d6a", "#8a6d2a", "#4a4f5a", "#6b2a2a", "#2e4a36"];
  for (let n = 0; n < 26; n++) {
    const cols = 1 + Math.floor(rng() * 4), rows = 1 + Math.floor(rng() * 3);
    const vertical = rng() < 0.5;
    const cw = vertical ? 2.5 : 6.1, ch = vertical ? 6.1 : 2.5;
    const W = cols * (cw + 0.25), H = rows * (ch + 0.25);
    const r = Math.hypot(W, H) / 2;
    const spot = findSpot(c, r, 5);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r + 1);
    const x0 = spot.x - W / 2, y0 = spot.y - H / 2;
    boxShadow(ctx, x0, y0, W, H, 2.6 * (1 + Math.floor(rng() * 3)), 0.5);
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = x0 + i * (cw + 0.25), y = y0 + j * (ch + 0.25);
        const col = colours[Math.floor(rng() * colours.length)];
        ctx.fillStyle = col;
        ctx.fillRect(x, y, cw, ch);
        ctx.strokeStyle = "rgba(0,0,0,0.3)";
        ctx.lineWidth = 0.1;
        for (let k = 0.5; k < (vertical ? ch : cw); k += 0.5) {
          ctx.beginPath();
          if (vertical) {
            ctx.moveTo(x + 0.15, y + k);
            ctx.lineTo(x + cw - 0.15, y + k);
          } else {
            ctx.moveTo(x + k, y + 0.15);
            ctx.lineTo(x + k, y + ch - 0.15);
          }
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fillRect(x, y, cw, 0.25);
      }
    }
  }
  // Warehouses: corrugated roofs with skylights.
  for (let n = 0; n < 12; n++) {
    const w = 20 + rng() * 24, h = 14 + rng() * 14;
    const r = Math.hypot(w, h) / 2;
    const spot = findSpot(c, r, 10);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r + 1);
    const x = spot.x - w / 2, y = spot.y - h / 2;
    boxShadow(ctx, x, y, w, h, 12, 0.55);
    ctx.fillStyle = "#343238";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = 0.12;
    for (let k = 0.6; k < w; k += 0.6) {
      ctx.beginPath();
      ctx.moveTo(x + k, y);
      ctx.lineTo(x + k, y + h);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(255,200,140,0.18)";
    for (let k = 3; k < w - 3; k += 6) ctx.fillRect(x + k, y + h * 0.2, 1.4, h * 0.6);
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.fillRect(x, y, w, 0.4);
  }
  // Chimneys with a hot glow at the top.
  for (let n = 0; n < 6; n++) {
    const spot = findSpot(c, 2.5, 12);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, 2.5);
    circleShadow(ctx, spot.x, spot.y, 1.8, 40, 0.45);
    ctx.fillStyle = "#3d3a3c";
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(spot.x, spot.y, 0, spot.x, spot.y, 3.5);
    g.addColorStop(0, "rgba(255,140,40,0.7)");
    g.addColorStop(0.4, "rgba(255,90,20,0.25)");
    g.addColorStop(1, "rgba(255,90,20,0)");
    ctx.fillStyle = g;
    ctx.fillRect(spot.x - 3.5, spot.y - 3.5, 7, 7);
    ctx.fillStyle = "#120a08";
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

function stadium(c: Ctx): void {
  const { rng, ctx, th } = c;
  // Extra stands along the longest straights.
  const t = c.t;
  const straightRuns: { from: number; to: number }[] = [];
  let runStart = -1;
  for (let i = 0; i <= t.count; i++) {
    const straight = Math.abs(t.kappa[i % t.count]) < 0.006;
    if (straight && runStart < 0) runStart = i;
    if ((!straight || i === t.count) && runStart >= 0) {
      if ((i - runStart) * t.step > 50) straightRuns.push({ from: runStart * t.step, to: i * t.step });
      runStart = -1;
    }
  }
  straightRuns.sort((a, b) => b.to - b.from - (a.to - a.from));
  for (const run of straightRuns.slice(0, 4)) {
    for (const side of [-1, 1] as const) grandstand(c, run.from + 6, run.to - 6, side, 4.2, 9 + rng() * 4, rng() < 0.7);
  }
  // Floodlight towers: a dark mast and a bright head (their light is drawn with the road).
  // Hospitality buildings and car parks.
  for (let n = 0; n < 20; n++) {
    const w = 12 + rng() * 22, h = 10 + rng() * 14;
    const r = Math.hypot(w, h) / 2;
    const spot = findSpot(c, r, 8);
    if (!spot) continue;
    c.occ.add(spot.x, spot.y, r + 1.5);
    if (rng() < 0.4) {
      // Car park.
      const x = spot.x - w / 2, y = spot.y - h / 2;
      ctx.fillStyle = "#15171f";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.lineWidth = 0.1;
      const cars = ["#ff3b6b", "#22e6ff", "#e9edf5", "#ffd83a", "#3a6bff", "#8a8f9c", "#2a2f3a"];
      for (let row = y + 1; row + 4.6 < y + h; row += 6) {
        for (let k = x + 1; k + 2.4 < x + w; k += 2.6) {
          ctx.strokeRect(k, row, 2.4, 4.6);
          if (rng() < 0.6) {
            ctx.fillStyle = cars[Math.floor(rng() * cars.length)];
            ctx.fillRect(k + 0.35, row + 0.5, 1.7, 3.6);
            ctx.fillStyle = "rgba(0,0,0,0.4)";
            ctx.fillRect(k + 0.45, row + 1.4, 1.5, 1.1);
          }
        }
      }
    } else {
      building(c, spot.x - w / 2, spot.y - h / 2, w, h, 8 + rng() * 14, "#1c1f2e", rng() < 0.5 ? th.left : th.right, { pool: false });
    }
  }
  city(c, 26);
}

/** Paint the chosen setting's scenery. Returns nothing; the occupancy map keeps the road clear. */
export function paintScenery(ctx: CanvasRenderingContext2D, t: Track, area: SceneArea, style: SceneryStyle, field: RoadField, occ: Occupancy): void {
  const c: Ctx = { ctx, t, th: t.def.theme, area, field, occ, rng: makeRng(0xbd01 + t.def.id.length * 977) };
  // Stands on the start straight everywhere; covered ones at the big venues.
  startStands(c, style === "stadium" ? 120 : 70, style === "stadium" ? 12 : 8, style === "stadium" || style === "city");
  if (style === "city") city(c, 60);
  else if (style === "boulevard") boulevard(c);
  else if (style === "forest") forest(c);
  else if (style === "industrial") industrial(c);
  else stadium(c);
}

// ------------------------------------------------------------------ Street Race cities


/** Grid edges that the race route runs along ("c,r,h" horizontal from (c,r) to (c+1,r); "c,r,v" vertical down). */
function routeEdges(L: CityLayout): Set<string> {
  const at = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < L.cols && r < L.rows && L.inside[r * L.cols + c];
  const set = new Set<string>();
  for (let r = 0; r < L.rows; r++) {
    for (let c = 0; c < L.cols; c++) {
      if (!at(c, r)) continue;
      if (!at(c, r - 1)) set.add(`${c},${r},h`);
      if (!at(c, r + 1)) set.add(`${c},${r + 1},h`);
      if (!at(c - 1, r)) set.add(`${c},${r},v`);
      if (!at(c + 1, r)) set.add(`${c + 1},${r},v`);
    }
  }
  return set;
}

function gridRange(L: CityLayout, area: SceneArea): { c0: number; c1: number; r0: number; r1: number } {
  return {
    c0: Math.floor((area.x0 - L.x0) / L.cell) - 1,
    c1: Math.ceil((area.x0 + area.w - L.x0) / L.cell) + 1,
    r0: Math.floor((area.y0 - L.y0) / L.cell) - 1,
    r1: Math.ceil((area.y0 + area.h - L.y0) / L.cell) + 1,
  };
}

/** Side streets and pavements under everything else (the race route is painted over them). */
export function paintStreetBase(ctx: CanvasRenderingContext2D, t: Track, area: SceneArea, L: CityLayout): void {
  const { c0, c1, r0, r1 } = gridRange(L, area);
  const C = L.cell, hw = L.streetHw, walk = 3;
  const X = (c: number): number => L.x0 + c * C, Y = (r: number): number => L.y0 + r * C;
  // Pavement under every block, then the street bands on top.
  ctx.fillStyle = "#1a1c24";
  for (let c = c0; c < c1; c++) for (let r = r0; r < r1; r++) ctx.fillRect(X(c) + hw, Y(r) + hw, C - 2 * hw, C - 2 * hw);
  ctx.fillStyle = mix(t.def.theme.asphalt, "#000000", 0.15);
  for (let c = c0; c <= c1; c++) ctx.fillRect(X(c) - hw, Y(r0), 2 * hw, Y(r1) - Y(r0));
  for (let r = r0; r <= r1; r++) ctx.fillRect(X(c0), Y(r) - hw, X(c1) - X(c0), 2 * hw);
  // Kerb lines along every block.
  ctx.strokeStyle = "rgba(200,205,220,0.22)";
  ctx.lineWidth = 0.18;
  for (let c = c0; c < c1; c++) for (let r = r0; r < r1; r++) ctx.strokeRect(X(c) + hw, Y(r) + hw, C - 2 * hw, C - 2 * hw);
  // Paving joints on the pavement band.
  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = 0.06;
  for (let c = c0; c < c1; c++) {
    for (let r = r0; r < r1; r++) {
      for (let k = hw + 1.5; k < C - hw; k += 1.5) {
        ctx.beginPath();
        ctx.moveTo(X(c) + k, Y(r) + hw);
        ctx.lineTo(X(c) + k, Y(r) + hw + walk);
        ctx.moveTo(X(c) + k, Y(r + 1) - hw - walk);
        ctx.lineTo(X(c) + k, Y(r + 1) - hw);
        ctx.moveTo(X(c) + hw, Y(r) + k);
        ctx.lineTo(X(c) + hw + walk, Y(r) + k);
        ctx.moveTo(X(c + 1) - hw - walk, Y(r) + k);
        ctx.lineTo(X(c + 1) - hw, Y(r) + k);
        ctx.stroke();
      }
    }
  }
  // Centre lines on the side streets (dashed yellow), broken at junctions.
  ctx.strokeStyle = "rgba(255,200,60,0.35)";
  ctx.lineWidth = 0.15;
  ctx.setLineDash([3, 3]);
  for (let c = c0; c <= c1; c++) {
    for (let r = r0; r < r1; r++) {
      ctx.beginPath();
      ctx.moveTo(X(c), Y(r) + hw + 2);
      ctx.lineTo(X(c), Y(r + 1) - hw - 2);
      ctx.stroke();
    }
  }
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c < c1; c++) {
      ctx.beginPath();
      ctx.moveTo(X(c) + hw + 2, Y(r));
      ctx.lineTo(X(c + 1) - hw - 2, Y(r));
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  // Zebra crossings on every arm of every junction.
  ctx.fillStyle = "rgba(230,234,242,0.32)";
  for (let c = c0; c <= c1; c++) {
    for (let r = r0; r <= r1; r++) {
      const cx = X(c), cy = Y(r);
      for (let k = -hw + 0.6; k < hw - 0.4; k += 1.2) {
        ctx.fillRect(cx + k, cy - hw - 3.4, 0.6, 2.6);
        ctx.fillRect(cx + k, cy + hw + 0.8, 0.6, 2.6);
        ctx.fillRect(cx - hw - 3.4, cy + k, 2.6, 0.6);
        ctx.fillRect(cx + hw + 0.8, cy + k, 2.6, 0.6);
      }
    }
  }
}

/** Buildings, parks, parked cars, traffic lights, and the barricades sealing the side streets. */
export function paintStreetProps(ctx: CanvasRenderingContext2D, t: Track, area: SceneArea, L: CityLayout, field: RoadField, occ: Occupancy): void {
  const rng = makeRng(L.seed ^ 0xc17e);
  const c: Ctx = { ctx, t, th: t.def.theme, area, field, occ, rng };
  const { c0, c1, r0, r1 } = gridRange(L, area);
  const C = L.cell, hw = L.streetHw, walk = 3;
  const X = (k: number): number => L.x0 + k * C, Y = (k: number): number => L.y0 + k * C;
  const route = routeEdges(L);
  const onRoute = (gc: number, gr: number, dir: "e" | "w" | "n" | "s"): boolean =>
    dir === "e" ? route.has(`${gc},${gr},h`) : dir === "w" ? route.has(`${gc - 1},${gr},h`) : dir === "s" ? route.has(`${gc},${gr},v`) : route.has(`${gc},${gr - 1},v`);
  const routeVertex = (gc: number, gr: number): boolean => onRoute(gc, gr, "e") || onRoute(gc, gr, "w") || onRoute(gc, gr, "n") || onRoute(gc, gr, "s");
  const clear = (x: number, y: number, w: number, h: number, m = 0.6): boolean =>
    [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]].every(([px, py]) => field.clearance(px, py, 4) > m);
  const accents = [c.th.left, c.th.right, c.th.glow, "#ff3b6b", "#8a5bff", "#22e6ff"];
  const bases = ["#141a2e", "#171d33", "#1a1f30", "#121827", "#1d1a28", "#16202a"];

  // ---- blocks
  for (let gc = c0; gc < c1; gc++) {
    for (let gr = r0; gr < r1; gr++) {
      const lx = X(gc) + hw + walk, ly = Y(gr) + hw + walk, ls = C - 2 * (hw + walk);
      const kind = rng();
      if (kind < 0.1) {
        // Pocket park: grass, paths, trees.
        ctx.fillStyle = "#12261c";
        ctx.fillRect(lx, ly, ls, ls);
        ctx.strokeStyle = "rgba(200,190,160,0.25)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(lx, ly + ls / 2);
        ctx.lineTo(lx + ls, ly + ls / 2);
        ctx.moveTo(lx + ls / 2, ly);
        ctx.lineTo(lx + ls / 2, ly + ls);
        ctx.stroke();
        for (let n = 0; n < 10; n++) {
          const r = 2 + rng() * 2.2;
          const x = lx + r + rng() * (ls - 2 * r), y = ly + r + rng() * (ls - 2 * r);
          if (Math.abs(x - (lx + ls / 2)) < r + 0.8 || Math.abs(y - (ly + ls / 2)) < r + 0.8) continue;
          circleShadow(ctx, x, y, r, 6, 0.35);
          tree(ctx, rng, x, y, r, ["#14362a", "#174030", "#11302a", "#1b4a33"]);
        }
        continue;
      }
      if (kind < 0.2) {
        // Car park.
        ctx.fillStyle = "#15171f";
        ctx.fillRect(lx, ly, ls, ls);
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.lineWidth = 0.1;
        const cols = ["#ff3b6b", "#22e6ff", "#e9edf5", "#ffd83a", "#3a6bff", "#8a8f9c", "#2a2f3a", "#b6ff1a"];
        for (let row = ly + 1.5; row + 4.6 < ly + ls - 1; row += 7.5) {
          for (let k = lx + 1; k + 2.4 < lx + ls - 1; k += 2.6) {
            ctx.strokeRect(k, row, 2.4, 4.6);
            if (rng() < 0.55) {
              ctx.fillStyle = cols[Math.floor(rng() * cols.length)];
              ctx.fillRect(k + 0.35, row + 0.5, 1.7, 3.6);
              ctx.fillStyle = "rgba(0,0,0,0.45)";
              ctx.fillRect(k + 0.45, row + 1.4, 1.5, 1.1);
            }
          }
        }
        continue;
      }
      // Buildings: one tower, two slabs or four smaller blocks, with alleys between.
      const split = rng();
      const parts: [number, number, number, number][] =
        split < 0.3
          ? [[lx, ly, ls, ls]]
          : split < 0.65
            ? rng() < 0.5
              ? [[lx, ly, ls / 2 - 1.5, ls], [lx + ls / 2 + 1.5, ly, ls / 2 - 1.5, ls]]
              : [[lx, ly, ls, ls / 2 - 1.5], [lx, ly + ls / 2 + 1.5, ls, ls / 2 - 1.5]]
            : [
                [lx, ly, ls / 2 - 1.5, ls / 2 - 1.5],
                [lx + ls / 2 + 1.5, ly, ls / 2 - 1.5, ls / 2 - 1.5],
                [lx, ly + ls / 2 + 1.5, ls / 2 - 1.5, ls / 2 - 1.5],
                [lx + ls / 2 + 1.5, ly + ls / 2 + 1.5, ls / 2 - 1.5, ls / 2 - 1.5],
              ];
      // Alleys are dark asphalt.
      ctx.fillStyle = "#101219";
      ctx.fillRect(lx, ly, ls, ls);
      for (const [x, y, w, h] of parts) {
        // Inset a little and pull clear of the route where it rounds a corner.
        let px = x + 0.6, py = y + 0.6, pw = w - 1.2, ph = h - 1.2;
        for (let k = 0; k < 4 && !clear(px, py, pw, ph); k++) {
          px += 1.5;
          py += 1.5;
          pw -= 3;
          ph -= 3;
        }
        if (pw < 6 || ph < 6 || !clear(px, py, pw, ph)) continue;
        const height = 12 + rng() * (pw * ph > 900 ? 70 : 34);
        building(c, px, py, pw, ph, height, bases[Math.floor(rng() * bases.length)], accents[Math.floor(rng() * accents.length)], { helipad: pw > 30 && rng() < 0.12, pool: rng() < 0.06 });
        occ.add(px + pw / 2, py + ph / 2, Math.hypot(pw, ph) / 2);
      }
    }
  }

  // ---- street furniture along the side streets: parked cars and trees, clear of the route.
  const carCols = ["#c8ccd6", "#2a2f3a", "#8a1f2a", "#1f3a6a", "#d6b23a", "#3a4a3a", "#e9edf5", "#5a2a6a"];
  const parked = (x: number, y: number, vertical: boolean): void => {
    if (field.clearance(x, y, 6) < 3 || !occ.free(x, y, 2.6)) return;
    occ.add(x, y, 2.4);
    const w = vertical ? 1.9 : 4.4, h = vertical ? 4.4 : 1.9;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(x - w / 2 + 0.4, y - h / 2 + 0.5, w, h);
    ctx.fillStyle = carCols[Math.floor(rng() * carCols.length)];
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = "rgba(10,14,24,0.75)";
    if (vertical) ctx.fillRect(x - w / 2 + 0.25, y - 0.9, w - 0.5, 1.8);
    else ctx.fillRect(x - 0.9, y - h / 2 + 0.25, 1.8, h - 0.5);
  };
  for (let gc = c0; gc <= c1; gc++) {
    for (let gr = r0; gr < r1; gr++) {
      if (route.has(`${gc},${gr},v`)) continue;
      for (let k = Y(gr) + hw + 6; k < Y(gr + 1) - hw - 6; k += 5.2) {
        if (rng() < 0.45) parked(X(gc) - hw + 1.3, k, true);
        if (rng() < 0.45) parked(X(gc) + hw - 1.3, k, true);
      }
    }
  }
  for (let gr = r0; gr <= r1; gr++) {
    for (let gc = c0; gc < c1; gc++) {
      if (route.has(`${gc},${gr},h`)) continue;
      for (let k = X(gc) + hw + 6; k < X(gc + 1) - hw - 6; k += 5.2) {
        if (rng() < 0.45) parked(k, Y(gr) - hw + 1.3, false);
        if (rng() < 0.45) parked(k, Y(gr) + hw - 1.3, false);
      }
    }
  }

  // ---- junctions: traffic lights on side-street junctions, barricades where side streets meet the route.
  for (let gc = c0; gc <= c1; gc++) {
    for (let gr = r0; gr <= r1; gr++) {
      const cx = X(gc), cy = Y(gr);
      if (!routeVertex(gc, gr)) {
        if (field.clearance(cx, cy, 20) < 14) continue;
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const lx = cx + sx * (hw + 1.2), ly = cy + sy * (hw + 1.2);
          ctx.fillStyle = "#1a1d26";
          ctx.fillRect(lx - 0.35, ly - 0.35, 0.7, 0.7);
          glowDot(ctx, lx, ly, 0.2, (gc + gr) % 2 === (sx === sy ? 0 : 1) ? "#ff3340" : "#3aff7a", 0.8);
        }
        continue;
      }
      // Each arm of a route junction that is not itself route is a sealed side street.
      for (const [dir, dx, dy] of [["e", 1, 0], ["w", -1, 0], ["s", 0, 1], ["n", 0, -1]] as const) {
        if (onRoute(gc, gr, dir)) continue;
        const d = 10.5;
        const bx = cx + dx * d, by = cy + dy * d;
        if (field.clearance(bx, by, 6) < 1.6) continue;
        // Striped barrier across the street, with warning lamps at the ends.
        const along = dx !== 0 ? [0, 1] : [1, 0];
        const len = 2 * hw - 0.6;
        const seg = 1.1;
        ctx.save();
        ctx.translate(bx, by);
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.fillRect(-Math.abs(along[0]) * len / 2 - 0.3 + 0.4, -Math.abs(along[1]) * len / 2 - 0.3 + 0.5, Math.abs(along[0]) * len + 0.6 + (along[0] ? 0 : 0.6), Math.abs(along[1]) * len + 0.6 + (along[1] ? 0 : 0.6));
        for (let k = -len / 2, i = 0; k < len / 2; k += seg, i++) {
          ctx.fillStyle = i % 2 ? "#f2f4f8" : "#ff7a1a";
          const w = Math.min(seg, len / 2 - k);
          if (along[0]) ctx.fillRect(k, -0.35, w, 0.7);
          else ctx.fillRect(-0.35, k, 0.7, w);
        }
        ctx.restore();
        for (const s of [-1, 1]) glowDot(ctx, bx + along[0] * s * (len / 2), by + along[1] * s * (len / 2), 0.22, "#ffb020", 0.9);
        // Cones in front of it.
        for (let k = -2; k <= 2; k++) {
          const ox = bx + along[0] * k * 2.6 - dx * 1.6, oy = by + along[1] * k * 2.6 - dy * 1.6;
          if (field.clearance(ox, oy, 4) < 0.8) continue;
          ctx.fillStyle = "#ff6a1a";
          ctx.beginPath();
          ctx.arc(ox, oy, 0.32, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#f2f4f8";
          ctx.beginPath();
          ctx.arc(ox, oy, 0.13, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}
