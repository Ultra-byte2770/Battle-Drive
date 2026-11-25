import type { Difficulty } from "../ai/RacingAI.js";
import type { GameMode } from "../race/Race.js";

export interface DivisionDef {
  id: string;
  name: string;
  blurb: string;
  /** Events of the previous division that must be cleared before this one opens. */
  needs: number;
}

export interface EventDef {
  id: string;
  division: string;
  name: string;
  blurb: string;
  track: string;
  mode: GameMode;
  laps: number;
  difficulty: Difficulty;
  /** Rival ids (three for races and battles, none for time trials). */
  rivals: string[];
  /** Upgrade level of the rivals' cars and items (1..5). */
  tier: number;
  /** Cleared by finishing at or above this place... */
  clearPlace?: number;
  /** ...or, for time trials, by a best lap at or under this many seconds. */
  targetLap?: number;
  /** One-time credits for the first clear. Replays still pay ordinary race rewards. */
  firstClear: number;
  battle?: { takedowns: number; seconds: number };
  /** Elimination: disables allowed before a car is out (default 3). */
  strikes?: number;
  /** Team Series: the event is run as two teams; `allies` drive for the player's team. */
  teams?: boolean;
  allies?: string[];
  /** Special Events: what the first clear unlocks for good. */
  unlocks?: { car?: string; items?: string[] };
}

export const DIVISIONS: DivisionDef[] = [
  { id: "rookie", name: "Rookie Division", blurb: "Learn the circuits. Rookie drivers, stock machinery.", needs: 0 },
  { id: "combat", name: "Combat Division", blurb: "Weapons free. Standard drivers; tuned cars from the third event.", needs: 3 },
  { id: "advanced", name: "Advanced Division", blurb: "Expert drivers, upgraded hardware, longer events.", needs: 3 },
  { id: "championship", name: "Championship", blurb: "Master drivers in fully developed cars.", needs: 3 },
  { id: "teams", name: "Team Series", blurb: "Two even teams of master drivers. Your team wins, or nobody does.", needs: 3 },
];

