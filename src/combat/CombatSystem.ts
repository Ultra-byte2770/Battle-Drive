import { clamp, makeRng } from "../core/math.js";
import { EquipmentDef, isTargeted } from "../data/equipment.js";
import { COMBAT, ECHO_DECOY_SPEED, needsLock, THRUSTER, WeaponDef } from "../data/weapons.js";
import { MAX_EXTERNAL_LATERAL, MAX_PUSH_LATERAL, Vehicle as VehicleClass } from "../vehicle/Vehicle.js";
import { bodiesOverlap, CarHit } from "../physics/Collision.js";
import { Track } from "../track/Track.js";
import type { Vehicle } from "../vehicle/Vehicle.js";
import type { WallHit } from "../vehicle/VehiclePhysics.js";
import { EquipmentSlot, WeaponSlot } from "./CombatState.js";
import type { Field, Hazard, Projectile } from "./Entities.js";
import { castPiercingRay, castRay, findTargets, isValidTarget, isVulnerable, rayVehicle, roadExitDistance } from "./Targeting.js";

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

export type PulseKind = "shock" | "jam" | "explosion" | "emp" | "vector" | "displace" | "phase" | "blast" | "ram";

export interface CombatEvents {
  shots: ShotEvent[];
  damage: { victim: Vehicle; amount: number; attacker: Vehicle | null }[];
  /** `explosive`: the final blow was an explosion. */
  takedowns: { attacker: Vehicle | null; victim: Vehicle; explosive: boolean }[];
  recoveries: Vehicle[];
  switches: Vehicle[];
  /** Area effects to draw: explosions, shock pulses, jammer pulses. */
  /** `heading`/`arc`: a directional pulse (Neutron Blast). */
  pulses: { x: number; y: number; radius: number; kind: PulseKind; heading?: number; arc?: number }[];
  deploys: Hazard[];
  launches: Projectile[];
  equipment: { vehicle: Vehicle; def: EquipmentDef; target: Vehicle | null }[];
  shieldBreaks: Vehicle[];
  shieldHits: Vehicle[];
  /** Side-thruster bursts. */
  thrusts: { vehicle: Vehicle; side: number }[];
  /** Cars caught by a Phase Mine. */
  phased: Vehicle[];
  /** Grav-Tow: a car caught, released (disabled or truck gone) or thrown at the wall. */
  tows: { truck: Vehicle; victim: Vehicle; what: "grab" | "release" | "throw" }[];
  /** Neutron Ray: charge started (for sound / effects). */
  rayCharges: Vehicle[];
  /** Cars scrambled by a Smasher or Boomer (controls reversed). */
  scrambles: Vehicle[];
  /** Nuke Phantom: cars burned by passing through it while phased, or by touching its decoy. */
  radiant: { vehicle: Vehicle; x: number; y: number }[];
}

export interface AttackOptions {
  /** Damage skips the shield and leaves it standing (Railgun). */
  ignoreShield?: boolean;
  /** Energy removed from the victim. Any energy-targeting attack destroys a conventional shield. */
  energyDrain?: number;
  /** Collision damage: not an "attack", so it does not reset the out-of-combat energy timer. */
  impact?: boolean;
  /** Damage from an explosion (rockets, mines, grenades, charges). */
  explosive?: boolean;
  /** The explosion came from a mine. */
  mine?: boolean;
}

/** Nuke Phantom's Radiant trait: damage to a car it passes through while phased, or that touches its decoy. */
export const RADIANT_DAMAGE = 18;
/** Grav-Tow throw: sideways speed left at the wall (m/s), seconds the throw counts, wall damage multiplier. */
export const TOW_THROW = { impact: 14, window: 2.5, damage: 3 };
/** Must match PHYS.pushLatDecay (the throw is sized so it still reaches the wall). */
const PHYS_PUSH_DECAY = 2.6;
/** Ember Veil: damage per second, top-speed loss and jam refresh for every car in range. */
export const EMBER_VEIL = { dps: 10, slow: 0.25, jam: 0.5 };
/** Rho's Demolition trait: its mines hit this much harder; explosions hurt it this much. */
export const DEMOLITION = { mineDamage: 1.5, blastTaken: 0.5 };

/**
 * Health / energy / shields / weapons / equipment / projectiles / hazards.
 * Runs inside the fixed timestep, after vehicle physics. The same rules apply to
 * every vehicle: the player and the AI differ only in who sets `vehicle.control`.
 */
export class CombatSystem {
  readonly events: CombatEvents = {
    shots: [], damage: [], takedowns: [], recoveries: [], switches: [], pulses: [], deploys: [], launches: [], equipment: [], shieldBreaks: [], shieldHits: [], thrusts: [], phased: [], tows: [], rayCharges: [], scrambles: [], radiant: [],
  };
  readonly projectiles: Projectile[] = [];
  readonly hazards: Hazard[] = [];
  /** Gravity Well fields. */
  readonly fields: Field[] = [];
  /** Holo Decoys: holograms that only exist for targeting systems. */
  readonly decoys: Vehicle[] = [];
  private rng = makeRng(0xc0ffee);
  private wasPhased = new Set<Vehicle>();

  /** What a car's targeting systems can see: every other car, plus other drivers' holograms. */
  private targetables(v: Vehicle): Vehicle[] {
    if (!this.decoys.length) return this.vehicles;
    return this.vehicles.concat(this.decoys.filter((d) => d.decoyOf !== v));
  }

  constructor(
    private readonly track: Track,
    private readonly vehicles: Vehicle[],
    /** False in plain Race mode: no weapons, no health damage. */
    readonly enabled: boolean,
  ) {}

  clearEvents(): void {
    for (const list of Object.values(this.events)) (list as unknown[]).length = 0;
  }

  step(dt: number): void {
    // Thrusters are part of driving, so they work in plain races too.
    for (const v of this.vehicles) this.updateThrusters(v, dt);
    if (!this.enabled) return;
    for (const v of this.vehicles) this.updateResources(v, dt);
    for (const v of this.vehicles) this.updateEquipment(v, dt);
    for (const v of this.vehicles) this.updateWeapons(v, dt);
    this.resolveShotsOnHazards();
    this.updateProjectiles(dt);
    this.updateHazards(dt);
    this.updateFields(dt);
    this.updateVeils(dt);
    this.updateTows(dt);
    this.updateRadiant(dt);
    this.updateDecoys(dt);
    for (const v of this.vehicles) v.combat.status.apply(v.mods);
  }

