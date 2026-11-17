import { findTargets, isVulnerable } from "../combat/Targeting.js";
import { isDeployable, needsLock, WeaponDef } from "../data/weapons.js";
import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import type { DifficultyDef, DriverStyle, RacingAI } from "./RacingAI.js";

interface Neighbour {
  v: Vehicle;
  /** Metres along the road (always positive). */
  gap: number;
  /** Straight-line distance. */
  dist: number;
}

/**
 * Combat + equipment controller. Like the racing controller it only writes
 * ControlInput (fire / swap / equipment), so it is bound by the same rules as the
 * player: one selected weapon, a 0.2 s switch, a fresh lock after switching,
 * shared energy, the same cooldowns.
 *
 * It may *look* at the geometry for its unselected weapon (a human can judge that
 * by eye too) but it cannot fire it without switching first.
 */
export class CombatAI {
  private thinkTimer = 0;
  private sinceSwitch = 9;
  private lockedFor = 0;
  /** True while the driver is deliberately letting energy recover. */
  private recharging = false;
  private wantSlot = 0;
  private wantEquip = false;
  private pulseToggle = false;
  private decoyTimer = 0;
  /** Trigger-discipline cycle (see DifficultyDef.fireDuty). */
  private dutyClock = 0;
  /** Holograms this driver has already seen through. */
  private knownDecoys = new WeakSet<Vehicle>();
  private ahead: Neighbour | null = null;
  private behind: Neighbour | null = null;

  constructor(
    readonly vehicle: Vehicle,
    readonly difficulty: DifficultyDef,
    readonly style: DriverStyle,
    /** The racing controller for the same car: the combat side may ask it for a lane. */
    private readonly driver: RacingAI | null = null,
  ) {}

  update(track: Track, vehicles: Vehicle[], dt: number): void {
    const v = this.vehicle;
    const c = v.combat;
    const ctl = v.control;
    const diff = this.difficulty;
    ctl.fire = false;
    ctl.swap = false;
    ctl.cycleTarget = false;
    ctl.equipment = false;
    if (this.driver) this.driver.tacticalLane = null;
    if (c.disabled || v.finished) {
      this.lockedFor = 0;
      return;
    }
    this.sinceSwitch += dt;
    // Drivers below Master spend part of every couple of seconds not ready to shoot.
    this.dutyClock = (this.dutyClock + dt) % 2.2;
    const ready = this.dutyClock < 2.2 * diff.fireDuty;

    // ---- energy discipline: do not run dry; a drained car cannot defend itself later ----
    const frac = c.energy / c.maxEnergy;
    if (this.recharging) {
      if (frac > diff.energyResume) this.recharging = false;
    } else if (frac < diff.energyReserve) {
      this.recharging = true;
    }

    // ---- look around and choose a weapon (at the driver's reaction rate) ----
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = diff.reaction;
      this.lookAround(track, vehicles);
      let best = c.active, bestScore = -Infinity;
      for (let i = 0; i < 2; i++) {
        let score = this.scoreSlot(track, vehicles, i);
        if (i === c.active) score += 3; // hysteresis: switching costs time and a new lock
        else if (!diff.usesBothWeapons) score = -Infinity;
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      this.wantSlot = best;
      this.wantEquip = this.decideEquipment(track);
    }

    if (this.wantSlot !== c.active && !c.switching && this.sinceSwitch > 0.9) {
      ctl.swap = true;
      this.sinceSwitch = 0;
      this.lockedFor = 0;
    } else if (ready || c.weapon.charge) {
      this.operateWeapon(dt);
    }
    this.operateEquipment();
    this.suggestLane(track, vehicles);
  }

