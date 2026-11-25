import type { CarStats } from "../data/cars.js";
import { EQUIPMENT, EquipmentDef } from "../data/equipment.js";
import { WeaponDef, WEAPONS } from "../data/weapons.js";

/** Everything that can be owned, installed and upgraded: weapons and equipment alike. */
export type ItemDef = WeaponDef | EquipmentDef;
export const isWeapon = (i: ItemDef): i is WeaponDef => "lockTime" in i;

export const ALL_ITEMS: ItemDef[] = [...WEAPONS, ...EQUIPMENT];
export const getItem = (id: string): ItemDef => {
  const i = ALL_ITEMS.find((i) => i.id === id);
  if (!i) throw new Error(`Unknown item: ${id}`);
  return i;
};

/** Owned from the start, so the core Tractor Beam + weapon play is available immediately. */
export const STARTER_ITEMS = ["pulse-carbine", "precision-rifle", "tractor-beam"];
export const STARTING_CREDITS = 500;

/**
 * Shop prices in credits. A purchase is permanent and covers every compatible car:
 * no duplicate copies, no installation fee, no ammunition, no maintenance.
 */
export const PRICES: Record<string, number> = {
  // generic weapons
  "pulse-carbine": 0, "precision-rifle": 0, scattergun: 300, "vulcan-cannon": 450, "proximity-mine": 350,
  "timed-charge": 400, "shock-pulse": 450, "rocket-launcher": 600, railgun: 900,
  // generic equipment
  "tractor-beam": 0, overdrive: 300, "active-suspension": 300, "dynamic-gearing": 300,
  "standard-barrier": 450, "signal-jammer": 400, "energy-disruptor": 450,
  // Redline
  "razor-darts": 700, "vector-field": 750, "boost-core": 800,
  // Bastion
  "emp-pulse": 850, "sensor-mine": 600, "barrier-grid": 900,
  // Vantage
  flamethrower: 850, decimator: 1100, "snare-lance": 650, "spike-strip": 550, "oil-slick": 500, "grappling-hook": 900,
  // Parallax
  "gravity-well": 950, "displacement-pulse": 700, "holo-decoy": 800, "phase-shield": 950,
};

/**
 * Vehicles sold in the garage. The original four (STARTER_CAR_IDS) are free and owned
 * from the start. A bought car is kept for good and gets its own upgrades and presets.
 */
export const CAR_PRICES: Record<string, number> = {
  freewheel: 3600,
  nuke: 3000,
  valiant: 2400,
  nightglass: 2600,
  venomstrike: 2800,
  infernova: 3000,
  whiteout: 3200,
  goldveil: 3400,
};

export const MAX_LEVEL = 5;

// ------------------------------------------------------------------ vehicle upgrades
export type UpgradeCategory = "topSpeed" | "acceleration" | "braking" | "handling" | "stability" | "armor";

export interface UpgradeDef {
  id: UpgradeCategory;
  label: string;
  /** Car stat this category improves. */
  stat: keyof CarStats;
  /** Total improvement at Level 5, as a fraction of the Level 1 base value. */
  maxGain: number;
}

export const CAR_UPGRADES: UpgradeDef[] = [
  { id: "topSpeed", label: "Top Speed", stat: "topSpeed", maxGain: 0.12 },
  { id: "acceleration", label: "Acceleration", stat: "acceleration", maxGain: 0.2 },
  { id: "braking", label: "Braking", stat: "braking", maxGain: 0.16 },
  { id: "handling", label: "Handling", stat: "handling", maxGain: 0.16 },
  { id: "stability", label: "Stability", stat: "stability", maxGain: 0.2 },
  { id: "armor", label: "Armor", stat: "health", maxGain: 0.2 },
];

/** Level per category (1..5). Each vehicle has its own set. */
export type CarUpgrades = Record<UpgradeCategory, number>;
export const stockUpgrades = (): CarUpgrades => ({ topSpeed: 1, acceleration: 1, braking: 1, handling: 1, stability: 1, armor: 1 });

/** Price of going from `level` to `level + 1`. */
export const CAR_UPGRADE_PRICES = [150, 300, 500, 750];
export const carUpgradePrice = (level: number): number => CAR_UPGRADE_PRICES[level - 1];