export const EVENTS: EventDef[] = [
  // ---------------------------------------------------------------- Rookie
  { id: "r1", division: "rookie", name: "First Lights", blurb: "A clean race to learn Neon Circuit.", track: "neon-circuit", mode: "race", laps: 3, difficulty: "rookie", rivals: ["bulwark", "riot", "blitz"], tier: 1, clearPlace: 3, firstClear: 100 },
  { id: "r2", division: "rookie", name: "Live Fire", blurb: "Same circuit, weapons enabled.", track: "neon-circuit", mode: "battleRace", laps: 3, difficulty: "rookie", rivals: ["bulwark", "cipher", "blitz"], tier: 1, clearPlace: 3, firstClear: 100 },
  { id: "r3", division: "rookie", name: "Against the Clock", blurb: "Lap Switchback in 33 seconds or less.", track: "switchback", mode: "timeTrial", laps: 3, difficulty: "rookie", rivals: [], tier: 1, targetLap: 33, firstClear: 100 },
  { id: "r5", division: "rookie", name: "Last Car Rolling", blurb: "Elimination: the last car across the line each lap is out.", track: "neon-circuit", mode: "elimination", laps: 4, difficulty: "rookie", rivals: ["bulwark", "riot", "blitz", "cipher"], tier: 1, clearPlace: 3, firstClear: 125 },
  { id: "r4", division: "rookie", name: "Rookie Cup", blurb: "Battle Race on the long straights of Velocity Run.", track: "velocity-run", mode: "battleRace", laps: 4, difficulty: "rookie", rivals: ["vector", "riot", "bulwark"], tier: 1, clearPlace: 3, firstClear: 150 },
  // ---------------------------------------------------------------- Combat
  { id: "c1", division: "combat", name: "Close Quarters", blurb: "Hairpins and Flamethrowers.", track: "switchback", mode: "battleRace", laps: 5, difficulty: "standard", rivals: ["riot", "blitz", "bulwark"], tier: 1, clearPlace: 3, firstClear: 125 },
  { id: "c2", division: "combat", name: "Arena", blurb: "Battle: first to 6 takedowns, or the best score after 4 minutes.", track: "neon-circuit", mode: "battle", laps: 99, difficulty: "standard", rivals: ["blitz", "riot", "cipher"], tier: 1, clearPlace: 3, firstClear: 125, battle: { takedowns: 6, seconds: 240 } },
  { id: "c3", division: "combat", name: "Iron Crossing", blurb: "Figure-eight with an overpass.", track: "ironworks", mode: "battleRace", laps: 5, difficulty: "standard", rivals: ["bulwark", "specter", "vector"], tier: 2, clearPlace: 3, firstClear: 125 },
  { id: "c5", division: "combat", name: "Knockout", blurb: "Six-car Elimination through the hairpins of Switchback.", track: "switchback", mode: "elimination", laps: 5, difficulty: "standard", rivals: ["riot", "blitz", "bulwark", "cipher", "vector"], tier: 1, clearPlace: 3, firstClear: 150 },
  { id: "c4", division: "combat", name: "Combat Cup", blurb: "Five laps of Apex Circuit against the best of the division.", track: "apex-circuit", mode: "battleRace", laps: 5, difficulty: "standard", rivals: ["cipher", "blitz", "specter"], tier: 2, clearPlace: 3, firstClear: 150 },
  // -------------------------------------------------------------- Advanced
  { id: "a1", division: "advanced", name: "Flat Out", blurb: "No weapons. Pure speed on Velocity Run.", track: "velocity-run", mode: "race", laps: 5, difficulty: "expert", rivals: ["vector", "blitz", "riot"], tier: 2, clearPlace: 3, firstClear: 150 },
  { id: "a2", division: "advanced", name: "Foundry Brawl", blurb: "Battle on Ironworks: first to 8 takedowns, or five minutes.", track: "ironworks", mode: "battle", laps: 99, difficulty: "expert", rivals: ["riot", "bulwark", "cipher"], tier: 2, clearPlace: 2, firstClear: 150, battle: { takedowns: 8, seconds: 300 } },
  { id: "a3", division: "advanced", name: "Qualifying Lap", blurb: "Lap Apex Circuit in 42.5 seconds or less.", track: "apex-circuit", mode: "timeTrial", laps: 4, difficulty: "expert", rivals: [], tier: 2, targetLap: 42.5, firstClear: 150 },
  { id: "a5", division: "advanced", name: "Attrition", blurb: "Six-car Elimination at full speed on Velocity Run.", track: "velocity-run", mode: "elimination", laps: 5, difficulty: "expert", rivals: ["vector", "blitz", "riot", "specter", "cipher"], tier: 2, clearPlace: 3, firstClear: 175 },
  { id: "a4", division: "advanced", name: "Advanced Cup", blurb: "Six laps of Switchback with expert drivers.", track: "switchback", mode: "battleRace", laps: 6, difficulty: "expert", rivals: ["specter", "vector", "cipher"], tier: 3, clearPlace: 3, firstClear: 175 },
  // ---------------------------------------------------------- Championship
  { id: "x1", division: "championship", name: "Opening Round", blurb: "Back to Neon Circuit, against masters.", track: "neon-circuit", mode: "battleRace", laps: 5, difficulty: "master", rivals: ["blitz", "bulwark", "cipher"], tier: 3, clearPlace: 3, firstClear: 175 },
  { id: "x2", division: "championship", name: "Speed Trap", blurb: "Velocity Run with fully upgraded rivals.", track: "velocity-run", mode: "battleRace", laps: 5, difficulty: "master", rivals: ["vector", "specter", "riot"], tier: 3, clearPlace: 3, firstClear: 175 },
  { id: "x3", division: "championship", name: "Iron Crown", blurb: "Ironworks, masters, everything they have.", track: "ironworks", mode: "battleRace", laps: 5, difficulty: "master", rivals: ["cipher", "riot", "bulwark"], tier: 4, clearPlace: 3, firstClear: 175 },
  { id: "x5", division: "championship", name: "Sudden Death", blurb: "Elimination over the Ironworks overpass. Two strikes and you are out.", track: "ironworks", mode: "elimination", laps: 5, difficulty: "master", rivals: ["cipher", "riot", "bulwark", "specter", "vector"], tier: 4, clearPlace: 4, strikes: 2, firstClear: 200 },
  { id: "x4", division: "championship", name: "Grand Final", blurb: "Seven laps of Apex Circuit for the title.", track: "apex-circuit", mode: "battleRace", laps: 7, difficulty: "master", rivals: ["vector", "specter", "blitz"], tier: 4, clearPlace: 3, firstClear: 200 },
  // ---------------------------------------------------------- Team Series
  // Even teams. No company has cars on both sides (Independents belong to no company; every
  // Relic is one company). Your own car is your choice.
  { id: "t1", division: "teams", name: "Tag Team", blurb: "Two against two, no weapons. Blitz's Razorvolt drives with you against Vantage's Riot and Viper. The first car home wins it for its team.", track: "neon-circuit", mode: "race", laps: 4, difficulty: "master", rivals: ["riot", "viper"], allies: ["blitz"], teams: true, tier: 3, firstClear: 225 },
  { id: "t2", division: "teams", name: "Crossfire", blurb: "Parallax (Cipher and Specter) with you against Bastion's Bulwark and Halberd, with Frost's Whiteout on their side. First car home wins.", track: "velocity-run", mode: "battleRace", laps: 5, difficulty: "master", rivals: ["bulwark", "halberd", "frost"], allies: ["cipher", "specter"], teams: true, tier: 3, firstClear: 225 },
  { id: "t3", division: "teams", name: "Relic Siege", blurb: "Bastion's Bulwark and Halberd hold the line with you against three Relics: Ember's Rho, Quark's Boson and the Rev-9 prototype.", track: "ironworks", mode: "battle", laps: 99, difficulty: "master", rivals: ["ember", "quark", "rev9"], allies: ["bulwark", "halberd"], teams: true, tier: 3, firstClear: 250, battle: { takedowns: 15, seconds: 300 } },
  { id: "t4", division: "teams", name: "Last Team Standing", blurb: "Elimination for teams: the last car across the line each lap is out, and so is any car disabled twice. Riot and Specter ride with you; knock out Bastion's Bulwark and Halberd, and Aurum's Goldveil.", track: "apex-circuit", mode: "elimination", laps: 5, difficulty: "master", rivals: ["bulwark", "halberd", "aurum"], allies: ["riot", "specter"], teams: true, tier: 4, strikes: 2, firstClear: 250 },
  { id: "t5", division: "teams", name: "Grand Convoy", blurb: "The finale: Ember and Quark bring the Relics to your side against Redline's works team and Hauler's Freewheel supertruck.", track: "ironworks", mode: "battleRace", laps: 6, difficulty: "master", rivals: ["blitz", "vector", "hauler"], allies: ["ember", "quark"], teams: true, tier: 3, firstClear: 300 },
];

