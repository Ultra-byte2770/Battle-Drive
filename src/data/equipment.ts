/** Data-driven equipment definitions (generic items; manufacturer items arrive in Milestone 5). */

export type EquipmentKind = "tractor" | "boost" | "shield" | "jammer" | "disruptor";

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
  /** Boosts: which stat, and by how much (0.2 = +20%). */
  boost?: { stat: "boostSpeed" | "boostHandling" | "boostAccel"; amount: number };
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
export const isTargeted = (e: EquipmentDef): boolean => e.kind === "tractor" || e.kind === "disruptor";

const DEG = Math.PI / 180;

export const EQUIPMENT: EquipmentDef[] = [
  {
    id: "tractor-beam", name: "Tractor Beam", kind: "tractor", manufacturer: null,
    energy: 5, energyPerSecond: 8, cooldown: 5, range: 18, cone: 35 * DEG, pull: 13, safeDistance: 6.5,
    blurb: "Hold to drag one car into weapon range.",
  },
  {
    id: "overdrive", name: "Overdrive", kind: "boost", manufacturer: null,
    energy: 20, cooldown: 7, duration: 3, boost: { stat: "boostSpeed", amount: 0.2 },
    blurb: "+20% top speed for 3 s.",
  },
  {
    id: "active-suspension", name: "Active Suspension", kind: "boost", manufacturer: null,
    energy: 15, cooldown: 6, duration: 4, boost: { stat: "boostHandling", amount: 0.35 },
    blurb: "+35% lateral performance for 4 s.",
  },
  {
    id: "dynamic-gearing", name: "Dynamic Gearing", kind: "boost", manufacturer: null,
    energy: 15, cooldown: 6, duration: 4, boost: { stat: "boostAccel", amount: 0.3 },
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
}

export const DEFAULT_LOADOUT: Loadout = { weapons: ["pulse-carbine", "precision-rifle"], equipment: "tractor-beam" };

/** Provisional rival loadouts, each built around a weapon / equipment pairing. */
export const RIVAL_LOADOUTS: Loadout[] = [
  { weapons: ["scattergun", "rocket-launcher"], equipment: "tractor-beam" }, // Blitz: reel them in
  { weapons: ["pulse-carbine", "proximity-mine"], equipment: "standard-barrier" }, // Bulwark: sustained fire behind a shield
  { weapons: ["railgun", "vulcan-cannon"], equipment: "active-suspension" }, // Cipher: line up the long shot
  { weapons: ["precision-rifle", "shock-pulse"], equipment: "signal-jammer" },
  { weapons: ["vulcan-cannon", "timed-charge"], equipment: "energy-disruptor" },
  { weapons: ["pulse-carbine", "rocket-launcher"], equipment: "overdrive" },
];
