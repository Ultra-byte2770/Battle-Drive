/** Data-driven equipment definitions (generic items; manufacturer items arrive in Milestone 5). */

export type EquipmentKind = "tractor" | "boost" | "shield" | "jammer" | "disruptor" | "grapple" | "decoy" | "phase" | "cloak" | "veil" | "tow";

export interface EquipmentDef {
  id: string;
  name: string;
  kind: EquipmentKind;
  manufacturer: string | null;
  /** Energy on activation. */
  energy: number;
  /** Energy per second while held (Tractor Beam). */
  energyPerSecond?: number;
  cooldown: number;
  /** Effect duration, seconds. */
  duration?: number;
  /** Boosts: which stats, and by how much (0.2 = +20%). */
  boosts?: { stat: "boostSpeed" | "boostHandling" | "boostAccel"; amount: number }[];
  /** Shields: fraction of knockback that still gets through (default 0.8). */
  knockbackTaken?: number;
  /** Grappling Hook: flight speed of the hook, m/s. */
  hookSpeed?: number;
  /** Shield durability. */
  shieldHp?: number;
  /** Reach in metres (tractor range, jammer radius, disruptor range). */
  range?: number;
  /** Targeting half-angle for targeted equipment, radians. */
  cone?: number;
  /** Tractor: pull impulse per second (before the target's mass and stability). */
  pull?: number;
  /** Tractor: pull fades to zero at this separation so it does not cause a collision by itself. */
  safeDistance?: number;
  /** Disruptor: energy removed from the target. */
  drain?: number;
  blurb: string;
}

/** Equipment that keeps its own target lock (shown with a cyan marker). */
export const isTargeted = (e: EquipmentDef): boolean => e.kind === "tractor" || e.kind === "disruptor" || e.kind === "grapple";

const DEG = Math.PI / 180;

