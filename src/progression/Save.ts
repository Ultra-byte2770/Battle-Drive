import { clearsEvent, DIVISIONS, EVENTS, eventsIn, getEvent, SPECIAL_EVENTS } from "../data/campaign.js";
import { LESSONS } from "../tutorial/Lessons.js";
import { CARS, getCar, STARTER_CAR_IDS } from "../data/cars.js";
import { TRACKS } from "../data/tracks.js";
import { isCompatible, Loadout } from "../data/equipment.js";
import {
  ALL_ITEMS, CAR_PRICES, CAR_UPGRADES, carUpgradePrice, CarUpgrades, getItem, isWeapon, itemUpgradePrice, MAX_LEVEL, PRICES, STARTER_ITEMS, STARTING_CREDITS, stockUpgrades, UpgradeCategory,
} from "./Economy.js";

export const SAVE_VERSION = 1;
export const SAVE_KEY = "battle-drive-save-v1";
export const PRESETS_PER_CAR = 5;

/** A saved loadout: two weapons and one equipment item, with a name. */
export interface Preset {
  name: string;
  weapons: [string, string];
  equipment: string | null;
}

export interface CarSave {
  upgrades: CarUpgrades;
  presets: Preset[];
  activePreset: number;
}

export interface RaceSettings {
  laps: number;
  difficulty: string;
  mode: string;
  field: string;
  rivalTech: string;
  track: string;
  opponents: number;
  rivalGear: string;
  personality: string;
  /** Free Play "Choose" field: one entry per opponent slot ("random", "rival:<id>" or "car:<id>"). */
  lineup: string[];
  /** Free Play teams: "off" or "on" (two teams), and each opponent slot's team (0 = yours). */
  teams: string;
  teamOf: number[];
}

export interface Options {
  /** 0..1 */
  volume: number;
  engineVolume: number;
  /** Camera a race starts with. */
  camera: string;
  minimap: boolean;
  /** Music volume (0..1). */
  musicVolume: number;
  /** Which soundtrack plays: the Battle Drive soundtrack, or the Secret one (once unlocked by beating ??? in a Street Race). */
  soundtrack: "battle-drive" | "secret";
  shake: boolean;
  /** Particle effects: "full", or "reduced" for slower machines. */
  effects: string;
  showFps: boolean;
  /** Action -> key / button codes. Empty = defaults. */
  bindings: Record<string, string[]>;
}

export interface EventRecord {
  cleared: boolean;
  bestPlace: number;
  bestLap: number;
  attempts: number;
}

export interface SaveData {
  version: number;
  credits: number;
  /** Item ids owned permanently. One purchase serves every compatible car. */
  owned: string[];
  /** Upgrade level per owned item (1..5). Applies wherever the item is installed. */
  itemLevels: Record<string, number>;
  cars: Record<string, CarSave>;
  /** Vehicles the player owns (the starter four plus any bought). Saves from before 1.2 have none listed: they get the starter four. */
  ownedCars: string[];
  selectedCar: string;
  settings: RaceSettings;
  stats: { races: number; wins: number; takedowns: number; creditsEarned: number };
  /** Campaign results by event id. */
  campaign: Record<string, EventRecord>;
  /** Best Time Trial lap per track: seconds and the car that set it. */
  records: Record<string, { lap: number; car: string }>;
  /** Tutorial lessons completed. */
  lessons: string[];
  /** Street Race: encounters with ???, how many Street Races since the last one, and whether it has been beaten (unlocks the Extreme Wheelie and the Secret music). */
  street: { races: number; sinceBoss: number; encounters: number; defeated: boolean };
  /** The Rho: earned by an explosive takedown while driving the Boson. */
  rhoEarned: boolean;
  /** The Nuke Phantom: earned by clearing a Championship event in the Nuke. */
  phantomEarned: boolean;
  /** Takeover: cars disabled while driving the supertruck, all-time (30 unlock the X-52). */
  truckTakedowns: number;
  options: Options;
}

