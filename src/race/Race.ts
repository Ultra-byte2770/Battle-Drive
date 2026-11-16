import { CombatAI } from "../ai/CombatAI.js";
import { Difficulty, DIFFICULTIES, DRIVER_STYLES, RacingAI } from "../ai/RacingAI.js";
import { CombatSystem } from "../combat/CombatSystem.js";
import { CARS, getCar } from "../data/cars.js";
import { DEFAULT_LOADOUT, Loadout, MANUFACTURER_LOADOUTS } from "../data/equipment.js";
import type { CarUpgrades } from "../progression/Economy.js";
import { getTrack } from "../data/tracks.js";
import { CarHit, resolveVehicleCollisions } from "../physics/Collision.js";
import { Track } from "../track/Track.js";
import { ControlInput, Vehicle } from "../vehicle/Vehicle.js";
import { stepVehicle, WallHit } from "../vehicle/VehiclePhysics.js";

export type RaceState = "countdown" | "racing" | "finished";

export type GameMode = "battleRace" | "race";

export interface RaceConfig {
  trackId: string;
  /** "battleRace" (default): weapons and damage on. "race": no weapons, no health damage. */
  mode?: GameMode;
  laps: number;
  playerCarId: string;
  /** The player's two weapons and equipment (with item upgrade levels). */
  playerLoadout?: Loadout;
  /** The player's vehicle upgrades. */
  playerUpgrades?: CarUpgrades;
  /** Vehicle upgrades given to every AI car (default: stock). */
  rivalUpgrades?: CarUpgrades;
  /** Upgrade level of every item the AI cars carry (default: 1). */
  rivalItemLevel?: number;
  /** Loadouts for the AI cars, by grid slot. Default: builds around each car's own manufacturer technology. */
  rivalLoadouts?: Loadout[];
  /** AI decision quality. Default "standard". */
  difficulty?: Difficulty;
  /** Cars driven by the AI. Default: the three cars the player did not pick. May be empty (solo). */
  opponentCarIds?: string[];
  /** When true the "player" car is driven by the racing AI (demo / automated tests). */
  autopilot?: boolean;
  /** Provisional rival names (campaign rivals arrive in a later milestone). */
  rivalNames?: string[];
}

export interface RaceEvents {
  carHits: CarHit[];
  wallHits: WallHit[];
  lapsCompleted: { vehicle: Vehicle; lap: number; time: number }[];
  finishers: Vehicle[];
  /** Position changes between two cars that are both still racing. */
  overtakes: { by: Vehicle; on: Vehicle }[];
  go: boolean;
}

export const COUNTDOWN_SECONDS = 3;
const GRID_ROW_SPACING = 7.5;
const GRID_FIRST_ROW = 6;
const GRID_LANE = 2.9;
/** Distance between timing marks used for live gaps, metres. */
const MARK_SPACING = 10;

/**
 * One race: owns the track, the vehicles and their AI drivers and advances the
 * whole simulation in fixed steps. Contains no rendering or DOM code, so it can
 * be run headlessly (see tools/sim-test.mjs).
 */
export class Race {
  readonly track: Track;
  readonly config: RaceConfig;
  readonly difficulty: Difficulty;
  readonly vehicles: Vehicle[] = [];
  readonly player: Vehicle;
  readonly drivers = new Map<Vehicle, RacingAI>();
  readonly gunners = new Map<Vehicle, CombatAI>();
  readonly combat: CombatSystem;
  readonly mode: GameMode;
  state: RaceState = "countdown";
  /** Seconds until GO (counts down from COUNTDOWN_SECONDS). */
  countdown = COUNTDOWN_SECONDS;
  /** Race clock, seconds since GO. */
  time = 0;
  standings: Vehicle[] = [];
  fastestLap: { vehicle: Vehicle; time: number; lap: number } | null = null;
  private finishedCount = 0;
  /** Set once the player's reward for this race has been paid, so it can never be paid twice. */
  rewarded = false;
  /** Per car: race time at which it passed each timing mark (index = mark number). */
  private marks = new Map<Vehicle, number[]>();
  /** Events produced by the most recent step; consumed by effects / audio / HUD. */
  events: RaceEvents = { carHits: [], wallHits: [], lapsCompleted: [], finishers: [], overtakes: [], go: false };