  // ------------------------------------------------------------------ perception
  private lookAround(track: Track, vehicles: Vehicle[]): void {
    const v = this.vehicle;
    this.ahead = this.behind = null;
    for (const o of vehicles) {
      if (o === v || o.level !== v.level || !isVulnerable(o)) continue;
      const along = track.delta(v.s, o.s);
      const n: Neighbour = { v: o, gap: Math.abs(along), dist: Math.hypot(o.x - v.x, o.y - v.y) };
      if (along > 0) {
        if (!this.ahead || n.gap < this.ahead.gap) this.ahead = n;
      } else if (!this.behind || n.gap < this.behind.gap) this.behind = n;
    }
  }

  /** Someone is following closely enough for something dropped on the road to matter. */
  private chaser(): Neighbour | null {
    const b = this.behind;
    if (!b || b.gap < 6 || b.gap > 38) return null;
    if (Math.abs(b.v.d - this.vehicle.d) > 4.5) return null;
    return b;
  }

  // ------------------------------------------------------------------ weapon choice
  /** How much is slot `i` worth using in the next couple of seconds? */
  private scoreSlot(track: Track, vehicles: Vehicle[], i: number): number {
    const v = this.vehicle;
    const c = v.combat;
    const slot = c.slots[i];
    const def = slot.def;
    const diff = this.difficulty;
    if (slot.charge) return 1000; // holding a live charge: letting go would detonate it early
    if (c.energy < def.energy) return -Infinity;
    const reserveLeft = c.energy - def.energy >= c.maxEnergy * diff.energyReserve * 0.5;

    if (needsLock(def)) {
      if (c.status.has("jam")) return -Infinity;
      const targets = findTargets(track, v, vehicles, def);
      if (!targets.length) return -Infinity;
      const t = targets[0];
      const window = 2;
      const ready = Math.max(0, window - slot.cooldown - (i === c.active ? 0 : 0.2 + def.lockTime));
      const shots = ready <= 0 ? 0 : 1 + Math.floor(ready / def.interval);
      // Expected damage: multi-ray weapons lose rays with distance.
      const dist = Math.hypot(t.x - v.x, t.y - v.y);
      const rays = def.fan ? Math.max(1, def.rays * Math.min(1, 1.6 / Math.max(0.2, Math.tan(def.fan) * dist))) : Math.max(1, def.rays);
      let score = Math.min(shots * def.damage * rays, t.combat.health + 5);
      // Recognise shields and their counters.
      if (t.combat.shielded) score *= def.ignoresShield ? 1.6 : 0.45;
      if (def.energy > 8 && !reserveLeft) score *= 0.3; // do not empty the tank on one expensive shot
      // A beam on the target makes the short-range weapon the one to hold.
      if (c.equip?.engaged && def.range <= 15) score += 8;
      return score;
    }
    if (slot.cooldown > 0.3) return -Infinity;
    if (def.kind === "flame") {
      // Anything inside the cone burns: worth two seconds of flame per car in it.
      const burning = findTargets(track, v, vehicles, { range: def.range + 1, cone: def.cone });
      if (!burning.length || this.recharging) return -Infinity;
      return Math.min(def.damage * 2, burning[0].combat.health + 5) * burning.length;
    }
    if (isDeployable(def)) {
      const ch = this.chaser();
      if (!ch || !reserveLeft) return -Infinity;
      return 12 + (ch.gap < 18 ? 8 : 0);
    }
    if (def.kind === "radial") {
      let n = 0, shields = 0;
      for (const o of vehicles) {
        if (o === v || o.level !== v.level || !isVulnerable(o) || Math.hypot(o.x - v.x, o.y - v.y) > def.range * 0.85) continue;
        n++;
        if (o.combat.shielded) shields++;
      }
      if (!n) return -Infinity;
      // An energy pulse is the answer to a raised shield; a shove is worth more than its damage.
      return (def.damage + (def.shove ? 8 : 0) + (def.energyDrain ? 6 : 0)) * n + (def.energyDrain ? shields * 14 : 0);
    }
    return -Infinity;
  }

