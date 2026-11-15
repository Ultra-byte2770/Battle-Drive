import { makeRng } from "../core/math.js";
import { COMBAT, WeaponDef } from "../data/weapons.js";
import type { CarHit } from "../physics/Collision.js";
import { Track } from "../track/Track.js";
import type { Vehicle } from "../vehicle/Vehicle.js";
import type { WallHit } from "../vehicle/VehiclePhysics.js";
import { castRay, findTargets, isValidTarget, isVulnerable } from "./Targeting.js";

export interface ShotEvent {
  shooter: Vehicle;
  weapon: WeaponDef;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hit: Vehicle | null;
  blocked: boolean;
}

export interface CombatEvents {
  shots: ShotEvent[];
  damage: { victim: Vehicle; amount: number; attacker: Vehicle | null }[];
  takedowns: { attacker: Vehicle | null; victim: Vehicle }[];
  recoveries: Vehicle[];
  switches: Vehicle[];
}

/**
 * Health / energy / weapons simulation. Runs inside the fixed timestep, after
 * vehicle physics. The same rules apply to every vehicle: the player and the AI
 * differ only in who sets `vehicle.control`.
 */
export class CombatSystem {
  readonly events: CombatEvents = { shots: [], damage: [], takedowns: [], recoveries: [], switches: [] };
  private rng = makeRng(0xc0ffee);

  constructor(
    private readonly track: Track,
    private readonly vehicles: Vehicle[],
    /** False in plain Race mode: no weapons, no health damage. */
    readonly enabled: boolean,
  ) {}

  clearEvents(): void {
    const e = this.events;
    e.shots.length = e.damage.length = e.takedowns.length = e.recoveries.length = e.switches.length = 0;
  }

  step(dt: number): void {
    if (!this.enabled) return;
    for (const v of this.vehicles) this.updateResources(v, dt);
    for (const v of this.vehicles) this.updateWeapons(v, dt);
  }

  // ---------------------------------------------------------------- resources
  private updateResources(v: Vehicle, dt: number): void {
    const c = v.combat;
    c.sinceHealthDamage += dt;
    c.sinceCombat += dt;
    if (c.hitFlash > 0) c.hitFlash -= dt;
    if (c.protectTimer > 0) c.protectTimer = Math.max(0, c.protectTimer - dt);

    if (c.disabled) {
      c.disabledTimer -= dt;
      if (c.disabledTimer <= 0) {
        // Recovery: 60% health, at least 40% energy, 1.5 s of protection.
        c.disabledTimer = 0;
        c.health = c.maxHealth * COMBAT.recoverHealthFraction;
        c.energy = Math.max(c.energy, c.maxEnergy * COMBAT.recoverEnergyFraction);
        c.protectTimer = COMBAT.recoverProtection;
        c.sinceHealthDamage = 0;
        this.events.recoveries.push(v);
      }
      return; // no passive regeneration while disabled
    }

    if (c.sinceHealthDamage >= COMBAT.healthRegenDelay && c.health < c.maxHealth) {
      c.health = Math.min(c.maxHealth, c.health + COMBAT.healthRegen * dt);
    }
    const rate = c.sinceCombat >= COMBAT.energyIdleDelay ? COMBAT.energyRegenIdle : COMBAT.energyRegenCombat;
    c.energy = Math.min(c.maxEnergy, c.energy + rate * dt);
  }

