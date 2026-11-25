import { angleDelta } from "../core/math.js";
import { Track } from "../track/Track.js";
import type { Vehicle } from "../vehicle/Vehicle.js";

const LOS_STEP = 2.5; // metres between line-of-sight probes
const BARRIER_SLACK = 0.4;

/**
 * Distance along the segment (x1,y1)->(x2,y2) at which it leaves the road
 * (crosses a barrier), or Infinity if the whole segment stays over the circuit.
 * Barriers are solid: they block targeting and hitscan fire.
 */
export function roadExitDistance(track: Track, x1: number, y1: number, x2: number, y2: number, level?: number): number {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1e-6) return Infinity;
  const n = Math.max(1, Math.ceil(len / LOS_STEP));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t;
    // On tracks with an overpass, stay on the road at the shooter's own elevation.
    if (!track.onRoad(px, py, BARRIER_SLACK, track.crossing ? level : undefined)) return len * t;
  }
  for (const o of track.def.obstacles) {
    // Solid line-of-sight obstacles defined by the track (none on Neon Circuit).
    const dx = x2 - x1, dy = y2 - y1;
    const u = Math.max(0, Math.min(1, ((o.x - x1) * dx + (o.y - y1) * dy) / (len * len)));
    if (Math.hypot(x1 + dx * u - o.x, y1 + dy * u - o.y) < o.r) return len * u;
  }
  return Infinity;
}

/** Can `target` be damaged / targeted at all right now? */
export function isVulnerable(target: Vehicle): boolean {
  return !target.intangible && !target.combat.protectedNow && !target.finished;
}

/** Range and cone of a weapon or of targeted equipment. */
export interface TargetGeometry {
  range: number;
  cone: number;
}

/**
 * Full target-validity test for one weapon: range, firing cone, line of sight,
 * elevation and target vulnerability. (Team restrictions join in a later milestone.)
 */
export function isValidTarget(track: Track, shooter: Vehicle, target: Vehicle, weapon: TargetGeometry): boolean {
  if (target === shooter || target.level !== shooter.level || !isVulnerable(target)) return false;
  if (shooter.police && target.police) return false; // police never target each other
  if (shooter.isTeammate(target)) return false; // nor do teammates
  const dx = target.x - shooter.x, dy = target.y - shooter.y;
  const dist = Math.hypot(dx, dy);
  if (dist > weapon.range || dist < 0.5) return false;
  if (Math.abs(angleDelta(shooter.heading, Math.atan2(dy, dx))) > weapon.cone) return false;
  return roadExitDistance(track, shooter.x, shooter.y, target.x, target.y, shooter.level) === Infinity;
}

/** Valid targets for a weapon, best first (near and close to the centre of the cone). */
export function findTargets(track: Track, shooter: Vehicle, vehicles: Vehicle[], weapon: TargetGeometry): Vehicle[] {
  const scored: { v: Vehicle; score: number }[] = [];
  for (const o of vehicles) {
    if (!isValidTarget(track, shooter, o, weapon)) continue;
    const dx = o.x - shooter.x, dy = o.y - shooter.y;
    const off = Math.abs(angleDelta(shooter.heading, Math.atan2(dy, dx))) / weapon.cone;
    // A hologram reads as a slightly stronger signature than the real car.
    scored.push({ v: o, score: Math.hypot(dx, dy) * (1 + off * 0.6) * (o.isDecoy ? 0.85 : 1) });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.map((s) => s.v);
}

/** Distance along a ray at which it enters a vehicle's oriented hitbox, or Infinity. */
export function rayVehicle(ox: number, oy: number, dx: number, dy: number, v: Vehicle): number {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  // Ray in the box's local frame (x = forward, y = side).
  const rx = (ox - v.x) * c + (oy - v.y) * s;
  const ry = -(ox - v.x) * s + (oy - v.y) * c;
  const ddx = dx * c + dy * s;
  const ddy = -dx * s + dy * c;
  let tMin = 0, tMax = Infinity;
  const slabs: [number, number, number][] = [
    [rx, ddx, v.halfLength],
    [ry, ddy, v.halfWidth],
  ];
  for (const [o, d, h] of slabs) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(o) > h) return Infinity;
    } else {
      let t1 = (-h - o) / d, t2 = (h - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return Infinity;
    }
  }
  return tMin;
}

export interface RayResult {
  /** Where the ray ended. */
  x: number;
  y: number;
  /** Vehicle struck first, if any. */
  hit: Vehicle | null;
  /** True when a barrier / obstacle stopped the ray. */
  blocked: boolean;
}

/**
 * Cast one hitscan ray. The first vehicle body along the ray is struck (it may not be
 * the locked target); barriers stop the ray; cars on another elevation are ignored.
 */
export function castRay(track: Track, shooter: Vehicle, vehicles: Vehicle[], ox: number, oy: number, angle: number, range: number): RayResult {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let best = range;
  let hit: Vehicle | null = null;
  for (const v of vehicles) {
    // Intangible cars (disabled, phased) let ordinary fire pass through.
    if (v === shooter || v.level !== shooter.level || v.intangible || shooter.isTeammate(v)) continue; // shots pass teammates
    const t = rayVehicle(ox, oy, dx, dy, v);
    if (t < best) {
      best = t;
      hit = v;
    }
  }
  const wall = roadExitDistance(track, ox, oy, ox + dx * best, oy + dy * best, shooter.level);
  if (wall < best) return { x: ox + dx * wall, y: oy + dy * wall, hit: null, blocked: true };
  return { x: ox + dx * best, y: oy + dy * best, hit, blocked: false };
}

export interface PierceResult {
  x: number;
  y: number;
  /** Every vehicle on the line, nearest first. */
  hits: Vehicle[];
  blocked: boolean;
}

/**
 * Cast a penetrating ray (Railgun). The straight line decides which cars are hit:
 * it passes through every tangible vehicle on it but still stops at barriers.
 */
export function castPiercingRay(track: Track, shooter: Vehicle, vehicles: Vehicle[], ox: number, oy: number, angle: number, range: number): PierceResult {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const wall = roadExitDistance(track, ox, oy, ox + dx * range, oy + dy * range, shooter.level);
  const reach = Math.min(range, wall);
  const found: { v: Vehicle; t: number }[] = [];
  for (const v of vehicles) {
    if (v === shooter || v.level !== shooter.level || v.intangible || shooter.isTeammate(v)) continue;
    const t = rayVehicle(ox, oy, dx, dy, v);
    if (t < reach) found.push({ v, t });
  }
  found.sort((a, b) => a.t - b.t);
  return { x: ox + dx * reach, y: oy + dy * reach, hits: found.map((f) => f.v), blocked: wall < range };
}