  // ------------------------------------------------------------------ weapon use
  private operateWeapon(dt: number): void {
    const v = this.vehicle;
    const c = v.combat;
    const ctl = v.control;
    const slot = c.weapon;
    const def = slot.def;
    const diff = this.difficulty;
    if (c.switching) return;

    if (needsLock(def)) {
      // Seeing through a Holo Decoy takes time that depends on the driver; rookies never do.
      if (c.target && c.target.isDecoy) {
        this.decoyTimer += dt;
        if (this.decoyTimer >= diff.decoySense) this.knownDecoys.add(c.target);
      } else this.decoyTimer = 0;
      if (c.target && this.knownDecoys.has(c.target)) {
        ctl.cycleTarget = true; // look for the real car; hold fire meanwhile
        this.lockedFor = 0;
        return;
      }
      if (c.locked && c.target) {
        this.lockedFor += dt;
        const finishing = c.target.combat.health <= def.damage * Math.max(1, def.rays) * 3; // worth emptying the tank for
        // Do not waste ordinary fire on a shield when it will not get through.
        const wasted = c.target.combat.shielded && !def.ignoresShield && def.energy > 8;
        if ((!this.recharging || finishing) && !wasted && this.lockedFor >= diff.aimDelay && c.energy >= def.energy) ctl.fire = true;
      } else {
        this.lockedFor = 0;
      }
      return;
    }
    this.lockedFor = 0;
    switch (def.kind) {
      case "flame":
        // Hold the trigger only while someone is actually in the flames.
        ctl.fire = !this.recharging && [this.ahead, this.behind].some((n) => n !== null && n.dist < def.range + 1 && this.inCone(n.v, def.cone));
        break;
      case "mine":
      case "strip":
      case "slick":
        ctl.fire = this.chaser() !== null && !this.recharging;
        break;
      case "charge": {
        const h = slot.charge;
        if (h) {
          // Hold the trigger until a rival is inside the blast, then let go.
          let inBlast = false;
          for (const n of [this.ahead, this.behind]) if (n && Math.hypot(n.v.x - h.x, n.v.y - h.y) < def.blastRadius! - 0.8) inBlast = true;
          ctl.fire = !inBlast && h.age < def.lifetime! - 0.5;
        } else {
          ctl.fire = this.chaser() !== null && slot.cooldown <= 0 && !this.recharging;
        }
        break;
      }
      case "radial": {
        const near = [this.ahead, this.behind].some((n) => n !== null && n.dist < def.range * 0.85);
        // One press per pulse: alternate so each activation is a fresh press.
        ctl.fire = near && slot.cooldown <= 0 && !this.pulseToggle;
        this.pulseToggle = ctl.fire;
        break;
      }
    }
  }

  private inCone(o: Vehicle, cone: number): boolean {
    const v = this.vehicle;
    let a = Math.atan2(o.y - v.y, o.x - v.x) - v.heading;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    return Math.abs(a) <= cone;
  }

