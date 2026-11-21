import type { Difficulty } from "../ai/RacingAI.js";
import { EventDef } from "../data/campaign.js";
import { CARS, getCar, STARTER_CAR_IDS } from "../data/cars.js";
import { Loadout, MANUFACTURER_LOADOUTS } from "../data/equipment.js";
import { getRival, Personality, RIVALS } from "../data/rivals.js";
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
  field: "mixed" | "mirror" | "rivals";
  personality: Personality | "mixed";
  rivalTech: "stock" | "matched";
}

export function freePlayRivals(c: FreePlayChoice): RivalSpec[] {
  if (c.mode === "timeTrial") return [];
  const n = c.opponents;
  const pers = (i: number): Personality => (c.personality === "mixed" ? PERSONALITY_CYCLE[i % 4] : c.personality);
  if (c.field === "rivals") {
    // The named rivals bring their own car, loadout and personality.
    return RIVALS.slice(0, n).map((r) => ({ carId: r.car, name: r.name, loadout: r.loadout, personality: r.personality }));
  }
  // Alternate original and newer models so both turn up even in small fields.
  const firsts = CARS.filter((x) => x.id !== c.carId && STARTER_CAR_IDS.includes(x.id)).map((x) => x.id);
  const seconds = CARS.filter((x) => x.id !== c.carId && !STARTER_CAR_IDS.includes(x.id) && !x.special).map((x) => x.id);
  const others: string[] = [];
  for (let i = 0; i < Math.max(firsts.length, seconds.length); i++) others.push(...(firsts[i] ? [firsts[i]] : []), ...(seconds[i] ? [seconds[i]] : []));
  const pool = c.field === "mirror" ? [c.carId] : [...others, c.carId];
  const perMake = new Map<string, number>();
  return Array.from({ length: n }, (_, i) => {
    const carId = pool[i % pool.length];
    const make = getCar(carId).manufacturer;
    const k = perMake.get(make) ?? 0;
    perMake.set(make, k + 1);
    const list = MANUFACTURER_LOADOUTS[make];
    return { carId, name: GENERIC_NAMES[i % GENERIC_NAMES.length], loadout: list[k % list.length], personality: pers(i) };
  });
}

export function freePlayConfig(c: FreePlayChoice, playerLoadout: Loadout, upgrades: CarUpgrades): RaceConfig {
  const lv = Object.values(playerLoadout.levels ?? {});
  const avgLevel = lv.length ? lv.reduce((a, b) => a + b, 0) / lv.length : 1;
  return {
    trackId: c.trackId,
    laps: c.laps,
    playerCarId: c.carId,
    difficulty: c.difficulty,
    mode: c.mode,
    playerLoadout,
    playerUpgrades: upgrades,
    rivals: freePlayRivals(c),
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
    rivals: e.rivals.map((id) => {
      const r = getRival(id);
      return { carId: r.car, name: r.name, loadout: r.loadout, personality: r.personality };
    }),
    rivalUpgrades: tierUp,
    rivalItemLevel: e.tier,
    difficulty: e.difficulty,
    battle: e.battle,
    strikes: e.strikes,
  };
}
