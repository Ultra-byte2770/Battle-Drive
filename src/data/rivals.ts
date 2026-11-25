import type { Loadout } from "./equipment.js";

/**
 * Driver personality. Separate from difficulty: difficulty is how well a driver
 * judges things, personality is what the driver is inclined to do. Neither changes
 * a car's physical statistics.
 */
export type Personality = "defensive" | "tactical" | "aggressive" | "reckless";

export interface PersonalityDef {
  label: string;
  /** 0..1: willingness to dive into gaps and cover the line. */
  aggression: number;
  /** Added to the fraction of the grip limit the driver uses (risk appetite in corners). */
  commitBias: number;
  /** Multiplies the energy the driver keeps in reserve before it stops firing. */
  energyReserveMul: number;
  /** Whether the driver covers the inside line when attacked from behind (null = as the difficulty says). */
  defends: boolean | null;
  /** Raises defensive equipment when health is below this fraction (and under fire). */
  shieldBelow: number;
  /** Scales how often the driver is ready to pull the trigger (trigger-happy > 1). */
  fireDutyMul: number;
  blurb: string;
}

export const PERSONALITIES: Record<Personality, PersonalityDef> = {
  defensive: { label: "Defensive", aggression: 0.3, commitBias: -0.02, energyReserveMul: 1.5, defends: true, shieldBelow: 0.95, fireDutyMul: 0.85, blurb: "Protects position, keeps energy in hand, shields early." },
  tactical: { label: "Tactical", aggression: 0.55, commitBias: 0, energyReserveMul: 1, defends: null, shieldBelow: 0.8, fireDutyMul: 1, blurb: "Balanced. Picks its moments." },
  aggressive: { label: "Aggressive", aggression: 0.8, commitBias: 0.015, energyReserveMul: 0.7, defends: null, shieldBelow: 0.6, fireDutyMul: 1.15, blurb: "Attacks whenever it can and squeezes into gaps." },
  reckless: { label: "Reckless", aggression: 1, commitBias: 0.04, energyReserveMul: 0.35, defends: false, shieldBelow: 0.4, fireDutyMul: 1.35, blurb: "Overdrives corners and empties its energy." },
};

/** A named rival: a driver with a personality, a preferred vehicle and an equipment strategy. */
export interface RivalDef {
  id: string;
  name: string;
  car: string;
  personality: Personality;
  loadout: Loadout;
  bio: string;
}

export const RIVALS: RivalDef[] = [
  { id: "blitz", name: "Blitz", car: "razorvolt", personality: "aggressive", loadout: { weapons: ["scattergun", "razor-darts"], equipment: "tractor-beam" }, bio: "Reels you in with the beam, then the Scattergun does the talking." },
  { id: "bulwark", name: "Bulwark", car: "aegisfall", personality: "defensive", loadout: { weapons: ["pulse-carbine", "emp-pulse"], equipment: "barrier-grid" }, bio: "Sits behind a Barrier Grid and grinds you down." },
  { id: "cipher", name: "Cipher", car: "quantumis", personality: "tactical", loadout: { weapons: ["railgun", "vulcan-cannon"], equipment: "holo-decoy" }, bio: "Lines up the Railgun and leaves a hologram for you to shoot at." },
  { id: "riot", name: "Riot", car: "vexridge", personality: "reckless", loadout: { weapons: ["flamethrower", "spike-strip"], equipment: "grappling-hook" }, bio: "Hooks on and burns everything, including its own energy." },
  { id: "specter", name: "Specter", car: "nightglass", personality: "defensive", loadout: { weapons: ["vulcan-cannon", "gravity-well"], equipment: "phase-shield" }, bio: "Drags you into its Vulcan with a Gravity Well and is never quite there when you fire back." },
  { id: "vector", name: "Vector", car: "infernova", personality: "tactical", loadout: { weapons: ["razor-darts", "vector-field"], equipment: "boost-core" }, bio: "Faster than you and more accurate the faster it goes." },
  // Team Series drivers (each in a car no other named rival drives).
  { id: "halberd", name: "Halberd", car: "valiant", personality: "defensive", loadout: { weapons: ["railgun", "sensor-mine"], equipment: "barrier-grid" }, bio: "Holds the line behind a Barrier Grid and seeds the road with Sensor Mines." },
  { id: "viper", name: "Viper", car: "venomstrike", personality: "aggressive", loadout: { weapons: ["snare-lance", "oil-slick"], equipment: "overdrive" }, bio: "Pins you with a Snare Lance, then leaves you sliding in its oil." },
  { id: "frost", name: "Frost", car: "whiteout", personality: "tactical", loadout: { weapons: ["precision-rifle", "shock-pulse"], equipment: "standard-barrier" }, bio: "Cold, patient rifle work; the Shock Pulse is for anyone who gets close." },
  { id: "aurum", name: "Aurum", car: "goldveil", personality: "defensive", loadout: { weapons: ["vulcan-cannon", "proximity-mine"], equipment: "signal-jammer" }, bio: "Corners like it is on rails and jams your locks when you line it up." },
  { id: "hauler", name: "Hauler", car: "freewheel", personality: "aggressive", loadout: { weapons: ["pulse-carbine", "precision-rifle"], equipment: "tractor-beam" }, bio: "Drives the Freewheel supertruck. Sit behind it and you become its shield." },
  { id: "ember", name: "Ember", car: "rho", personality: "aggressive", loadout: { weapons: ["proximity-mine", "rocket-launcher"], equipment: "ember-veil" }, bio: "Lives inside its own explosions, and burns anyone who comes close." },
  { id: "isotope", name: "Isotope", car: "nuke", personality: "aggressive", loadout: { weapons: ["decimator", "flamethrower"], equipment: "energy-disruptor" }, bio: "Gets in close and stays there: every Decimator hit in a row hurts more, and the flames do the rest." },
  { id: "wraith", name: "Wraith", car: "nuke-phantom", personality: "tactical", loadout: { weapons: ["decimator", "oil-slick"], equipment: "echo-cloak" }, bio: "Drives through you while phased, and leaves a burning double behind." },
  { id: "quark", name: "Quark", car: "boson", personality: "tactical", loadout: { weapons: ["railgun", "vulcan-cannon"], equipment: "overdrive" }, bio: "Never runs out of energy, because the Boson barely uses any." },
];

/** Opponents met only in Special Events. Never part of a Free Play "named rivals" field. */
export const SPECIAL_RIVALS: RivalDef[] = [
  { id: "rev9", name: "Rev-9", car: "rev-9", personality: "tactical", loadout: { weapons: ["null-lance", "phase-mine"], equipment: "echo-cloak" }, bio: "Relic's prototype. Lances you through your shield, then is somewhere else when you fire back." },
];

export const getRival = (id: string): RivalDef => {
  const r = RIVALS.find((r) => r.id === id) ?? SPECIAL_RIVALS.find((r) => r.id === id);
  if (!r) throw new Error(`Unknown rival: ${id}`);
  return r;
};