export const EQUIPMENT: EquipmentDef[] = [
  {
    id: "tractor-beam", name: "Tractor Beam", kind: "tractor", manufacturer: null,
    energy: 5, energyPerSecond: 8, cooldown: 5, range: 25, cone: 35 * DEG, pull: 13, safeDistance: 6.5,
    blurb: "Hold to drag one car into weapon range.",
  },
  {
    id: "overdrive", name: "Overdrive", kind: "boost", manufacturer: null,
    energy: 20, cooldown: 7, duration: 3, boosts: [{ stat: "boostSpeed", amount: 0.2 }],
    blurb: "+20% top speed for 3 s.",
  },
  {
    id: "active-suspension", name: "Active Suspension", kind: "boost", manufacturer: null,
    energy: 15, cooldown: 6, duration: 4, boosts: [{ stat: "boostHandling", amount: 0.35 }],
    blurb: "+35% lateral performance for 4 s.",
  },
  {
    id: "dynamic-gearing", name: "Dynamic Gearing", kind: "boost", manufacturer: null,
    energy: 15, cooldown: 6, duration: 4, boosts: [{ stat: "boostAccel", amount: 0.3 }],
    blurb: "+30% acceleration for 4 s.",
  },
  {
    id: "standard-barrier", name: "Standard Barrier", kind: "shield", manufacturer: null,
    energy: 20, cooldown: 9, duration: 4, shieldHp: 35,
    blurb: "35 shield HP for up to 4 s.",
  },
  {
    id: "signal-jammer", name: "Signal Jammer", kind: "jammer", manufacturer: null,
    energy: 20, cooldown: 7, duration: 1.5, range: 10,
    blurb: "Breaks target locks within 10 m for 1.5 s.",
  },
  {
    id: "energy-disruptor", name: "Energy Disruptor", kind: "disruptor", manufacturer: null,
    energy: 18, cooldown: 5, range: 22, cone: 30 * DEG, drain: 25,
    blurb: "Drains 25 energy and destroys shields.",
  },
  // ---- Redline Dynamics
  {
    id: "boost-core", name: "Boost Core", kind: "boost", manufacturer: "redline",
    energy: 25, cooldown: 8, duration: 2.5, boosts: [{ stat: "boostSpeed", amount: 0.35 }, { stat: "boostAccel", amount: 0.25 }],
    blurb: "+35% top speed and +25% acceleration for 2.5 s.",
  },
  // ---- Bastion Systems
  {
    id: "barrier-grid", name: "Barrier Grid", kind: "shield", manufacturer: "bastion",
    energy: 25, cooldown: 10, duration: 5, shieldHp: 50, knockbackTaken: 0.4,
    blurb: "50 shield HP for up to 5 s. Resists knockback.",
  },
  // ---- Vantage Industries
  {
    id: "grappling-hook", name: "Grappling Hook", kind: "grapple", manufacturer: "vantage",
    energy: 8, energyPerSecond: 12, cooldown: 6, range: 30, cone: 35 * DEG, pull: 13 * 1.6, safeDistance: 6, hookSpeed: 60,
    blurb: "Hook that reels harder than a beam. Blocked by shields.",
  },
  // ---- Parallax Labs
  {
    id: "holo-decoy", name: "Holo Decoy", kind: "decoy", manufacturer: "parallax",
    energy: 18, cooldown: 9, duration: 5,
    blurb: "Hologram of your car that draws target locks.",
  },
  {
    id: "phase-shield", name: "Phase Shield", kind: "phase", manufacturer: "parallax",
    energy: 22, cooldown: 10, duration: 1.5,
    blurb: "Intangible for 1.5 s. Cannot fire while phased.",
  },
  // ---- Relic
  {
    id: "echo-cloak", name: "Echo Cloak", kind: "cloak", manufacturer: "relic",
    energy: 26, cooldown: 12, duration: 3,
    blurb: "Intangible for 3 s; leaves a solid-looking, slightly slower decoy behind.",
  },
  // ---- Supertruck (Freewheel trailer)
  {
    id: "grav-tow", name: "Grav-Tow", kind: "tow", manufacturer: "supertruck",
    energy: 30, cooldown: 20, duration: 10, range: 6,
    blurb: "Traps the car right behind the trailer for 10 s as a shield, then throws it into the wall.",
  },
  {
    id: "ember-veil", name: "Ember Veil", kind: "veil", manufacturer: "relic",
    energy: 45, cooldown: 16, duration: 4, range: 8.5,
    blurb: "Heats the car's skin for 4 s: every car within 8.5 m burns, slows and is jammed. Costly.",
  },
];

export const getEquipment = (id: string): EquipmentDef => {
  const e = EQUIPMENT.find((e) => e.id === id);
  if (!e) throw new Error(`Unknown equipment: ${id}`);
  return e;
};

/** Two weapons and one equipment item: the only three hardware slots a car has. */
export interface Loadout {
  weapons: [string, string];
  equipment: string | null;
  /** Upgrade level (1..5) per item id. Missing = Level 1. */
  levels?: Record<string, number>;
}

export const DEFAULT_LOADOUT: Loadout = { weapons: ["pulse-carbine", "precision-rifle"], equipment: "tractor-beam" };

/** Generic loadouts (used when a test asks for manufacturer-neutral rivals). */
export const GENERIC_RIVAL_LOADOUTS: Loadout[] = [
  { weapons: ["scattergun", "rocket-launcher"], equipment: "tractor-beam" },
  { weapons: ["pulse-carbine", "proximity-mine"], equipment: "standard-barrier" },
  { weapons: ["railgun", "vulcan-cannon"], equipment: "active-suspension" },
  { weapons: ["precision-rifle", "shock-pulse"], equipment: "signal-jammer" },
  { weapons: ["vulcan-cannon", "timed-charge"], equipment: "energy-disruptor" },
  { weapons: ["pulse-carbine", "rocket-launcher"], equipment: "overdrive" },
];

