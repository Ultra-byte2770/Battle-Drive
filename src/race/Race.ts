import { CombatAI } from "../ai/CombatAI.js";
import { PoliceDispatch } from "../ai/Police.js";
import { Difficulty, DifficultyDef, DIFFICULTIES, DRIVER_STYLES, DriverStyle, RacingAI } from "../ai/RacingAI.js";
import { CombatSystem } from "../combat/CombatSystem.js";
import { CarDef, CARS, getCar, STARTER_CAR_IDS } from "../data/cars.js";
import { carLoadouts, DEFAULT_LOADOUT, Loadout } from "../data/equipment.js";
import { Personality, PERSONALITIES } from "../data/rivals.js";
import type { CarUpgrades } from "../progression/Economy.js";
import { getTrack } from "../data/tracks.js";
import { CarHit, resolveVehicleCollisions } from "../physics/Collision.js";
import { Track } from "../track/Track.js";
import { ControlInput, Vehicle } from "../vehicle/Vehicle.js";
import { computeDrafts, stepVehicle, WallHit } from "../vehicle/VehiclePhysics.js";

export type RaceState = "countdown" | "racing" | "finished";

/**
 * battleRace  first to complete the laps wins; weapons and damage on (default)
 * race        the same without weapons or health damage
 * battle      no lap target: first to the takedown target, or most takedowns when time runs out
 * timeTrial   solo against the clock, no weapons
 * street      one run through a procedurally generated city; police units join part-way and hunt the
 *             racers, and the Extreme Wheelie ("???") may turn up as a boss
 * elimination weapons on; the last car across the line at the end of each lap is out, and so is
 *             any car disabled too many times. The last car running wins.
 */
export type GameMode = "battleRace" | "race" | "battle" | "timeTrial" | "elimination" | "street";

/**
 * How ??? was beaten. "takedown": knocked out (the player is credited for the last hit or at least
 * 40% of the damage). "finish": the player crossed the line before it did.
 */
export interface BossResult {
  byPlayer: boolean;
  by: Vehicle | null;
  how: "takedown" | "finish";
}

/** Why a car left an Elimination race. */
export interface Elimination {
  vehicle: Vehicle;
  reason: "lap" | "strikes";
  /** The lap whose end knocked it out (reason "lap"), or the lap it was on. */
  lap: number;
  time: number;
  /** Final place (cars still running at that moment + 1). */
  place: number;
}

/** One AI entrant. */
export interface RivalSpec {
  carId: string;
  name: string;
  loadout?: Loadout;
  personality?: Personality;
  /** Team race: 0 = the player's team, 1 = the other team. */
  team?: number;
  /** Tutorial drivers: "lead" holds station ahead of the player, "tail" behind, "cruise" laps at a fixed throttle. */
  script?: { kind: "lead" | "tail" | "cruise"; gap?: number; throttle?: number; armed?: boolean };
}

export interface RaceConfig {
  trackId: string;
  mode?: GameMode;
  /**
   * Street Race: how many police units come in, at what item level, and whether the ???
   * boss is in this race (it starts on the grid, behind everyone).
   */
  street?: { police: number; policeLevel?: number; boss: boolean };
  /** Elimination: times a car may be disabled before it is out. Default 3. */
  strikes?: number;
  /** Battle mode targets. Default: first to 10 takedowns, or the best score after 300 s. */
  battle?: { takedowns: number; seconds: number };
  /** Explicit AI entrants (campaign, tutorials). Overrides opponentCarIds / rivalNames / rivalLoadouts. */
  rivals?: RivalSpec[];
  /** Personality for AI cars that do not name their own. Default "tactical". */
  personality?: Personality;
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
  /**
   * Two teams (Race, Battle Race, Battle, Elimination). The player is on team 0; each rival
   * says its team (default: alternating). Teammates cannot harm or target each other.
   */
  teams?: boolean;
}

/** Team names and colours: the player's team is always Blue. */
export const TEAMS = [
  { name: "Blue", color: "#3aa8ff" },
  { name: "Orange", color: "#ff8a1a" },
] as const;