  constructor(config: RaceConfig) {
    this.config = config;
    this.difficulty = config.difficulty ?? "standard";
    this.track = new Track(getTrack(config.trackId));
    const diff = DIFFICULTIES[this.difficulty];

    const playerDef = getCar(config.playerCarId);
    const rivals = config.opponentCarIds ? config.opponentCarIds.map(getCar) : CARS.filter((c) => c.id !== playerDef.id);
    const names = config.rivalNames ?? ["Blitz", "Bulwark", "Cipher", "Riot", "Specter", "Vector"];

    // Grid: rivals first, the player starts at the back.
    const builtPerMake = new Map<string, number>();
    rivals.forEach((def, i) => {
      // Several cars of one make each get a different build from that manufacturer's list.
      const nth = builtPerMake.get(def.manufacturer) ?? 0;
      builtPerMake.set(def.manufacturer, nth + 1);
      const makeList = MANUFACTURER_LOADOUTS[def.manufacturer];
      const loadout = config.rivalLoadouts ? config.rivalLoadouts[i % config.rivalLoadouts.length] : makeList[nth % makeList.length];
      const lvl = config.rivalItemLevel ?? 1;
      const levels: Record<string, number> = {};
      for (const id of [...loadout.weapons, ...(loadout.equipment ? [loadout.equipment] : [])]) levels[id] = lvl;
      const car = new Vehicle(i, def, names[i % names.length], false, { ...loadout, levels }, config.rivalUpgrades);
      this.vehicles.push(car);
      const driver = new RacingAI(car, DRIVER_STYLES[i % DRIVER_STYLES.length], diff);
      this.drivers.set(car, driver);
      this.gunners.set(car, new CombatAI(car, diff, DRIVER_STYLES[i % DRIVER_STYLES.length], driver));
    });
    this.player = new Vehicle(rivals.length, playerDef, "You", true, config.playerLoadout ?? DEFAULT_LOADOUT, config.playerUpgrades);
    this.vehicles.push(this.player);
    if (config.autopilot) {
      const driver = new RacingAI(this.player, DRIVER_STYLES[3], diff);
      this.drivers.set(this.player, driver);
      this.gunners.set(this.player, new CombatAI(this.player, diff, DRIVER_STYLES[3], driver));
    }
    this.mode = config.mode ?? "battleRace";
    this.combat = new CombatSystem(this.track, this.vehicles, this.mode === "battleRace");

    this.vehicles.forEach((car, slot) => {
      const back = GRID_FIRST_ROW + slot * GRID_ROW_SPACING;
      car.totalDist = -back;
      car.place_on(this.track, this.track.length - back, slot % 2 === 0 ? -GRID_LANE : GRID_LANE);
      this.marks.set(car, []);
    });
    this.updateStandings(false);
  }

  get gridSlots(): { back: number; d: number }[] {
    return this.vehicles.map((_, slot) => ({
      back: GRID_FIRST_ROW + slot * GRID_ROW_SPACING,
      d: slot % 2 === 0 ? -GRID_LANE : GRID_LANE,
    }));
  }

  /**
   * Time gap from `car` back to `ahead` (seconds): how long ago `ahead` passed the
   * point on the road where `car` is now. Finished cars compare finish times.
   */
  gapBetween(ahead: Vehicle, car: Vehicle): number {
    if (ahead === car) return 0;
    if (ahead.finished && car.finished) return car.finishTime - ahead.finishTime;
    const idx = Math.floor(car.totalDist / MARK_SPACING);
    if (idx < 0) return NaN;
    const t = this.marks.get(ahead)![idx];
    return t === undefined ? NaN : this.time - t;
  }

  /** Whole laps `car` is behind `ahead` (0 when on the same lap). */
  lapsBehind(ahead: Vehicle, car: Vehicle): number {
    return Math.max(0, Math.floor((ahead.totalDist - car.totalDist) / this.track.length));
  }

  /** Advance the simulation by one fixed step. `playerControl` is the human input for this step. */
  step(dt: number, playerControl: ControlInput | null): void {
    const ev = this.events;
    ev.carHits.length = 0;
    ev.wallHits.length = 0;
    ev.lapsCompleted.length = 0;
    ev.finishers.length = 0;
    ev.overtakes.length = 0;
    ev.go = false;
    this.combat.clearEvents();

    let canDrive = this.state !== "countdown";
    if (this.state === "countdown") {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.state = "racing";
        canDrive = true;
        ev.go = true;
      }
    } else {
      this.time += dt;
    }