/** Where the save is kept. `localStorage` in the browser; anything with the same two methods in tests. */
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const defaultPresets = (): Preset[] =>
  Array.from({ length: PRESETS_PER_CAR }, (_, i) => ({ name: `Preset ${i + 1}`, weapons: ["pulse-carbine", "precision-rifle"] as [string, string], equipment: "tractor-beam" }));

export function newSave(): SaveData {
  const cars: Record<string, CarSave> = {};
  // All four original vehicles are unlocked from the beginning.
  for (const c of CARS) cars[c.id] = { upgrades: stockUpgrades(), presets: defaultPresets(), activePreset: 0 };
  const itemLevels: Record<string, number> = {};
  for (const id of STARTER_ITEMS) itemLevels[id] = 1;
  return {
    version: SAVE_VERSION,
    credits: STARTING_CREDITS,
    owned: [...STARTER_ITEMS],
    itemLevels,
    cars,
    ownedCars: [...STARTER_CAR_IDS],
    selectedCar: CARS[0].id,
    settings: { laps: 5, difficulty: "standard", mode: "battleRace", field: "mixed", rivalTech: "stock", track: "neon-circuit", opponents: 3, rivalGear: "manufacturer", personality: "tactical", lineup: ["random", "random", "random", "random", "random"], teams: "off", teamOf: [1, 0, 1, 0, 1] },
    stats: { races: 0, wins: 0, takedowns: 0, creditsEarned: 0 },
    campaign: {},
    records: {},
    lessons: [],
    street: { races: 0, sinceBoss: 0, encounters: 0, defeated: false },
    rhoEarned: false,
    phantomEarned: false,
    truckTakedowns: 0,
    options: { volume: 0.7, engineVolume: 0.5, camera: "follow", minimap: true, shake: true, effects: "full", musicVolume: 0.6, soundtrack: "battle-drive", showFps: false, bindings: {} },
  };
}

const clampLevel = (n: unknown): number => Math.min(MAX_LEVEL, Math.max(1, Math.round(Number(n)) || 1));

/**
 * Turn arbitrary parsed JSON into a valid save: unknown items are dropped, levels are
 * clamped, missing cars / presets are filled in, illegal presets are reset. Throws only
 * when the input is not a Battle Drive save at all.
 */
