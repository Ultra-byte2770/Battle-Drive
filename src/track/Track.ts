import { angleDelta, clamp, mod } from "../core/math.js";
import type { ElevationSpan, TrackDef } from "../data/tracks.js";

export interface TrackSample {
  x: number;
  y: number;
  /** Unit tangent (direction of travel). */
  tx: number;
  ty: number;
  /** Signed curvature, 1/m. Positive = the road turns to the driver's right. */
  kappa: number;
  /** Road half-width, metres. */
  hw: number;
}

export const newSample = (): TrackSample => ({ x: 0, y: 0, tx: 1, ty: 0, kappa: 0, hw: 7 });

const SAMPLE_STEP = 0.5; // metres between stored centreline samples

/**
 * A closed circuit described in "track space":
 *   s = distance along the centreline (0..length, wraps)
 *   d = lateral offset from the centreline, metres, positive to the driver's RIGHT
 *
 * Screen/world space has y pointing down, so the right-hand normal of a
 * tangent (tx, ty) is (-ty, tx).
 */
export class Track {
  readonly def: TrackDef;
  readonly length: number;
  readonly count: number;
  readonly step: number;
  readonly px: Float64Array;
  readonly py: Float64Array;
  readonly tx: Float64Array;
  readonly ty: Float64Array;
  readonly kappa: Float64Array;
  readonly hw: Float64Array;
  /** Checkpoint positions along s. Index 0 is the start/finish line at s = 0. */
  readonly checkpoints: number[];
  readonly bounds: { minX: number; minY: number; maxX: number; maxY: number };
  readonly maxAbsKappa: number;
  /** Elevation spans in force (from the definition, plus any detected overpass). */
  readonly elevation: ElevationSpan[];
  /** Elevation level of every centreline sample. */
  readonly levels: Uint8Array;
  /** Uniform grid of centreline sample indices, for fast nearest-road lookups. */
  private grid = new Map<number, number[]>();
  private static readonly CELL = 10;
  /** Where the centreline crosses itself (figure-8 layouts), if it does. */
  readonly crossing: { sUpper: number; sLower: number; x: number; y: number } | null = null;