/** Special Events: one-off challenges outside the divisions. Always open; each unlocks something. */
export const SPECIAL_DIVISION = "special";
export const SPECIAL_EVENTS: EventDef[] = [
  {
    id: "s-rev9", division: SPECIAL_DIVISION, name: "Prototype: Rev-9",
    blurb: "One on one against Relic's new prototype on the long straights of Velocity Run. It carries the first Relic weapons and fires side thrusters to dodge. First to 5 takedowns, or the better score after 4 minutes.",
    track: "velocity-run", mode: "battle", laps: 99, difficulty: "master", rivals: ["rev9"], tier: 3, clearPlace: 1, firstClear: 400,
    battle: { takedowns: 5, seconds: 240 },
    unlocks: { car: "rev-9", items: ["null-lance", "phase-mine", "echo-cloak"] },
  },
];
EVENTS.push(...SPECIAL_EVENTS);

export const getEvent = (id: string): EventDef => {
  const e = EVENTS.find((e) => e.id === id);
  if (!e) throw new Error(`Unknown event: ${id}`);
  return e;
};

export const eventsIn = (divisionId: string): EventDef[] => EVENTS.filter((e) => e.division === divisionId);

/** Did this result clear the event? */
export function clearsEvent(e: EventDef, result: { finished: boolean; place: number; bestLap: number; teamWon?: boolean }): boolean {
  if (!result.finished) return false;
  // Team events: your team has to win; where you finish yourself does not matter.
  if (e.teams) return result.teamWon === true;
  if (e.targetLap !== undefined) return result.bestLap <= e.targetLap;
  return result.place <= (e.clearPlace ?? 3);
}