export function sanitizeSave(raw: unknown): SaveData {
  if (!raw || typeof raw !== "object") throw new Error("Not a Battle Drive save file");
  const r = raw as Partial<SaveData>;
  if (typeof r.version !== "number" || typeof r.credits !== "number" || !Array.isArray(r.owned)) throw new Error("Not a Battle Drive save file");
  if (r.version > SAVE_VERSION) throw new Error("This save comes from a newer version of Battle Drive");
  const s = newSave();
  s.credits = Math.max(0, Math.floor(r.credits));
  const known = new Set(ALL_ITEMS.map((i) => i.id));
  s.owned = [...new Set([...STARTER_ITEMS, ...r.owned.filter((id) => typeof id === "string" && known.has(id))])];
  // The Ember Veil comes with the Rho.
  s.rhoEarned = r.rhoEarned === true;
  s.phantomEarned = r.phantomEarned === true;
  s.truckTakedowns = Math.max(0, Math.floor(Number(r.truckTakedowns)) || 0);
  if (s.rhoEarned && !s.owned.includes("ember-veil")) s.owned.push("ember-veil");
  if (!s.rhoEarned) s.owned = s.owned.filter((x) => x !== "ember-veil");
  // Items a Special Event unlocks are owned exactly when that event has been cleared.
  for (const e of SPECIAL_EVENTS) {
    const cleared = !!(r.campaign as Record<string, { cleared?: boolean }> | undefined)?.[e.id]?.cleared;
    for (const id of e.unlocks?.items ?? []) {
      if (cleared && !s.owned.includes(id)) s.owned.push(id);
      if (!cleared) s.owned = s.owned.filter((x) => x !== id);
    }
  }
  s.itemLevels = {};
  for (const id of s.owned) s.itemLevels[id] = clampLevel(r.itemLevels?.[id]);
  for (const c of CARS) {
    const rc = r.cars?.[c.id];
    if (!rc) continue;
    const cs = s.cars[c.id];
    for (const u of CAR_UPGRADES) cs.upgrades[u.id] = clampLevel(rc.upgrades?.[u.id]);
    if (Array.isArray(rc.presets)) {
      rc.presets.slice(0, PRESETS_PER_CAR).forEach((p, i) => {
        const candidate: Preset = {
          name: typeof p?.name === "string" && p.name.trim() ? p.name.slice(0, 24) : `Preset ${i + 1}`,
          weapons: [String(p?.weapons?.[0]), String(p?.weapons?.[1])],
          equipment: p?.equipment ? String(p.equipment) : null,
        };
        if (presetProblem(s, c.id, candidate) === null) cs.presets[i] = candidate;
        else cs.presets[i].name = candidate.name;
      });
    }
    cs.activePreset = Math.min(PRESETS_PER_CAR - 1, Math.max(0, Math.floor(Number(rc.activePreset)) || 0));
  }
  const knownCars = new Set(CARS.filter((c) => c.special !== "police").map((c) => c.id));
  if (Array.isArray(r.ownedCars)) s.ownedCars = [...new Set([...STARTER_CAR_IDS, ...r.ownedCars.filter((id) => typeof id === "string" && knownCars.has(id))])];
  if (typeof r.selectedCar === "string" && s.ownedCars.includes(r.selectedCar)) s.selectedCar = r.selectedCar;
  if (r.settings && typeof r.settings === "object") {
    // Only accept values the menus can actually offer; anything else keeps its default.
    const rs = r.settings as Partial<RaceSettings>, d = s.settings;
    const pick = <T>(v: unknown, allowed: readonly T[], def: T): T => (allowed.includes(v as T) ? (v as T) : def);
    d.laps = pick(Number(rs.laps), [1, 3, 5, 7, 10], d.laps);
    d.difficulty = pick(rs.difficulty, ["rookie", "standard", "expert", "master"], d.difficulty);
    d.mode = pick(rs.mode, ["battleRace", "race", "battle", "timeTrial", "elimination", "street", "takeover"], d.mode);
    d.field = pick(rs.field, ["mixed", "mirror", "rivals", "pick"], d.field);
    d.teams = pick(rs.teams, ["off", "on"], d.teams);
    if (Array.isArray(rs.teamOf)) for (let i = 0; i < d.teamOf.length; i++) if (rs.teamOf[i] === 0 || rs.teamOf[i] === 1) d.teamOf[i] = rs.teamOf[i];
    if (Array.isArray(rs.lineup)) {
      for (let i = 0; i < d.lineup.length; i++) {
        const v = rs.lineup[i];
        if (typeof v === "string" && /^(random|rival:[a-z0-9-]+|car:[a-z0-9-]+)$/.test(v)) d.lineup[i] = v;
      }
    }
    d.rivalTech = pick(rs.rivalTech, ["stock", "matched"], d.rivalTech);
    d.track = pick(rs.track, TRACKS.map((t) => t.id), d.track);
    d.opponents = pick(Number(rs.opponents), [1, 2, 3, 4, 5], d.opponents);
    d.personality = pick(rs.personality, ["tactical", "defensive", "aggressive", "reckless", "mixed"], d.personality);
  }
  if (r.campaign && typeof r.campaign === "object") {
    for (const e of EVENTS) {
      const rec = r.campaign[e.id];
      if (!rec || typeof rec !== "object") continue;
      s.campaign[e.id] = { cleared: !!rec.cleared, bestPlace: Math.max(1, Math.floor(Number(rec.bestPlace)) || 9), bestLap: Number(rec.bestLap) > 0 ? Number(rec.bestLap) : 0, attempts: Math.max(0, Math.floor(Number(rec.attempts)) || 0) };
    }
  }
  if (r.records && typeof r.records === "object") {
    for (const [track, rec] of Object.entries(r.records)) if (rec && Number(rec.lap) > 0) s.records[track] = { lap: Number(rec.lap), car: String(rec.car) };
  }
  if (Array.isArray(r.lessons)) s.lessons = r.lessons.filter((x) => typeof x === "string").slice(0, 32);
  if (r.options && typeof r.options === "object") {
    const o = r.options;
    s.options.volume = Math.min(1, Math.max(0, Number(o.volume ?? s.options.volume)));
    s.options.engineVolume = Math.min(1, Math.max(0, Number(o.engineVolume ?? s.options.engineVolume)));
    s.options.camera = o.camera === "full" ? "full" : "follow";
    s.options.minimap = o.minimap !== false;
    s.options.shake = o.shake !== false;
    s.options.effects = o.effects === "reduced" ? "reduced" : "full";
    s.options.musicVolume = typeof o.musicVolume === "number" && isFinite(o.musicVolume) ? Math.max(0, Math.min(1, o.musicVolume)) : 0.6;
    // (Saves from before 1.9.0 had a Secret on/off switch.)
    s.options.soundtrack = o.soundtrack === "secret" || (o as { secretMusic?: unknown }).secretMusic === true ? "secret" : "battle-drive";
    s.options.showFps = o.showFps === true;
    if (o.bindings && typeof o.bindings === "object") {
      for (const [k, v] of Object.entries(o.bindings)) if (Array.isArray(v)) s.options.bindings[k] = v.filter((c) => typeof c === "string").slice(0, 4);
    }
  }
  if (r.stats && typeof r.stats === "object") {
    for (const k of Object.keys(s.stats) as (keyof SaveData["stats"])[]) s.stats[k] = Math.max(0, Math.floor(Number(r.stats[k])) || 0);
  }
  const st = (r.street ?? {}) as Partial<SaveData["street"]>;
  const n = (x: unknown): number => (typeof x === "number" && isFinite(x) && x >= 0 ? Math.floor(x) : 0);
  s.street = { races: n(st.races), sinceBoss: n(st.sinceBoss), encounters: n(st.encounters), defeated: st.defeated === true };
  // Beating ??? unlocks the relic; keep the two in step whatever the file says.
  if (s.street.defeated && !s.ownedCars.includes("extreme-wheelie")) s.ownedCars.push("extreme-wheelie");
  if (!s.street.defeated) s.ownedCars = s.ownedCars.filter((id) => id !== "extreme-wheelie");
  // Special Event relics and the Boson (every tutorial lesson) are kept in step the same way.
  for (const [carId, earned] of relicConditions(s)) {
    if (earned && !s.ownedCars.includes(carId)) s.ownedCars.push(carId);
    if (!earned) s.ownedCars = s.ownedCars.filter((id) => id !== carId);
  }
  // Built-in supertruck systems are owned exactly when the truck is.
  for (const def of CARS) {
    const has = s.ownedCars.includes(def.id);
    for (const id of builtInItems(def)) {
      if (has && !s.owned.includes(id)) s.owned.push(id);
      if (!has) s.owned = s.owned.filter((x) => x !== id);
    }
  }
  if (!s.ownedCars.includes(s.selectedCar)) s.selectedCar = CARS[0].id;
  return s;
}

