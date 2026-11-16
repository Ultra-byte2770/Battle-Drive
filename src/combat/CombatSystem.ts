import { clamp, makeRng } from "../core/math.js";
import { EquipmentDef, isTargeted } from "../data/equipment.js";
import { COMBAT, needsLock, WeaponDef } from "../data/weapons.js";
import { bodiesOverlap, CarHit } from "../physics/Collision.js";
import { Track } from "../track/Track.js";
import type { Vehicle } from "../vehicle/Vehicle.js";
import type { WallHit } from "../vehicle/VehiclePhysics.js";
import { EquipmentSlot, WeaponSlot } from "./CombatState.js";
import type { Hazard, Projectile } from "./Entities.js";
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

export type PulseKind = "shock" | "jam" | "explosion";

export interface CombatEvents {
  shots: ShotEvent[];
  damage: { victim: Vehicle; amount: number; attacker: Vehicle | null }[];
  takedowns: { attacker: Vehicle | null; victim: Vehicle }[];
  recoveries: Vehicle[];
  switches: Vehicle[];
  /** Area effects to draw: explosions, shock pulses, jammer pulses. */
  pulses: { x: number; y: number; radius: number; kind: PulseKind }[];
  deploys: Hazard[];
  launches: Projectile[];
  equipment: { vehicle: Vehicle; def: EquipmentDef; target: Vehicle | null }[];
  shieldBreaks: Vehicle[];
  shieldHits: Vehicle[];
}

export interface AttackOptions {
  /** Damage skips the shield and leaves it standing (Railgun). */
  ignoreShield?: boolean;
  /** Energy removed from the victim. Any energy-targeting attack destroys a conventional shield. */
  energyDrain?: number;
  /** Collision damage: not an "attack", so it does not reset the out-of-combat energy timer. */
  impact?: boolean;
}

/**
 * Health / energy / shields / weapons / equipment / projectiles / hazards.
 * Runs inside the fixed timestep, after vehicle physics. The same rules apply to
 * every vehicle: the player and the AI differ only in who sets `vehicle.control`.
 */
export class CombatSystem {
  readonly events: CombatEvents = {
    shots: [], damage: [], takedowns: [], recoveries: [], switches: [], pulses: [], deploys: [], launches: [], equipment: [], shieldBreaks: [], shieldHits: [],
  };
  readonly projectiles: Projectile[] = [];
  readonly hazards: Hazard[] = [];
  private rng = makeRng(0xc0ffee);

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
    if (!this.enabled) return;
    for (const v of this.vehicles) this.updateResources(v, dt);
    for (const v of this.vehicles) this.updateEquipment(v, dt);
    for (const v of this.vehicles) this.updateWeapons(v, dt);
    this.resolveShotsOnHazards();
    this.updateProjectiles(dt);
    this.updateHazards(dt);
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