  // ------------------------------------------------------------------ weapons
  private updateWeapons(v: Vehicle, dt: number): void {
    const c = v.combat;
    // Cooldowns always run, including for the weapon that is not selected.
    for (const slot of c.slots) if (slot.cooldown > 0) slot.cooldown = Math.max(0, slot.cooldown - dt);

    if (c.disabled || v.finished) {
      c.target = null;
      c.lock = 0;
      c.switchTimer = 0;
      return;
    }

    if (v.control.swap && c.beginSwitch()) this.events.switches.push(v);
    if (c.switching) {
      c.switchTimer -= dt;
      if (c.switchTimer < 1e-9) c.switchTimer = 0; // exactly 12 steps at 60 Hz
      return; // neither weapon can target or fire during the transition
    }

    const def = c.weapon.def;

    // Keep the current target only while it stays valid; otherwise reacquire from scratch.
    if (c.target && !isValidTarget(this.track, v, c.target, def)) {
      c.target = null;
      c.lock = 0;
    }
    if (v.control.cycleTarget) {
      const list = findTargets(this.track, v, this.vehicles, def);
      if (list.length > 1) {
        const i = c.target ? list.indexOf(c.target) : -1;
        c.target = list[(i + 1) % list.length];
        c.lock = 0;
      }
    }
    if (!c.target) {
      const list = findTargets(this.track, v, this.vehicles, def);
      if (list.length) {
        c.target = list[0];
        c.lock = 0;
      }
    }
    if (c.target) c.lock += dt;

    if (v.control.fire && c.locked && c.weapon.cooldown <= 0 && c.energy >= def.energy) {
      this.fire(v, def);
    }
  }

  private fire(v: Vehicle, def: WeaponDef): void {
    const c = v.combat;
    const target = c.target!;
    c.energy -= def.energy;
    c.weapon.cooldown = def.interval;
    c.sinceCombat = 0;
    c.shotsFired++;

    // Muzzle at the nose of the car; aim at the target with the weapon's spread.
    const ox = v.x + Math.cos(v.heading) * v.halfLength;
    const oy = v.y + Math.sin(v.heading) * v.halfLength;
    const aim = Math.atan2(target.y - oy, target.x - ox);
    let connected = false;
    for (let r = 0; r < def.rays; r++) {
      const angle = aim + (this.rng() * 2 - 1) * def.spread;
      const res = castRay(this.track, v, this.vehicles, ox, oy, angle, def.range);
      this.events.shots.push({ shooter: v, weapon: def, x1: ox, y1: oy, x2: res.x, y2: res.y, hit: res.hit, blocked: res.blocked });
      if (res.hit) {
        connected = true;
        this.attack(res.hit, def.damage, v);
      }
    }
    if (connected) c.shotsHit++;
  }

  // ------------------------------------------------------------------- damage
  /** A weapon attack: resets the victim's out-of-combat timer even if no health is lost. */
  attack(victim: Vehicle, amount: number, attacker: Vehicle | null): void {
    if (!this.enabled) return;
    if (!isVulnerable(victim)) return; // disabled / protected / finished cars absorb the shot
    victim.combat.sinceCombat = 0;
    this.damageHealth(victim, amount, attacker);
  }

  /** Remove health (after shields, from Milestone 4). Handles disablement. */
  damageHealth(victim: Vehicle, amount: number, attacker: Vehicle | null): void {
    if (!this.enabled || amount <= 0 || !isVulnerable(victim)) return;
    const c = victim.combat;
    const dealt = Math.min(c.health, amount);
    c.health -= dealt;
    c.sinceHealthDamage = 0;
    c.hitFlash = 0.15;
    if (attacker) attacker.combat.damageDealt += dealt;
    this.events.damage.push({ victim, amount: dealt, attacker });
    if (c.health <= 0) {
      c.health = 0;
      c.disabledTimer = COMBAT.disableTime;
      c.timesDisabled++;
      c.target = null;
      c.lock = 0;
      if (attacker && attacker !== victim) attacker.combat.takedowns++;
      this.events.takedowns.push({ attacker, victim });
    }
  }

  /** Strong impacts hurt. Called by the race with this step's collision events. */
  collisionDamage(carHits: CarHit[], wallHits: WallHit[]): void {
    if (!this.enabled) return;
    for (const h of carHits) {
      const over = h.impact - COMBAT.carImpactThreshold;
      if (over <= 0) continue;
      // The lighter car takes more of the punishment.
      const total = h.a.stats.mass + h.b.stats.mass;
      this.damageHealth(h.a, over * COMBAT.carImpactDamage * (h.b.stats.mass / total) * 2, h.b);
      this.damageHealth(h.b, over * COMBAT.carImpactDamage * (h.a.stats.mass / total) * 2, h.a);
    }
    for (const h of wallHits) {
      const over = h.impact - COMBAT.wallImpactThreshold;
      if (over > 0) this.damageHealth(h.vehicle, over * COMBAT.wallImpactDamage, null);
    }
  }
}
