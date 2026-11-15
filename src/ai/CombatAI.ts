import { findTargets } from "../combat/Targeting.js";
import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import type { DifficultyDef, DriverStyle } from "./RacingAI.js";

/**
 * Combat controller. Like the racing controller it only writes ControlInput
 * (fire / swap), so it is bound by the same rules as the player: one selected
 * weapon, a 0.2 s switch, a fresh target lock after switching, shared energy.
 *
 * It may *look* at the geometry for its unselected weapon (a human can judge
 * that by eye too) but it cannot fire it without switching first.
 */
export class CombatAI {
  private thinkTimer = 0;
  private sinceSwitch = 9;
  private lockedFor = 0;
  /** True while the driver is deliberately letting energy recover. */
  private recharging = false;
  private wantSlot = 0;

  constructor(
    readonly vehicle: Vehicle,
    readonly difficulty: DifficultyDef,
    readonly style: DriverStyle,
  ) {}

  update(track: Track, vehicles: Vehicle[], dt: number): void {
    const v = this.vehicle;
    const c = v.combat;
    const ctl = v.control;
    const diff = this.difficulty;
    ctl.fire = false;
    ctl.swap = false;
    ctl.cycleTarget = false;
    if (c.disabled || v.finished) {
      this.lockedFor = 0;
      return;
    }
    this.sinceSwitch += dt;

    // ---- energy discipline: do not run dry; a drained car cannot defend its position later ----
    const frac = c.energy / c.maxEnergy;
    if (this.recharging) {
      if (frac > diff.energyResume) this.recharging = false;
    } else if (frac < diff.energyReserve) {
      this.recharging = true;
    }

    // ---- weapon choice (at the driver's reaction rate) ----
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = diff.reaction;
      let best = c.active;
      let bestScore = -Infinity;
      for (let i = 0; i < 2; i++) {
        const slot = c.slots[i];
        const def = slot.def;
        const targets = findTargets(track, v, vehicles, def);
        if (!targets.length) continue;
        if (c.energy < def.energy) continue;
        // Value = damage this weapon can put on the target in the next couple of seconds.
        const window = 2;
        const ready = Math.max(0, window - slot.cooldown - (i === c.active ? 0 : 0.2 + def.lockTime));
        const shots = ready <= 0 ? 0 : 1 + Math.floor(ready / def.interval);
        let score = Math.min(shots * def.damage * def.rays, targets[0].combat.health + 5);
        // Do not burn an expensive shot when it would leave nothing in reserve.
        if (def.energy > 8 && c.energy - def.energy < c.maxEnergy * diff.energyReserve * 0.5) score *= 0.3;
        if (i === c.active) score += 3; // hysteresis: switching costs time and a new lock
        if (i !== c.active && !diff.usesBothWeapons) score = -Infinity;
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      this.wantSlot = best;
    }
    if (this.wantSlot !== c.active && !c.switching && this.sinceSwitch > 0.9) {
      ctl.swap = true;
      this.sinceSwitch = 0;
      this.lockedFor = 0;
      return;
    }

    // ---- firing ----
    if (c.locked && c.target) {
      this.lockedFor += dt;
      const def = c.weapon.def;
      const finishing = c.target.combat.health <= def.damage * def.rays * 3; // worth emptying the tank for
      const allowed = !this.recharging || finishing;
      if (allowed && this.lockedFor >= diff.aimDelay && c.energy >= def.energy) ctl.fire = true;
    } else {
      this.lockedFor = 0;
    }
  }
}