/** How a team race was won. */
export interface TeamResult {
  winner: number;
  how: "finish" | "points" | "time" | "wipeout";
  /** Battle: each team's combined takedowns. */
  scores: number[];
}

export interface RaceEvents {
  carHits: CarHit[];
  wallHits: WallHit[];
  lapsCompleted: { vehicle: Vehicle; lap: number; time: number }[];
  finishers: Vehicle[];
  /** Position changes between two cars that are both still racing. */
  overtakes: { by: Vehicle; on: Vehicle }[];
  /** Cars knocked out of an Elimination race this step. */
  eliminations: Elimination[];
  /** Street Race: police units and the boss arriving this step. */
  spawns: Vehicle[];
  /** Street Race: police units and the boss taken off the road this step. */
  retired: Vehicle[];
  /** Street Race: the boss was beaten this step. */
  bossDefeated: BossResult | null;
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
  /** Tutorial drivers with a fixed job (hold station ahead / behind the player, or cruise). */
  readonly scripted = new Map<Vehicle, NonNullable<RivalSpec["script"]>>();
  readonly battleTarget: { takedowns: number; seconds: number };
  /** Two teams are racing (see RaceConfig.teams). */
  readonly teamMode: boolean;
  /** Set once a team race is decided. */
  teamResult: TeamResult | null = null;
  /** Cars classified when a team race was decided while they were still running, with their gap then. */
  readonly classified = new Map<Vehicle, string>();
  state: RaceState = "countdown";
  /** Seconds until GO (counts down from COUNTDOWN_SECONDS). */
  countdown = COUNTDOWN_SECONDS;
  /** Race clock, seconds since GO. */
  time = 0;
  standings: Vehicle[] = [];
  fastestLap: { vehicle: Vehicle; time: number; lap: number } | null = null;
  private finishedCount = 0;
  /** Elimination: everyone knocked out so far, in order. */
  readonly eliminations: Elimination[] = [];
  /** Elimination: disables allowed before a car is out. */
  readonly strikes: number;
  /** Elimination: cars that have completed each lap (lap number -> cars). */
  private lapCrossed = new Map<number, Set<Vehicle>>();
  /** Elimination: the next lap-end still to be settled. */
  private nextLapToSettle = 1;
  /** Street Race: police coordination, spawn bookkeeping, the boss. */
  private dispatch: PoliceDispatch | null = null;
  private policeSent = 0;
  private reinforcements = 0;
  private reinforceAt: number[] = [];
  /** The ??? boss once it has arrived. */
  boss: Vehicle | null = null;
  /** Set when the boss is beaten. */
  bossResult: BossResult | null = null;
  /** Spawn events raised before the first step (the boss on the grid) are reported on the first step. */
  private pendingSpawns: Vehicle[] = [];
  private bossDamage = new Map<Vehicle, number>();
  /** Street Race: police units taken out, per attacker. */
  readonly policeTakedowns = new Map<Vehicle, number>();
  /** Set once the player's reward for this race has been paid, so it can never be paid twice. */
  rewarded = false;
  /** Per car: race time at which it passed each timing mark (index = mark number). */
  private marks = new Map<Vehicle, number[]>();
  /** Events produced by the most recent step; consumed by effects / audio / HUD. */
  events: RaceEvents = { carHits: [], wallHits: [], lapsCompleted: [], finishers: [], overtakes: [], eliminations: [], spawns: [], retired: [], bossDefeated: null, go: false };

