import { CARS, getCar } from "../data/cars.js";
import { isCompatible, Loadout } from "../data/equipment.js";
import {
  ALL_ITEMS, CAR_UPGRADES, carUpgradePrice, CarUpgrades, getItem, isWeapon, itemUpgradePrice, MAX_LEVEL, PRICES, STARTER_ITEMS, STARTING_CREDITS, stockUpgrades, UpgradeCategory,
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
}

export interface SaveData {
  version: number;
  credits: number;
  /** Item ids owned permanently. One purchase serves every compatible car. */
  owned: string[];
  /** Upgrade level per owned item (1..5). Applies wherever the item is installed. */
  itemLevels: Record<string, number>;
  cars: Record<string, CarSave>;
  selectedCar: string;
  settings: RaceSettings;
  stats: { races: number; wins: number; takedowns: number; creditsEarned: number };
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
    selectedCar: CARS[0].id,
    settings: { laps: 5, difficulty: "standard", mode: "battleRace", field: "mixed", rivalTech: "stock" },
    stats: { races: 0, wins: 0, takedowns: 0, creditsEarned: 0 },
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
  if (typeof r.selectedCar === "string" && s.cars[r.selectedCar]) s.selectedCar = r.selectedCar;
  if (r.settings && typeof r.settings === "object") s.settings = { ...s.settings, ...r.settings };
  if (r.stats && typeof r.stats === "object") {
    for (const k of Object.keys(s.stats) as (keyof SaveData["stats"])[]) s.stats[k] = Math.max(0, Math.floor(Number(r.stats[k])) || 0);
  }
  return s;
}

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
    for (const id of [...p.weapons, ...(p.equipment ? [p.equipment] : [])]) levels[id] = this.itemLevel(id);
    return { weapons: [...p.weapons] as [string, string], equipment: p.equipment, levels };
  }

  // ---- shop
  /** Buy an item. Returns an error message, or null on success. */
  buy(id: string): string | null {
    const item = getItem(id);
    if (this.owns(id)) return `${item.name} is already owned`; // never sold twice
    const price = PRICES[id];
    if (this.data.credits < price) return `Not enough credits (${price} needed)`;
    this.data.credits -= price;
    this.data.owned.push(id);
    this.data.itemLevels[id] = 1;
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
    if (!this.data.cars[carId]) return;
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