/**
 * Provisional rival loadouts by manufacturer. The first entry is the signature build
 * around that manufacturer's exclusive technology; later entries mix in generic items
 * so several cars of one make do not all carry the same thing.
 */
/** The builds an AI driver of this car chooses from: its own signature systems, or its maker's list. */
export function carLoadouts(def: { manufacturer: string; ownLoadout?: Loadout }): Loadout[] {
  return def.ownLoadout ? [def.ownLoadout] : MANUFACTURER_LOADOUTS[def.manufacturer];
}

export const MANUFACTURER_LOADOUTS: Record<string, Loadout[]> = {
  redline: [
    { weapons: ["razor-darts", "vector-field"], equipment: "boost-core" },
    { weapons: ["scattergun", "razor-darts"], equipment: "tractor-beam" },
    { weapons: ["razor-darts", "proximity-mine"], equipment: "overdrive" },
    { weapons: ["pulse-carbine", "vector-field"], equipment: "boost-core" },
  ],
  bastion: [
    { weapons: ["pulse-carbine", "emp-pulse"], equipment: "barrier-grid" },
    { weapons: ["precision-rifle", "sensor-mine"], equipment: "signal-jammer" },
    { weapons: ["vulcan-cannon", "emp-pulse"], equipment: "barrier-grid" },
    { weapons: ["railgun", "sensor-mine"], equipment: "energy-disruptor" },
  ],
  vantage: [
    { weapons: ["flamethrower", "spike-strip"], equipment: "grappling-hook" },
    { weapons: ["scattergun", "oil-slick"], equipment: "grappling-hook" },
    { weapons: ["snare-lance", "flamethrower"], equipment: "active-suspension" },
    { weapons: ["snare-lance", "timed-charge"], equipment: "dynamic-gearing" },
  ],
  independent: [
    { weapons: ["pulse-carbine", "proximity-mine"], equipment: "overdrive" },
    { weapons: ["vulcan-cannon", "shock-pulse"], equipment: "standard-barrier" },
    { weapons: ["precision-rifle", "timed-charge"], equipment: "signal-jammer" },
    { weapons: ["rocket-launcher", "scattergun"], equipment: "dynamic-gearing" },
  ],
  relic: [
    { weapons: ["flamethrower", "shock-pulse"], equipment: "signal-jammer" },
    { weapons: ["railgun", "razor-darts"], equipment: "boost-core" },
    // The Rev-9 prototype's own systems.
    { weapons: ["null-lance", "phase-mine"], equipment: "echo-cloak" },
    { weapons: ["null-lance", "pulse-carbine"], equipment: "overdrive" },
  ],
  parallax: [
    // Signature build: the Gravity Well bunches rivals up for the Carbine; Phase Shield gets out of trouble.
    { weapons: ["pulse-carbine", "gravity-well"], equipment: "phase-shield" },
    { weapons: ["railgun", "vulcan-cannon"], equipment: "holo-decoy" },
    { weapons: ["gravity-well", "displacement-pulse"], equipment: "holo-decoy" },
    { weapons: ["rocket-launcher", "displacement-pulse"], equipment: "phase-shield" },
  ],
};

export const MANUFACTURER_NAMES: Record<string, string> = {
  redline: "Redline Dynamics",
  bastion: "Bastion Systems",
  vantage: "Vantage Industries",
  parallax: "Parallax Labs",
  independent: "Independent",
  relic: "Relic",
  supertruck: "Supertruck",
};

/** Generic and Relic items fit everything; exclusives fit their maker's cars; a Relic car takes any item. */
export const isCompatible = (item: { manufacturer: string | null }, carManufacturer: string): boolean =>
  // Supertruck systems are built into the rig: they fit nothing else, not even a Relic.
  item.manufacturer !== "supertruck" &&
  (carManufacturer === "relic" ||
  item.manufacturer === "relic" ||
  item.manufacturer === null || item.manufacturer === carManufacturer);