/** The items built into a car (a supertruck's systems), or none. */
export const builtInItems = (def: { fixedLoadout?: { weapons: string[]; equipment?: string } }): string[] =>
  def.fixedLoadout ? [...def.fixedLoadout.weapons, ...(def.fixedLoadout.equipment ? [def.fixedLoadout.equipment] : [])] : [];

/** Takeover: cars to disable in the supertruck (in total, over any number of rounds) to unlock the X-52. */
export const X52_TAKEDOWNS = 30;

/** Relic cars won outside the Street Race, and whether this save has earned each. */
function relicConditions(s: SaveData): [string, boolean][] {
  const out: [string, boolean][] = [
    ["boson", allLessonsDone(s)],
    ["rho", s.rhoEarned],
    ["nuke-phantom", s.phantomEarned],
    ["x-52", s.truckTakedowns >= X52_TAKEDOWNS],
  ];
  for (const e of SPECIAL_EVENTS) if (e.unlocks?.car) out.push([e.unlocks.car, !!s.campaign[e.id]?.cleared]);
  return out;
}

export const allLessonsDone = (s: SaveData): boolean => LESSONS.every((l) => s.lessons.includes(l.id));

/** Why a preset cannot be used on a car, or null when it is legal. */
export function presetProblem(save: SaveData, carId: string, p: Pick<Preset, "weapons" | "equipment">): string | null {
  const make = getCar(carId).manufacturer;
  const ids = [p.weapons[0], p.weapons[1], ...(p.equipment ? [p.equipment] : [])];
  if (p.weapons[0] === p.weapons[1]) return "The two weapon slots must hold different weapons";
  for (let i = 0; i < ids.length; i++) {
    const item = ALL_ITEMS.find((x) => x.id === ids[i]);
    if (!item) return `Unknown item ${ids[i]}`;
    if (isWeapon(item) !== i < 2) return `${item.name} does not go in that slot`;
    if (!save.owned.includes(item.id)) return `${item.name} is not owned`;
    if (!isCompatible(item, make)) return `${item.name} does not fit this manufacturer`;
  }
  return null;
}