  // ================================================================ equipment
  private updateEquipment(v: Vehicle, dt: number): void {
    const c = v.combat;
    const eq = c.equip;
    if (!eq) return;
    const def = eq.def;
    if (eq.cooldown > 0) eq.cooldown = Math.max(0, eq.cooldown - dt);
    const held = v.control.equipment && !c.disabled && !v.finished;
    const pressed = held && !eq.wasHeld;
    eq.wasHeld = held;

    if (c.disabled || v.finished) {
      this.releaseTractor(eq);
      eq.target = null;
      eq.lock = 0;
      return;
    }

    // Targeted equipment keeps its own lock, independent of the selected weapon and of weapon switching.
    if (isTargeted(def)) {
      const geo = { range: def.range!, cone: def.cone! };
      const jammed = c.status.has("jam");
      if (eq.target && (jammed || !isValidTarget(this.track, v, eq.target, geo))) {
        eq.target = null;
        eq.lock = 0;
        this.releaseTractor(eq); // beam breaks when the target becomes invalid or leaves range
      }
      // While idle, follow the weapon's target when the equipment can reach it too, so beam and gun work on the same car.
      if (eq.target && !eq.engaged && c.target && c.target !== eq.target && isValidTarget(this.track, v, c.target, geo)) {
        eq.target = c.target;
        eq.lock = 0;
      }
      if (!eq.target && !jammed) {
        // Prefer the car the weapon is already aimed at, so beam and gun work together.
        const list = findTargets(this.track, v, this.vehicles, geo);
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
          c.status.add(def.boost!.stat, def.duration!, def.boost!.amount);
          this.events.equipment.push({ vehicle: v, def, target: null });
        }
        break;
      }
      case "shield": {
        if (pressed && eq.cooldown <= 0 && c.energy >= def.energy) {
          this.spend(v, eq);
          c.shield = c.shieldMax = def.shieldHp!;
          c.shieldTimer = def.duration!;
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
            if (o === v || o.level !== v.level || !isVulnerable(o)) continue;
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
    const shield = target.combat.shielded ? 0.5 : 1;
    const j = def.pull! * near * ease * shield * dt;
    target.applyImpulse((dx / dist) * j, (dy / dist) * j);
    target.combat.tractored = 0.15;
    target.combat.sinceCombat = 0;
    target.combat.sinceAttacked = 0;
    target.combat.lastAttacker = user;
  }

  /** Jam: lose all target locks and the ability to make new ones for a while. */
  jam(victim: Vehicle, seconds: number, attacker: Vehicle | null): void {
    if (!this.enabled || !isVulnerable(victim)) return; // recovery protection also blocks control effects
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

    const fire = v.control.fire && !c.disabled && !v.finished;
    const firePressed = fire && !c.fireWasHeld;
    c.fireWasHeld = fire;

    if (c.disabled || v.finished) {
      c.target = null;
      c.lock = 0;
      c.switchTimer = 0;
      // A held Timed Charge is lost when its owner is knocked out.
      for (const slot of c.slots) if (slot.charge) { slot.charge.dead = true; slot.charge = null; }
      return;
    }

    if (v.control.swap && c.beginSwitch()) {
      this.events.switches.push(v);
      // The previous weapon stops firing: letting go of a Timed Charge detonates it.
      const prev = c.slots[1 - c.active];
      if (prev.charge) this.releaseCharge(prev);
    }
    if (c.switching) {
      c.switchTimer -= dt;
      if (c.switchTimer < 1e-9) c.switchTimer = 0; // exactly 12 steps at 60 Hz
      return; // neither weapon can target or fire during the transition
    }

    const slot = c.weapon;
    const def = slot.def;

    if (needsLock(def)) {
      const jammed = c.status.has("jam");
      // Keep the current target only while it stays valid; otherwise reacquire from scratch.
      if (c.target && (jammed || !isValidTarget(this.track, v, c.target, def))) {
        c.target = null;
        c.lock = 0;
      }
      if (!jammed) {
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
      }
      if (c.target) c.lock += dt;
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
      case "mine":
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
          this.events.pulses.push({ x: v.x, y: v.y, radius: def.range, kind: "shock" });
          let any = false;
          for (const o of this.vehicles) {
            if (o === v || o.level !== v.level || !isVulnerable(o)) continue;
            if (Math.hypot(o.x - v.x, o.y - v.y) > def.range) continue;
            this.attack(o, def.damage, v);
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

  private muzzle(v: Vehicle): { x: number; y: number } {
    return { x: v.x + Math.cos(v.heading) * v.halfLength, y: v.y + Math.sin(v.heading) * v.halfLength };
  }

  private fireHitscan(v: Vehicle, def: WeaponDef, target: Vehicle): void {
    const { x: ox, y: oy } = this.muzzle(v);
    const aim = Math.atan2(target.y - oy, target.x - ox);
    let connected = false;
    for (let r = 0; r < def.rays; r++) {
      // Multi-ray weapons fan their rays out evenly; every ray also has its own random error.
      const fan = def.fan && def.rays > 1 ? -def.fan + (2 * def.fan * r) / (def.rays - 1) : 0;
      const angle = aim + fan + (this.rng() * 2 - 1) * def.spread;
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
          this.attack(res.hit, def.damage, v, { ignoreShield: def.ignoresShield });
        }
      }
    }
    if (connected) v.combat.shotsHit++;
  }

  // ============================================================== projectiles
  private launchRocket(v: Vehicle, def: WeaponDef, target: Vehicle): void {
    const { x: ox, y: oy } = this.muzzle(v);
    const speed = def.projectileSpeed!;
    // Lead the target using its current velocity. The rocket then flies straight: it does not home.
    const tvx = target.tx * target.speed - target.ty * target.lateralVelocity;
    const tvy = target.ty * target.speed + target.tx * target.lateralVelocity;
    let t = Math.hypot(target.x - ox, target.y - oy) / speed;
    for (let i = 0; i < 2; i++) t = Math.hypot(target.x + tvx * t - ox, target.y + tvy * t - oy) / speed;
    const angle = Math.atan2(target.y + tvy * t - oy, target.x + tvx * t - ox) + (this.rng() * 2 - 1) * def.spread;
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
      for (const v of this.vehicles) {
        if (v === p.owner || v.level !== p.level || v.intangible) continue;
        const t = rayVehicle(p.x, p.y, p.dx, p.dy, v);
        if (t <= reach) { reach = t; struck = true; }
      }
      const wall = roadExitDistance(this.track, p.x, p.y, p.x + p.dx * reach, p.y + p.dy * reach);
      if (wall < reach) { reach = wall; struck = true; }
      p.x += p.dx * reach;
      p.y += p.dy * reach;
      p.travelled += reach;
      if (struck || p.travelled >= p.def.range - 1e-6) {
        p.dead = true;
        this.explode(p.x, p.y, p.def, p.owner, p.level);
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (this.projectiles[i].dead) this.projectiles.splice(i, 1);
  }

  // ================================================================== hazards
  private deploy(v: Vehicle, def: WeaponDef): Hazard {
    // Dropped on the road just behind the car, in its lane.
    const s = this.track.wrap(v.s - (v.halfLength + 1.8));
    const lim = this.track.halfWidthAt(s) - 0.8;
    const d = clamp(v.d, -lim, lim);
    const pos = this.track.toWorld(s, d, { x: 0, y: 0 });
    const h: Hazard = { def, owner: v, x: pos.x, y: pos.y, s, d, level: this.track.elevationAt(s), age: 0, fuse: null, dead: false };
    this.hazards.push(h);
    this.events.deploys.push(h);
    if (def.kind === "mine") {
      const mine = this.hazards.filter((o) => o.owner === v && o.def.kind === "mine" && !o.dead);
      if (mine.length > COMBAT.maxMinesPerCar) mine[0].dead = true; // oldest one is retired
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
      if (h.def.kind === "mine" && h.age >= h.def.armTime!) {
        for (const v of this.vehicles) {
          if (v === h.owner || v.level !== h.level || !isVulnerable(v)) continue;
          if (Math.hypot(v.x - h.x, v.y - h.y) <= h.def.triggerRadius! + v.halfWidth) {
            this.detonate(h);
            break;
          }
        }
      }
    }
    for (let i = this.hazards.length - 1; i >= 0; i--) if (this.hazards[i].dead) this.hazards.splice(i, 1);
  }

  private detonate(h: Hazard): void {
    if (h.dead) return;
    h.dead = true;
    for (const slot of h.owner.combat.slots) if (slot.charge === h) slot.charge = null;
    this.explode(h.x, h.y, h.def, h.owner, h.level);
  }

  /** Hitscan fire can shoot a mine or charge: any ray passing within reach sets it off. */
  private shootHazards(x1: number, y1: number, x2: number, y2: number, level: number): void {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    for (const h of this.hazards) {
      if (h.dead || h.fuse !== null || h.level !== level) continue;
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
      if (v === owner || v.level !== level || !isVulnerable(v)) continue;
      const dx = v.x - x, dy = v.y - y;
      // Measure to the nearest part of the body, not just its centre.
      const dist = Math.max(0, Math.hypot(dx, dy) - v.halfWidth);
      if (dist > radius) continue;
      const falloff = 1 - (1 - COMBAT.blastEdgeFraction) * (dist / radius);
      this.attack(v, def.damage * falloff, owner);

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
      const resist = v.combat.shielded ? 0.6 : 1;
      v.applyImpulse(nx * resist, ny * resist);
    }
    // Chain reaction: other hazards caught in the blast go off a moment later.
    for (const h of this.hazards) {
      if (h.dead || h.fuse !== null || h.level !== level) continue;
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
    if (!this.enabled || !isVulnerable(victim)) return 0; // disabled / protected / finished cars are unaffected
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
    return this.damageHealth(victim, dmg, attacker);
  }

  private breakShield(v: Vehicle): void {
    v.combat.shield = 0;
    v.combat.shieldTimer = 0;
    this.events.shieldBreaks.push(v);
  }

  /** Remove health directly. Handles disablement. */
  damageHealth(victim: Vehicle, amount: number, attacker: Vehicle | null): number {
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
      if (attacker && attacker !== victim) attacker.combat.takedowns++;
      this.events.takedowns.push({ attacker, victim });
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
      this.attack(h.a, over * COMBAT.carImpactDamage * (h.b.stats.mass / total) * 2, h.b, { impact: true });
      this.attack(h.b, over * COMBAT.carImpactDamage * (h.a.stats.mass / total) * 2, h.a, { impact: true });
    }
    for (const h of wallHits) {
      const over = h.impact - COMBAT.wallImpactThreshold;
      if (over > 0) this.attack(h.vehicle, over * COMBAT.wallImpactDamage, null, { impact: true });
    }
  }

  /** Rays fired this step can set off hazards lying on their line. */
  private resolveShotsOnHazards(): void {
    for (const s of this.events.shots) this.shootHazards(s.x1, s.y1, s.x2, s.y2, s.shooter.level);
  }
}