  constructor(config: RaceConfig) {
    this.config = config;
    this.difficulty = config.difficulty ?? "standard";
    this.track = new Track(getTrack(config.trackId));
    const diff = DIFFICULTIES[this.difficulty];

    const playerDef = getCar(config.playerCarId);
    this.mode = config.mode ?? "battleRace";
    const names = config.rivalNames ?? ["Blitz", "Bulwark", "Cipher", "Riot", "Specter", "Vector"];

    // Who is racing: explicit entrants, or the default field (the cars the player did not pick).
    let specs: RivalSpec[];
    if (this.mode === "timeTrial") specs = [];
    else if (config.rivals) specs = config.rivals;
    else {
      // Default field: three of the original four (the cars every player has).
      const cars = config.opponentCarIds ? config.opponentCarIds.map(getCar) : CARS.filter((c) => STARTER_CAR_IDS.includes(c.id) && c.id !== playerDef.id).slice(0, 3);
      const builtPerMake = new Map<string, number>();
      specs = cars.map((def, i) => {
        // Several cars of one make each get a different build from that manufacturer's list.
        const nth = builtPerMake.get(def.manufacturer) ?? 0;
        builtPerMake.set(def.manufacturer, nth + 1);
        const makeList = carLoadouts(def);
        return { carId: def.id, name: names[i % names.length], loadout: config.rivalLoadouts ? config.rivalLoadouts[i % config.rivalLoadouts.length] : makeList[nth % makeList.length] };
      });
    }

    // Grid: rivals first, the player starts at the back.
    specs.forEach((spec, i) => {
      const def = getCar(spec.carId);
      const loadout = spec.loadout ?? carLoadouts(def)[0];
      const lvl = config.rivalItemLevel ?? 1;
      const levels: Record<string, number> = {};
      for (const id of [...loadout.weapons, ...(loadout.equipment ? [loadout.equipment] : [])]) levels[id] = lvl;
      const car = new Vehicle(i, def, spec.name, false, { ...loadout, levels }, config.rivalUpgrades);
      this.vehicles.push(car);
      // Personality shapes inclination (risk, energy discipline, defending); difficulty shapes judgement.
      const p = PERSONALITIES[spec.personality ?? config.personality ?? "tactical"];
      const style = { ...DRIVER_STYLES[i % DRIVER_STYLES.length], aggression: p.aggression };
      const mind = {
        ...diff,
        cornerCommit: diff.cornerCommit + p.commitBias,
        energyReserve: diff.energyReserve * p.energyReserveMul,
        energyResume: Math.max(diff.energyResume, diff.energyReserve * p.energyReserveMul + 0.15),
        defends: p.defends ?? diff.defends,
        shieldBelow: p.shieldBelow,
        fireDuty: Math.min(1, diff.fireDuty * p.fireDutyMul),
      };
      const driver = new RacingAI(car, style, mind);
      this.drivers.set(car, driver);
      if (spec.script) {
        this.scripted.set(car, spec.script);
        if (spec.script.armed) this.gunners.set(car, new CombatAI(car, mind, style, driver));
      } else this.gunners.set(car, new CombatAI(car, mind, style, driver));
    });
    this.player = new Vehicle(specs.length, playerDef, "You", true, config.playerLoadout ?? DEFAULT_LOADOUT, config.playerUpgrades);
    this.vehicles.push(this.player);
    // Teams: only in the four modes that have them.
    this.teamMode = !!config.teams && (this.mode === "race" || this.mode === "battleRace" || this.mode === "battle" || this.mode === "elimination");
    if (this.teamMode) {
      specs.forEach((spec, i) => (this.vehicles[i].team = spec.team === 0 || spec.team === 1 ? spec.team : i % 2 === 0 ? 1 : 0));
      this.player.team = 0;
    }
    if (config.autopilot) {
      const driver = new RacingAI(this.player, DRIVER_STYLES[3], diff);
      this.drivers.set(this.player, driver);
      this.gunners.set(this.player, new CombatAI(this.player, diff, DRIVER_STYLES[3], driver));
    }
    if (this.mode === "street" && config.street?.boss) this.addBoss();
    if (this.mode === "battle") {
      // Takedowns win a battle, not laps: unscripted drivers hunt instead of racing away.
      for (const [car, gunner] of this.gunners) if (!this.scripted.has(car)) gunner.hunting = true;
    }
    this.combat = new CombatSystem(this.track, this.vehicles, this.mode === "battleRace" || this.mode === "battle" || this.mode === "elimination" || this.mode === "street");
    if (this.mode === "street") {
      // One run through the city; the police are dispatched as the race unfolds.
      this.config.laps = 1;
      this.dispatch = new PoliceDispatch({ rookie: 0.12, standard: 0.2, expert: 0.28, master: 0.35 }[this.difficulty] ?? 0.2);
    }
    this.strikes = Math.max(1, config.strikes ?? 3);
    // One car leaves per lap, so the lap count shown is the most an Elimination race can last.
    if (this.mode === "elimination") this.config.laps = Math.max(1, this.vehicles.length - 1);
    this.battleTarget = config.battle ?? { takedowns: 10, seconds: 300 };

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
    ev.eliminations.length = 0;
    ev.spawns.length = 0;
    ev.retired.length = 0;
    ev.bossDefeated = null;
    if (this.pendingSpawns.length) {
      ev.spawns.push(...this.pendingSpawns);
      this.pendingSpawns.length = 0;
    }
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

    // Drivers. Eliminated (or retired) cars are gone: no driving, no shooting, no physics.
    const active = this.vehicles.some((v) => v.eliminated) ? this.vehicles.filter((v) => !v.eliminated) : this.vehicles;
    if (this.dispatch && canDrive) this.dispatch.update(this.track, this.vehicles, this.drivers, dt);
    for (const car of active) {
      const ai = this.drivers.get(car);
      if (ai) {
        if (canDrive) {
          this.applyScript(car, ai);
          ai.update(this.track, active, dt);
        }
        else {
          car.control.steer = 0;
          car.control.throttle = 1; // AI pre-loads its throttle on the grid, like the player can
        }
      } else if (car.isPlayer && playerControl) {
        Object.assign(car.control, playerControl);
      }
      const gunner = this.gunners.get(car);
      if (gunner && canDrive && this.combat.enabled) gunner.update(this.track, active, dt);
      if (car.finished && ai) {
        // Cool-down: ease off after the flag.
        if (car.throttle > 0.5) car.control.throttle = -1;
      }
    }

    // Physics.
    const before = this.vehicles.map((c) => c.totalDist);
    if (canDrive) computeDrafts(active, this.track);
    for (const car of active) stepVehicle(car, this.track, dt, canDrive, ev.wallHits);
    if (canDrive) {
      resolveVehicleCollisions(active, this.track, ev.carHits);
      // Combat: collision damage, then resources, targeting and firing. Nothing can attack before GO.
      this.combat.collisionDamage(ev.carHits, ev.wallHits);
      this.combat.step(dt);
      if (this.mode === "street") this.streetDirector();
      if (this.mode === "elimination") {
        // Strikes: disabled too many times and you are out on the spot.
        for (const car of this.vehicles) {
          if (!car.eliminated && !car.finished && car.combat.timesDisabled >= this.strikes) this.eliminate(car, "strikes", Math.max(1, car.lap));
        }
        this.settleLaps();
      }
    }

    // Laps, checkpoints, timing marks, standings.
    if (canDrive) {
      this.vehicles.forEach((car, i) => {
        if (car.eliminated) return;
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
    if (car.finished || car.police) return;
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
          if (this.mode === "elimination") {
            let set = this.lapCrossed.get(car.lap);
            if (!set) this.lapCrossed.set(car.lap, (set = new Set()));
            set.add(car);
          }
        }
        car.lapStartTime = this.time;
        car.lap++;
        if (this.mode !== "battle" && this.mode !== "elimination" && car.lap > this.config.laps) {
          car.lap = this.config.laps;
          car.finished = true;
          car.finishTime = this.time;
          car.place = ++this.finishedCount;
          this.events.finishers.push(car);
          // Street Race: crossing the line before ??? beats it too.
          if (car.isPlayer && this.boss && !this.bossResult && !this.boss.finished) {
            this.bossResult = { byPlayer: true, by: car, how: "finish" };
            this.events.bossDefeated = this.bossResult;
          }
          if (car.isPlayer && !this.drivers.has(car)) {
            // Hand the car to the AI for the cool-down so it keeps following the road sensibly.
            this.drivers.set(car, new RacingAI(car, DRIVER_STYLES[2], DIFFICULTIES.standard));
            car.control.fire = car.control.swap = car.control.cycleTarget = car.control.equipment = false;
            car.control.select = -1;
          }
          // Teams: the first car home wins it for its team, and that ends the race.
          if (this.teamMode && !this.teamResult) {
            this.teamResult = { winner: car.team, how: "finish", scores: this.teamTakedowns() };
            this.classifyRest();
            this.state = "finished";
            return;
          }
          if (car.isPlayer || this.racers.every((v) => v.finished)) this.state = "finished";
          return;
        }
      }
      car.nextCheckpoint = (car.nextCheckpoint + 1) % cps.length;
    }
  }

