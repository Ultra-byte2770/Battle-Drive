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
  /** handling rating (whole number; the maximum steering-driven lateral speed is rating / 10 m/s) */
  handling: number;
  /** resistance to impulses / knockback (65..100) */
  stability: number;
  /** kg */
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
  /**
   * Relic traits. "copHunter": double damage to police units. "thrusters": side thrusters (an
   * energy-costing burst of sideways speed). "efficient": generic weapons cost less energy.
   */
  /** Supertruck: a cab and trailer (drawn as two parts, one long body). Cannot be Grav-Towed. */
  supertruck?: {
    cabSprite: string; cabAspect: number; cabLength: number;
    trailerSprite: string; trailerAspect: number; trailerLength: number;
    /** Pivot (fifth wheel) distance from the cab's nose, and the gap from it back to the trailer's front. */
    hitchFromFront: number; trailerGap: number;
    /** Which end of the trailer artwork is its front (the hitch). Default "up". */
    trailerFront?: "up" | "down";
    /** Draw the trailer over the cab (its coupling sits in the cab's hitch). */
    trailerOver?: boolean;
    /** Wheel positions for skid marks, as distances back from the nose (cab) and from the trailer front. */
    cabAxles: number[]; trailerAxles: number[];
    /** Where the trailer's tail lamps are: fraction of its length back from the front, and half-spacing as a fraction of its width. */
    tailLamps?: { back: number; half: number };
  };
  /** Built-in systems that replace the preset (any number of weapons, plus equipment). */
  fixedLoadout?: { weapons: string[]; equipment?: string };
  /** A car with its own signature systems: AI drivers of this car use this build. */
  ownLoadout?: { weapons: [string, string]; equipment: string };
  trait?: { id: "copHunter" | "thrusters" | "efficient" | "demolition" | "radiant"; name: string; text: string };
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
    stats: { topSpeed: 170, acceleration: 42, braking: 65, handling: 38, stability: 65, mass: 850, health: 85, energy: 100 },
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
    stats: { topSpeed: 140, acceleration: 27, braking: 58, handling: 28, stability: 100, mass: 1300, health: 140, energy: 100 },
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
    stats: { topSpeed: 158, acceleration: 37, braking: 70, handling: 47, stability: 70, mass: 950, health: 100, energy: 100 },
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
    stats: { topSpeed: 155, acceleration: 33, braking: 64, handling: 42, stability: 75, mass: 1000, health: 90, energy: 115 },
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
    stats: { topSpeed: 176, acceleration: 33, braking: 60, handling: 35, stability: 78, mass: 1050, health: 105, energy: 95 },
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
    stats: { topSpeed: 154, acceleration: 32, braking: 62, handling: 37, stability: 84, mass: 1120, health: 106, energy: 100 },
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
    stats: { topSpeed: 162, acceleration: 40, braking: 66, handling: 44, stability: 70, mass: 950, health: 92, energy: 100 },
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
    stats: { topSpeed: 150, acceleration: 30, braking: 62, handling: 39, stability: 85, mass: 1150, health: 112, energy: 135 },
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
    stats: { topSpeed: 168, acceleration: 41, braking: 64, handling: 42, stability: 72, mass: 980, health: 95, energy: 105 },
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
    stats: { topSpeed: 164, acceleration: 37, braking: 68, handling: 46, stability: 78, mass: 1000, health: 100, energy: 120 },
  },
  {
    id: "nuke",
    name: "Nuke",
    manufacturer: "vantage",
    manufacturerName: "Vantage Industries",
    tagline: "Radiant Interceptor",
    role: "Vantage's close-range interceptor, built around its signature Decimator (sold separately): fuel-rod slugs that hit harder with every hit in a row.",
    color: "#9cff1a",
    accent: "#101410",
    sprite: "assets/cars/nuke.png",
    spriteFront: "down",
    spriteAspect: 0.5684,
    cardArt: "assets/ui/card-nuke.jpg",
    visualLength: 4.9,
    hitbox: { length: 4.4, width: 2.2 },
    stats: { topSpeed: 162, acceleration: 40, braking: 66, handling: 45, stability: 72, mass: 980, health: 96, energy: 105 },
    ownLoadout: { weapons: ["decimator", "flamethrower"], equipment: "energy-disruptor" },
  },
  // ---- Supertruck: a cab and trailer with built-in systems.
  {
    id: "freewheel",
    name: "Freewheel",
    manufacturer: "independent",
    manufacturerName: "Independent",
    tagline: "Cargo Platform · Supertruck",
    role: "A supertruck: cab and trailer, huge health and mass, slow to get going. Four built-in systems instead of a loadout: three Neutron weapons on the cab (cycle with Q-swap or 1 / 2 / 3) and the Grav-Tow on the trailer.",
    color: "#8cff1a",
    accent: "#c9ced8",
    sprite: "assets/cars/freewheel-cab.png",
    spriteFront: "down",
    spriteAspect: 0.6621,
    cardArt: "assets/ui/card-freewheel.jpg",
    // Cab 4.6 m, pivot 0.2 m inside its tail, trailer front 0.6 m behind the pivot, trailer 7.6 m.
    visualLength: 12.6,
    hitbox: { length: 12.6, width: 2.7 },
    stats: { topSpeed: 152, acceleration: 31, braking: 50, handling: 28, stability: 95, mass: 2600, health: 190, energy: 150 },
    supertruck: { cabSprite: "assets/cars/freewheel-cab.png", cabAspect: 0.6621, cabLength: 4.6, trailerSprite: "assets/cars/freewheel-trailer.png", trailerAspect: 0.425, trailerLength: 7.6, hitchFromFront: 4.4, trailerGap: 0.6, cabAxles: [1.0, 4.0], trailerAxles: [5.6, 6.6] },
    fixedLoadout: { weapons: ["neutron-blast", "neutron-stream", "neutron-ray"], equipment: "grav-tow" },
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
    stats: { topSpeed: 170, acceleration: 42, braking: 56, handling: 35, stability: 76, mass: 1200, health: 100, energy: 105 },
    special: "relic",
    unlockHint: "Relic · take out or outrace ??? in a Street Race",
    trait: { id: "copHunter", name: "Cop Hunter", text: "Deals double damage to police units." },
  },
  {
    id: "rho",
    name: "Rho",
    manufacturer: "relic",
    manufacturerName: "Relic",
    tagline: "Recovered Pursuit",
    role: "A recovered pursuit relic built around explosives: harder-hitting mines, a hide that shrugs off blasts, and the Ember Veil. Fits every weapon and item, whoever made it.",
    color: "#d0142a",
    accent: "#1c1012",
    sprite: "assets/cars/rho.png",
    spriteFront: "down",
    spriteAspect: 0.5996,
    cardArt: "assets/ui/card-rho.jpg",
    visualLength: 5.0,
    hitbox: { length: 4.6, width: 2.4 },
    stats: { topSpeed: 165, acceleration: 39, braking: 62, handling: 39, stability: 72, mass: 1080, health: 100, energy: 125 },
    special: "relic",
    unlockHint: "Relic · take a rival out with an explosive weapon while driving the Boson",
    ownLoadout: { weapons: ["proximity-mine", "rocket-launcher"], equipment: "ember-veil" },
    trait: { id: "demolition", name: "Demolition", text: "Its mines deal 50% more damage, and it takes half damage from explosions." },
  },
  {
    id: "nuke-phantom",
    name: "Nuke Phantom",
    manufacturer: "relic",
    manufacturerName: "Relic",
    tagline: "Recovered Radiant Shadow",
    role: "A recovered relic of the Nuke, still radiating. Anything it passes through while phased gets burned, and so does anything that touches its decoys. Fits every weapon and item, whoever made it.",
    color: "#ff2a3a",
    accent: "#e8e8ec",
    sprite: "assets/cars/nuke-phantom.png",
    spriteFront: "down",
    spriteAspect: 0.5215,
    cardArt: "assets/ui/card-nuke-phantom.jpg",
    visualLength: 5.0,
    hitbox: { length: 4.5, width: 2.2 },
    stats: { topSpeed: 165, acceleration: 41, braking: 64, handling: 42, stability: 72, mass: 1000, health: 100, energy: 120 },
    special: "relic",
    unlockHint: "Relic · clear any Championship event driving the Nuke",
    ownLoadout: { weapons: ["decimator", "oil-slick"], equipment: "echo-cloak" },
    trait: { id: "radiant", name: "Radiant", text: "While phased, every car it passes through takes 18 damage; any car that touches one of its decoys does too." },
  },
  {
    id: "x-52",
    name: "X-52",
    manufacturer: "relic",
    manufacturerName: "Relic",
    tagline: "Relic Supertruck",
    role: "A Relic supertruck: the Pulse Ram on the cab, and the Shredder, Smasher and Boomer on the trailer (select with 1 / 2 / 3 / 4). No equipment.",
    color: "#e0202a",
    accent: "#2a2a30",
    sprite: "assets/cars/x52-cab.png",
    spriteFront: "down",
    spriteAspect: 0.5312,
    cardArt: "assets/ui/card-x52.jpg",
    // Cab 4.4 m; the trailer's coupling sits 0.3 m inside the cab's hitch; trailer 8.4 m.
    visualLength: 12.5,
    hitbox: { length: 12.5, width: 2.8 },
    stats: { topSpeed: 154, acceleration: 32, braking: 52, handling: 29, stability: 95, mass: 2700, health: 200, energy: 150 },
    special: "relic",
    unlockHint: "Relic · disable 30 cars while driving the supertruck in Takeover",
    supertruck: { cabSprite: "assets/cars/x52-cab.png", cabAspect: 0.5312, cabLength: 4.4, trailerSprite: "assets/cars/x52-trailer.png", trailerAspect: 0.3375, trailerLength: 8.4, hitchFromFront: 4.1, trailerGap: 0, trailerFront: "down", trailerOver: true, cabAxles: [0.83, 2.0, 3.54], trailerAxles: [7.1], tailLamps: { back: 0.98, half: 0.16 } },
    fixedLoadout: { weapons: ["pulse-ram", "shredder", "smasher", "boomer"] },
  },
  {
    id: "rev-9",
    name: "Rev-9",
    manufacturer: "relic",
    manufacturerName: "Relic",
    tagline: "Relic Prototype",
    role: "A stealth prototype with side thrusters for sudden sideways bursts. Fits every weapon and item, whoever made it.",
    color: "#ff2a3a",
    accent: "#3a3a44",
    sprite: "assets/cars/rev-9.png",
    spriteFront: "down",
    spriteAspect: 0.4824,
    cardArt: "assets/ui/card-rev-9.jpg",
    visualLength: 5.1,
    hitbox: { length: 4.6, width: 2.1 },
    stats: { topSpeed: 166, acceleration: 40, braking: 64, handling: 40, stability: 72, mass: 1000, health: 95, energy: 115 },
    special: "relic",
    unlockHint: "Relic · beat the Rev-9 in its Contract",
    ownLoadout: { weapons: ["null-lance", "phase-mine"], equipment: "echo-cloak" },
    trait: { id: "thrusters", name: "Side Thrusters", text: "Q / E fire a strong sideways burst (12 energy, 1.5 s recharge). A wall guard stops it short of the barriers." },
  },
  {
    id: "boson",
    name: "Boson",
    manufacturer: "relic",
    manufacturerName: "Relic",
    tagline: "Precision Balance",
    role: "A finely balanced relic: no weak spot, and frugal with ordinary weapons. Fits every weapon and item, whoever made it.",
    color: "#e01a2a",
    accent: "#1a1a20",
    sprite: "assets/cars/boson.png",
    spriteFront: "down",
    spriteAspect: 0.5547,
    cardArt: "assets/ui/card-boson.jpg",
    visualLength: 4.8,
    hitbox: { length: 4.3, width: 2.2 },
    stats: { topSpeed: 162, acceleration: 37, braking: 68, handling: 44, stability: 80, mass: 1020, health: 100, energy: 110 },
    special: "relic",
    unlockHint: "Relic · complete every Tutorial lesson",
    trait: { id: "efficient", name: "Efficient Core", text: "Generic weapons use 40% less energy." },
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
    stats: { topSpeed: 172, acceleration: 38, braking: 66, handling: 40, stability: 108, mass: 1450, health: 150, energy: 110 },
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
export const STAT_BAR_MAX = { topSpeed: 190, acceleration: 50, braking: 80, handling: 55, stability: 110, mass: 1500, health: 160, energy: 140 };
