import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";

export interface CarHit {
  a: Vehicle;
  b: Vehicle;
  x: number;
  y: number;
  /** Closing speed along the contact normal, m/s. Later milestones turn strong impacts into damage. */
  impact: number;
}

const RESTITUTION = 0.3;
const ITERATIONS = 3;

interface Mtv {
  nx: number;
  ny: number;
  depth: number;
}
const mtv: Mtv = { nx: 0, ny: 0, depth: 0 };

/**
 * Separating-axis test between two oriented boxes (vehicle hitboxes).
 * On overlap fills `out` with the minimum translation vector pointing from a to b.
 */
function obbOverlap(a: Vehicle, b: Vehicle, out: Mtv): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  const ra = a.halfLength + a.halfWidth, rb = b.halfLength + b.halfWidth;
  if (dx * dx + dy * dy > (ra + rb) * (ra + rb)) return false;

  const ca = Math.cos(a.heading), sa = Math.sin(a.heading);
  const cb = Math.cos(b.heading), sb = Math.sin(b.heading);
  // Axes: a forward, a side, b forward, b side.
  const axes = [ca, sa, -sa, ca, cb, sb, -sb, cb];
  let best = Infinity, bnx = 0, bny = 0;
  for (let i = 0; i < 8; i += 2) {
    const ax = axes[i], ay = axes[i + 1];
    const projA = a.halfLength * Math.abs(ax * ca + ay * sa) + a.halfWidth * Math.abs(-ax * sa + ay * ca);
    const projB = b.halfLength * Math.abs(ax * cb + ay * sb) + b.halfWidth * Math.abs(-ax * sb + ay * cb);
    const dist = dx * ax + dy * ay;
    const overlap = projA + projB - Math.abs(dist);
    if (overlap <= 0) return false;
    if (overlap < best) {
      best = overlap;
      const sign = dist >= 0 ? 1 : -1;
      bnx = ax * sign;
      bny = ay * sign;
    }
  }
  out.nx = bnx;
  out.ny = bny;
  out.depth = best;
  return true;
}

/** True when two vehicles are able to touch at all: same elevation and neither is intangible. */
function canCollide(a: Vehicle, b: Vehicle): boolean {
  // A Grav-Towed car rides in the tow field behind its truck: the two never touch.
  if (a.combat.towedBy === b || b.combat.towedBy === a) return false;
  return a.level === b.level && !a.intangible && !b.intangible;
}

/** Do two vehicle bodies overlap right now, ignoring intangibility? (Used to re-solidify safely.) */
export function bodiesOverlap(a: Vehicle, b: Vehicle): boolean {
  return a.level === b.level && obbOverlap(a, b, mtv);
}

/**
 * Detect and resolve vehicle-vehicle contacts.
 * Positions are corrected in proportion to inertia (heavier, more stable cars move less),
 * and an impulse along the contact normal exchanges momentum.
 */
export function resolveVehicleCollisions(vehicles: Vehicle[], track: Track, hits: CarHit[]): void {
  for (let iter = 0; iter < ITERATIONS; iter++) {
    let any = false;
    for (let i = 0; i < vehicles.length; i++) {
      for (let j = i + 1; j < vehicles.length; j++) {
        const a = vehicles[i], b = vehicles[j];
        if (!canCollide(a, b) || !obbOverlap(a, b, mtv)) continue;
        any = true;
        const { nx, ny, depth } = mtv;
        const ma = a.stats.inertia, mb = b.stats.inertia;
        const total = ma + mb;

        if (iter === 0) {
          // World-space velocities.
          const avx = a.tx * a.speed - a.ty * a.lateralVelocity;
          const avy = a.ty * a.speed + a.tx * a.lateralVelocity;
          const bvx = b.tx * b.speed - b.ty * b.lateralVelocity;
          const bvy = b.ty * b.speed + b.tx * b.lateralVelocity;
          const vn = (bvx - avx) * nx + (bvy - avy) * ny; // < 0 when closing
          if (vn < 0) {
            const jImp = (-(1 + RESTITUTION) * vn) / (1 / ma + 1 / mb);
            a.applyVelocityChange((-jImp / ma) * nx, (-jImp / ma) * ny);
            b.applyVelocityChange((jImp / mb) * nx, (jImp / mb) * ny);
            // Steering that keeps pushing into the other car is cancelled.
            const aSide = -a.ty * nx + a.tx * ny;
            if (a.latVel * aSide > 0) a.latVel *= 0.4;
            const bSide = -b.ty * nx + b.tx * ny;
            if (b.latVel * bSide < 0) b.latVel *= 0.4;
            if (-vn > 0.6) {
              hits.push({ a, b, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, impact: -vn });
            }
          }
        }

        // Positional correction, split by inertia. Clamping to the road happens inside displace().
        const push = depth + 0.01;
        a.displace(track, -nx * push * (mb / total), -ny * push * (mb / total));
        b.displace(track, nx * push * (ma / total), ny * push * (ma / total));
      }
    }
    if (!any) break;
  }
}

/** Largest remaining penetration between any two vehicles (used by the simulation test). */
export function maxPenetration(vehicles: Vehicle[]): number {
  let worst = 0;
  for (let i = 0; i < vehicles.length; i++)
    for (let j = i + 1; j < vehicles.length; j++)
      if (canCollide(vehicles[i], vehicles[j]) && obbOverlap(vehicles[i], vehicles[j], mtv)) worst = Math.max(worst, mtv.depth);
  return worst;
}