  /** Cars still in an Elimination race. */
  get alive(): Vehicle[] {
    return this.vehicles.filter((v) => !v.eliminated);
  }

  /**
   * Elimination: settle every lap-end that can be settled. A lap ends for the field when all but
   * one of the cars still running have completed it; the one that has not is out. (If a car was
   * knocked out by strikes before crossing, that lap's elimination has already happened.)
   */
  private settleLaps(): void {
    if (this.state === "countdown") return;
    for (let guard = 0; guard < 64; guard++) {
      const alive = this.alive;
      if (alive.length <= 1 || this.alive.every((v) => v.finished)) return;
      const lap = this.nextLapToSettle;
      const crossed = alive.filter((v) => this.lapCrossed.get(lap)?.has(v));
      if (crossed.length < alive.length - 1) return;
      for (const car of alive) if (!crossed.includes(car)) this.eliminate(car, "lap", lap);
      this.nextLapToSettle++;
    }
  }

  private eliminate(car: Vehicle, reason: Elimination["reason"], lap: number): void {
    if (car.eliminated) return;
    const place = this.alive.length;
    car.eliminated = true;
    car.finished = true;
    car.finishTime = this.time;
    car.place = place;
    car.lap = Math.max(1, lap);
    car.control.throttle = 0;
    car.control.fire = car.control.equipment = false;
    car.combat.target = null;
    const e: Elimination = { vehicle: car, reason, lap, time: this.time, place };
    this.eliminations.push(e);
    this.events.eliminations.push(e);
    this.events.finishers.push(car);
    if (this.teamMode) {
      // Teams: a team is beaten once every one of its cars is out. Until then the race goes on,
      // even with the player out (the camera follows a teammate).
      for (const team of [0, 1]) {
        if (this.alive.some((v) => v.team === team)) continue;
        this.teamResult = { winner: 1 - team, how: "wipeout", scores: this.teamTakedowns() };
        this.classifyRest();
        this.state = "finished";
        return;
      }
      return;
    }
    if (car.isPlayer) this.state = "finished";
    const left = this.alive;
    if (left.length === 1 && !left[0].finished) {
      // Last car running: the winner.
      const w = left[0];
      w.finished = true;
      w.finishTime = this.time;
      w.place = 1;
      this.events.finishers.push(w);
      if (w.isPlayer && !this.drivers.has(w)) {
        this.drivers.set(w, new RacingAI(w, DRIVER_STYLES[2], DIFFICULTIES.standard));
        w.control.fire = w.control.swap = w.control.cycleTarget = w.control.equipment = false;
        w.control.select = -1;
      }
      this.state = "finished";
    }
  }

