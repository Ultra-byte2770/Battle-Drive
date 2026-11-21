/** Data-driven vehicle definitions (Level 1 baseline statistics). */

/** The four makes, plus independents (generic items only) and relics (fit any item). */
export type ManufacturerId = "redline" | "bastion" | "vantage" | "parallax" | "independent" | "relic";

export interface CarStats {
  /** game km/h */
  topSpeed: number;
  /** game km/h per second */
  acceleration: number;
  /** game km/h per second */
  braking: number;
  /** maximum steering-driven lateral speed, m/s */
  handling: number;
  /** resistance to impulses / knockback (65..100) */
  stability: number;
  mass: number;
  health: number;
  energy: number;
}

export interface CarDef {
  id: string;
  name: string;
  manufacturer: ManufacturerId;
  manufacturerName: string;
  tagline: string;
  role: string;
  color: string;
  accent: string;
  /** Top-down sprite. `spriteFront` records which way the nose points in the file. */
  sprite: string;
  spriteFront: "down" | "up" | "right" | "left";
  /** Sprite width / height in the image file (after trimming). */
  spriteAspect: number;
  cardArt: string;
  /** Rendered sprite length in metres, nose to tail (includes spoiler / splitter). */
  visualLength: number;
  /** Oriented collision body in metres. Deliberately smaller than the sprite so
   *  spoilers, splitters and wing tips do not cause unreasonable contacts. */
  hitbox: { length: number; width: number };
  stats: CarStats;
  /**
   * Special classes. "police": Street Race pursuit unit, never sold or raced by players.
   * "relic": cannot be bought, fits every item regardless of maker.
   */
  special?: "police" | "relic";
  /** Share of collision (impact) damage this car takes. Default 1. */
  impactTaken?: number;
  /** How the car is obtained when it is not a starter and has no price (shown in menus). */
  unlockHint?: string;
}

