import { clamp } from "../core/math.js";
import { kmhToMs } from "../core/units.js";
import { CombatState } from "../combat/CombatState.js";
import type { CarDef } from "../data/cars.js";
import { DEFAULT_LOADOUT, getEquipment, isCompatible, Loadout } from "../data/equipment.js";
import { getWeapon, WeaponDef } from "../data/weapons.js";
import { Mods, neutralMods } from "../combat/StatusEffects.js";
import { CarUpgrades, equipmentAtLevel, upgradedStats, weaponAtLevel } from "../progression/Economy.js";
import { newSample, Track } from "../track/Track.js";

/** What a driver (human or AI) can ask a vehicle to do. Both use exactly this interface. */
export interface ControlInput {
  /** -1..1 : rate of change of the persistent throttle setting (S .. W). */
  throttle: number;
  /** -1..1 : lateral steering request (A = -1 = left, D = +1 = right). */
  steer: number;
  /** Held: fire the selected weapon. */
  fire: boolean;
  /** Pressed this step: switch to the other weapon slot. */
  swap: boolean;
  /** Pressed this step: cycle to the next eligible target. */
  cycleTarget: boolean;
  /** Held: activate equipment (Milestone 4). */
  equipment: boolean;
  /** Pressed this step: fire a side thruster, -1 left / +1 right (cars with thrusters only). */
  thrust: number;
  /** Pressed this step: switch straight to this weapon slot (-1 = none). */
  select: number;
}

export const newControl = (): ControlInput => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, thrust: 0, select: -1 });

/** Stats converted to simulation units. Upgrades / status effects will rebuild or scale these. */
export interface DerivedStats {
  topSpeed: number; // m/s
  accel: number; // m/s^2
  brake: number; // m/s^2
  handling: number; // m/s max steering lateral speed
  grip: number; // m/s^2 cornering grip before the car starts to slide wide
  stability: number;
  mass: number;
  /** Effective inertia against collisions and external impulses (mass and stability). */
  inertia: number;
  maxHealth: number;
  maxEnergy: number;
}

/** Cornering grip model, m/s^2. Exported so balance tools can sweep it. */
export const GRIP = { base: 11, perHandling: 1.6 };

export function deriveStats(def: CarDef, upgrades?: CarUpgrades): DerivedStats {
  // Upgrades are additive percentages on the Level 1 base values; mass and energy never change.
  const s = upgradedStats(def.stats, upgrades);
  const stabilityFactor = s.stability / 70;
  return {
    topSpeed: kmhToMs(s.topSpeed),
    accel: kmhToMs(s.acceleration),
    brake: kmhToMs(s.braking),
    // Car data uses whole numbers (handling rating 0-100, mass in kg); physics works in the
    // original units (handling /10, mass in tonnes), so every car drives exactly as before.
    handling: s.handling / 10,
    // Handling also sets how much speed a car can carry through corners (tuned in Milestone 8).
    grip: GRIP.base + (s.handling / 10) * GRIP.perHandling,
    stability: s.stability,
    mass: s.mass / 1000,
    inertia: (s.mass / 1000) * (0.5 + 0.5 * stabilityFactor),
    maxHealth: s.health,
    maxEnergy: s.energy,
  };
}

/** Energy multiplier for an item on a car: Relic items cost double on non-Relic cars; the Boson's generic weapons cost less. */
export function energyMultiplier(item: { manufacturer: string | null }, car: CarDef, isWeaponItem: boolean): number {
  if (item.manufacturer === "relic" && car.special !== "relic") return 2;
  if (car.trait?.id === "efficient" && item.manufacturer === null && isWeaponItem) return EFFICIENT_GENERIC;
  return 1;
}

/** The Boson's trait: generic weapons cost this share of their usual energy. */
export const EFFICIENT_GENERIC = 0.6;

export function energyFor<T extends { manufacturer: string | null; energy: number; energyPerSecond?: number }>(item: T, car: CarDef, isWeaponItem: boolean): T {
  const k = energyMultiplier(item, car, isWeaponItem);
  if (k === 1) return item;
  return { ...item, energy: Math.round(item.energy * k), ...(item.energyPerSecond !== undefined ? { energyPerSecond: Math.round(item.energyPerSecond * k * 10) / 10 } : {}) };
}

/** Hard cap on temporary external lateral velocity (design doc, section 16). */
export const MAX_EXTERNAL_LATERAL = 7;
/** Cap on the strong-push channel (m/s across the road). */
export const MAX_PUSH_LATERAL = 30;