  /** Battle score order: takedowns, then fewest times disabled, then damage dealt. */
  private battleOrder(a: Vehicle, b: Vehicle): number {
    return b.combat.takedowns - a.combat.takedowns || a.combat.timesDisabled - b.combat.timesDisabled || b.combat.damageDealt - a.combat.damageDealt;
  }

  /** Battle mode ends on the takedown target or the clock; everyone is classified by score. */
  private checkBattleEnd(): void {
    if (this.mode !== "battle" || this.state !== "racing") return;
    const t = this.battleTarget;
    if (this.teamMode) {
      // Teams: the first team to the (higher) team goal wins; otherwise the better total at the bell.
      const scores = this.teamTakedowns();
      const reached = scores.findIndex((n) => n >= t.takedowns);
      if (reached < 0 && this.time < t.seconds) return;
      const best = [...this.vehicles].sort((a, b) => this.battleOrder(a, b))[0];
      const winner = reached >= 0 ? reached : scores[0] !== scores[1] ? (scores[0] > scores[1] ? 0 : 1) : best.team;
      this.teamResult = { winner, how: reached >= 0 ? "points" : "time", scores };
    } else if (this.time < t.seconds && !this.vehicles.some((v) => v.combat.takedowns >= t.takedowns)) return;
    const order = [...this.vehicles].sort((a, b) => this.battleOrder(a, b));
    order.forEach((car, i) => {
      car.finished = true;
      car.finishTime = this.time + i * 1e-6; // keeps the classification order stable
      car.place = i + 1;
      this.events.finishers.push(car);
    });
    this.finishedCount = order.length;
    this.state = "finished";
  }

