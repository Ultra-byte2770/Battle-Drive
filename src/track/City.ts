import { makeRng } from "../core/math.js";
import type { TrackDef, TrackPoint } from "../data/tracks.js";

/**
 * Procedural cities for Street Race.
 *
 * The city is a square street grid. The race route is the outline of a random
 * blob of city blocks, so it runs along real streets, turns at real junctions,
 * and never crosses itself. Every other street in the grid is a side street,
 * barricaded where it meets the route. The same seed always gives the same city.
 */

export interface CityLayout {
  seed: number;
  /** Distance between street centrelines, metres. */
  cell: number;
  cols: number;
  rows: number;
  /** World position of grid line 0,0. */
  x0: number;
  y0: number;
  /** Blocks enclosed by the route (row-major, rows × cols). */
  inside: boolean[];
  /** Side-street half-width (the race route itself is wider). */
  streetHw: number;
}

export const STREET_PREFIX = "street:";

/** Track id for a city seed (what RaceConfig.trackId holds in a Street Race). */
export const streetTrackId = (seed: number): string => `${STREET_PREFIX}${seed >>> 0}`;
export const isStreetTrack = (id: string): boolean => id.startsWith(STREET_PREFIX);

const DISTRICTS = ["Harbor", "Midtown", "Old Town", "Market", "Riverside", "Uptown", "Docklands", "Chrome Row", "Lantern", "Foundry", "Westgate", "Northbank"];

const CELL = 64;
const COLS = 9;
const ROWS = 7;
const HW = 7;
const RADIUS = 15;

/** Perimeter (in cell edges) the route aims for: about 2.2–2.7 km. */
const MIN_EDGES = 34;
const MAX_EDGES = 42;

function grow(seed: number): boolean[] | null {
  const rng = makeRng(seed);
  const inside = new Array<boolean>(COLS * ROWS).fill(false);
  const at = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < COLS && r < ROWS && inside[r * COLS + c];
  const set = (c: number, r: number, v: boolean): void => {
    inside[r * COLS + c] = v;
  };
  // A blob must not touch itself only at a corner (the outline would cross there), and must
  // have no holes (the outline would be two loops). Both are checked after every addition.
  const pinched = (): boolean => {
    for (let r = -1; r < ROWS; r++) {
      for (let c = -1; c < COLS; c++) {
        const a = at(c, r), b = at(c + 1, r), d = at(c, r + 1), e = at(c + 1, r + 1);
        if ((a && e && !b && !d) || (b && d && !a && !e)) return true;
      }
    }
    return false;
  };
  const holed = (): boolean => {
    // Flood the outside (with a one-cell border) and see if any empty cell was not reached.
    const W = COLS + 2, H = ROWS + 2;
    const seen = new Uint8Array(W * H);
    const stack = [0];
    seen[0] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const c = (k % W) - 1, r = Math.floor(k / W) - 1;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr;
        if (nc < -1 || nr < -1 || nc > COLS || nr > ROWS) continue;
        const nk = (nr + 1) * W + nc + 1;
        if (seen[nk] || at(nc, nr)) continue;
        seen[nk] = 1;
        stack.push(nk);
      }
    }
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (!at(c, r) && !seen[(r + 1) * W + c + 1]) return true;
    return false;
  };
  const edges = (): number => {
    let n = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!at(c, r)) continue;
        if (!at(c + 1, r)) n++;
        if (!at(c - 1, r)) n++;
        if (!at(c, r + 1)) n++;
        if (!at(c, r - 1)) n++;
      }
    }
    return n;
  };
  // Start in the middle; keep one free ring of blocks round the edge of the map for scenery.
  set(Math.floor(COLS / 2), Math.floor(ROWS / 2), true);
  const target = MIN_EDGES + Math.floor(rng() * (MAX_EDGES - MIN_EDGES + 1));
  for (let tries = 0; tries < 4000; tries++) {
    const e = edges();
    if (e >= target) return e <= MAX_EDGES ? inside : null;
    const frontier: [number, number][] = [];
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        if (at(c, r)) continue;
        if (at(c + 1, r) || at(c - 1, r) || at(c, r + 1) || at(c, r - 1)) frontier.push([c, r]);
      }
    }
    if (!frontier.length) return null;
    const [c, r] = frontier[Math.floor(rng() * frontier.length)];
    set(c, r, true);
    if (pinched() || holed() || edges() > MAX_EDGES) set(c, r, false);
  }
  return null;
}