  constructor(def: TrackDef) {
    this.def = def;
    const pts = def.points;
    const n = pts.length;

    // 1. Dense closed Catmull-Rom spline through the control points.
    const SUB = 24;
    const dx: number[] = [];
    const dy: number[] = [];
    const dw: number[] = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[mod(i - 1, n)], p1 = pts[i], p2 = pts[mod(i + 1, n)], p3 = pts[mod(i + 2, n)];
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB, t2 = t * t, t3 = t2 * t;
        const c0 = -0.5 * t3 + t2 - 0.5 * t;
        const c1 = 1.5 * t3 - 2.5 * t2 + 1;
        const c2 = -1.5 * t3 + 2 * t2 + 0.5 * t;
        const c3 = 0.5 * t3 - 0.5 * t2;
        dx.push(c0 * p0.x + c1 * p1.x + c2 * p2.x + c3 * p3.x);
        dy.push(c0 * p0.y + c1 * p1.y + c2 * p2.y + c3 * p3.y);
        const st = t * t * (3 - 2 * t);
        dw.push(p1.hw + (p2.hw - p1.hw) * st);
      }
    }
    const m = dx.length;
    const cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      cum[i + 1] = cum[i] + Math.hypot(dx[j] - dx[i], dy[j] - dy[i]);
    }

    // 2. Rescale so the centreline is exactly def.length metres, then resample uniformly.
    const scale = def.length / cum[m];
    this.length = def.length;
    this.count = Math.round(this.length / SAMPLE_STEP);
    this.step = this.length / this.count;
    const N = this.count;
    this.px = new Float64Array(N);
    this.py = new Float64Array(N);
    this.tx = new Float64Array(N);
    this.ty = new Float64Array(N);
    this.kappa = new Float64Array(N);
    this.hw = new Float64Array(N);
    let seg = 0;
    for (let i = 0; i < N; i++) {
      const target = (i * this.step) / scale;
      while (seg < m - 1 && cum[seg + 1] < target) seg++;
      const f = clamp((target - cum[seg]) / Math.max(1e-9, cum[seg + 1] - cum[seg]), 0, 1);
      const j = (seg + 1) % m;
      this.px[i] = (dx[seg] + (dx[j] - dx[seg]) * f) * scale;
      this.py[i] = (dy[seg] + (dy[j] - dy[seg]) * f) * scale;
      this.hw[i] = dw[seg] + (dw[j] - dw[seg]) * f;
    }

    // 3. Tangents and curvature from the resampled points.
    const theta = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = mod(i - 1, N), b = (i + 1) % N;
      const ex = this.px[b] - this.px[a], ey = this.py[b] - this.py[a];
      const len = Math.hypot(ex, ey) || 1;
      this.tx[i] = ex / len;
      this.ty[i] = ey / len;
      theta[i] = Math.atan2(ey, ex);
    }
    let k = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      k[i] = angleDelta(theta[mod(i - 1, N)], theta[(i + 1) % N]) / (2 * this.step);
    }
    for (let pass = 0; pass < 2; pass++) {
      const out = new Float64Array(N);
      const R = 3;
      for (let i = 0; i < N; i++) {
        let sum = 0;
        for (let o = -R; o <= R; o++) sum += k[mod(i + o, N)];
        out[i] = sum / (2 * R + 1);
      }
      k = out;
    }
    this.kappa.set(k);
    let maxK = 0;
    for (let i = 0; i < N; i++) maxK = Math.max(maxK, Math.abs(k[i]));
    this.maxAbsKappa = maxK;

    // 3b. Elevation: explicit spans from the data, plus an overpass where the layout crosses itself.
    this.elevation = [...def.elevation];
    if (def.overpass) {
      // Closest approach of two parts of the centreline that are far apart along the lap.
      let best = Infinity, bi = 0, bj = 0;
      const minSep = Math.round(60 / this.step);
      for (let i = 0; i < N; i += 2) {
        for (let j = i + minSep; j < N; j += 2) {
          if (N - j + i < minSep) continue;
          const q = (this.px[i] - this.px[j]) ** 2 + (this.py[i] - this.py[j]) ** 2;
          if (q < best) { best = q; bi = i; bj = j; }
        }
      }
      if (best < 9) {
        const sUpper = bi * this.step, sLower = bj * this.step;
        this.crossing = { sUpper, sLower, x: this.px[bi], y: this.py[bi] };
        const from = mod(sUpper - def.overpass.halfSpan, this.length) / this.length;
        const to = mod(sUpper + def.overpass.halfSpan, this.length) / this.length;
        this.elevation.push({ from, to, level: 1 });
      }
    }
    this.levels = new Uint8Array(N);
    for (let i = 0; i < N; i++) this.levels[i] = this.elevationAt(i * this.step);

    // 4. Checkpoints and bounds.
    this.checkpoints = [];
    for (let c = 0; c < def.checkpoints; c++) this.checkpoints.push((c * this.length) / def.checkpoints);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < N; i++) {
      const h = this.hw[i];
      minX = Math.min(minX, this.px[i] - h); maxX = Math.max(maxX, this.px[i] + h);
      minY = Math.min(minY, this.py[i] - h); maxY = Math.max(maxY, this.py[i] + h);
    }
    this.bounds = { minX, minY, maxX, maxY };
    for (let i = 0; i < N; i++) {
      const key = this.cellKey(Math.floor(this.px[i] / Track.CELL), Math.floor(this.py[i] / Track.CELL));
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push(i);
    }
  }

  private cellKey(cx: number, cy: number): number {
    return (cx + 512) * 4096 + (cy + 512);
  }

  /** Nearest centreline sample within `maxDist` metres (optionally only at one elevation), or -1. */
  private nearestSample(x: number, y: number, maxDist: number, level?: number): number {
    const C = Track.CELL;
    const r = Math.ceil(maxDist / C);
    const cx = Math.floor(x / C), cy = Math.floor(y / C);
    let best = -1, bestD = maxDist * maxDist;
    for (let gx = cx - r; gx <= cx + r; gx++) {
      for (let gy = cy - r; gy <= cy + r; gy++) {
        const list = this.grid.get(this.cellKey(gx, gy));
        if (!list) continue;
        for (const i of list) {
          if (level !== undefined && this.levels[i] !== level) continue;
          const q = (this.px[i] - x) ** 2 + (this.py[i] - y) ** 2;
          if (q < bestD) { bestD = q; best = i; }
        }
      }
    }
    return best;
  }

  /**
   * Is a world point over the road surface (within the barriers, plus `slack`)? Used for
   * line of sight, many times per step, so it only looks at nearby road samples.
   */
  onRoad(x: number, y: number, slack: number, level?: number): boolean {
    const i = this.nearestSample(x, y, 9.5 + slack, level);
    if (i < 0) return false; // nothing within reach of any road edge
    const d = -(x - this.px[i]) * this.ty[i] + (y - this.py[i]) * this.tx[i];
    return Math.abs(d) <= this.hw[i] + slack;
  }

  wrap(s: number): number {
    return mod(s, this.length);
  }

  /** Signed distance along the track from `from` to `to`; positive when `to` is ahead. Range (-L/2, L/2]. */
  delta(from: number, to: number): number {
    let d = mod(to - from, this.length);
    if (d > this.length / 2) d -= this.length;
    return d;
  }

  /** Interpolated centreline sample at distance s. */
  sample(s: number, out: TrackSample): TrackSample {
    const u = mod(s, this.length) / this.step;
    let i = Math.floor(u);
    const f = u - i;
    if (i >= this.count) i = 0;
    const j = (i + 1) % this.count;
    out.x = this.px[i] + (this.px[j] - this.px[i]) * f;
    out.y = this.py[i] + (this.py[j] - this.py[i]) * f;
    let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * f;
    let ty = this.ty[i] + (this.ty[j] - this.ty[i]) * f;
    const len = Math.hypot(tx, ty) || 1;
    out.tx = tx / len;
    out.ty = ty / len;
    out.kappa = this.kappa[i] + (this.kappa[j] - this.kappa[i]) * f;
    out.hw = this.hw[i] + (this.hw[j] - this.hw[i]) * f;
    return out;
  }

  curvatureAt(s: number): number {
    const u = mod(s, this.length) / this.step;
    const i = Math.floor(u) % this.count;
    const j = (i + 1) % this.count;
    return this.kappa[i] + (this.kappa[j] - this.kappa[i]) * (u - Math.floor(u));
  }

  halfWidthAt(s: number): number {
    const u = mod(s, this.length) / this.step;
    const i = Math.floor(u) % this.count;
    const j = (i + 1) % this.count;
    return this.hw[i] + (this.hw[j] - this.hw[i]) * (u - Math.floor(u));
  }

  /** Elevation level of the road at s (0 = ground). Overpass tracks define spans in their data. */
  elevationAt(s: number): number {
    const f = mod(s, this.length) / this.length;
    for (const span of this.elevation) {
      if (span.from <= span.to ? f >= span.from && f <= span.to : f >= span.from || f <= span.to) return span.level;
    }
    return 0;
  }

  /** Track space -> world space. */
  toWorld(s: number, d: number, out: { x: number; y: number }): { x: number; y: number } {
    const sm = this.sample(s, scratch);
    out.x = sm.x - sm.ty * d;
    out.y = sm.y + sm.tx * d;
    return out;
  }

  /**
   * World space -> track space (nearest centreline point). Pass `hintS` when a
   * previous position is known to keep the search local (projectiles, hazards).
   */
  project(x: number, y: number, hintS?: number, level?: number): { s: number; d: number } {
    const N = this.count;
    let best = 0, bestD = Infinity;
    if (hintS === undefined) {
      // With `level`, only road at that elevation counts: a bridge and the road under it
      // overlap on screen but are different places.
      const near = this.nearestSample(x, y, 30, level);
      if (near >= 0) {
        best = near;
        bestD = (this.px[near] - x) ** 2 + (this.py[near] - y) ** 2;
      } else {
        const lv = this.levels;
        for (let i = 0; i < N; i += 4) {
          if (level !== undefined && lv[i] !== level) continue;
          const q = (this.px[i] - x) ** 2 + (this.py[i] - y) ** 2;
          if (q < bestD) { bestD = q; best = i; }
        }
      }
    } else {
      best = Math.round(mod(hintS, this.length) / this.step) % N;
      const range = 80;
      const centre = best;
      for (let o = -range; o <= range; o += 4) {
        const i = mod(centre + o, N);
        const q = (this.px[i] - x) ** 2 + (this.py[i] - y) ** 2;
        if (q < bestD) { bestD = q; best = i; }
      }
    }
    const c = best;
    for (let o = -4; o <= 4; o++) {
      const i = mod(c + o, N);
      const q = (this.px[i] - x) ** 2 + (this.py[i] - y) ** 2;
      if (q < bestD) { bestD = q; best = i; }
    }
    const ex = x - this.px[best], ey = y - this.py[best];
    const along = ex * this.tx[best] + ey * this.ty[best];
    const d = -ex * this.ty[best] + ey * this.tx[best];
    return { s: this.wrap(best * this.step + along), d };
  }
}

const scratch = newSample();