  /** Each team's combined takedowns. */
  teamTakedowns(): number[] {
    const out = [0, 0];
    for (const v of this.vehicles) if (v.team === 0 || v.team === 1) out[v.team] += v.combat.takedowns;
    return out;
  }

  /** The race is decided: everyone still out there is classified in their current running order. */
  private classifyRest(): void {
    this.updateStandings(false);
    const order = this.standings.filter((v) => !v.finished);
    let place = this.vehicles.filter((v) => v.finished && !v.eliminated).length;
    const lead = this.standings[0];
    for (const car of order) {
      // Remember how far back each car was, for the results table.
      const laps = car === lead ? 0 : this.lapsBehind(lead, car);
      const gap = car === lead ? NaN : this.gapBetween(lead, car);
      this.classified.set(car, laps > 0 ? `+${laps} lap${laps > 1 ? "s" : ""}` : isFinite(gap) ? `+${gap.toFixed(1)} s` : "running");
      car.finished = true;
      car.finishTime = this.time + (++place) * 1e-6;
      car.place = place;
      this.events.finishers.push(car);
    }
  }

  /** The car the camera follows: the player, or a teammate still running once the player is out. */
  get focus(): Vehicle {
    if (!this.teamMode || !this.player.eliminated || this.state === "finished") return this.player;
    return this.standings.find((v) => v.team === this.player.team && !v.eliminated) ?? this.player;
  }

  /** Give a scripted (tutorial) driver its speed limit for this step. */
  private applyScript(car: Vehicle, ai: RacingAI): void {
    const sc = this.scripted.get(car);
    if (!sc) return;
    if (sc.kind === "cruise") {
      ai.speedLimit = (sc.throttle ?? 0.5) * car.stats.topSpeed;
      return;
    }
    // Hold station `gap` metres ahead of (lead) or behind (tail) the player, by driving, not by teleporting.
    const p = this.player;
    const ahead = this.track.delta(p.s, car.s); // > 0: this car is in front of the player
    const want = (sc.gap ?? 15) * (sc.kind === "lead" ? 1 : -1);
    ai.speedLimit = Math.max(0, p.speed + (want - ahead) * 0.9);
  }

  private updateStandings(report: boolean): void {
    const prev = this.standings;
    if (this.mode === "battle" && this.state !== "finished") {
      this.standings = [...this.vehicles].sort((a, b) => this.battleOrder(a, b));
      this.standings.forEach((car, i) => (car.place = i + 1));
      this.checkBattleEnd();
      return;
    }
    if (this.mode === "elimination") {
      // Still running (the winner first, then by distance), then the eliminated, last-out first.
      this.standings = [...this.vehicles].sort((a, b) => {
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        if (a.eliminated) return a.place - b.place;
        if (a.finished !== b.finished) return a.finished ? -1 : 1;
        return b.totalDist - a.totalDist;
      });
      this.standings.forEach((car, i) => {
        if (!car.eliminated && !car.finished) car.place = i + 1;
      });
      return;
    }
    this.standings = this.racers.sort((a, b) => {
      // Street Race: a beaten boss is off the road and classified last.
      if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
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
      if (!car.finished || car.eliminated) car.place = i + 1;
    });
  }