    // Drivers.
    for (const car of this.vehicles) {
      const ai = this.drivers.get(car);
      if (ai) {
        if (canDrive) ai.update(this.track, this.vehicles, dt);
        else {
          car.control.steer = 0;
          car.control.throttle = 1; // AI pre-loads its throttle on the grid, like the player can
        }
      } else if (car.isPlayer && playerControl) {
        Object.assign(car.control, playerControl);
      }
      const gunner = this.gunners.get(car);
      if (gunner && canDrive && this.combat.enabled) gunner.update(this.track, this.vehicles, dt);
      if (car.finished && ai) {
        // Cool-down: ease off after the flag.
        if (car.throttle > 0.5) car.control.throttle = -1;
      }
    }

    // Physics.
    const before = this.vehicles.map((c) => c.totalDist);
    for (const car of this.vehicles) stepVehicle(car, this.track, dt, canDrive, ev.wallHits);
    if (canDrive) {
      resolveVehicleCollisions(this.vehicles, this.track, ev.carHits);
      // Combat: collision damage, then resources, targeting and firing. Nothing can attack before GO.
      this.combat.collisionDamage(ev.carHits, ev.wallHits);
      this.combat.step(dt);
    }

    // Laps, checkpoints, timing marks, standings.
    if (canDrive) {
      this.vehicles.forEach((car, i) => {
        this.trackProgress(car, before[i]);
        if (!car.finished) {
          const m = this.marks.get(car)!;
          const idx = Math.floor(car.totalDist / MARK_SPACING);
          while (m.length <= idx) m.push(this.time);
        }
      });
      this.updateStandings(true);
    }
  }

  private trackProgress(car: Vehicle, prevDist: number): void {
    if (car.finished) return;
    const L = this.track.length;
    const cps = this.track.checkpoints;
    // A car can cross at most a couple of checkpoints per step; loop in case of big pushes.
    for (let guard = 0; guard < cps.length; guard++) {
      const c = cps[car.nextCheckpoint];
      const crossed = Math.floor((car.totalDist - c) / L) > Math.floor((prevDist - c) / L);
      if (!crossed) break;
      if (car.nextCheckpoint === 0) {
        if (car.lap > 0) {
          const t = this.time - car.lapStartTime;
          car.lastLapTime = t;
          car.lapTimes.push(t);
          if (!(car.bestLapTime <= t)) car.bestLapTime = t;
          if (!this.fastestLap || t < this.fastestLap.time) this.fastestLap = { vehicle: car, time: t, lap: car.lap };
          this.events.lapsCompleted.push({ vehicle: car, lap: car.lap, time: t });
        }
        car.lapStartTime = this.time;
        car.lap++;
        if (car.lap > this.config.laps) {
          car.lap = this.config.laps;
          car.finished = true;
          car.finishTime = this.time;
          car.place = ++this.finishedCount;
          this.events.finishers.push(car);
          if (car.isPlayer && !this.drivers.has(car)) {
            // Hand the car to the AI for the cool-down so it keeps following the road sensibly.
            this.drivers.set(car, new RacingAI(car, DRIVER_STYLES[2], DIFFICULTIES.standard));
            car.control.fire = car.control.swap = car.control.cycleTarget = car.control.equipment = false;
          }
          if (car.isPlayer || this.finishedCount === this.vehicles.length) this.state = "finished";
          return;
        }
      }
      car.nextCheckpoint = (car.nextCheckpoint + 1) % cps.length;
    }
  }

  private updateStandings(report: boolean): void {
    const prev = this.standings;
    this.standings = [...this.vehicles].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalDist - a.totalDist;
    });
    this.standings.forEach((car, i) => {
      if (report && !car.finished && car.place > i + 1) {
        // This car moved up: it overtook whoever used to hold a place it now has.
        for (const other of prev) {
          if (other !== car && !other.finished && other.place <= car.place && other.place >= i + 1 && this.standings.indexOf(other) > i) {
            this.events.overtakes.push({ by: car, on: other });
          }
        }
      }
    });
    this.standings.forEach((car, i) => {
      if (!car.finished) car.place = i + 1;
    });
  }
}