export class Vehicle {
  readonly id: number;
  readonly def: CarDef;
  readonly stats: DerivedStats;
  readonly halfLength: number;
  readonly halfWidth: number;
  driverName: string;
  isPlayer: boolean;
  /** Holo Decoy: a hologram of `decoyOf`. Not part of the race, cannot be hit, only fools targeting. */
  isDecoy = false;
  decoyOf: Vehicle | null = null;
  decoyLife = 0;
  /** Team in a team race (0 = the player's team, 1 = the other), or -1 when every car is on its own. */
  team = -1;
  /** True for another car on the same team: teammates cannot target or harm each other. */
  isTeammate(o: Vehicle): boolean {
    return o !== this && this.team >= 0 && o.team === this.team;
  }
  /** Echo Cloak decoys look like a real, solid car rather than a hologram. */
  decoySolid = false;

  // --- track-space state -------------------------------------------------
  /** Progress along the centreline, 0..track.length. */
  s = 0;
  /** Lateral offset from the centreline (positive = right). */
  d = 0;
  /** Forward speed along the road, m/s (never negative). */
  speed = 0;
  /** Steering-driven lateral velocity, m/s. */
  latVel = 0;
  /** Lateral velocity from sliding wide when cornering beyond the grip limit. */
  slipVel = 0;
  /** External impulses (collisions now; explosions, tractor beams, gravity wells later). */
  extLat = 0;
  /** Rev-9 side-thruster burst (m/s across the road). Separate from knockback, with its own wall guard. */
  thrustLat = 0;
  /** Strong sideways pushes (Gravity Well, Displacement Pulse, Grav-Tow throw): their own, higher cap. */
  pushLat = 0;
  extLong = 0;
  /** Persistent throttle setting, 0..1. Target speed = throttle * top speed. */
  throttle = 0;
  /** 0..1 multiplier from road surface / status effects (oil, etc.). */
  traction = 1;
  /** Stat multipliers from status effects (boosts, slows...), refreshed by the combat system. */
  mods: Mods = neutralMods();
  /** Elevation level, for overpasses. */
  level = 0;

  control: ControlInput = newControl();
  /** Health, energy, weapon slots and targeting state. */
  readonly combat: CombatState;

  // --- world-space cache (derived from s, d every step) -------------------
  x = 0;
  y = 0;
  /** Unit tangent of the road under the car. */
  tx = 1;
  ty = 0;
  /** Body heading in radians (road direction plus a small slip angle). */
  heading = 0;
  yaw = 0;
  prevX = 0;
  prevY = 0;
  prevHeading = 0;

  // --- race bookkeeping -----------------------------------------------------
  /** Continuous distance travelled relative to the start line (negative on the grid). */
  totalDist = 0;
  lap = 0;
  nextCheckpoint = 0;
  lapStartTime = 0;
  lastLapTime = NaN;
  bestLapTime = NaN;
  lapTimes: number[] = [];
  finished = false;
  /** Knocked out of an Elimination race: off the track for good (intangible, not drawn, not simulated). */
  eliminated = false;
  /** Street Race police unit: hunts racers, never races (no place, no laps). */
  police = false;
  /** Street Race boss (the Extreme Wheelie as "???"). */
  boss = false;
  finishTime = NaN;
  place = 0;

  // --- feedback for effects / HUD ----------------------------------------------
  /** How far beyond the grip limit the car currently is (m/s^2). 0 = gripping. */
  sliding = 0;
  /** 0..1: how much slipstream the car is getting from a car ahead (Milestone 8). */
  draft = 0;
  /** Seconds of reduced drive remaining after a hard barrier impact. */
  stagger = 0;
  /** -1 / +1 while scraping the left / right barrier, else 0. */
  wallSide = 0;
  maxSpeedSeen = 0;

  constructor(id: number, def: CarDef, driverName: string, isPlayer: boolean, loadout: Loadout = DEFAULT_LOADOUT, upgrades?: CarUpgrades) {
    this.id = id;
    this.def = def;
    this.stats = deriveStats(def, upgrades);
    this.halfLength = def.hitbox.length / 2;
    this.halfWidth = def.hitbox.width / 2;
    this.driverName = driverName;
    this.isPlayer = isPlayer;
    const lv = (id: string): number => loadout.levels?.[id] ?? 1;
    // A supertruck's systems are built in: they replace whatever loadout was passed.
    const fixed = def.fixedLoadout;
    const weaponIds = fixed ? fixed.weapons : loadout.weapons;
    const equipId = fixed ? fixed.equipment : loadout.equipment;
    const weapons = weaponIds.map((id) => weaponAtLevel(getWeapon(id), lv(id)));
    const equipment = equipId ? equipmentAtLevel(getEquipment(equipId), lv(equipId)) : null;
    // Manufacturer-exclusive hardware only fits cars built by that manufacturer (any model of theirs).
    if (!fixed) {
      for (const item of [...weapons, equipment]) {
        if (item && !isCompatible(item, def.manufacturer)) throw new Error(`${item.name} cannot be installed on ${def.name} (${def.manufacturerName})`);
      }
    }
    if (new Set(weaponIds).size !== weaponIds.length) throw new Error("The weapon slots must hold different weapons");
    this.combat = new CombatState(this.stats.maxHealth, this.stats.maxEnergy, weapons.map((w) => energyFor(w, def, true)), equipment ? energyFor(equipment, def, false) : null);
  }

