import { findTargets, isVulnerable } from "../combat/Targeting.js";
import { isDeployable, needsLock, THRUSTER, WeaponDef } from "../data/weapons.js";
import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import type { DifficultyDef, DriverStyle, RacingAI } from "./RacingAI.js";

/** Who each hunter is currently stalking (so two hunters do not crowd one car while another is alone). */
const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

/** How far back (m) a lone car can be for a hunter to ease off and wait for it. */
const WAIT_RANGE = 600;

const QUARRY = new WeakMap<Vehicle, Vehicle | null>();
/** Takeover: within this distance of its quarry an AI car holds fire on everyone else (m). */
const FOCUS_RANGE = 400;
/** Takeover: how far an escort may run ahead of its team's truck before easing off (m). */
const ESCORT_LEAD = 20;
/** Combat focus: a car behind counts as this many times further away than one ahead. */
const BEHIND_COST = 1.3;
/** Combat focus: slowest pace (fraction of top speed) when easing off for a quarry behind, or holding station. */
let EASE_FLOOR = 0.5;
let HOLD_FLOOR = 0.3;
/** Combat focus: a car nobody else is hunting counts as this much nearer. */
let UNHUNTED_COST = 0.35;
/** Tuning hook for the balance scripts. */
export const COMBAT_FOCUS = {
  set ease(n: number) { EASE_FLOOR = n; },
  set hold(n: number) { HOLD_FLOOR = n; },
  set unhunted(n: number) { UNHUNTED_COST = n; },
};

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
  /**
   * Battle mode (takedowns, not laps): close in on the nearest car ahead and sit at
   * weapon range behind it instead of driving away from the fight.
   */
  hunting = false;
  /** Takeover: hunt this car (the supertruck) whenever it can be hit. */
  forceQuarry: Vehicle | null = null;
  /**
   * Battle and Takeover (no laps): fight rather than race. The quarry can be the nearest car behind
   * as well as ahead (we ease off and let it come past), we sit at fighting distance behind it
   * instead of driving past, and we line up for aimed weapons whenever the road allows.
   */
  combatFocus = false;
  /** Takeover: our team's supertruck, to stay with (escort) rather than racing off ahead of it. */
  escort: Vehicle | null = null;
  private quarry: Vehicle | null = null;
  private quarryTimer = 0;
  /** Break manoeuvre (thruster cars): seconds left, seconds until the next one. */
  private breakTimer = 0;
  private breakCooldown = 0;
  /** Phase Mine discipline: seconds since this driver last laid one. */
  private sinceMine = 99;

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
    ctl.select = -1;
    ctl.cycleTarget = false;
    ctl.equipment = false;
    if (this.driver) this.driver.tacticalLane = null;
    if (c.disabled || v.finished) {
      this.lockedFor = 0;
      if (this.hunting) this.stopHunting();
      return;
    }
    if (this.hunting) this.hunt(track, vehicles, dt);
    this.sinceSwitch += dt;
    this.sinceMine += dt;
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
      for (let i = 0; i < c.slots.length; i++) {
        let score = this.scoreSlot(track, vehicles, i);
        if (i === c.active) score += 3; // hysteresis: switching costs time and a new lock
        else if (!diff.usesBothWeapons) score = -Infinity;
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      // Nothing worth using right now: hold an aimed weapon, so a target that turns up can be
      // locked at once instead of waiting for a switch (a dropped weapon needs no warning).
      if (bestScore === -Infinity && diff.usesBothWeapons && !needsLock(c.slots[c.active].def) && c.slots[c.active].def.kind !== "charge") {
        const aimed = c.slots.findIndex((w) => needsLock(w.def));
        if (aimed >= 0) best = aimed;
      }
      this.wantSlot = best;
      this.wantEquip = this.decideEquipment(track);
    }

    if (this.wantSlot !== c.active && !c.switching && this.sinceSwitch > 0.9) {
      // Straight to the wanted slot (the Freewheel has three).
      ctl.select = this.wantSlot;
      this.sinceSwitch = 0;
      this.lockedFor = 0;
    } else if (ready || c.weapon.charge) {
      this.operateWeapon(dt);
    }
    this.operateEquipment();
    this.suggestLane(track, vehicles);
  }

  // ------------------------------------------------------------------ hunting

  private stopHunting(): void {
    this.quarry = null;
    if (this.driver) this.driver.speedLimit = null;
  }

  /** The gap to sit at: comfortably inside the shortest-ranged aimed weapon. */
  private idealGap(): number {
    let range = Infinity;
    for (const w of this.vehicle.combat.slots) if (needsLock(w.def)) range = Math.min(range, w.def.range);
    if (!isFinite(range)) range = 22;
    return Math.max(7, Math.min(22, range * 0.55));
  }

  private hunt(track: Track, vehicles: Vehicle[], dt: number): void {
    const v = this.vehicle;
    const driver = this.driver;
    if (!driver) return;
    const L = track.length;
    const counts = (o: Vehicle): boolean => o !== v && isVulnerable(o) && !o.intangible && !o.finished && !v.isTeammate(o);
    const forward = (o: Vehicle): number => (((o.s - v.s) % L) + L) % L - (v.halfLength + o.halfLength);
    const backward = (o: Vehicle): number => (((v.s - o.s) % L) + L) % L - (v.halfLength + o.halfLength);
    // Takeover: the AI driving the supertruck.
    const truckHunter = this.combatFocus && !!v.def.supertruck;
    // Re-pick at the driver's reaction rate, or at once if the quarry stops counting.
    this.quarryTimer -= dt;
    if (this.quarry && !counts(this.quarry)) this.quarry = null;
    if (!this.quarry || this.quarryTimer <= 0) {
      this.quarryTimer = 0.5 + this.difficulty.reaction;
      let best: Vehicle | null = null, bestGap = Infinity;
      for (const o of vehicles) {
        if (!counts(o)) continue;
        let g = forward(o);
        if (g < 0) g += L; // alongside: not "ahead" yet
        // Fighting, not racing: a car just behind is as good a quarry as one just ahead.
        if (this.combatFocus) {
          const b = backward(o);
          // (Not one already on our tail hunting us: it will not let us get behind it.)
          // (The Takeover truck is the exception: everyone is after it, and it has to fight them.)
          if (b >= 0 && (QUARRY.get(o) !== v || truckHunter) && b * BEHIND_COST < g) g = b * BEHIND_COST;
          // Spread out over the field: a car nobody else is after is worth going for, so nobody
          // (a player who just drives, say) is left without a fight.
          let hunted = false;
          for (const x of vehicles) if (x !== v && QUARRY.get(x) === o) hunted = true;
          if (!hunted) g *= UNHUNTED_COST;
        }
        if (o === this.quarry) g -= 15; // stick with the current choice unless another is clearly nearer
        if (g < bestGap) {
          bestGap = g;
          best = o;
        }
      }
      this.quarry = best;
    }
    // Takeover: stay on the car we were told to go after (the truck, or whoever threatens our team's
    // truck), even while it is briefly protected after changing hands.
    const fq = this.forceQuarry;
    if (fq && fq !== v && !fq.eliminated && !fq.finished && !fq.parked) this.quarry = fq;
    QUARRY.set(v, this.quarry);
    const q = this.quarry;
    driver.speedLimit = null;
    // Escorting our team's truck: never run off ahead of it, unless we are fighting someone just
    // in front of us. (Behind it, we drive flat out to catch up.)
    const esc = this.escort;
    if (esc && !esc.eliminated) {
      const lead = track.delta(esc.s, v.s); // > 0: we are ahead of the truck
      const fighting = q !== null && forward(q) > -2 && forward(q) < 40;
      if (lead > ESCORT_LEAD && !fighting) {
        driver.speedLimit = Math.max(8, esc.speed - 2 - (lead - ESCORT_LEAD) * 0.15);
        return;
      }
    }
    if (!q) return;
    const ideal = this.idealGap();
    const gap = forward(q) < 0 ? forward(q) + L : forward(q);

    // Break manoeuvre (side thrusters): someone sits on our tail shooting, so brake hard and kick
    // sideways at the same moment. They overshoot, and we are behind them with the guns bearing.
    this.breakCooldown -= dt;
    if (this.breakTimer > 0) {
      this.breakTimer -= dt;
      const tail = this.tailer(vehicles, backward, counts);
      if (tail) {
        driver.speedLimit = Math.max(8, tail.speed * 0.55);
        return;
      }
      this.breakTimer = 0;
    } else if (v.def.trait?.id === "thrusters" && this.breakCooldown <= 0 && !v.combat.status.has("echo")) {
      const c = v.combat;
      const tail = this.tailer(vehicles, backward, counts);
      if (tail && c.thrusterCooldown <= 0 && c.energy >= THRUSTER.energy + 8) {
        const lim = Math.max(0.5, track.halfWidthAt(v.s) - v.halfWidth);
        // Kick away from the chaser's line, towards the side with more room.
        const away = tail.d >= v.d ? -1 : 1;
        const side = lim - away * v.d > 2.2 ? away : -away;
        driver.forceThrust = side;
        this.breakTimer = 1.3;
        this.breakCooldown = 5 + this.rng01() * 3;
        driver.speedLimit = Math.max(8, tail.speed * 0.55);
        return;
      }
    }

    // Echo Cloak: while intangible, lift off so a car on our tail drives straight through us,
    // then come out of the cloak behind it with the guns pointing the right way.
    if (v.combat.status.has("echo")) {
      let tail: Vehicle | null = null, tailGap = Infinity;
      for (const o of vehicles) {
        if (!counts(o)) continue;
        const back = backward(o);
        if (back > -v.halfLength * 2 && back < 30 && back < tailGap) {
          tailGap = back;
          tail = o;
        }
      }
      if (tail) {
        driver.speedLimit = Math.max(8, tail.speed * 0.55);
        return;
      }
    }

    if (this.combatFocus) {
      const back = backward(q);
      if (back >= -1 && back * BEHIND_COST < gap && (QUARRY.get(q) !== v || q === this.forceQuarry || truckHunter)) {
        // The quarry is behind us: ease off and let it come past, so we end up behind it with
        // the guns bearing. (Not below a brisk pace: it may be easing off for someone too.)
        const top = v.stats.topSpeed;
        driver.speedLimit = Math.max(top * (back < 60 ? EASE_FLOOR : EASE_FLOOR + 0.12), q.speed - 4 - clamp((back - 5) / 10, 0, 4));
        return;
      }
      if (gap > 3 && gap < ideal + 14 && this.hasForwardGun()) {
        // In range ahead: hold fighting distance behind it rather than driving past it.
        // (Never down to a crawl: a pair that keeps checking each other's pace leaves a car that
        // just drives on its own, and fights happen where the cars are.)
        driver.speedLimit = Math.max(8, v.stats.topSpeed * HOLD_FLOOR, q.speed + (gap - ideal) * 0.6);
        return;
      }
    }
    // Is somebody nearer behind who has nobody to fight? Then ease off and let them come to us
    // (they pass, or they sit on our tail; either way there is a fight). This keeps the field
    // from stringing out round the lap, and it is how a lone car out in front gets company.
    let chaser: Vehicle | null = null, chaserGap = Infinity;
    for (const o of vehicles) {
      if (!counts(o)) continue;
      const back = backward(o);
      if (back > 0 && back < chaserGap) {
        chaserGap = back;
        chaser = o;
      }
    }
    // Takeover: cars after the supertruck never wait; otherwise everyone can end up easing off for
    // the car behind, all the way round the lap. (The truck itself does wait for its prey.)
    const chasing = this.forceQuarry !== null;
    if (!chasing && chaser && chaserGap > ideal + 10 && chaserGap < WAIT_RANGE) {
      // Already fighting up ahead, and no one else is on our quarry? Then stay on it.
      let rivalsOnQuarry = 0;
      for (const o of vehicles) if (o !== v && QUARRY.get(o) === q && forward(o) > 0 && forward(o) < gap) rivalsOnQuarry++;
      const busyAhead = gap < 90 && rivalsOnQuarry === 0;
      // The chaser is alone if nobody else is near it either.
      let chaserCompany = false;
      for (const o of vehicles) {
        if (o === chaser || o === v || !counts(o)) continue;
        if (Math.abs(track.delta(chaser.s, o.s)) < 60) chaserCompany = true;
      }
      if (!busyAhead && (!chaserCompany || gap > 150)) {
        // Ease off just enough that their speed is matched by the time they reach fighting range,
        // so they get a target in front of them rather than a car to drive straight past.
        driver.speedLimit = Math.max(10, chaser.speed - clamp((chaserGap - ideal - 10) / 10, 0, 8));
        return;
      }
    }
    // Right on top of the quarry (alongside, or nose to its tail)? Nothing aimed can bear from
    // there, so drop back to fighting distance instead of running door to door with it.
    if (gap < 3 && q.speed > 10 && this.hasForwardGun()) {
      driver.speedLimit = Math.max(8, q.speed - 3);
      return;
    }
    // Otherwise race flat out towards the quarry. (Holding station behind it was tried: it cost
    // the whole field its pace, and a player who simply drove fast left everyone behind.)
  }

  /** A car sitting close on our tail that has just been shooting at us, or null. */
  private tailer(vehicles: Vehicle[], backward: (o: Vehicle) => number, counts: (o: Vehicle) => boolean): Vehicle | null {
    const c = this.vehicle.combat;
    if (c.sinceAttacked > 1.2 || !c.lastAttacker || !counts(c.lastAttacker)) return null;
    const back = backward(c.lastAttacker);
    return back > -1 && back < 30 ? c.lastAttacker : null;
  }

  private rngState = 0x9e37;
  private rng01(): number {
    this.rngState = (this.rngState * 1103515245 + 12345) & 0x7fffffff;
    return this.rngState / 0x7fffffff;
  }

  /**
   * Phase Mine discipline: one every 10 s at most, only on a chaser directly in line behind,
   * and never on a car that is already phased or reversed (it would just pass through).
   */
  private phaseMineWorthIt(): boolean {
    const ch = this.chaser();
    if (!ch || this.sinceMine < 10) return false;
    const st = ch.v.combat.status;
    return Math.abs(ch.v.d - this.vehicle.d) < 2 && ch.gap < 26 && !st.has("phase") && !st.has("reversed") && !ch.v.intangible;
  }

  /** Has an aimed weapon (one that needs a target in front). */
  private hasForwardGun(): boolean {
    return this.vehicle.combat.slots.some((w) => needsLock(w.def));
  }

  // ------------------------------------------------------------------ perception
  private lookAround(track: Track, vehicles: Vehicle[]): void {
    const v = this.vehicle;
    this.ahead = this.behind = null;
    for (const o of vehicles) {
      // Teammates are neither threats nor targets.
      if (o === v || o.level !== v.level || !isVulnerable(o) || v.isTeammate(o)) continue;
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
      // Neutron Ray: one shot takes any car out. Worth it on a healthy target (a weak one can be finished cheaper).
      if (def.kind === "ray") return slot.cooldown > 0.5 ? -Infinity : t.combat.health > 35 || t.combat.shielded ? 150 : 25;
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
    if (def.kind === "stream") {
      // Neutron Stream: steady damage on whatever is in front.
      if (c.status.has("jam") || this.recharging) return -Infinity;
      const t = findTargets(track, v, vehicles, def);
      if (!t.length) return -Infinity;
      return Math.min(def.damage * 2, t[0].combat.health + 5) * (t[0].combat.shielded ? 0.7 : 1);
    }
    if (def.kind === "flame") {
      // Anything inside the cone burns: worth two seconds of flame per car in it.
      const burning = findTargets(track, v, vehicles, { range: def.range + 1, cone: def.cone });
      if (!burning.length || this.recharging) return -Infinity;
      return Math.min(def.damage * 2, burning[0].combat.health + 5) * burning.length;
    }
    if (isDeployable(def)) {
      const ch = this.chaser();
      if (!ch || !reserveLeft) return -Infinity;
      // A Phase Mine is a trick, not a main weapon: used sparingly, on a chaser lined up behind.
      if (def.phase) return this.phaseMineWorthIt() ? 9 : -Infinity;
      return 12 + (ch.gap < 18 ? 8 : 0);
    }
    if (def.kind === "radial") {
      let n = 0, shields = 0;
      for (const o of vehicles) {
        if (o === v || o.level !== v.level || !isVulnerable(o) || Math.hypot(o.x - v.x, o.y - v.y) > def.range * 0.85 + (def.arc ? v.halfLength : 0)) continue;
        if (def.arc && !this.inCone(o, def.arc * 0.85)) continue;
        n++;
        if (o.combat.shielded) shields++;
      }
      if (!n) return -Infinity;
      // An energy pulse is the answer to a raised shield; a shove is worth more than its damage.
      // The Pulse Ram's real damage is the wall it throws them into (triple impact damage).
      return (def.damage + (def.shove ? 8 : 0) + (def.radial === "ram" ? 26 : 0) + (def.energyDrain ? 6 : 0)) * n + (def.energyDrain ? shields * 14 : 0);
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

    // Takeover: don't waste energy on anyone but the car we are after, unless they are right in our
    // face or shooting at us. The weapon locks on to it as soon as it can.
    const fq = this.forceQuarry;
    const fqDist = fq ? Math.hypot(fq.x - v.x, fq.y - v.y) : Infinity;
    if (fq && !v.isTeammate(fq) && fqDist < FOCUS_RANGE) {
      let hold: boolean;
      // Someone else is in our face, or has been shooting at us: we still answer them.
      const selfDefence = (o: Vehicle): boolean => Math.hypot(o.x - v.x, o.y - v.y) <= 10 || (o === c.lastAttacker && c.sinceAttacked < 2.5);
      if (needsLock(def)) hold = !!c.target && c.target !== fq && c.target.decoyOf !== fq && !selfDefence(c.target);
      else if (isDeployable(def)) {
        // Mines and the like: only with the quarry close behind, where it will drive over them.
        const ahead = (fq.x - v.x) * Math.cos(v.heading) + (fq.y - v.y) * Math.sin(v.heading);
        hold = !(ahead < 0 && fqDist < 40);
      } else hold = fqDist > def.range + v.halfLength + fq.halfLength + 2; // area weapons: only with it in reach
      if (hold) {
        this.lockedFor = 0;
        return;
      }
    }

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
      if (def.kind === "ray") {
        // Neutron Ray: keep the trigger down while a target is held; it fires itself when charged.
        if (c.target && this.knownDecoys.has(c.target)) return;
        ctl.fire = !!c.target && slot.cooldown <= 0 && c.energy >= def.energy;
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
      case "stream":
        ctl.fire = !this.recharging && [this.ahead].some((n) => n !== null && n.dist < def.range && this.inCone(n.v, def.cone + 0.1));
        break;
      case "flame":
        // Hold the trigger only while someone is actually in the flames.
        ctl.fire = !this.recharging && [this.ahead, this.behind].some((n) => n !== null && n.dist < def.range + 1 && this.inCone(n.v, def.cone));
        break;
      case "mine":
      case "strip":
      case "slick":
        ctl.fire = this.chaser() !== null && !this.recharging && (!def.phase || this.phaseMineWorthIt());
        if (ctl.fire && def.phase && slot.cooldown <= 0) this.sinceMine = 0;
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
        const near = def.arc
          ? this.ahead !== null && this.ahead.dist < def.range * 0.85 + v.halfLength && this.inCone(this.ahead.v, def.arc * 0.85)
          : [this.ahead, this.behind].some((n) => n !== null && n.dist < def.range * 0.85);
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
      case "tow": {
        // Grav-Tow: someone sitting right behind the trailer, in line with it.
        const b = this.behind;
        const bumper = b ? b.gap - (v.halfLength + b.v.halfLength) : Infinity; // neighbour gaps are centre to centre
        return !!b && !c.towing && bumper < (def.range ?? 6) - 0.5 && bumper > -1 && Math.abs(b.v.d - v.d) < Math.max(1.2, v.halfWidth - 0.1) && !b.v.def.supertruck && !b.v.isDecoy;
      }
      case "veil": {
        // Ember Veil: light it when rivals are close enough to burn (it is expensive).
        const r = (def.range ?? 8.5) - 1;
        const near = [this.ahead, this.behind].filter((n) => n !== null && n.dist < r).length;
        return near >= 1 && (near >= 2 || frac > 0.55 || c.sinceAttacked < 0.5);
      }
      case "cloak": {
        // Echo Cloak: slip out of phase when someone is on our tail and shooting, leave the double
        // in front of them, and let them drive through (see hunt()). Not when nobody is behind.
        const b = this.behind;
        const tailed = b !== null && b.gap < 30 && c.lastAttacker === b.v;
        return c.decoy === null && c.sinceAttacked < 0.4 && tailed && (c.health / c.maxHealth < 0.8 || frac > 0.5);
      }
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
    // Battle / Takeover: line up for any aimed weapon, on all but tight corners.
    const wide = this.combatFocus;
    if (!needsLock(def) || def.cone > (wide ? 0.6 : 0.2) || c.target || c.weapon.cooldown > 1 || c.energy < def.energy) return;
    const a = this.ahead;
    if (!a || a.dist > def.range || a.gap < (wide ? 5 : 8)) return;
    const bend = wide ? 0.02 : 0.01;
    if (Math.abs(track.curvatureAt(v.s)) > bend || Math.abs(track.curvatureAt(a.v.s)) > bend) return;
    void vehicles;
    this.driver.tacticalLane = a.v.d;
  }
}
