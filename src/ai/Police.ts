import { isVulnerable } from "../combat/Targeting.js";
import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import { RacingAI } from "./RacingAI.js";

/**
 * Street Race police: a dispatcher that makes the units work together.
 *
 * Targets are shared out so units pair up on a racer instead of scattering
 * (a second unit on the same racer is fine, a third is not). A unit that is
 * ahead of its target slows down and blocks its lane until the racer arrives;
 * one behind chases flat out and lines up behind it. Units ram on purpose now
 * and then: the Heatshield shrugs off collisions, so trading paint is cheap
 * for them. Ramming is much more likely while a partner has the target held
 * in a tractor beam.
 *
 * The units shoot, drop mines, pulse and use their equipment through the normal
 * combat AI (same rules as everyone, never at each other).
 */
export class PoliceDispatch {
  private target = new Map<Vehicle, Vehicle | null>();
  private ramLeft = new Map<Vehicle, number>();
  private ramCooldown = new Map<Vehicle, number>();
  private reassign = 0;

  /** Ram attempts per second while close to the target (scaled by how good the police are). */
  constructor(
    private readonly ramRate: number,
    private readonly rng: () => number = Math.random,
  ) {}

  targetOf(unit: Vehicle): Vehicle | null {
    return this.target.get(unit) ?? null;
  }

  isRamming(unit: Vehicle): boolean {
    return (this.ramLeft.get(unit) ?? 0) > 0;
  }

  update(track: Track, vehicles: Vehicle[], drivers: Map<Vehicle, RacingAI>, dt: number): void {
    const units = vehicles.filter((v) => v.police && !v.eliminated);
    const racers = vehicles.filter((v) => !v.police && !v.finished && !v.eliminated && isVulnerable(v));
    this.reassign -= dt;
    if (this.reassign <= 0) {
      this.reassign = 1;
      this.assign(track, units, racers);
    }
    for (const u of units) {
      const d = drivers.get(u);
      if (!d) continue;
      let t = this.target.get(u) ?? null;
      if (t && (t.finished || t.eliminated || !racers.includes(t))) {
        t = null;
        this.target.set(u, null);
      }
      d.ramTarget = null;
      d.speedLimit = null;
      if (!t || u.combat.disabled) continue;
      const gap = track.delta(u.s, t.s); // + = racer ahead of the unit
      // Waiting ahead: ease off and sit in the racer's lane, a rolling roadblock.
      if (gap < -12) {
        d.speedLimit = Math.max(8, t.speed * (gap < -60 ? 0.45 : 0.8));
        d.tacticalLane = t.d;
        continue;
      }
      if (gap < 45) d.tacticalLane = t.d;
      // Ramming.
      let left = this.ramLeft.get(u) ?? 0;
      let cool = (this.ramCooldown.get(u) ?? 0) - dt;
      if (left > 0) {
        left -= dt;
        if (left <= 0) cool = 4 + this.rng() * 4;
      } else if (cool <= 0 && Math.abs(gap) < 16) {
        const held = units.some((o) => o !== u && o.combat.equip?.engaged && o.combat.equip.target === t);
        const rate = this.ramRate * (held ? 3 : 1);
        if (this.rng() < rate * dt) left = 2 + this.rng();
      }
      this.ramLeft.set(u, left);
      this.ramCooldown.set(u, cool);
      if (left > 0) d.ramTarget = t;
    }
  }

  /** Pair units up on racers: nearest first, but a racer already chased by two is a poor choice. */
  private assign(track: Track, units: Vehicle[], racers: Vehicle[]): void {
    const count = new Map<Vehicle, number>();
    const leader = racers.reduce<Vehicle | null>((a, b) => (!a || b.totalDist > a.totalDist ? b : a), null);
    for (const u of units) {
      let best: Vehicle | null = null, bestScore = Infinity;
      for (const r of racers) {
        if (r.level !== u.level && Math.abs(track.delta(u.s, r.s)) < 5) continue;
        const n = count.get(r) ?? 0;
        const current = this.target.get(u) === r ? -20 : 0; // stick with a chase already under way
        const score = Math.abs(track.delta(u.s, r.s)) + n * 45 + (n >= 2 ? 400 : 0) + (r === leader ? -12 : 0) + current;
        if (score < bestScore) {
          bestScore = score;
          best = r;
        }
      }
      this.target.set(u, best);
      if (best) count.set(best, (count.get(best) ?? 0) + 1);
    }
  }
}