/**
 * The player's progress. All rules that spend or grant credits live here, so the
 * UI cannot do anything the rules do not allow.
 */
export class Progress {
  data: SaveData;

  constructor(private readonly storage: SaveStorage | null) {
    this.data = newSave();
    if (storage) {
      try {
        const text = storage.getItem(SAVE_KEY);
        if (text) this.data = sanitizeSave(JSON.parse(text));
      } catch {
        // Corrupt or unreadable save: start fresh rather than crash. The bad data is left
        // in storage until the first successful write.
      }
    }
  }

  persist(): void {
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or unavailable: progress stays in memory for this session */
    }
  }

  // ---- queries
  owns(id: string): boolean {
    return this.data.owned.includes(id);
  }
  ownsCar(carId: string): boolean {
    return this.data.ownedCars.includes(carId);
  }
  itemLevel(id: string): number {
    return this.data.itemLevels[id] ?? 1;
  }
  car(carId: string): CarSave {
    return this.data.cars[carId];
  }
  activePreset(carId: string): Preset {
    const c = this.car(carId);
    return c.presets[c.activePreset];
  }
  /** The loadout a car takes into a race: its active preset, with each item's upgrade level. */
  loadoutFor(carId: string): Loadout {
    const p = this.activePreset(carId);
    const levels: Record<string, number> = {};
    const fixed = getCar(carId).fixedLoadout;
    for (const id of [...p.weapons, ...(p.equipment ? [p.equipment] : []), ...(fixed ? builtInItems(getCar(carId)) : [])]) levels[id] = this.itemLevel(id);
    return { weapons: [...p.weapons] as [string, string], equipment: p.equipment, levels };
  }

  // ---- shop
  /** Buy an item. Returns an error message, or null on success. */
  buy(id: string): string | null {
    const item = getItem(id);
    if (this.owns(id)) return `${item.name} is already owned`; // never sold twice
    const price = PRICES[id];
    if (price === undefined) return `${item.name} is not for sale`;
    if (this.data.credits < price) return `Not enough credits (${price} needed)`;
    this.data.credits -= price;
    this.data.owned.push(id);
    this.data.itemLevels[id] = 1;
    this.persist();
    return null;
  }

  // ---- Street Race

  /** Chance that ??? turns up in a Street Race; a fourth race without it guarantees it. */
  static readonly BOSS_CHANCE = 0.3;
  static readonly BOSS_PITY = 3;

  /** Roll whether ??? appears in the next Street Race. */
  rollBoss(rng: () => number = Math.random): boolean {
    return this.data.street.sinceBoss >= Progress.BOSS_PITY || rng() < Progress.BOSS_CHANCE;
  }

  /** Whether the Extreme Wheelie and the Secret music are unlocked. */
  get secretUnlocked(): boolean {
    return this.data.street.defeated;
  }

  /**
   * Record a finished Street Race (counts towards the guaranteed encounter).
   */
  recordStreet(bossAppeared: boolean): void {
    const st = this.data.street;
    st.races++;
    st.sinceBoss = bossAppeared ? 0 : st.sinceBoss + 1;
    if (bossAppeared) st.encounters++;
    this.persist();
  }

  /** ??? beaten by the player. Returns true the first time (the relic and the music unlock). */
  defeatBoss(): boolean {
    const st = this.data.street;
    if (st.defeated) return false;
    st.defeated = true;
    if (!this.data.ownedCars.includes("extreme-wheelie")) this.data.ownedCars.push("extreme-wheelie");
    this.persist();
    return true;
  }

  /** Buy a vehicle. It is selected straight away. Returns an error message, or null on success. */
  buyCar(carId: string): string | null {
    const def = getCar(carId);
    if (this.ownsCar(carId)) return `${def.name} is already in your garage`;
    const price = CAR_PRICES[carId];
    if (price === undefined) return `${def.name} is not for sale`;
    if (this.data.credits < price) return `Not enough credits (${price.toLocaleString("en-US")} needed)`;
    this.data.credits -= price;
    this.data.ownedCars.push(carId);
    this.data.selectedCar = carId;
    // A supertruck's built-in systems come with it (and upgrade like any item).
    for (const id of builtInItems(def)) if (!this.owns(id)) {
      this.data.owned.push(id);
      this.data.itemLevels[id] = 1;
    }
    this.persist();
    return null;
  }

  // ---- upgrades
  upgradeItem(id: string): string | null {
    const item = getItem(id);
    if (!this.owns(id)) return `${item.name} is not owned`;
    const level = this.itemLevel(id);
    if (level >= MAX_LEVEL) return `${item.name} is already Level ${MAX_LEVEL}`;
    const price = itemUpgradePrice(item, level);
    if (this.data.credits < price) return `Not enough credits (${price} needed)`;
    this.data.credits -= price;
    this.data.itemLevels[id] = level + 1;
    this.persist();
    return null;
  }

  upgradeCar(carId: string, category: UpgradeCategory): string | null {
    if (!this.ownsCar(carId)) return `Buy the ${getCar(carId).name} first`;
    const up = this.car(carId).upgrades;
    const level = up[category];
    if (level >= MAX_LEVEL) return `Already Level ${MAX_LEVEL}`;
    const price = carUpgradePrice(level);
    if (this.data.credits < price) return `Not enough credits (${price} needed)`;
    this.data.credits -= price;
    up[category] = level + 1;
    this.persist();
    return null;
  }

  // ---- presets
  selectCar(carId: string): void {
    if (!this.data.cars[carId] || !this.ownsCar(carId)) return;
    this.data.selectedCar = carId;
    this.persist();
  }

  selectPreset(carId: string, index: number): void {
    if (index < 0 || index >= PRESETS_PER_CAR) return;
    this.car(carId).activePreset = index;
    this.persist();
  }

  /** Install an item into a slot of a preset (slot 0/1 = weapons, 2 = equipment; id null clears equipment). */
  install(carId: string, presetIndex: number, slot: 0 | 1 | 2, id: string | null): string | null {
    const p = this.car(carId).presets[presetIndex];
    const next: Preset = { name: p.name, weapons: [...p.weapons] as [string, string], equipment: p.equipment };
    if (slot === 2) next.equipment = id;
    else {
      if (!id) return "A weapon slot cannot be empty";
      // Installing the weapon that sits in the other slot swaps the two.
      if (next.weapons[1 - slot] === id) next.weapons[1 - slot] = next.weapons[slot];
      next.weapons[slot] = id;
    }
    const problem = presetProblem(this.data, carId, next);
    if (problem) return problem;
    this.car(carId).presets[presetIndex] = next; // no installation fee
    this.persist();
    return null;
  }

  renamePreset(carId: string, index: number, name: string): void {
    const clean = name.trim().slice(0, 24);
    if (!clean) return;
    this.car(carId).presets[index].name = clean;
    this.persist();
  }

  duplicatePreset(carId: string, from: number, to: number): string | null {
    if (from === to) return "Choose a different slot";
    const c = this.car(carId);
    const src = c.presets[from];
    c.presets[to] = { name: (src.name + " copy").slice(0, 24), weapons: [...src.weapons] as [string, string], equipment: src.equipment };
    this.persist();
    return null;
  }

  // ---- rewards
  addCredits(amount: number): void {
    this.data.credits += Math.max(0, Math.round(amount));
    this.data.stats.creditsEarned += Math.max(0, Math.round(amount));
  }

  // ---- campaign
  /** Events cleared in a division. */
  clearedIn(divisionId: string): number {
    return eventsIn(divisionId).filter((e) => this.data.campaign[e.id]?.cleared).length;
  }

  /** A division opens once enough events of the one before it are cleared. */
  divisionUnlocked(divisionId: string): boolean {
    const i = DIVISIONS.findIndex((d) => d.id === divisionId);
    if (i <= 0) return true;
    return this.clearedIn(DIVISIONS[i - 1].id) >= DIVISIONS[i].needs;
  }

  /**
   * Record a campaign result. Returns the first-clear bonus paid (0 if the event was
   * already cleared or was not cleared this time). Replays never pay the bonus again.
   */
  recordEvent(eventId: string, result: { finished: boolean; place: number; bestLap: number; teamWon?: boolean }): number {
    const e = getEvent(eventId);
    const rec = (this.data.campaign[eventId] ??= { cleared: false, bestPlace: 9, bestLap: 0, attempts: 0 });
    rec.attempts++;
    if (result.finished) {
      rec.bestPlace = Math.min(rec.bestPlace, result.place);
      if (result.bestLap > 0 && (rec.bestLap === 0 || result.bestLap < rec.bestLap)) rec.bestLap = result.bestLap;
    }
    let bonus = 0;
    if (!rec.cleared && clearsEvent(e, result)) {
      rec.cleared = true;
      bonus = e.firstClear;
      this.addCredits(bonus);
    }
    return bonus;
  }

  /** Keep the best Time Trial lap for a track. Returns true when it is a new record. */
  recordLap(trackId: string, lap: number, carId: string): boolean {
    if (!(lap > 0)) return false;
    const cur = this.data.records[trackId];
    if (cur && cur.lap <= lap) return false;
    this.data.records[trackId] = { lap, car: carId };
    return true;
  }

  /** Mark a lesson done. Returns true when this completes the tutorial for the first time (the Boson unlocks). */
  completeLesson(id: string): boolean {
    const before = allLessonsDone(this.data);
    if (!this.data.lessons.includes(id)) this.data.lessons.push(id);
    const unlocked = !before && allLessonsDone(this.data);
    if (unlocked && !this.data.ownedCars.includes("boson")) this.data.ownedCars.push("boson");
    this.persist();
    return unlocked;
  }

  /**
   * The Rho: an explosive takedown while driving the Boson. Unlocks the car and the Ember Veil,
   * and sets up its first preset (Proximity Mine, Rocket Launcher, Ember Veil) as far as the
   * player owns those. Returns true the first time.
   */
  earnRho(): boolean {
    const d = this.data;
    if (d.rhoEarned) return false;
    d.rhoEarned = true;
    if (!d.ownedCars.includes("rho")) d.ownedCars.push("rho");
    if (!this.owns("ember-veil")) {
      d.owned.push("ember-veil");
      d.itemLevels["ember-veil"] = 1;
    }
    const p = d.cars["rho"].presets[0];
    const want = ["proximity-mine", "rocket-launcher"].filter((id) => this.owns(id));
    const weapons = [...want, ...p.weapons.filter((w) => !want.includes(w))].slice(0, 2) as [string, string];
    const candidate = { name: "Demolition", weapons, equipment: "ember-veil" };
    if (presetProblem(d, "rho", candidate) === null) Object.assign(p, candidate);
    this.persist();
    return true;
  }

  /** Give a car outright (relic unlocks), with its built-in systems. */
  private grantCar(carId: string): void {
    const d = this.data;
    if (!d.ownedCars.includes(carId)) d.ownedCars.push(carId);
    for (const id of builtInItems(getCar(carId))) if (!this.owns(id)) {
      d.owned.push(id);
      d.itemLevels[id] = 1;
    }
  }

  /** Nuke Phantom: a Championship event cleared in the Nuke. True the first time. */
  earnPhantom(): boolean {
    const d = this.data;
    if (d.phantomEarned) return false;
    d.phantomEarned = true;
    this.grantCar("nuke-phantom");
    this.persist();
    return true;
  }

  /** Takeover: one more car disabled from the supertruck. True when this one unlocks the X-52. */
  addTruckTakedown(): boolean {
    const d = this.data;
    d.truckTakedowns++;
    const now = d.truckTakedowns >= X52_TAKEDOWNS && !d.ownedCars.includes("x-52");
    if (now) this.grantCar("x-52");
    this.persist();
    return now;
  }

  /**
   * Special Events: grant what the event unlocks (car and items). Returns the names of
   * what was new, for the results screen.
   */
  grantUnlocks(eventId: string): string[] {
    const e = getEvent(eventId);
    const got: string[] = [];
    if (e.unlocks?.car && !this.data.ownedCars.includes(e.unlocks.car)) {
      this.data.ownedCars.push(e.unlocks.car);
      got.push(getCar(e.unlocks.car).name);
    }
    for (const id of e.unlocks?.items ?? []) {
      if (this.owns(id)) continue;
      this.data.owned.push(id);
      this.data.itemLevels[id] = 1;
      got.push(getItem(id).name);
    }
    // A newly won car comes with its own systems in its first preset (if the event gave them).
    const carId = e.unlocks?.car;
    if (carId && got.includes(getCar(carId).name) && e.unlocks?.items?.length === 3) {
      const [w0, w1, eq] = e.unlocks.items;
      const p = this.data.cars[carId].presets[0];
      const candidate = { name: "Prototype", weapons: [w0, w1] as [string, string], equipment: eq };
      if (presetProblem(this.data, carId, candidate) === null) Object.assign(p, candidate);
    }
    this.persist();
    return got;
  }

  // ---- export / import
  exportText(): string {
    return JSON.stringify(this.data, null, 2);
  }

  /** Replace the current progress with an exported save. Returns an error message, or null on success. */
  importText(text: string): string | null {
    try {
      this.data = sanitizeSave(JSON.parse(text));
    } catch (e) {
      return e instanceof SyntaxError ? "That is not valid save data" : (e as Error).message;
    }
    this.persist();
    return null;
  }

  reset(): void {
    this.data = newSave();
    this.persist();
  }
}