  // ------------------------------------------------------------------ equipment
  /** Decide whether the equipment is worth its energy right now. Never "use it because it is off cooldown". */
  private decideEquipment(track: Track): boolean {
    const v = this.vehicle;
    const c = v.combat;
    const eq = c.equip;
    if (!eq) return false;
    const def = eq.def;
    const frac = c.energy / c.maxEnergy;
    if (c.energy < def.energy) return false;
    if (eq.hook) return true; // hook in flight: keep holding so it can reel when it lands
    if (!eq.engaged && eq.cooldown > 0) return false;

    switch (def.kind) {
      case "decoy":
        // Throw a hologram when someone has just hit us and there is no decoy out yet.
        return c.decoy === null && c.sinceAttacked < 0.5 && frac > 0.25;
      case "phase":
        // Go intangible when under fire and hurt: the attack simply passes through.
        return c.sinceAttacked < 0.35 && c.health / c.maxHealth < 0.65;
      case "tractor":
      case "grapple": {
        const t = eq.target;
        if (!t || this.knownDecoys.has(t)) return false;
        // A hook cannot attach to a shielded car: do not waste it.
        if (def.kind === "grapple" && t.combat.shielded) return false;
        const dist = Math.hypot(t.x - v.x, t.y - v.y);
        // The beam exists to bring a car inside the reach of the shortest weapon carried.
        let reach = Infinity;
        for (const s of c.slots) if (needsLock(s.def)) reach = Math.min(reach, s.def.range);
        if (!isFinite(reach)) return false;
        const comfortable = Math.min(reach * 0.75, 11);
        if (eq.engaged) return dist > Math.max(def.safeDistance! + 0.5, comfortable * 0.7) && frac > 0.12;
        return dist > comfortable && frac > 0.4;
      }
      case "boost": {
        const stat = def.boosts![0].stat;
        const speedFrac = v.speed / v.stats.topSpeed;
        let maxK = 0;
        for (let d = 0; d <= 70; d += 5) maxK = Math.max(maxK, Math.abs(track.curvatureAt(v.s + d)));
        const rivalNear = (this.ahead !== null && this.ahead.gap < 35) || (this.behind !== null && this.behind.gap < 20);
        if (stat === "boostSpeed") return maxK < 0.009 && speedFrac > 0.8 && frac > 0.5 && rivalNear;
        if (stat === "boostAccel") return speedFrac < 0.6 && v.throttle > 0.75 && maxK < 0.03 && frac > 0.4;
        // Handling: to get alongside a car being passed, or to line up a narrow-cone weapon.
        const a = this.ahead;
        const passing = a !== null && a.gap < 16 && Math.abs(a.v.d - v.d) < 2.6;
        const aiming = a !== null && c.weapon.def.cone > 0 && c.weapon.def.cone < 0.18 && !c.target && a.dist < c.weapon.def.range && Math.abs(a.v.d - v.d) > 1.5;
        return (passing || aiming) && frac > 0.4;
      }
      case "shield":
        // Raise it when actually under fire and hurt, not pre-emptively.
        return c.shield <= 0 && c.sinceAttacked < 0.5 && c.health / c.maxHealth < (this.difficulty.shieldBelow ?? 0.8);
      case "jammer": {
        const range = def.range!;
        const attackerNear = c.sinceAttacked < 0.7 && c.lastAttacker !== null && Math.hypot(c.lastAttacker.x - v.x, c.lastAttacker.y - v.y) < range;
        const tailed = this.behind !== null && this.behind.dist < range * 0.8;
        return (attackerNear || (tailed && frac > 0.55)) && frac > 0.3;
      }
      case "disruptor": {
        const t = eq.target;
        if (!t || eq.lock < 0.2) return false;
        // The counter to a shield; otherwise only worth it against a car with energy to lose.
        return t.combat.shielded || (t.combat.energy > 50 && frac > 0.5);
      }
    }
    return false;
  }

  private operateEquipment(): void {
    const c = this.vehicle.combat;
    const eq = c.equip;
    if (!eq) return;
    if (eq.def.kind === "tractor" || eq.def.kind === "grapple") {
      // Held equipment: keep the decision until the next look.
      this.vehicle.control.equipment = this.wantEquip;
    } else if (this.wantEquip) {
      this.vehicle.control.equipment = true; // one press
      this.wantEquip = false;
    }
  }

  /** Tactical: ask the racing controller to line the car up for a narrow-cone weapon on a straight. */
  private suggestLane(track: Track, vehicles: Vehicle[]): void {
    if (!this.driver || !this.difficulty.usesBothWeapons) return;
    const v = this.vehicle;
    const c = v.combat;
    const def: WeaponDef = c.weapon.def;
    if (!needsLock(def) || def.cone > 0.2 || c.target || c.weapon.cooldown > 1 || c.energy < def.energy) return;
    const a = this.ahead;
    if (!a || a.dist > def.range || a.gap < 8) return;
    if (Math.abs(track.curvatureAt(v.s)) > 0.01 || Math.abs(track.curvatureAt(a.v.s)) > 0.01) return;
    void vehicles;
    this.driver.tacticalLane = a.v.d;
  }
}