  /** Everyone racing for a place (police units are not). */
  get racers(): Vehicle[] {
    return this.vehicles.filter((v) => !v.police);
  }

  // ---------------------------------------------------------------- Street Race

  /** Police waves, reinforcements, the boss, and taking beaten units off the road. */
  private streetDirector(): void {
    const cfg = this.config.street ?? { police: 0, boss: false };
    const racers = this.racers.filter((v) => !v.eliminated);
    if (!racers.length || this.state === "countdown") return;
    const L = this.track.length;
    const lead = Math.max(...racers.map((v) => v.totalDist)) / L;
    // Damage on the boss, by attacker (decides whether the player gets the credit).
    if (this.boss) for (const d of this.combat.events.damage) if (d.victim === this.boss && d.attacker) this.bossDamage.set(d.attacker, (this.bossDamage.get(d.attacker) ?? 0) + d.amount);

    // Police units taken down leave the road (and may be replaced).
    for (const t of this.combat.events.takedowns) {
      const v = t.victim;
      if (v.police && !v.eliminated) {
        if (t.attacker) this.policeTakedowns.set(t.attacker, (this.policeTakedowns.get(t.attacker) ?? 0) + 1);
        this.retire(v);
        if (lead < 0.8 && this.reinforcements < 2) {
          this.reinforcements++;
          this.reinforceAt.push(this.time + 12);
        }
      } else if (v === this.boss && !v.eliminated) {
        const total = [...this.bossDamage.values()].reduce((a, b) => a + b, 0);
        const mine = this.bossDamage.get(this.player) ?? 0;
        const byPlayer = t.attacker === this.player || (total > 0 && mine / total >= 0.4);
        this.bossResult = { byPlayer, by: t.attacker, how: "takedown" };
        this.events.bossDefeated = this.bossResult;
        v.finished = true;
        v.finishTime = this.time;
        this.retire(v);
      }
    }

    // Waves: half the units at a fifth of the way round, the rest at the halfway mark.
    const first = Math.ceil(cfg.police / 2);
    const want = lead >= 0.5 ? cfg.police : lead >= 0.2 ? first : 0;
    while (this.policeSent < want) {
      this.spawnPolice(this.policeSent % 2 === 0 ? "ahead" : "behind");
      this.policeSent++;
    }
    while (this.reinforceAt.length && this.reinforceAt[0] <= this.time) {
      this.reinforceAt.shift();
      this.spawnPolice(this.policeSent++ % 2 === 0 ? "ahead" : "behind");
    }
  }

  /** Take a car off the road for good (police taken down, boss beaten). */
  private retire(v: Vehicle): void {
    v.eliminated = true;
    v.control.throttle = 0;
    v.control.fire = v.control.equipment = false;
    this.events.retired.push(v);
  }

  /** A clear spot on the road near lap distance s (no other car within a few lengths). */
  private clearSpot(s: number, step: number): { s: number; d: number } {
    for (let k = 0; k < 20; k++) {
      const at = this.track.wrap(s + k * step);
      for (const d of [0, -3, 3]) {
        const ok = this.vehicles.every((o) => o.eliminated || o.level !== 0 || Math.abs(this.track.delta(at, o.s)) > 14 || Math.abs(o.d - d) > 4);
        if (ok && this.track.levels[Math.floor(at / this.track.step) % this.track.count] === 0) return { s: at, d };
      }
    }
    return { s: this.track.wrap(s), d: 0 };
  }