  /**
   * Intangible cars do not collide with other cars, let ordinary fire pass through and do
   * not trigger hazards. They still follow the road and stay inside the barriers.
   * True while disabled or phased, and afterwards until the car is clear of other cars.
   */
  /** Takeover: this car's driver is in the supertruck; the empty car idles along the roadside. */
  parked = false;
  /** Takeover: points scored (cars disabled while driving the supertruck). */
  points = 0;

  get intangible(): boolean {
    return this.eliminated || this.parked || this.combat.disabledTimer > 0 || this.combat.ghost || this.combat.status.has("phase");
  }

  get lateralVelocity(): number {
    return this.latVel + this.slipVel + this.extLat + this.thrustLat + this.pushLat;
  }

  /** Largest |d| the body may reach at the car's current position. */
  lateralLimit(track: Track): number {
    return Math.max(0.2, track.halfWidthAt(this.s) - this.halfWidth - BARRIER_THICKNESS);
  }

  place_on(track: Track, s: number, d: number): void {
    this.s = track.wrap(s);
    this.d = d;
    this.syncWorld(track);
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevHeading = this.heading;
  }

  /** Recompute world position / heading from track-space state. */
  syncWorld(track: Track): void {
    const sm = track.sample(this.s, scratch);
    this.tx = sm.tx;
    this.ty = sm.ty;
    this.x = sm.x - sm.ty * this.d;
    this.y = sm.y + sm.tx * this.d;
    this.heading = Math.atan2(sm.ty, sm.tx) + this.yaw;
    this.level = track.elevationAt(this.s);
  }

  /**
   * Move the car by a world-space displacement, expressed back in track space.
   * Used by collision resolution so cars are pushed, never teleported off the road.
   */
  displace(track: Track, dx: number, dy: number): void {
    const kappa = track.curvatureAt(this.s);
    const denom = Math.max(0.35, 1 - this.d * kappa);
    const ds = (dx * this.tx + dy * this.ty) / denom;
    const dd = -dx * this.ty + dy * this.tx;
    this.s = track.wrap(this.s + ds);
    this.totalDist += ds;
    const lim = this.lateralLimit(track);
    this.d = clamp(this.d + dd, -lim, lim);
    this.syncWorld(track);
  }

  /**
   * Apply a world-space velocity change (already divided by inertia by the caller,
   * or produced by a force integrator). Longitudinal part changes forward speed,
   * lateral part goes into the decaying external-velocity channel.
   */
  applyVelocityChange(dvx: number, dvy: number): void {
    const along = dvx * this.tx + dvy * this.ty;
    const side = -dvx * this.ty + dvy * this.tx;
    this.speed = Math.max(0, this.speed + along);
    this.extLat = clamp(this.extLat + side, -MAX_EXTERNAL_LATERAL, MAX_EXTERNAL_LATERAL);
  }

  /**
   * A strong push (Gravity Well, Displacement Pulse, Grav-Tow throw). Same as an impulse, but the
   * sideways part goes into its own channel with a higher cap than ordinary knockback.
   */
  applyPush(jx: number, jy: number): void {
    const dvx = jx / this.stats.inertia, dvy = jy / this.stats.inertia;
    this.speed = Math.max(0, this.speed + dvx * this.tx + dvy * this.ty);
    this.pushLat = clamp(this.pushLat + (-dvx * this.ty + dvy * this.tx), -MAX_PUSH_LATERAL, MAX_PUSH_LATERAL);
  }

  /** World-space impulse (e.g. explosion, tractor force * dt). Resisted by mass and stability. */
  applyImpulse(jx: number, jy: number): void {
    this.applyVelocityChange(jx / this.stats.inertia, jy / this.stats.inertia);
  }
}

export const BARRIER_THICKNESS = 0.2;
const scratch = newSample();
