import type { Difficulty } from "../ai/RacingAI.js";
import { EventDef } from "../data/campaign.js";
import { CARS, getCar, STARTER_CAR_IDS } from "../data/cars.js";
import { carLoadouts, Loadout } from "../data/equipment.js";
import { getRival, Personality, RIVALS, SPECIAL_RIVALS } from "../data/rivals.js";
import { CarUpgrades, stockUpgrades } from "../progression/Economy.js";
import type { GameMode, RaceConfig, RivalSpec } from "./Race.js";

/**
 * Pure functions that turn a choice on a menu into a RaceConfig. Used by the game and
 * by the headless tests, so the tests race exactly what the player would race.
 */
const GENERIC_NAMES = ["Nova", "Kestrel", "Ion", "Rook", "Halo"];
const PERSONALITY_CYCLE: Personality[] = ["tactical", "aggressive", "defensive", "reckless"];

export interface FreePlayChoice {
  carId: string;
  trackId: string;
  mode: GameMode;
  laps: number;
  difficulty: Difficulty;
  opponents: number;
  field: "mixed" | "mirror" | "rivals" | "pick";
  /** "pick" field: what goes in each opponent slot ("random", "rival:<id>" or "car:<id>"). */
  lineup?: string[];
  personality: Personality | "mixed";
  rivalTech: "stock" | "matched";
  /** Two teams (Race, Battle Race, Battle, Elimination only). */
  teams?: boolean;
  /** Team of each opponent slot: 0 = with you (Blue), 1 = against you (Orange). */
  teamOf?: number[];
}

/** Modes that can be run as two teams. */
export const TEAM_MODES: GameMode[] = ["race", "battleRace", "battle", "elimination", "takeover"];
/** Takeover goals: points (cars disabled from the supertruck) to win, solo and as a team. */
export const TAKEOVER = { points: 4, teamPoints: 6, seconds: 360 };
/** Takeover: nobody starts in a supertruck (the one on the road is the prize). */
const startsIn = (c: Pick<FreePlayChoice, "mode">, carId: string): boolean => c.mode !== "takeover" || !getCar(carId).supertruck;
/** Team Battle: the first team to this many takedowns wins (a solo Battle is first to 10). */
export const TEAM_BATTLE = { takedowns: 15, seconds: 300 };

/**
 * The team of each opponent slot, as the player set it. At least one opponent is always on
 * the other team (a later slot is moved across if every one was put on yours).
 */
export function teamAssignment(c: Pick<FreePlayChoice, "opponents" | "teamOf">): number[] {
  const out = Array.from({ length: c.opponents }, (_, i) => (c.teamOf?.[i] === 0 || c.teamOf?.[i] === 1 ? c.teamOf[i] : i % 2 === 0 ? 1 : 0));
  if (out.length && !out.includes(1)) out[out.length - 1] = 1;
  return out;
}

export function freePlayRivals(c: FreePlayChoice): RivalSpec[] {
  if (c.mode === "timeTrial") return [];
  const n = c.opponents;
  const pers = (i: number): Personality => (c.personality === "mixed" ? PERSONALITY_CYCLE[i % 4] : c.personality);
  if (c.field === "pick") return pickedRivals(c, pers);
  if (c.field === "rivals") {
    // The named rivals bring their own car, loadout and personality.
    return RIVALS.filter((r) => startsIn(c, r.car)).slice(0, n).map((r) => ({ carId: r.car, name: r.name, loadout: r.loadout, personality: r.personality }));
  }
  // Alternate original and newer models so both turn up even in small fields.
  const firsts = CARS.filter((x) => x.id !== c.carId && STARTER_CAR_IDS.includes(x.id)).map((x) => x.id);
  const seconds = CARS.filter((x) => x.id !== c.carId && !STARTER_CAR_IDS.includes(x.id) && !x.special && startsIn(c, x.id)).map((x) => x.id);
  const others: string[] = [];
  for (let i = 0; i < Math.max(firsts.length, seconds.length); i++) others.push(...(firsts[i] ? [firsts[i]] : []), ...(seconds[i] ? [seconds[i]] : []));
  const pool = c.field === "mirror" ? [c.carId] : [...others, c.carId];
  const perMake = new Map<string, number>();
  return Array.from({ length: n }, (_, i) => {
    const carId = pool[i % pool.length];
    const make = getCar(carId).manufacturer;
    const k = perMake.get(make) ?? 0;
    perMake.set(make, k + 1);
    const list = carLoadouts(getCar(carId));
    return { carId, name: GENERIC_NAMES[i % GENERIC_NAMES.length], loadout: list[k % list.length], personality: pers(i) };
  });
}

/** Default loadout for a car driven by a generic driver: its maker's k-th build (the Rev-9 brings its own systems). */
function genericLoadout(carId: string, k: number): Loadout {
  const list = carLoadouts(getCar(carId));
  return list[k % list.length];
}

/** Every opponent a Free Play lineup slot can hold, for the menu and for validation. */
export function lineupChoices(): { value: string; label: string; carId: string; named: boolean }[] {
  return [
    ...[...RIVALS, ...SPECIAL_RIVALS].map((r) => ({ value: "rival:" + r.id, label: `${r.name} (${getCar(r.car).name})`, carId: r.car, named: true })),
    ...CARS.filter((x) => x.special !== "police").map((x) => ({ value: "car:" + x.id, label: x.name, carId: x.id, named: false })),
  ];
}