  private static readonly POLICE_LOADOUTS: Loadout[] = [
    { weapons: ["pulse-carbine", "proximity-mine"], equipment: "tractor-beam" },
    { weapons: ["pulse-carbine", "shock-pulse"], equipment: "energy-disruptor" },
    { weapons: ["pulse-carbine", "shock-pulse"], equipment: "tractor-beam" },
    { weapons: ["pulse-carbine", "proximity-mine"], equipment: "energy-disruptor" },
  ];

  private spawnPolice(where: "ahead" | "behind"): Vehicle {
    const racers = this.racers.filter((v) => !v.eliminated && !v.finished);
    const pool = racers.length ? racers : this.racers;
    const lead = pool.reduce((a, b) => (b.totalDist > a.totalDist ? b : a));
    const last = pool.reduce((a, b) => (b.totalDist < a.totalDist ? b : a));
    const spot = where === "ahead" ? this.clearSpot(lead.s + 170, 6) : this.clearSpot(last.s - 75, -6);
    const n = this.vehicles.filter((v) => v.police).length;
    const loadout = Race.POLICE_LOADOUTS[n % Race.POLICE_LOADOUTS.length];
    const lvl = this.config.street?.policeLevel ?? 1;
    const diff = DIFFICULTIES[this.difficulty];
    const mind = { ...diff, fireDuty: Math.min(1, diff.fireDuty * 1.1), energyReserve: diff.energyReserve * 0.6 };
    const style = { ...DRIVER_STYLES[n % DRIVER_STYLES.length], aggression: 0.85 };
    const car = this.spawn(getCar("heatshield"), `Unit ${String(n + 1).padStart(2, "0")}`, loadout, lvl, spot, where === "ahead" ? 4 : last.speed + 3, mind, style);
    car.police = true;
    return car;
  }

  /** ??? joins the grid (behind everyone) when it is in this race. */
  private addBoss(): void {
    const diff = DIFFICULTIES.master;
    const p = PERSONALITIES.aggressive;
    const mind = { ...diff, cornerCommit: diff.cornerCommit + p.commitBias, energyReserve: diff.energyReserve * p.energyReserveMul, defends: true, fireDuty: 1 };
    const style = { ...DRIVER_STYLES[0], aggression: 1 };
    const loadout: Loadout = { weapons: ["flamethrower", "shock-pulse"], equipment: "signal-jammer", levels: { flamethrower: 3, "shock-pulse": 3, "signal-jammer": 3 } };
    const car = new Vehicle(this.vehicles.length, getCar("extreme-wheelie"), "???", false, loadout, { topSpeed: 2, acceleration: 2, braking: 2, handling: 2, stability: 2, armor: 1 });
    car.boss = true;
    // Twice the usual health.
    car.combat.maxHealth *= 2;
    car.combat.health = car.combat.maxHealth;
    const driver = new RacingAI(car, style, mind);
    this.drivers.set(car, driver);
    this.gunners.set(car, new CombatAI(car, mind, style, driver));
    this.vehicles.push(car);
    this.boss = car;
    this.pendingSpawns.push(car);
  }

  private spawn(def: CarDef, name: string, loadout: Loadout, level: number, at: { s: number; d: number }, speed: number, mind: DifficultyDef, style: DriverStyle, upgrades?: CarUpgrades): Vehicle {
    const levels: Record<string, number> = {};
    for (const id of [...loadout.weapons, ...(loadout.equipment ? [loadout.equipment] : [])]) levels[id] = level;
    const car = new Vehicle(this.vehicles.length, def, name, false, { ...loadout, levels }, upgrades);
    car.place_on(this.track, at.s, at.d);
    car.speed = Math.min(speed, car.stats.topSpeed);
    car.throttle = car.speed / car.stats.topSpeed;
    car.combat.ghost = true; // solid once it is clear of everyone
    const driver = new RacingAI(car, style, mind);
    this.drivers.set(car, driver);
    this.gunners.set(car, new CombatAI(car, mind, style, driver));
    this.marks.set(car, []);
    this.vehicles.push(car);
    this.events.spawns.push(car);
    return car;
  }
}