  // ================================================================ resources
  private updateResources(v: Vehicle, dt: number): void {
    const c = v.combat;
    c.sinceHealthDamage += dt;
    c.sinceCombat += dt;
    c.sinceAttacked += dt;
    c.status.step(dt);
    if (c.hitFlash > 0) c.hitFlash -= dt;
    if (c.tractored > 0) c.tractored -= dt;
    if (c.gravity > 0) c.gravity -= dt;
    if (c.flame > 0) c.flame -= dt;
    // When a Phase Shield runs out the car stays intangible until it is clear of other cars.
    const phased = c.status.has("phase");
    if (this.wasPhased.has(v) && !phased) c.ghost = true;
    if (phased) this.wasPhased.add(v);
    else this.wasPhased.delete(v);
    if (c.protectTimer > 0) c.protectTimer = Math.max(0, c.protectTimer - dt);
    if (c.shield > 0) {
      c.shieldTimer -= dt;
      if (c.shieldTimer <= 0) c.shield = 0; // expired quietly
    }

    // Recovered cars stay intangible until they are clear of every other car, so
    // overlapping vehicles separate safely instead of being shoved apart.
    if (c.ghost && !this.vehicles.some((o) => o !== v && !o.combat.disabled && bodiesOverlap(v, o))) c.ghost = false;

    if (c.disabled) {
      c.disabledTimer -= dt;
      if (c.disabledTimer <= 0) {
        // Recovery: 60% health, at least 40% energy, 1.5 s of protection.
        c.disabledTimer = 0;
        c.health = c.maxHealth * COMBAT.recoverHealthFraction;
        c.energy = Math.max(c.energy, c.maxEnergy * COMBAT.recoverEnergyFraction);
        c.protectTimer = COMBAT.recoverProtection;
        c.sinceHealthDamage = 0;
        c.ghost = true;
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

  // ================================================================ thrusters
  /**
   * Rev-9 side thrusters: a sudden sideways kick, not a sustained boost. Each burst costs
   * energy and the thrusters need a moment to recharge between bursts.
   */
  private updateThrusters(v: Vehicle, dt: number): void {
    const c = v.combat;
    if (c.thrusterCooldown > 0) c.thrusterCooldown = Math.max(0, c.thrusterCooldown - dt);
    // Decimator streak lapses after a pause.
    if (c.stackTimer > 0 && (c.stackTimer -= dt) <= 0) c.stacks = 0;
    if (c.thrustFx !== 0) c.thrustFx = Math.sign(c.thrustFx) * Math.max(0, Math.abs(c.thrustFx) - dt * 3);
    if (!this.enabled && c.energy < c.maxEnergy) c.energy = Math.min(c.maxEnergy, c.energy + COMBAT.energyRegenIdle * dt);
    const side = Math.sign(v.control.thrust);
    if (!side || v.def.trait?.id !== "thrusters") return;
    if (c.thrusterCooldown > 0 || c.energy < THRUSTER.energy || c.disabled || v.finished || v.eliminated) return;
    // Reversed controls flip the thrusters as well.
    const dir = side * (c.status.has("reversed") ? -1 : 1);
    // Wall guard: with no room on that side the thrusters do not fire (and cost nothing).
    const room = v.lateralLimit(this.track) - THRUSTER.wallMargin - dir * v.d;
    if (room < THRUSTER.minRoom) return;
    c.energy -= THRUSTER.energy;
    if (this.enabled) c.sinceCombat = Math.min(c.sinceCombat, COMBAT.energyIdleDelay * 0.5);
    c.thrusterCooldown = THRUSTER.cooldown;
    c.thrustFx = dir;
    // Never more than would carry the car past the safety margin (see the wall guard in physics).
    v.thrustLat = dir * Math.min(THRUSTER.burst, room * THRUSTER.decay);
    this.events.thrusts.push({ vehicle: v, side: dir });
  }

  // ================================================================ equipment
  private updateEquipment(v: Vehicle, dt: number): void {
    const c = v.combat;
    const eq = c.equip;
    if (!eq) return;
    const def = eq.def;
    if (eq.cooldown > 0) eq.cooldown = Math.max(0, eq.cooldown - dt);
    const held = v.control.equipment && !c.disabled && !v.finished && !c.towedBy;
    const pressed = held && !eq.wasHeld;
    eq.wasHeld = held;

    // Phased (or not yet solid again) cars cannot use offensive targeting equipment.
    const blocked = c.disabled || v.finished || !!c.towedBy || (v.intangible && isTargeted(def));
    if (blocked) {
      this.releaseTractor(eq);
      eq.hook = null;
      eq.target = null;
      eq.lock = 0;
      return;
    }

    // Targeted equipment keeps its own lock, independent of the selected weapon and of weapon switching.
    if (isTargeted(def)) {
      const geo = { range: def.range!, cone: def.cone! };
      const jammed = c.status.has("jam");
      // An attached hook is a physical tether: it holds at any angle, a little beyond launch range.
      const keep = def.kind === "grapple" && eq.engaged ? { range: def.range! * 1.2, cone: Math.PI } : geo;
      if (eq.target && (jammed || !isValidTarget(this.track, v, eq.target, keep))) {
        eq.target = null;
        eq.lock = 0;
        this.releaseTractor(eq); // beam breaks when the target becomes invalid or leaves range
      }
      // While idle, follow the weapon's target when the equipment can reach it too, so beam and gun work on the same car.
      // Tractor Beams and Grappling Hooks cannot move a supertruck, so they never take one as a target.
      const movable = (o: Vehicle): boolean => !(o.def.supertruck && (def.kind === "tractor" || def.kind === "grapple"));
      if (eq.target && !eq.engaged && c.target && c.target !== eq.target && movable(c.target) && isValidTarget(this.track, v, c.target, geo)) {
        eq.target = c.target;
        eq.lock = 0;
      }
      if (!eq.target && !jammed) {
        // Prefer the car the weapon is already aimed at, so beam and gun work together.
        const list = findTargets(this.track, v, this.targetables(v), geo).filter(movable);
        eq.target = c.target && list.includes(c.target) ? c.target : (list[0] ?? null);
        eq.lock = 0;
      }
      if (eq.target) eq.lock += dt;
    }

    switch (def.kind) {
      case "tractor": {
        if (eq.engaged) {
          const cost = def.energyPerSecond! * dt;
          if (!held || !eq.target || c.energy < cost) {
            this.releaseTractor(eq);
          } else {
            c.energy -= cost;
            c.sinceCombat = 0;
            this.tractorPull(v, eq.target, def, dt);
          }
        } else if (held && eq.cooldown <= 0 && eq.target && c.energy >= def.energy) {
          eq.engaged = true;
          c.energy -= def.energy;
          c.sinceCombat = 0;
          this.events.equipment.push({ vehicle: v, def, target: eq.target });
        }
        break;
      }
      case "boost": {
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          for (const b of def.boosts!) c.status.add(b.stat, def.duration!, b.amount);
          this.events.equipment.push({ vehicle: v, def, target: null });
        }
        break;
      }
      case "shield": {
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          c.shield = c.shieldMax = def.shieldHp!;
          c.shieldTimer = def.duration!;
          c.shieldKnockTaken = def.knockbackTaken ?? 0.8;
          // Raising a shield throws off any Grappling Hook attached to this car.
          for (const o of this.vehicles) {
            const oe = o.combat.equip;
            if (oe && oe.def.kind === "grapple" && oe.engaged && oe.target === v) this.releaseTractor(oe);
          }
          this.events.equipment.push({ vehicle: v, def, target: null });
        }
        break;
      }
      case "jammer": {
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          this.events.pulses.push({ x: v.x, y: v.y, radius: def.range!, kind: "jam" });
          this.events.equipment.push({ vehicle: v, def, target: null });
          for (const o of this.vehicles) {
            if (o === v || o.level !== v.level || !isVulnerable(o) || v.isTeammate(o)) continue;
            if (Math.hypot(o.x - v.x, o.y - v.y) > def.range!) continue;
            this.jam(o, def.duration!, v);
          }
        }
        break;
      }
      case "disruptor": {
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy && eq.target && eq.lock >= 0.2) {
          this.spend(v, eq);
          this.events.equipment.push({ vehicle: v, def, target: eq.target });
          this.attack(eq.target, 0, v, { energyDrain: def.drain! });
        }
        break;
      }
      case "grapple":
        this.updateGrapple(v, eq, held, pressed, dt);
        break;
      case "decoy": {
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          this.spawnDecoy(v, def.duration!);
          this.events.equipment.push({ vehicle: v, def, target: null });
        }
        break;
      }
      case "tow": {
        // Grav-Tow: catch the car directly behind the trailer (never another supertruck).
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy && !c.towing) {
          const victim = this.towCandidate(v, def.range ?? 6);
          if (victim) {
            this.spend(v, eq);
            c.towing = victim;
            c.towTimer = def.duration!;
            const vc = victim.combat;
            vc.towedBy = v;
            vc.target = null;
            vc.lock = 0;
            vc.rayCharge = 0;
            if (vc.equip?.engaged) this.releaseTractor(vc.equip);
            for (const sl of vc.slots) if (sl.charge) this.releaseCharge(sl);
            this.events.tows.push({ truck: v, victim, what: "grab" });
            this.events.equipment.push({ vehicle: v, def, target: victim });
          }
        }
        break;
      }
      case "veil": {
        // Ember Veil: the skin heats up for a few seconds (see updateVeils).
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          c.status.add("veil", def.duration!);
          this.events.equipment.push({ vehicle: v, def, target: null });
        }
        break;
      }
      case "cloak": {
        // Echo Cloak: the car glitches out of phase and leaves a solid-looking, slightly slower double.
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          c.status.add("phase", def.duration!);
          c.status.add("echo", def.duration!);
          c.target = null;
          c.lock = 0;
          this.spawnDecoy(v, def.duration! + 1, true);
          this.events.equipment.push({ vehicle: v, def, target: null });
        }
        break;
      }
      case "phase": {
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          c.status.add("phase", def.duration!);
          // Becoming intangible drops this car's own locks; locks on it break by themselves.
          c.target = null;
          c.lock = 0;
          this.events.equipment.push({ vehicle: v, def, target: null });
        }
        break;
      }
    }
  }

  private spend(v: Vehicle, eq: EquipmentSlot): void {
    v.combat.energy -= eq.def.energy;
    v.combat.sinceCombat = 0;
    eq.cooldown = eq.def.cooldown;
  }

  private releaseTractor(eq: EquipmentSlot): void {
    if (!eq.engaged) return;
    eq.engaged = false;
    eq.cooldown = eq.def.cooldown;
  }

  /**
   * Tractor Beam: a real force on the target toward the user, resisted by the
   * target's mass and stability and fought by its engine. It fades out near a
   * safe separation so the beam alone does not cause a collision, and is half
   * as strong against a conventional shield.
   */
  private tractorPull(user: Vehicle, target: Vehicle, def: EquipmentDef, dt: number): void {
    const dx = user.x - target.x, dy = user.y - target.y;
    const dist = Math.hypot(dx, dy) || 1;
    const room = dist - def.safeDistance!;
    const near = clamp(room / 4, 0, 1);
    // Also ease off when the target is already closing fast for the room that is left,
    // so it arrives at the safe separation instead of overshooting into the user.
    const uvx = user.tx * user.speed - user.ty * user.lateralVelocity, uvy = user.ty * user.speed + user.tx * user.lateralVelocity;
    const tvx = target.tx * target.speed - target.ty * target.lateralVelocity, tvy = target.ty * target.speed + target.tx * target.lateralVelocity;
    const closing = ((tvx - uvx) * dx + (tvy - uvy) * dy) / dist;
    const ease = clamp(1 - closing / Math.max(0.5, room * 1.1), 0, 1);
    if (target.isDecoy) return; // nothing to pull: the energy is simply wasted
    const shield = target.combat.shielded ? 0.5 : 1;
    const j = def.pull! * near * ease * shield * dt;
    target.applyImpulse((dx / dist) * j, (dy / dist) * j);
    target.combat.tractored = 0.15;
    target.combat.sinceCombat = 0;
    target.combat.sinceAttacked = 0;
    target.combat.lastAttacker = user;
  }

  /**
   * Grappling Hook: a physical hook is fired at the target. If it reaches an unshielded
   * car it attaches and reels with 60% more force than a Tractor Beam; a conventional
   * shield blocks it completely, and raising a shield later throws it off.
   */
  private updateGrapple(v: Vehicle, eq: EquipmentSlot, held: boolean, pressed: boolean, dt: number): void {
    const c = v.combat;
    const def = eq.def;
    if (eq.engaged) {
      const cost = def.energyPerSecond! * dt;
      const t = eq.target;
      if (!held || !t || t.combat.shielded || c.energy < cost) {
        this.releaseTractor(eq);
      } else {
        c.energy -= cost;
        c.sinceCombat = 0;
        this.tractorPull(v, t, def, dt);
      }
      return;
    }
    if (eq.hook) {
      const h = eq.hook;
      const step = def.hookSpeed! * dt;
      let reach = step;
      let struck: Vehicle | null = null;
      for (const o of this.vehicles) {
        if (o === v || o.level !== v.level || o.intangible || v.isTeammate(o)) continue;
        const t = rayVehicle(h.x, h.y, h.dx, h.dy, o);
        if (t <= reach) { reach = t; struck = o; }
      }
      const wall = roadExitDistance(this.track, h.x, h.y, h.x + h.dx * reach, h.y + h.dy * reach, v.level);
      if (wall < reach) { reach = wall; struck = null; }
      h.x += h.dx * reach;
      h.y += h.dy * reach;
      h.travelled += reach;
      if (struck) {
        eq.hook = null;
        if (struck.combat.shielded || !isVulnerable(struck) || struck.def.supertruck) {
          // Completely blocked by a conventional shield (or recovery protection), and a hook
          // cannot hold a supertruck: it glances off.
          eq.cooldown = def.cooldown;
          this.events.shieldHits.push(struck);
        } else {
          eq.engaged = true;
          eq.target = struck;
          struck.combat.sinceCombat = 0;
          struck.combat.sinceAttacked = 0;
          struck.combat.lastAttacker = v;
        }
      } else if (wall <= reach || h.travelled >= def.range!) {
        eq.hook = null; // missed
        eq.cooldown = def.cooldown;
      }
      return;
    }
    if (pressed && eq.cooldown <= 0 && eq.target && eq.lock >= 0.15 && c.energy >= def.energy) {
      c.energy -= def.energy;
      c.sinceCombat = 0;
      const { x: ox, y: oy } = this.muzzle(v);
      const angle = this.leadAngle(ox, oy, eq.target, def.hookSpeed!);
      eq.hook = { x: ox, y: oy, dx: Math.cos(angle), dy: Math.sin(angle), travelled: 0 };
      this.events.equipment.push({ vehicle: v, def, target: eq.target });
    }
  }

  /** Aim direction that would intercept a target moving at its current velocity. */
  private leadAngle(ox: number, oy: number, target: Vehicle, speed: number): number {
    const tvx = target.tx * target.speed - target.ty * target.lateralVelocity;
    const tvy = target.ty * target.speed + target.tx * target.lateralVelocity;
    let t = Math.hypot(target.x - ox, target.y - oy) / speed;
    for (let i = 0; i < 2; i++) t = Math.hypot(target.x + tvx * t - ox, target.y + tvy * t - oy) / speed;
    return Math.atan2(target.y + tvy * t - oy, target.x + tvx * t - ox);
  }

  /** Holo Decoy: a hologram of the car that keeps driving in its lane and fools ordinary targeting. */
  private spawnDecoy(v: Vehicle, seconds: number, echo = false): void {
    const old = v.combat.decoy;
    if (old) old.finished = true;
    const d = new VehicleClass(-1 - this.decoys.length, v.def, v.driverName, false);
    d.isDecoy = true;
    d.decoyOf = v;
    d.decoyLife = seconds;
    d.team = v.team;
    d.decoySolid = echo;
    d.speed = v.speed * (echo ? ECHO_DECOY_SPEED : 1);
    d.place = v.place;
    d.place_on(this.track, v.s, v.d);
    this.decoys.push(d);
    v.combat.decoy = d;
    // The hologram scrambles every lock currently held on the real car; systems must reacquire.
    for (const o of this.vehicles) {
      if (o === v) continue;
      const oc = o.combat;
      if (oc.target === v) { oc.target = null; oc.lock = 0; }
      if (oc.equip && oc.equip.target === v && !oc.equip.engaged) { oc.equip.target = null; oc.equip.lock = 0; }
    }
  }

  private updateDecoys(dt: number): void {
    for (const d of this.decoys) {
      d.decoyLife -= dt;
      d.prevX = d.x;
      d.prevY = d.y;
      d.prevHeading = d.heading;
      const k = this.track.curvatureAt(d.s);
      d.s = this.track.wrap(d.s + (d.speed * dt) / Math.max(0.35, 1 - d.d * k));
      d.syncWorld(this.track);
      if (d.decoyOf) d.place = d.decoyOf.place;
      if (d.decoyLife <= 0) d.finished = true; // "finished" makes it an invalid target everywhere
    }
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      if (!d.finished) continue;
      if (d.decoyOf && d.decoyOf.combat.decoy === d) d.decoyOf.combat.decoy = null;
      this.decoys.splice(i, 1);
    }
  }

  /** The car the Grav-Tow would catch: right behind the trailer, in line with it, and not a supertruck. */
  towCandidate(truck: Vehicle, reach: number): Vehicle | null {
    let best: Vehicle | null = null, bestGap = Infinity;
    for (const o of this.vehicles) {
      if (o === truck || o.level !== truck.level || o.isDecoy || o.def.supertruck || !isVulnerable(o) || o.combat.towedBy || truck.isTeammate(o)) continue;
      const gap = this.track.delta(o.s, truck.s) - (truck.halfLength + o.halfLength);
      if (gap < -1 || gap > reach) continue;
      if (Math.abs(o.d - truck.d) > Math.max(1.4, truck.halfWidth)) continue;
      if (gap < bestGap) {
        bestGap = gap;
        best = o;
      }
    }
    return best;
  }

  /**
   * Grav-Tow: the towed car rides in the field right behind the trailer, soaking up fire from
   * behind. It cannot use weapons or equipment. If it is still running when time is up, it is
   * flung at the nearer wall and that impact does triple damage.
   */
  private updateTows(dt: number): void {
    for (const v of this.vehicles) {
      const c = v.combat;
      if (c.thrownTimer > 0) c.thrownTimer = Math.max(0, c.thrownTimer - dt);
      const victim = c.towing;
      if (!victim) continue;
      const vc = victim.combat;
      const release = (what: "release" | "throw"): void => {
        c.towing = null;
        c.towTimer = 0;
        vc.towedBy = null;
        this.events.tows.push({ truck: v, victim, what });
      };
      // The tow breaks if either car is knocked out or leaves the race.
      if (vc.disabled || victim.finished || victim.eliminated || c.disabled || v.finished || v.eliminated) {
        release("release");
        continue;
      }
      c.towTimer -= dt;
      // Hold the victim in the tow field behind the trailer, moving with the truck.
      const s = this.track.wrap(v.s - (v.halfLength + victim.halfLength + 0.7));
      const lim = victim.lateralLimit(this.track);
      victim.totalDist += this.track.delta(victim.s, s);
      victim.s = s;
      victim.d = clamp(v.d, -lim, lim);
      victim.speed = v.speed;
      victim.throttle = v.throttle;
      victim.latVel = victim.slipVel = victim.extLat = victim.pushLat = victim.thrustLat = 0;
      victim.syncWorld(this.track);
      vc.target = null;
      vc.lock = 0;
      if (c.towTimer <= 0) {
        // Time is up: fling it at the nearer wall, hard enough to hit it.
        release("throw");
        this.throwAtWall(victim, v);
      }
    }
  }

  /** Nuke Phantom (Radiant): which car each source last burned, and when (no repeat burn for a moment). */
  private radiantHits = new Map<Vehicle, Map<Vehicle, number>>();

  /**
   * Nuke Phantom: while phased, any car it passes through is burned; so is any car that
   * touches one of its decoys. Each car can be burned by the same source once a second.
   */
  private updateRadiant(dt: number): void {
    const overlaps = (a: Vehicle, b: Vehicle): boolean => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const along = dx * Math.cos(a.heading) + dy * Math.sin(a.heading);
      const across = -dx * Math.sin(a.heading) + dy * Math.cos(a.heading);
      return Math.abs(along) < a.halfLength + b.halfWidth && Math.abs(across) < a.halfWidth + b.halfWidth * 0.9;
    };
    const sources = [...this.vehicles, ...this.decoys];
    for (const [src, m] of this.radiantHits) {
      if (!sources.includes(src)) {
        this.radiantHits.delete(src);
        continue;
      }
      for (const [o, t] of m) if (t - dt <= 0) m.delete(o); else m.set(o, t - dt);
    }
    for (const src of sources) {
      const owner = src.isDecoy ? src.decoyOf : src;
      if (!owner || owner.def.trait?.id !== "radiant" || owner.combat.disabled) continue;
      // The car itself burns only while phased; its decoys burn whatever they touch.
      if (!src.isDecoy && !src.combat.status.has("phase")) continue;
      let m = this.radiantHits.get(src);
      if (!m) this.radiantHits.set(src, (m = new Map()));
      for (const o of this.vehicles) {
        if (o === src || o === owner || o.isDecoy || o.level !== src.level || !isVulnerable(o) || owner.isTeammate(o) || m.has(o)) continue;
        if (!overlaps(src, o)) continue;
        m.set(o, 1);
        this.attack(o, RADIANT_DAMAGE, owner);
        this.events.radiant.push({ vehicle: o, x: o.x, y: o.y });
      }
    }
  }

  /** Ember Veil: every other car near a burning car takes heat damage, slows and stays jammed. */
  private updateVeils(dt: number): void {
    for (const v of this.vehicles) {
      if (!v.combat.status.has("veil") || v.combat.disabled || v.finished) continue;
      const r = v.combat.equip?.def.range ?? 8.5;
      for (const o of this.vehicles) {
        if (o === v || o.level !== v.level || !isVulnerable(o) || v.isTeammate(o)) continue;
        if (Math.hypot(o.x - v.x, o.y - v.y) - o.halfWidth > r) continue;
        this.attack(o, EMBER_VEIL.dps * dt, v);
        if (!isVulnerable(o)) continue;
        o.combat.status.add("slow", 0.4, EMBER_VEIL.slow);
        if (!o.combat.status.has("jam") || o.combat.status.remaining("jam") < 0.2) this.jam(o, EMBER_VEIL.jam, v);
        else o.combat.status.add("jam", EMBER_VEIL.jam);
      }
    }
  }

  /** Gravity Well fields drag nearby opponents toward their centre with a real force. */
  private updateFields(dt: number): void {
    for (const f of this.fields) {
      f.life -= dt;
      for (const v of this.vehicles) {
        if (v === f.owner || v.level !== f.level || !isVulnerable(v) || f.owner.isTeammate(v)) continue;
        const dx = f.x - v.x, dy = f.y - v.y;
        const dist = Math.hypot(dx, dy);
        if (dist > f.radius || dist < 0.05) continue;
        // Full pull across the field, easing off right at the centre so cars settle instead of oscillating.
        const j = f.pull * clamp(dist / 2.5, 0, 1) * dt;
        v.applyPush((dx / dist) * j, (dy / dist) * j);
        v.combat.gravity = 0.15;
      }
    }
    for (let i = this.fields.length - 1; i >= 0; i--) if (this.fields[i].life <= 0) this.fields.splice(i, 1);
  }

  /** Apply a weapon's status effect (slow / snare / traction loss). Recovery protection blocks control effects. */
  private inflict(v: Vehicle, def: WeaponDef): void {
    if (!def.inflicts || !isVulnerable(v)) return;
    v.combat.status.add(def.inflicts.type, def.inflicts.seconds, def.inflicts.amount);
  }

  /** Jam: lose all target locks and the ability to make new ones for a while. */
  jam(victim: Vehicle, seconds: number, attacker: Vehicle | null): void {
    if (!this.enabled || !isVulnerable(victim)) return; // recovery protection also blocks control effects
    if (attacker && attacker.isTeammate(victim)) return;
    const c = victim.combat;
    c.status.add("jam", seconds);
    c.target = null;
    c.lock = 0;
    if (c.equip) {
      c.equip.target = null;
      c.equip.lock = 0;
      this.releaseTractor(c.equip);
    }
    c.sinceCombat = 0;
    c.sinceAttacked = 0;
    c.lastAttacker = attacker;
  }

  // ================================================================== weapons
  private updateWeapons(v: Vehicle, dt: number): void {
    const c = v.combat;
    // Cooldowns always run, including for the weapon that is not selected.
    for (const slot of c.slots) if (slot.cooldown > 0) slot.cooldown = Math.max(0, slot.cooldown - dt);

    // Intangible cars (phased, or not yet solid again) cannot fire or hold a lock; nor can a Grav-Towed car.
    const fire = v.control.fire && !v.intangible && !v.finished && !c.towedBy;
    const firePressed = fire && !c.fireWasHeld;
    c.fireWasHeld = fire;

    if (!fire) c.stream = null;
    if (c.disabled || v.finished || c.towedBy) {
      c.target = null;
      c.lock = 0;
      c.switchTimer = 0;
      c.rayCharge = 0;
      // A held Timed Charge is lost when its owner is knocked out.
      for (const slot of c.slots) if (slot.charge) { slot.charge.dead = true; slot.charge = null; }
      return;
    }

    if ((v.control.swap ? c.beginSwitch() : v.control.select >= 0 && c.beginSwitch(v.control.select))) {
      this.events.switches.push(v);
      // The previous weapon stops firing: letting go of a Timed Charge detonates it.
      const prev = c.slots[c.previous];
      if (prev.charge) this.releaseCharge(prev);
    }
    if (c.switching) {
      c.switchTimer -= dt;
      if (c.switchTimer < 1e-9) c.switchTimer = 0; // exactly 12 steps at 60 Hz
      return; // neither weapon can target or fire during the transition
    }

    const slot = c.weapon;
    const def = slot.def;
    if (v.intangible) {
      c.target = null;
      c.lock = 0;
      return;
    }

    if (needsLock(def)) {
      const jammed = c.status.has("jam");
      // Keep the current target only while it stays valid; otherwise reacquire from scratch.
      if (c.target && (jammed || !isValidTarget(this.track, v, c.target, def))) {
        c.target = null;
        c.lock = 0;
      }
      if (!jammed) {
        if (v.control.cycleTarget) {
          const list = findTargets(this.track, v, this.targetables(v), def);
          if (list.length > 1) {
            const i = c.target ? list.indexOf(c.target) : -1;
            c.target = list[(i + 1) % list.length];
            c.lock = 0;
          }
        }
        // Takeover: the AI switches to the car it is meant to be after as soon as it can be locked.
        const want = c.preferTarget;
        if (want && c.target !== want && isValidTarget(this.track, v, want, def)) {
          c.target = want;
          c.lock = 0;
        }
        if (!c.target) {
          const list = findTargets(this.track, v, this.targetables(v), def);
          if (list.length) {
            c.target = list[0];
            c.lock = 0;
          }
        }
      }
      if (c.target) c.lock += dt;
      if (def.kind === "ray") {
        // Neutron Ray: hold the trigger to charge it; once full it fires at the first locked target.
        if (!fire || slot.cooldown > 0 || c.energy < def.energy) {
          c.rayCharge = 0;
          return;
        }
        if (c.rayCharge === 0) this.events.rayCharges.push(v);
        c.rayCharge = Math.min(def.chargeTime ?? 1, c.rayCharge + dt);
        if (c.rayCharge >= (def.chargeTime ?? 1) && c.locked) {
          c.rayCharge = 0;
          this.payForShot(v, slot);
          this.fireHitscan(v, def, c.target!);
        }
        return;
      }
      if (fire && c.locked && slot.cooldown <= 0 && c.energy >= def.energy) {
        this.payForShot(v, slot);
        if (def.kind === "projectile") this.launchRocket(v, def, c.target!);
        else this.fireHitscan(v, def, c.target!);
      }
      return;
    }

    // Weapons without a lock: mines, charges, radial pulses.
    c.target = null;
    c.lock = 0;
    switch (def.kind) {
      case "flame": {
        // Continuous: every valid enemy inside the whole cone burns while the trigger is held.
        const cost = def.energy * dt;
        if (fire && c.energy >= cost) {
          if (firePressed) c.shotsFired++;
          c.energy -= cost;
          c.sinceCombat = 0;
          c.flame = 0.12;
          const geo = { range: def.range + 1.5, cone: def.cone };
          for (const o of this.vehicles) {
            if (isValidTarget(this.track, v, o, geo)) this.attack(o, def.damage * dt, v);
          }
        }
        break;
      }
      case "stream": {
        // Neutron Stream: a continuous beam at the best target in front. It stops at the first
        // car on its line (or a barrier), which burns while the trigger is held.
        c.stream = null;
        const cost = def.energy * dt;
        if (!fire || c.energy < cost || c.status.has("jam")) break;
        const list = findTargets(this.track, v, this.targetables(v), def);
        const { x: ox, y: oy } = this.muzzle(v);
        if (firePressed) c.shotsFired++;
        c.energy -= cost;
        c.sinceCombat = 0;
        const aim = list.length ? Math.atan2(list[0].y - oy, list[0].x - ox) : v.heading;
        const res = castRay(this.track, v, this.vehicles, ox, oy, aim, def.range);
        c.stream = { x: res.x, y: res.y };
        if (res.hit) this.attack(res.hit, def.damage * dt, v);
        break;
      }
      case "mine":
      case "strip":
      case "slick":
        if (fire && slot.cooldown <= 0 && c.energy >= def.energy) {
          this.payForShot(v, slot);
          this.deploy(v, def);
        }
        break;
      case "charge":
        if (slot.charge) {
          if (!fire) this.releaseCharge(slot); // release to detonate
        } else if (firePressed && slot.cooldown <= 0 && c.energy >= def.energy) {
          this.payForShot(v, slot);
          slot.charge = this.deploy(v, def);
        }
        break;
      case "radial":
        if (firePressed && slot.cooldown <= 0 && c.energy >= def.energy) {
          this.payForShot(v, slot);
          const variant = def.radial ?? "shock";
          // A directional blast starts at the nose and only reaches cars in front.
          const origin = def.arc ? this.muzzle(v) : { x: v.x, y: v.y };
          this.events.pulses.push({ x: origin.x, y: origin.y, radius: def.range, kind: variant, heading: def.arc ? v.heading : undefined, arc: def.arc });
          let any = false;
          for (const o of this.vehicles) {
            if (o === v || o.level !== v.level || !isVulnerable(o) || v.isTeammate(o)) continue;
            if (Math.hypot(o.x - origin.x, o.y - origin.y) - o.halfWidth > def.range) continue;
            if (def.arc) {
              const a = Math.atan2(o.y - origin.y, o.x - origin.x) - v.heading;
              const off = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
              // Measured to the nearest part of the body, so a car right at the nose always counts.
              const halfAngle = Math.atan2(o.halfWidth + o.halfLength * 0.5, Math.max(0.5, Math.hypot(o.x - origin.x, o.y - origin.y)));
              if (off > def.arc + halfAngle) continue;
            }
            // EMP: an energy attack, so it destroys conventional shields before its damage lands.
            this.attack(o, def.damage, v, { energyDrain: def.energyDrain });
            if (def.jam) this.jam(o, def.jam, v);
            if (def.radial === "ram") {
              // Pulse Ram: knocked sideways, away from the truck's line, into the nearer wall.
              const side = Math.abs(o.d - v.d) > 0.4 ? Math.sign(o.d - v.d) : undefined;
              this.throwAtWall(o, v, side);
            } else if (def.shove) {
              // Sideways shove away from the user (toward the middle of the road if exactly in line).
              const rel = -(o.x - v.x) * v.ty + (o.y - v.y) * v.tx;
              const side = Math.abs(rel) > 0.3 ? Math.sign(rel) : o.d >= 0 ? -1 : 1;
              const s = def.shoveSpeedScale ?? 0;
              const scale = 1 - s + s * 2 * clamp(v.speed / v.stats.topSpeed, 0, 1.2);
              const j = def.shove * scale * (o.combat.shielded ? o.combat.shieldKnockTaken : 1) * side;
              if (def.radial === "displace") o.applyPush(-o.ty * j, o.tx * j);
              else if (def.radial === "blast") {
                // Neutron Blast: thrown forward and out of the way, away from the cab.
                const d = Math.hypot(o.x - origin.x, o.y - origin.y) || 1;
                const k = def.shove * (o.combat.shielded ? o.combat.shieldKnockTaken : 1);
                o.applyPush(((o.x - origin.x) / d) * k, ((o.y - origin.y) / d) * k);
              } else o.applyImpulse(-o.ty * j, o.tx * j);
            }
            any = true;
          }
          if (any) c.shotsHit++;
        }
        break;
    }
  }

  private payForShot(v: Vehicle, slot: WeaponSlot): void {
    const c = v.combat;
    c.energy -= slot.def.energy;
    slot.cooldown = slot.def.interval;
    c.sinceCombat = 0;
    c.shotsFired++;
  }

  private muzzle(v: Vehicle, def?: WeaponDef): { x: number; y: number } {
    // Trailer-mounted weapons (X-52) fire from the trailer roof, a little behind the middle of the rig.
    const along = def?.mount === "trailer" ? -v.halfLength * 0.25 : v.halfLength;
    return { x: v.x + Math.cos(v.heading) * along, y: v.y + Math.sin(v.heading) * along };
  }

  /**
   * Throw a car sideways at the nearer wall, hard enough to reach it; the wall hit then does
   * triple damage (credited to `by`). Grav-Tow release and the Pulse Ram.
   */
  private throwAtWall(victim: Vehicle, by: Vehicle, side?: number): void {
    const lim = victim.lateralLimit(this.track);
    const dir = side ?? (victim.d !== 0 ? Math.sign(victim.d) : this.rng() < 0.5 ? -1 : 1);
    const dist = Math.max(0, lim - dir * victim.d);
    victim.pushLat = dir * Math.min(MAX_PUSH_LATERAL, PHYS_PUSH_DECAY * dist + TOW_THROW.impact);
    victim.combat.thrownTimer = TOW_THROW.window;
    victim.combat.lastAttacker = by;
  }

  private fireHitscan(v: Vehicle, def: WeaponDef, target: Vehicle): void {
    const { x: ox, y: oy } = this.muzzle(v, def);
    const aim = Math.atan2(target.y - oy, target.x - ox);
    let connected = false;
    for (let r = 0; r < def.rays; r++) {
      // Multi-ray weapons fan their rays out evenly; every ray also has its own random error.
      const fan = def.fan && def.rays > 1 ? -def.fan + (2 * def.fan * r) / (def.rays - 1) : 0;
      const spread = def.spreadAtSpeed !== undefined ? def.spread * (1 - (1 - def.spreadAtSpeed) * clamp(v.speed / v.stats.topSpeed, 0, 1)) : def.spread;
      const angle = aim + fan + (this.rng() * 2 - 1) * spread;
      if (def.pierce) {
        const res = castPiercingRay(this.track, v, this.vehicles, ox, oy, angle, def.range);
        this.events.shots.push({ shooter: v, weapon: def, x1: ox, y1: oy, x2: res.x, y2: res.y, hit: res.hits[0] ?? null, blocked: res.blocked });
        res.hits.forEach((h, i) => {
          const extra = Math.max(0, i + 1 - COMBAT.pierceFullDamageCars);
          this.attack(h, def.damage * Math.pow(COMBAT.pierceFalloff, extra), v, { ignoreShield: def.ignoresShield });
          connected = true;
        });
      } else {
        const res = castRay(this.track, v, this.vehicles, ox, oy, angle, def.range);
        this.events.shots.push({ shooter: v, weapon: def, x1: ox, y1: oy, x2: res.x, y2: res.y, hit: res.hit, blocked: res.blocked });
        if (res.hit) {
          connected = true;
          let dmg = def.damage;
          if (def.stack) {
            // Decimator: hits in a row on the same car keep stacking up.
            const c = v.combat;
            if (c.stackTarget !== res.hit) c.stacks = 0;
            dmg += def.stack.perHit * Math.min(c.stacks, def.stack.max);
            c.stackTarget = res.hit;
            c.stacks = Math.min(def.stack.max, c.stacks + 1);
            c.stackTimer = def.stack.window;
          }
          this.attack(res.hit, dmg, v, { ignoreShield: def.ignoresShield });
        } else if (def.stack) v.combat.stacks = 0; // a miss breaks the streak
      }
    }
    if (connected) v.combat.shotsHit++;
  }

  // ============================================================== projectiles
  private launchRocket(v: Vehicle, def: WeaponDef, target: Vehicle): void {
    const { x: ox, y: oy } = this.muzzle(v, def);
    const speed = def.projectileSpeed!;
    // Lead the target using its current velocity. The projectile then flies straight: it does not home.
    const angle = this.leadAngle(ox, oy, target, speed) + (this.rng() * 2 - 1) * def.spread;
    const p: Projectile = { def, owner: v, x: ox, y: oy, prevX: ox, prevY: oy, dx: Math.cos(angle), dy: Math.sin(angle), speed, travelled: 0, level: v.level, dead: false };
    this.projectiles.push(p);
    this.events.launches.push(p);
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (p.dead) continue;
      const step = Math.min(p.speed * dt, p.def.range - p.travelled);
      p.prevX = p.x;
      p.prevY = p.y;
      // Nearest thing along this step: a car body, a barrier, or the end of its range.
      let reach = step;
      let struck = false;
      let car: Vehicle | null = null;
      for (const v of this.vehicles) {
        if (v === p.owner || v.level !== p.level || v.intangible || p.owner.isTeammate(v)) continue;
        const t = rayVehicle(p.x, p.y, p.dx, p.dy, v);
        if (t <= reach) { reach = t; struck = true; car = v; }
      }
      const wall = roadExitDistance(this.track, p.x, p.y, p.x + p.dx * reach, p.y + p.dy * reach, p.level);
      if (wall < reach) { reach = wall; struck = true; car = null; }
      p.x += p.dx * reach;
      p.y += p.dy * reach;
      p.travelled += reach;
      if (struck || p.travelled >= p.def.range - 1e-6) {
        p.dead = true;
        switch (p.def.payload ?? "rocket") {
          case "rocket":
            this.explode(p.x, p.y, p.def, p.owner, p.level);
            break;
          case "snare":
            // A lance only does anything on a direct hit.
            if (car) {
              this.attack(car, p.def.damage, p.owner);
              this.inflict(car, p.def);
              p.owner.combat.shotsHit++;
            }
            break;
          case "gravity": {
            const f = p.def.field!;
            this.fields.push({ owner: p.owner, x: p.x, y: p.y, radius: f.radius, pull: f.pull, life: f.seconds, max: f.seconds, level: p.level });
            break;
          }
        }
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (this.projectiles[i].dead) this.projectiles.splice(i, 1);
  }

  // ================================================================== hazards
  private deploy(v: Vehicle, def: WeaponDef): Hazard {
    // Dropped on the road just behind the car, in its lane.
    const s = this.track.wrap(v.s - (v.halfLength + 1.8));
    const lim = this.track.halfWidthAt(s) - 0.8 - (def.kind === "strip" || def.kind === "slick" ? def.size! : 0);
    const d = clamp(v.d, -lim, lim);
    const sm = this.track.sample(s, { x: 0, y: 0, tx: 1, ty: 0, kappa: 0, hw: 0 });
    const h: Hazard = {
      def, owner: v, x: sm.x - sm.ty * d, y: sm.y + sm.tx * d, s, d, level: this.track.elevationAt(s), age: 0, fuse: null, dead: false,
      tx: sm.tx, ty: sm.ty, hit: new Set(),
    };
    this.hazards.push(h);
    this.events.deploys.push(h);
    if (def.kind !== "charge") {
      // Each car can keep a few of each kind on the road; the oldest is retired.
      const mine = this.hazards.filter((o) => o.owner === v && o.def.kind === def.kind && !o.dead);
      const max = def.kind === "mine" ? COMBAT.maxMinesPerCar : 2;
      if (mine.length > max) mine[0].dead = true;
    }
    return h;
  }

  private releaseCharge(slot: WeaponSlot): void {
    const h = slot.charge;
    slot.charge = null;
    if (h && !h.dead) h.fuse = Math.max(0, (h.def.armTime ?? 0) - h.age); // goes off at once if armed
  }

  private updateHazards(dt: number): void {
    for (const h of this.hazards) {
      if (h.dead) continue;
      h.age += dt;
      if (h.fuse !== null) {
        h.fuse -= dt;
        if (h.fuse <= 0) this.detonate(h);
        continue;
      }
      if (h.age >= h.def.lifetime!) {
        // A charge detonates at the end of its life; a mine just expires.
        if (h.def.kind === "charge") this.detonate(h);
        else h.dead = true;
        continue;
      }
      if (h.age < h.def.armTime!) continue;
      if (h.def.kind === "mine") {
        // An ordinary mine cannot tell a hologram from a car; a Sensor Mine can.
        const seen = h.def.seesThroughDecoys ? this.vehicles : this.vehicles.concat(this.decoys);
        for (const v of seen) {
          if (v === h.owner || v.decoyOf === h.owner || v.level !== h.level || !isVulnerable(v) || h.owner.isTeammate(v)) continue;
          if (Math.hypot(v.x - h.x, v.y - h.y) <= h.def.triggerRadius! + v.halfWidth) {
            if (h.def.phase) this.phaseMine(h, v);
            else this.detonate(h);
            break;
          }
        }
      } else if (h.def.kind === "strip") {
        // Spike strip: each opponent that drives across it is hurt once and handles badly for a while.
        for (const v of this.vehicles) {
          if (v === h.owner || v.level !== h.level || !isVulnerable(v) || h.hit!.has(v) || h.owner.isTeammate(v)) continue;
          if (Math.abs(this.track.delta(h.s, v.s)) < v.halfLength + 0.4 && Math.abs(v.d - h.d) < h.def.size! + v.halfWidth * 0.6) {
            h.hit!.add(v);
            this.attack(v, h.def.damage, h.owner);
            this.inflict(v, h.def);
          }
        }
      } else if (h.def.kind === "slick") {
        // Oil: no damage, but the tyres lose grip while on it and for a moment after.
        for (const v of this.vehicles) {
          if (v === h.owner || v.level !== h.level || h.owner.isTeammate(v)) continue;
          if (Math.hypot(v.x - h.x, v.y - h.y) <= h.def.size! + 0.6) this.inflict(v, h.def);
        }
      }
    }
    for (let i = this.hazards.length - 1; i >= 0; i--) if (this.hazards[i].dead) this.hazards.splice(i, 1);
  }

  private detonate(h: Hazard): void {
    if (h.dead) return;
    h.dead = true;
    for (const slot of h.owner.combat.slots) if (slot.charge === h) slot.charge = null;
    // A Phase Mine that is shot just fizzles: it only works on the car that drives into it.
    if (h.def.phase) this.events.pulses.push({ x: h.x, y: h.y, radius: 3, kind: "phase" });
    else this.explode(h.x, h.y, h.def, h.owner, h.level);
  }

  /**
   * Phase Mine: no blast. The car that sets it off takes a little damage, drops out of
   * phase (intangible) and has its steering and throttle reversed for a few seconds.
   */
  private phaseMine(h: Hazard, v: Vehicle): void {
    h.dead = true;
    this.events.pulses.push({ x: h.x, y: h.y, radius: 4, kind: "phase" });
    if (v.isDecoy) return;
    this.attack(v, h.def.damage, h.owner);
    const t = h.def.phase!.seconds;
    const c = v.combat;
    c.status.add("phase", t);
    c.status.add("reversed", t);
    c.target = null;
    c.lock = 0;
    if (c.equip?.engaged) this.releaseTractor(c.equip);
    this.events.phased.push(v);
  }

  /** Hitscan fire can shoot a mine or charge: any ray passing within reach sets it off. */
  private shootHazards(x1: number, y1: number, x2: number, y2: number, level: number): void {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    for (const h of this.hazards) {
      if (h.dead || h.fuse !== null || h.level !== level || (h.def.kind !== "mine" && h.def.kind !== "charge")) continue;
      const u = clamp(((h.x - x1) * dx + (h.y - y1) * dy) / len2, 0, 1);
      if (Math.hypot(x1 + dx * u - h.x, y1 + dy * u - h.y) < 0.7) h.fuse = 0;
    }
  }

  // =============================================================== explosions
  /**
   * Explosion: damage falls linearly from 100% at the centre to 66.7% at the edge
   * and is zero outside the radius. Knockback is applied as an impulse (never a
   * teleport), mostly sideways, pointing away from the blast.
   */
  explode(x: number, y: number, def: WeaponDef, owner: Vehicle | null, level: number): void {
    const radius = def.blastRadius!;
    this.events.pulses.push({ x, y, radius, kind: "explosion" });
    for (const v of this.vehicles) {
      if (v === owner || v.level !== level || !isVulnerable(v) || owner?.isTeammate(v)) continue;
      const dx = v.x - x, dy = v.y - y;
      // Measure to the nearest part of the body, not just its centre.
      const dist = Math.max(0, Math.hypot(dx, dy) - v.halfWidth);
      if (dist > radius) continue;
      const falloff = 1 - (1 - COMBAT.blastEdgeFraction) * (dist / radius);
      this.attack(v, def.damage * falloff, owner, { explosive: true, mine: def.kind === "mine" });
      this.inflict(v, def);
      // Smasher / Boomer: a chance to scramble the car (steering and throttle reversed).
      if (def.scramble && isVulnerable(v) && this.rng() < def.scramble.chance) {
        v.combat.status.add("reversed", def.scramble.seconds);
        this.events.scrambles.push(v);
      }

      const len = Math.hypot(dx, dy);
      let nx = len > 0.01 ? dx / len : -v.ty, ny = len > 0.01 ? dy / len : v.tx;
      // Split into along-road and across-road parts; keep the sideways part strong.
      const along = nx * v.tx + ny * v.ty;
      let side = -nx * v.ty + ny * v.tx;
      // A blast directly ahead or behind still shoves the car sideways (toward the middle of the road if exactly in line).
      if (Math.abs(side) < 0.35) side = 0.35 * (side !== 0 ? Math.sign(side) : v.d >= 0 ? -1 : 1);
      const k = (def.knockback ?? 0) * falloff;
      const jAlong = along * k * COMBAT.blastLongitudinal;
      const jSide = Math.sign(side) * Math.max(0.6, Math.abs(side)) * k;
      nx = v.tx * jAlong - v.ty * jSide;
      ny = v.ty * jAlong + v.tx * jSide;
      const resist = v.combat.shielded ? v.combat.shieldKnockTaken : 1;
      v.applyImpulse(nx * resist, ny * resist);
    }
    // Chain reaction: other hazards caught in the blast go off a moment later.
    for (const h of this.hazards) {
      if (h.dead || h.fuse !== null || h.level !== level || (h.def.kind !== "mine" && h.def.kind !== "charge")) continue;
      if (Math.hypot(h.x - x, h.y - y) <= radius) h.fuse = 0.08;
    }
  }

  // =================================================================== damage
  /**
   * Apply an attack. Order: energy drain (which also destroys a conventional
   * shield), then the shield absorbs ordinary damage at 90% of its value, then
   * whatever is left reaches health. Returns the health actually removed.
   */
  attack(victim: Vehicle, amount: number, attacker: Vehicle | null, opts: AttackOptions = {}): number {
    if (!this.enabled || victim.isDecoy || !isVulnerable(victim)) return 0; // holograms, disabled / protected / finished cars are unaffected
    if (attacker?.police && victim.police) return 0; // no friendly fire between police units
    if (attacker && attacker.isTeammate(victim)) return 0; // nor between teammates (collisions included: they bump, they do not hurt)
    const c = victim.combat;
    if (!opts.impact) {
      c.sinceCombat = 0; // even a fully absorbed attack keeps the victim "in combat"
      c.sinceAttacked = 0;
      c.lastAttacker = attacker;
    }
    if (opts.energyDrain) {
      if (c.shield > 0) this.breakShield(victim);
      c.energy = Math.max(0, c.energy - opts.energyDrain);
    }
    let dmg = amount;
    // Extreme Wheelie: built to fight the police, it hits them twice as hard.
    if (victim.police && attacker?.def.trait?.id === "copHunter") dmg *= 2;
    // Rho (Demolition): its mines hit harder, and explosions hurt it less.
    if (opts.mine && attacker?.def.trait?.id === "demolition") dmg *= DEMOLITION.mineDamage;
    if (opts.explosive && victim.def.trait?.id === "demolition") dmg *= DEMOLITION.blastTaken;
    if (dmg > 0 && c.shield > 0 && !opts.ignoreShield) {
      const cost = dmg * COMBAT.shieldDamageFactor;
      if (c.shield > cost) {
        c.shield -= cost;
        dmg = 0; // fully absorbed: health untouched, health-regen timer not reset
        this.events.shieldHits.push(victim);
      } else {
        dmg *= 1 - c.shield / cost; // unabsorbed remainder carries over to health
        this.breakShield(victim);
      }
    }
    if (dmg <= 0) return 0;
    return this.damageHealth(victim, dmg, attacker, !!opts.explosive);
  }

  private breakShield(v: Vehicle): void {
    v.combat.shield = 0;
    v.combat.shieldTimer = 0;
    this.events.shieldBreaks.push(v);
  }

  /** Remove health directly. Handles disablement. */
  damageHealth(victim: Vehicle, amount: number, attacker: Vehicle | null, explosive = false): number {
    if (!this.enabled || amount <= 0 || !isVulnerable(victim)) return 0;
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
      c.shield = 0;
      c.status.clear();
      if (c.equip) c.equip.hook = null;
      if (attacker && attacker !== victim) attacker.combat.takedowns++;
      this.events.takedowns.push({ attacker, victim, explosive });
    }
    return dealt;
  }

  /** Strong impacts hurt (shields soak impact damage too). Called by the race with this step's collisions. */
  collisionDamage(carHits: CarHit[], wallHits: WallHit[]): void {
    if (!this.enabled) return;
    for (const h of carHits) {
      const over = h.impact - COMBAT.carImpactThreshold;
      if (over <= 0) continue;
      // The lighter car takes more of the punishment.
      const total = h.a.stats.mass + h.b.stats.mass;
      // Armoured cars (the Heatshield) take only part of the impact damage.
      this.attack(h.a, over * COMBAT.carImpactDamage * (h.b.stats.mass / total) * 2 * (h.a.def.impactTaken ?? 1), h.b, { impact: true });
      this.attack(h.b, over * COMBAT.carImpactDamage * (h.a.stats.mass / total) * 2 * (h.b.def.impactTaken ?? 1), h.a, { impact: true });
    }
    for (const h of wallHits) {
      const over = h.impact - COMBAT.wallImpactThreshold;
      // Thrown by a Grav-Tow: that wall hit does triple damage (credited to the truck).
      const thrown = h.vehicle.combat.thrownTimer > 0;
      const by = thrown ? h.vehicle.combat.lastAttacker : null;
      if (thrown && over > 0) h.vehicle.combat.thrownTimer = 0;
      if (over > 0) this.attack(h.vehicle, over * COMBAT.wallImpactDamage * (h.vehicle.def.impactTaken ?? 1) * (thrown ? TOW_THROW.damage : 1), by, { impact: true });
    }
  }

  /** Rays fired this step can set off hazards lying on their line. */
  private resolveShotsOnHazards(): void {
    for (const s of this.events.shots) this.shootHazards(s.x1, s.y1, s.x2, s.y2, s.shooter.level);
  }
}