/** The car a lineup entry puts on the grid, or null for "random" / unknown entries. */
export function lineupCar(entry: string): string | null {
  return lineupChoices().find((x) => x.value === entry)?.carId ?? null;
}

/**
 * "Choose" field: the player fills each opponent slot with a named rival, a particular car
 * or "random". No two opponents share a car unless it is the player's own; a slot that
 * breaks that rule, and every "random" slot, takes a car nobody else is using.
 */
function pickedRivals(c: FreePlayChoice, pers: (i: number) => Personality): RivalSpec[] {
  const lineup = c.lineup ?? [];
  const taken = new Set<string>();
  const out: (RivalSpec | null)[] = [];
  const usedNames = new Set<string>();
  for (let i = 0; i < c.opponents; i++) {
    const entry = lineup[i] ?? "random";
    const carId = lineupCar(entry);
    if (!carId || !startsIn(c, carId) || (taken.has(carId) && carId !== c.carId) || (entry.startsWith("rival:") && usedNames.has(entry))) {
      out.push(null);
      continue;
    }
    if (carId !== c.carId) taken.add(carId);
    if (entry.startsWith("rival:")) {
      usedNames.add(entry);
      const r = getRival(entry.slice(6));
      out.push({ carId: r.car, name: r.name, loadout: r.loadout, personality: r.personality });
    } else {
      out.push({ carId, name: GENERIC_NAMES[i % GENERIC_NAMES.length], loadout: genericLoadout(carId, i), personality: pers(i) });
    }
  }
  // Random slots: ordinary cars nobody is driving yet, originals and newer models alternating.
  const free = CARS.filter((x) => !x.special && x.id !== c.carId && !taken.has(x.id) && startsIn(c, x.id)).map((x) => x.id);
  const firsts = free.filter((id) => STARTER_CAR_IDS.includes(id)), seconds = free.filter((id) => !STARTER_CAR_IDS.includes(id));
  const pool: string[] = [];
  for (let i = 0; i < Math.max(firsts.length, seconds.length); i++) pool.push(...(firsts[i] ? [firsts[i]] : []), ...(seconds[i] ? [seconds[i]] : []));
  let p = 0;
  return out.map((spec, i) => {
    if (spec) return spec;
    const carId = pool[p++ % pool.length] ?? c.carId;
    return { carId, name: GENERIC_NAMES[i % GENERIC_NAMES.length], loadout: genericLoadout(carId, i), personality: pers(i) };
  });
}

export function freePlayConfig(c: FreePlayChoice, playerLoadout: Loadout, upgrades: CarUpgrades): RaceConfig {
  const lv = Object.values(playerLoadout.levels ?? {});
  const avgLevel = lv.length ? lv.reduce((a, b) => a + b, 0) / lv.length : 1;
  const teams = !!c.teams && TEAM_MODES.includes(c.mode) && c.opponents > 0;
  const rivals = freePlayRivals(c);
  if (teams) {
    const t = teamAssignment(c);
    rivals.forEach((r, i) => (r.team = t[i]));
  }
  return {
    trackId: c.trackId,
    laps: c.laps,
    playerCarId: c.carId,
    difficulty: c.difficulty,
    mode: c.mode,
    playerLoadout,
    playerUpgrades: upgrades,
    rivals,
    teams,
    ...(teams && c.mode === "battle" ? { battle: TEAM_BATTLE } : {}),
    ...(c.mode === "takeover" ? { takeover: { points: teams ? TAKEOVER.teamPoints : TAKEOVER.points, seconds: TAKEOVER.seconds } } : {}),
    // "Matched" rivals get the same vehicle upgrade levels and the average item level of the player's loadout.
    rivalUpgrades: c.rivalTech === "matched" ? upgrades : undefined,
    rivalItemLevel: c.rivalTech === "matched" ? Math.round(avgLevel) : 1,
  };
}

/** A campaign event: the event decides track, mode, laps, rivals, AI quality and how developed their cars are. */
export function eventConfig(e: EventDef, carId: string, playerLoadout: Loadout, upgrades: CarUpgrades): RaceConfig {
  const tierUp = Object.fromEntries(Object.keys(stockUpgrades()).map((k) => [k, e.tier])) as unknown as CarUpgrades;
  return {
    trackId: e.track,
    mode: e.mode,
    laps: e.laps,
    playerCarId: carId,
    playerLoadout,
    playerUpgrades: upgrades,
    // Team events: the allies drive for the player's team (0), the rivals for the other (1).
    rivals: [
      ...(e.teams ? (e.allies ?? []).map((id) => ({ id, team: 0 })) : []),
      ...e.rivals.map((id) => ({ id, team: 1 })),
    ].map(({ id, team }) => {
      const r = getRival(id);
      return { carId: r.car, name: r.name, loadout: r.loadout, personality: r.personality, ...(e.teams ? { team } : {}) };
    }),
    teams: !!e.teams,
    rivalUpgrades: tierUp,
    rivalItemLevel: e.tier,
    difficulty: e.difficulty,
    battle: e.battle,
    strikes: e.strikes,
  };
}