/** Corners of the blob's outline, in grid units, clockwise on screen (y down). */
function outline(inside: boolean[]): [number, number][] {
  const at = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < COLS && r < ROWS && inside[r * COLS + c];
  // Directed boundary edges with the blob on the right-hand side (clockwise on a y-down screen).
  const next = new Map<string, [number, number]>();
  const key = (x: number, y: number): string => `${x},${y}`;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!at(c, r)) continue;
      if (!at(c, r - 1)) next.set(key(c, r), [c + 1, r]); // top edge, heading right
      if (!at(c + 1, r)) next.set(key(c + 1, r), [c + 1, r + 1]); // right edge, heading down
      if (!at(c, r + 1)) next.set(key(c + 1, r + 1), [c, r + 1]); // bottom edge, heading left
      if (!at(c - 1, r)) next.set(key(c, r + 1), [c, r]); // left edge, heading up
    }
  }
  const [start] = next.keys();
  const pts: [number, number][] = [];
  let k = start;
  for (let guard = 0; guard < 10000; guard++) {
    const [x, y] = k.split(",").map(Number);
    pts.push([x, y]);
    const n = next.get(k)!;
    k = key(n[0], n[1]);
    if (k === start) break;
  }
  // Keep only the corners.
  const corners: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
    const d1 = [b[0] - a[0], b[1] - a[1]], d2 = [c[0] - b[0], c[1] - b[1]];
    if (d1[0] !== d2[0] || d1[1] !== d2[1]) corners.push(b);
  }
  return corners;
}

/** Dense centreline: straight runs joined by rounded corners, starting mid-way along the longest straight. */
function centreline(corners: [number, number][], x0: number, y0: number): TrackPoint[] {
  const P = corners.map(([x, y]) => [x0 + x * CELL, y0 + y * CELL]);
  const n = P.length;
  // Rotate so the start/finish sits in the middle of the longest straight.
  let best = 0, bestLen = 0;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen) {
      bestLen = len;
      best = i;
    }
  }
  const out: TrackPoint[] = [];
  const STEP = 4;
  const push = (x: number, y: number): void => {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last.x - x, last.y - y) > 0.5) out.push({ x, y, hw: HW });
  };
  // Walk segment by segment: from the end of the previous corner arc to the start of the next.
  for (let k = 0; k < n; k++) {
    const i = (best + k) % n;
    const a = P[i], b = P[(i + 1) % n], c = P[(i + 2) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    const from = k === 0 ? len / 2 : RADIUS;
    for (let d = from; d <= len - RADIUS; d += STEP) push(a[0] + ux * d, a[1] + uy * d);
    // Rounded corner at b, from direction u to direction v.
    const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const vx = (c[0] - b[0]) / l2, vy = (c[1] - b[1]) / l2;
    const sx = b[0] - ux * RADIUS, sy = b[1] - uy * RADIUS;
    const ex = b[0] + vx * RADIUS, ey = b[1] + vy * RADIUS;
    for (let t = 0; t <= 1; t += 1 / 6) {
      // Quadratic Bézier with the grid corner as control point: a smooth quarter turn.
      const x = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * b[0] + t * t * ex;
      const y = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * b[1] + t * t * ey;
      push(x, y);
    }
  }
  // Close on the start straight.
  const a = P[best], b = P[(best + 1) % n];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
  for (let d = RADIUS; d < len / 2 - STEP / 2; d += STEP) push(a[0] + ux * d, a[1] + uy * d);
  return out;
}

const cache = new Map<number, { def: TrackDef; layout: CityLayout }>();

/** Build (or fetch) the city for a seed. Deterministic. */
export function generateCity(seed: number): { def: TrackDef; layout: CityLayout } {
  seed = seed >>> 0;
  const hit = cache.get(seed);
  if (hit) return hit;
  let inside: boolean[] | null = null;
  for (let k = 0; !inside && k < 500; k++) inside = grow(seed * 31 + k);
  if (!inside) throw new Error("city generation failed");
  const x0 = 0, y0 = 0;
  const pts = centreline(outline(inside), x0, y0);
  let length = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    length += Math.hypot(q.x - p.x, q.y - p.y);
  }
  const rng = makeRng(seed ^ 0x51ee7);
  const district = DISTRICTS[Math.floor(rng() * DISTRICTS.length)];
  const layout: CityLayout = { seed, cell: CELL, cols: COLS, rows: ROWS, x0, y0, inside, streetHw: 6 };
  const def: TrackDef = {
    id: streetTrackId(seed),
    name: `${district} District`,
    description: `Street Race route through the ${district} district: ${(length / 1000).toFixed(1)} km of city streets, side streets barricaded.`,
    length: Math.round(length),
    points: pts,
    checkpoints: 16,
    elevation: [],
    obstacles: [],
    theme: { ground: "#07080d", grid: "#11162a", asphalt: "#1b1d26", left: "#ff9a2a", right: "#2ad0ff", glow: "#3a6bff" },
    city: layout,
  };
  const out = { def, layout };
  cache.set(seed, out);
  return out;
}

/** A fresh random seed for a new city. */
export const newCitySeed = (): number => (Math.random() * 0xffffffff) >>> 0;