/** Additive percentage relative to the Level 1 base: Level 5 = base * (1 + maxGain). */
export const upgradeMultiplier = (maxGain: number, level: number): number => 1 + (maxGain * (level - 1)) / (MAX_LEVEL - 1);

/** A car's statistics with its upgrades applied. Mass and energy capacity never change. */
export function upgradedStats(base: CarStats, up: CarUpgrades | undefined): CarStats {
  const out = { ...base };
  if (!up) return out;
  for (const u of CAR_UPGRADES) out[u.stat] = base[u.stat] * upgradeMultiplier(u.maxGain, up[u.id]);
  return out;
}

// --------------------------------------------------------------------- item upgrades
/**
 * Every item has one linear Level 1-5 path that improves a single headline property.
 * The level belongs to the item, so it applies on every car the item is installed on.
 */
export interface ItemUpgrade {
  /** What improves, for the garage. */
  label: string;
  /** Total improvement at Level 5 (fraction of the Level 1 value). */
  maxGain: number;
  /** Level 1 value of that property. */
  base: number;
  unit: string;
}

export function itemUpgrade(item: ItemDef): ItemUpgrade {
  if (isWeapon(item)) {
    if (item.field) return { label: "Field pull", maxGain: 0.24, base: item.field.pull, unit: "" };
    if (item.phase) return { label: "Phase time", maxGain: 0.32, base: item.phase.seconds, unit: " s" };
    if (item.kind === "ray") return { label: "Range", maxGain: 0.24, base: item.range, unit: " m" };
    if (item.damage > 0) return { label: item.continuous ? "Damage per second" : item.rays > 1 ? "Damage per ray" : "Damage", maxGain: 0.2, base: item.damage, unit: " HP" };
    return { label: "Effect duration", maxGain: 0.32, base: item.inflicts!.seconds, unit: " s" };
  }
  switch (item.kind) {
    case "tractor":
    case "grapple":
      return { label: "Pull strength", maxGain: 0.24, base: item.pull!, unit: "" };
    case "shield":
      return { label: "Shield durability", maxGain: 0.32, base: item.shieldHp!, unit: " HP" };
    case "disruptor":
      return { label: "Energy drain", maxGain: 0.32, base: item.drain!, unit: "" };
    default:
      return { label: "Duration", maxGain: item.kind === "phase" ? 0.2 : 0.32, base: item.duration!, unit: " s" };
  }
}

export const itemValueAt = (item: ItemDef, level: number): number => {
  const u = itemUpgrade(item);
  return u.base * upgradeMultiplier(u.maxGain, level);
};

/** Price of going from `level` to `level + 1`: scales with what the item is worth. */
export function itemUpgradePrice(item: ItemDef, level: number): number {
  // Relic items are never sold; they upgrade like the dearest exclusives.
  const worth = Math.max(300, PRICES[item.id] ?? (item.manufacturer === "relic" ? 1000 : 300));
  return Math.round((worth * [0.3, 0.5, 0.75, 1.0][level - 1]) / 10) * 10;
}

const weaponCache = new Map<string, WeaponDef>();
const equipCache = new Map<string, EquipmentDef>();

/** The weapon definition as it performs at a given upgrade level. Level 1 is the definition itself. */
export function weaponAtLevel(def: WeaponDef, level: number): WeaponDef {
  if (level <= 1) return def;
  const key = def.id + "@" + level;
  let out = weaponCache.get(key);
  if (!out) {
    const v = itemValueAt(def, level);
    out = { ...def };
    if (def.field) out.field = { ...def.field, pull: v };
    else if (def.phase) out.phase = { seconds: v };
    else if (def.kind === "ray") out.range = v;
    else if (def.damage > 0) out.damage = v;
    else out.inflicts = { ...def.inflicts!, seconds: v };
    weaponCache.set(key, out);
  }
  return out;
}

export function equipmentAtLevel(def: EquipmentDef, level: number): EquipmentDef {
  if (level <= 1) return def;
  const key = def.id + "@" + level;
  let out = equipCache.get(key);
  if (!out) {
    const v = itemValueAt(def, level);
    out = { ...def };
    if (def.kind === "tractor" || def.kind === "grapple") out.pull = v;
    else if (def.kind === "shield") out.shieldHp = v;
    else if (def.kind === "disruptor") out.drain = v;
    else out.duration = v;
    equipCache.set(key, out);
  }
  return out;
}
