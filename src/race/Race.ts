import { DEFAULT_PROFILES, RacingAI } from "../ai/RacingAI.js";
import { CARS, getCar } from "../data/cars.js";
import { getTrack } from "../data/tracks.js";
import { CarHit, resolveVehicleCollisions } from "../physics/Collision.js";
import { Track } from "../track/Track.js";
import { ControlInput, Vehicle } from "../vehicle/Vehicle.js";
import { stepVehicle, WallHit } from "../vehicle/VehiclePhysics.js";

export type RaceState = "countdown" | "racing" | "finished";

export interface RaceConfig {
  trackId: string;
  laps: number;
  playerCarId: string;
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
  go: boolean;
}

export const COUNTDOWN_SECONDS = 3;
const GRID_ROW_SPACING = 7.5;
const GRID_FIRST_ROW = 6;
const GRID_LANE = 2.9;

/**
 * One race: owns the track, the vehicles and their AI drivers and advances the
 * whole simulation in fixed steps. Contains no rendering or DOM code, so it can
 * be run headlessly (see tools/sim-test.mjs).
 */
export class Race {
  readonly track: Track;
  readonly config: RaceConfig;
  readonly vehicles: Vehicle[] = [];
  readonly player: Vehicle;
  readonly drivers = new Map<Vehicle, RacingAI>();
  state: RaceState = "countdown";
  /** Seconds until GO (counts down from COUNTDOWN_SECONDS). */
  countdown = COUNTDOWN_SECONDS;
  /** Race clock, seconds since GO. */
  time = 0;
  standings: Vehicle[] = [];
  fastestLap: { vehicle: Vehicle; time: number } | null = null;
  private finishedCount = 0;
  /** Events produced by the most recent step; consumed by effects / audio / HUD. */
  events: RaceEvents = { carHits: [], wallHits: [], lapsCompleted: [], finishers: [], go: false };

  constructor(config: RaceConfig) {
    this.config = config;
    this.track = new Track(getTrack(config.trackId));

    const playerDef = getCar(config.playerCarId);
    const rivals = CARS.filter((c) => c.id !== playerDef.id);
    const names = config.rivalNames ?? ["Blitz", "Bulwark", "Cipher", "Riot"];

    // Grid: rivals first, the player starts at the back.
    rivals.forEach((def, i) => {
      const car = new Vehicle(i, def, names[i % names.length], false);
      this.vehicles.push(car);
      this.drivers.set(car, new RacingAI(car, DEFAULT_PROFILES[i % DEFAULT_PROFILES.length]));
    });
    this.player = new Vehicle(rivals.length, playerDef, "You", true);
    this.vehicles.push(this.player);
    if (config.autopilot) this.drivers.set(this.player, new RacingAI(this.player, DEFAULT_PROFILES[3]));

    this.vehicles.forEach((car, slot) => {
      const back = GRID_FIRST_ROW + slot * GRID_ROW_SPACING;
      car.totalDist = -back;
      car.place_on(this.track, this.track.length - back, slot % 2 === 0 ? -GRID_LANE : GRID_LANE);
    });
    this.updateStandings();
  }

  get gridSlots(): { back: number; d: number }[] {
    return this.vehicles.map((_, slot) => ({
      back: GRID_FIRST_ROW + slot * GRID_ROW_SPACING,
      d: slot % 2 === 0 ? -GRID_LANE : GRID_LANE,
    }));
  }

  /** Advance the simulation by one fixed step. `playerControl` is the human input for this step. */
  step(dt: number, playerControl: ControlInput | null): void {
    const ev = this.events;
    ev.carHits.length = 0;
    ev.wallHits.length = 0;
    ev.lapsCompleted.length = 0;
    ev.finishers.length = 0;
    ev.go = false;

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
      } else if (playerControl) {
        car.control.throttle = playerControl.throttle;
        car.control.steer = playerControl.steer;
      }
      if (car.finished && ai) {
        // Cool-down lap: ease off after the flag.
        if (car.throttle > 0.55) car.control.throttle = -1;
      }
    }

    // Physics.
    const before = this.vehicles.map((c) => c.totalDist);
    for (const car of this.vehicles) stepVehicle(car, this.track, dt, canDrive, ev.wallHits);
    if (canDrive) resolveVehicleCollisions(this.vehicles, this.track, ev.carHits);

    // Laps and checkpoints.
    if (canDrive) {
      this.vehicles.forEach((car, i) => this.trackProgress(car, before[i]));
      this.updateStandings();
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
          if (!this.fastestLap || t < this.fastestLap.time) this.fastestLap = { vehicle: car, time: t };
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
            this.drivers.set(car, new RacingAI(car, DEFAULT_PROFILES[2]));
          }
          if (car.isPlayer || this.finishedCount === this.vehicles.length) this.state = "finished";
          return;
        }
      }
      car.nextCheckpoint = (car.nextCheckpoint + 1) % cps.length;
    }
  }

  private updateStandings(): void {
    this.standings = [...this.vehicles].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalDist - a.totalDist;
    });
    this.standings.forEach((car, i) => {
      if (!car.finished) car.place = i + 1;
    });
  }
}