export const CARS: CarDef[] = [
  {
    id: "razorvolt",
    name: "Razorvolt",
    manufacturer: "redline",
    manufacturerName: "Redline Dynamics",
    tagline: "Pure Acceleration",
    role: "Fast and quick off the line, but fragile.",
    color: "#ff2b3a",
    accent: "#ffffff",
    sprite: "assets/cars/razorvolt.png",
    spriteFront: "down",
    spriteAspect: 0.4824,
    cardArt: "assets/ui/card-razorvolt.jpg",
    visualLength: 4.9,
    hitbox: { length: 4.3, width: 1.9 },
    stats: { topSpeed: 170, acceleration: 42, braking: 65, handling: 3.8, stability: 65, mass: 0.85, health: 85, energy: 100 },
  },
  {
    id: "aegisfall",
    name: "Aegisfall",
    manufacturer: "bastion",
    manufacturerName: "Bastion Systems",
    tagline: "Tactical Control",
    role: "Heavy, durable and very stable, but slower.",
    color: "#2b5bff",
    accent: "#c9d2e0",
    sprite: "assets/cars/aegisfall.png",
    spriteFront: "down",
    spriteAspect: 0.5352,
    cardArt: "assets/ui/card-aegisfall.jpg",
    visualLength: 4.9,
    hitbox: { length: 4.4, width: 2.15 },
    stats: { topSpeed: 140, acceleration: 27, braking: 58, handling: 2.8, stability: 100, mass: 1.3, health: 140, energy: 100 },
  },
  {
    id: "vexridge",
    name: "Vexridge",
    manufacturer: "vantage",
    manufacturerName: "Vantage Industries",
    tagline: "Aggressive Interceptor",
    role: "Best handling and braking; a nimble interceptor.",
    color: "#b6ff1a",
    accent: "#15181c",
    sprite: "assets/cars/vexridge.png",
    spriteFront: "down",
    spriteAspect: 0.5215,
    cardArt: "assets/ui/card-vexridge.jpg",
    visualLength: 5.0,
    hitbox: { length: 4.3, width: 2.0 },
    stats: { topSpeed: 158, acceleration: 37, braking: 70, handling: 4.7, stability: 70, mass: 0.95, health: 100, energy: 100 },
  },
  {
    id: "quantumis",
    name: "Quantumis",
    manufacturer: "parallax",
    manufacturerName: "Parallax Labs",
    tagline: "Experimental Prototype",
    role: "Balanced performance with a larger energy reserve.",
    color: "#a23bff",
    accent: "#22e6ff",
    sprite: "assets/cars/quantumis.png",
    spriteFront: "down",
    spriteAspect: 0.541,
    cardArt: "assets/ui/card-quantumis.jpg",
    visualLength: 4.8,
    hitbox: { length: 4.2, width: 2.05 },
    stats: { topSpeed: 155, acceleration: 33, braking: 64, handling: 4.2, stability: 75, mass: 1.0, health: 90, energy: 115 },
  },
  // ---- Second wave: sold in the garage (see CAR_PRICES). Same four manufacturers, so they
  // share each make's exclusive weapons and equipment.
  {
    id: "infernova",
    name: "Infernova",
    manufacturer: "redline",
    manufacturerName: "Redline Dynamics",
    tagline: "Blazing Velocity",
    role: "Highest top speed of all, tougher than Razorvolt, but slow to pick up speed.",
    color: "#ff7a2a",
    accent: "#c8ccd4",
    sprite: "assets/cars/infernova.png",
    spriteFront: "down",
    spriteAspect: 0.4883,
    cardArt: "assets/ui/card-infernova.jpg",
    visualLength: 5.0,
    hitbox: { length: 4.4, width: 2.05 },
    stats: { topSpeed: 176, acceleration: 33, braking: 60, handling: 3.5, stability: 78, mass: 1.05, health: 105, energy: 95 },
  },
  {
    id: "valiant",
    name: "Valiant",
    manufacturer: "bastion",
    manufacturerName: "Bastion Systems",
    tagline: "Versatile Strike",
    role: "A Bastion built to race: quicker than Aegisfall, still well armoured.",
    color: "#33b6ff",
    accent: "#e6ebf2",
    sprite: "assets/cars/valiant.png",
    spriteFront: "down",
    spriteAspect: 0.5801,
    cardArt: "assets/ui/card-valiant.jpg",
    visualLength: 5.0,
    hitbox: { length: 4.3, width: 2.2 },
    stats: { topSpeed: 154, acceleration: 32, braking: 62, handling: 3.7, stability: 84, mass: 1.12, health: 106, energy: 100 },
  },
  {
    id: "venomstrike",
    name: "Venomstrike",
    manufacturer: "vantage",
    manufacturerName: "Vantage Industries",
    tagline: "Pursuit Dominance",
    role: "Fierce acceleration and sharp handling for running targets down; lightly armoured.",
    color: "#e8ff3a",
    accent: "#15181c",
    sprite: "assets/cars/venomstrike.png",
    spriteFront: "down",
    spriteAspect: 0.4883,
    cardArt: "assets/ui/card-venomstrike.jpg",
    visualLength: 4.9,
    hitbox: { length: 4.3, width: 2.0 },
    stats: { topSpeed: 162, acceleration: 40, braking: 66, handling: 4.4, stability: 70, mass: 0.95, health: 92, energy: 100 },
  },
  {
    id: "nightglass",
    name: "Nightglass",
    manufacturer: "parallax",
    manufacturerName: "Parallax Labs",
    tagline: "Tactical Vector Wagon",
    role: "A heavy tactical wagon with the biggest energy reserve; built to keep equipment running.",
    color: "#d04bff",
    accent: "#22d6ff",
    sprite: "assets/cars/nightglass.png",
    spriteFront: "down",
    spriteAspect: 0.502,
    cardArt: "assets/ui/card-nightglass.jpg",
    visualLength: 5.1,
    hitbox: { length: 4.6, width: 2.2 },
    stats: { topSpeed: 150, acceleration: 30, braking: 62, handling: 3.9, stability: 85, mass: 1.15, health: 112, energy: 135 },
  },
  // ---- Independents: no manufacturer exclusives, so a little more car for the money.
  {
    id: "whiteout",
    name: "Whiteout",
    manufacturer: "independent",
    manufacturerName: "Independent",
    tagline: "Closed-Cockpit Thrust Racer",
    role: "Explosive acceleration and quick hands; light, so it bruises easily. Generic items only.",
    color: "#f2f4f8",
    accent: "#ff7a1a",
    sprite: "assets/cars/whiteout.png",
    spriteFront: "down",
    spriteAspect: 0.5723,
    cardArt: "assets/ui/card-whiteout.jpg",
    visualLength: 4.9,
    hitbox: { length: 4.3, width: 2.15 },
    stats: { topSpeed: 168, acceleration: 41, braking: 64, handling: 4.2, stability: 72, mass: 0.98, health: 95, energy: 105 },
  },
  {
    id: "goldveil",
    name: "Goldveil",
    manufacturer: "independent",
    manufacturerName: "Independent",
    tagline: "Rogue Phase Coupe",
    role: "The best handling and braking in the field with a deep energy reserve. Generic items only.",
    color: "#ffc21a",
    accent: "#15161a",
    sprite: "assets/cars/goldveil.png",
    spriteFront: "down",
    spriteAspect: 0.5312,
    cardArt: "assets/ui/card-goldveil.jpg",
    visualLength: 5.0,
    hitbox: { length: 4.5, width: 2.15 },
    stats: { topSpeed: 164, acceleration: 37, braking: 68, handling: 4.6, stability: 78, mass: 1.0, health: 100, energy: 120 },
  },
  // ---- Relic: won, not bought. Fits any item from any maker.
  {
    id: "extreme-wheelie",
    name: "Extreme Wheelie",
    manufacturer: "relic",
    manufacturerName: "Relic",
    tagline: "Aggressive Power",
    role: "A relic hot rod: brutal acceleration and top speed. Fits every weapon and item, whoever made it.",
    color: "#ff5014",
    accent: "#ffb02a",
    sprite: "assets/cars/extreme-wheelie.png",
    spriteFront: "down",
    spriteAspect: 0.623,
    cardArt: "assets/ui/card-extreme-wheelie.jpg",
    visualLength: 5.0,
    hitbox: { length: 4.4, width: 2.2 },
    stats: { topSpeed: 170, acceleration: 42, braking: 56, handling: 3.5, stability: 76, mass: 1.2, health: 100, energy: 105 },
    special: "relic",
    unlockHint: "Relic · take out or outrace ??? in a Street Race",
  },
  // ---- Street Race police unit (Redline-built). Never raced by players.
  {
    id: "heatshield",
    name: "Heatshield 09",
    manufacturer: "redline",
    manufacturerName: "Redline Dynamics",
    tagline: "Tactical Pursuit",
    role: "Armoured pursuit unit. Shrugs off collisions and uses that to ram racers off the road.",
    color: "#7fb2ff",
    accent: "#ff2a3a",
    sprite: "assets/cars/heatshield.png",
    spriteFront: "down",
    spriteAspect: 0.5078,
    cardArt: "assets/ui/card-heatshield.jpg",
    visualLength: 5.4,
    hitbox: { length: 4.9, width: 2.4 },
    stats: { topSpeed: 172, acceleration: 38, braking: 66, handling: 4.0, stability: 108, mass: 1.45, health: 150, energy: 110 },
    special: "police",
    impactTaken: 0.35,
  },
];

/** The original four: owned from the start. Every other car is bought in the garage. */
export const STARTER_CAR_IDS = ["razorvolt", "aegisfall", "vexridge", "quantumis"];

/** Cars a player can ever own and race (everything except police units). */
export const PLAYER_CARS = (): CarDef[] => CARS.filter((c) => c.special !== "police");

export const getCar = (id: string): CarDef => {
  const c = CARS.find((c) => c.id === id);
  if (!c) throw new Error(`Unknown car: ${id}`);
  return c;
};

/** Upper bounds used to draw stat bars in menus. */
export const STAT_BAR_MAX = { topSpeed: 190, acceleration: 50, braking: 80, handling: 5.5, stability: 110, mass: 1.5, health: 160, energy: 140 };
