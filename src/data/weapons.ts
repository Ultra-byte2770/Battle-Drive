/** Data-driven weapon definitions (Level 1 values from the design document). */

export type WeaponCategory = "short" | "medium" | "long" | "deployable" | "aoe" | "projectile" | "explosive";
/**
 * hitscan    instant rays (optionally a fan of several, optionally piercing)
 * projectile a physical rocket that flies through the world and can miss
 * mine       dropped behind the car, detonates on proximity
 * charge     dropped behind the car, detonates when the trigger is released
 * radial     instant area effect around the car, no target lock
 * flame      continuous cone: everything inside it burns while the trigger is held
 * strip      spike strip laid across part of the road behind the car
 * slick      oil patch dropped behind the car
 * stream     continuous beam at the nearest target in front; the first car on the line burns
 * ray        locked shot that must be charged first (hold the trigger), then fires on its own
 */
export type WeaponKind = "hitscan" | "projectile" | "mine" | "charge" | "radial" | "flame" | "strip" | "slick" | "stream" | "ray";

export interface WeaponDef {
  id: string;
  name: string;
  category: WeaponCategory;
  kind: WeaponKind;
  /** null = generic (fits every car); otherwise a manufacturer id. */
  manufacturer: string | null;
  /** Health damage per ray / per target / maximum at the centre of a blast. */
  damage: number;
  /** Rays fired per trigger pull (hitscan only). */
  rays: number;
  /** Metres: firing range, or blast / trigger reach for area weapons. */
  range: number;
  /** Energy per shot / volley / deployment. */
  energy: number;
  /** Seconds between shots (firing interval or cooldown). */
  interval: number;
  /** Half-angle of the invisible targeting cone, radians (lock weapons). */
  cone: number;
  /** Seconds a target must stay valid before the weapon can fire at it. */
  lockTime: number;
  /** Random aim error per ray (radians, +/-). Automatic targeting does not guarantee a hit. */
  spread: number;
  /** Half-angle over which the rays of one volley are evenly fanned out. */
  fan?: number;
  /** Ray continues through every vehicle on its line (Railgun). */
  pierce?: boolean;
  /** Damage skips conventional shields without breaking them (Railgun). */
  ignoresShield?: boolean;
  /** Rocket: flight speed m/s. */
  projectileSpeed?: number;
  /** Explosion radius, metres (rocket, mine, charge). */
  blastRadius?: number;
  /** Explosion knockback impulse at the centre. */
  knockback?: number;
  /** Mine: proximity trigger radius, metres. */
  triggerRadius?: number;
  /** Mine / charge: seconds before it becomes live. */
  armTime?: number;
  /** Mine / charge: seconds before it expires (charge: detonates). */
  lifetime?: number;
  /** Projectile payload. Default "rocket" (explodes). */
  payload?: "rocket" | "snare" | "gravity";
  /** Radial variant. Default "shock" (plain damage). */
  radial?: "shock" | "emp" | "vector" | "displace" | "blast" | "ram";
  /** Smasher / Boomer: chance that a car caught in the blast is scrambled (controls reversed) for some seconds. */
  scramble?: { chance: number; seconds: number };
  /** Fired from the trailer roof rather than the nose (X-52 trailer weapons). */
  mount?: "trailer";
  /** Decimator: each hit in a row on the same car adds `perHit` damage, up to `max` stacks; a gap of `window` s resets it. */
  stack?: { perHit: number; max: number; window: number };
  /** Radial "blast": only cars inside this half-angle in front of the user are hit (radians). */
  arc?: number;
  /** Ray: seconds the trigger must be held to charge the shot. */
  chargeTime?: number;
  /** Energy removed from each target (EMP). Energy attacks destroy conventional shields. */
  energyDrain?: number;
  /** Seconds of jam applied to each target (EMP). */
  jam?: number;
  /** Status applied on hit: slow (top speed), snare (acceleration + handling) or tractionLoss. */
  inflicts?: { type: "slow" | "snare" | "tractionLoss"; amount: number; seconds: number };
  /** Sideways shove applied to each target (Vector Field, Displacement Pulse). */
  shove?: number;
  /** Shove scales with the user's speed: shove * (1 - s + s * 2 * speedFraction). */
  shoveSpeedScale?: number;
  /** Spread shrinks with the user's speed, down to this fraction at top speed (Razor Darts). */
  spreadAtSpeed?: number;
  /** Mine ignores holographic decoys (Sensor Mine). */
  seesThroughDecoys?: boolean;
  /** Phase Mine: instead of exploding, the car that sets it off goes intangible with reversed controls (seconds). */
  phase?: { seconds: number };
  /** Damage and energy are per second while held (Flamethrower). */
  continuous?: boolean;
  /** Strip half-width across the road / slick radius, metres. */
  size?: number;
  /** Gravity Well: field radius, duration and pull. */
  field?: { radius: number; seconds: number; pull: number };
  tracer: { color: string; width: number; life: number };
  blurb: string;
}

/** True for weapons that need a target lock before firing. */
export const needsLock = (w: WeaponDef): boolean => w.kind === "hitscan" || w.kind === "projectile" || w.kind === "ray";

/** Weapons that leave something on the road behind the car. */
export const isDeployable = (w: WeaponDef): boolean => w.kind === "mine" || w.kind === "charge" || w.kind === "strip" || w.kind === "slick";

const DEG = Math.PI / 180;

export const WEAPONS: WeaponDef[] = [
  {
    id: "pulse-carbine", name: "Pulse Carbine", category: "medium", kind: "hitscan", manufacturer: null,
    damage: 4, rays: 1, range: 30, energy: 2, interval: 0.2, cone: 22 * DEG, lockTime: 0.15, spread: 3.2 * DEG,
    tracer: { color: "#7fe9ff", width: 0.16, life: 0.07 },
    blurb: "Reliable, cheap, hold to fire.",
  },
  {
    id: "scattergun", name: "Scattergun", category: "short", kind: "hitscan", manufacturer: null,
    damage: 5, rays: 6, range: 12, energy: 10, interval: 1.2, cone: 28 * DEG, lockTime: 0.1, spread: 2 * DEG, fan: 8 * DEG,
    tracer: { color: "#ffb347", width: 0.12, life: 0.09 },
    blurb: "Six pellets. Brutal up close, weak at range.",
  },
  {
    id: "vulcan-cannon", name: "Vulcan Cannon", category: "medium", kind: "hitscan", manufacturer: null,
    damage: 4, rays: 3, range: 25, energy: 8, interval: 0.35, cone: 30 * DEG, lockTime: 0.15, spread: 1.5 * DEG, fan: 9 * DEG,
    tracer: { color: "#ff7a5c", width: 0.15, life: 0.07 },
    blurb: "Three rays across a wide cone. Hungry.",
  },
  {
    id: "precision-rifle", name: "Precision Rifle", category: "long", kind: "hitscan", manufacturer: null,
    damage: 25, rays: 1, range: 60, energy: 12, interval: 2.5, cone: 7 * DEG, lockTime: 0.35, spread: 0.8 * DEG,
    tracer: { color: "#fff3b0", width: 0.26, life: 0.22 },
    blurb: "Long range, narrow cone, 0.35 s lock.",
  },
  {
    id: "proximity-mine", name: "Proximity Mine", category: "deployable", kind: "mine", manufacturer: null,
    damage: 25, rays: 0, range: 3, energy: 12, interval: 5, cone: 0, lockTime: 0, spread: 0,
    triggerRadius: 3, blastRadius: 5, knockback: 5, armTime: 0.5, lifetime: 40,
    tracer: { color: "#ff5a5a", width: 0, life: 0 },
    blurb: "Drops behind you. Arms in 0.5 s.",
  },
  {
    id: "timed-charge", name: "Timed Charge", category: "deployable", kind: "charge", manufacturer: null,
    damage: 30, rays: 0, range: 5, energy: 15, interval: 5, cone: 0, lockTime: 0, spread: 0,
    blastRadius: 5, knockback: 6, armTime: 0.3, lifetime: 10,
    tracer: { color: "#ffd83a", width: 0, life: 0 },
    blurb: "Press to drop, hold, release to detonate.",
  },
  {
    id: "shock-pulse", name: "Shock Pulse", category: "aoe", kind: "radial", manufacturer: null,
    damage: 15, rays: 0, range: 9, energy: 18, interval: 4, cone: 0, lockTime: 0, spread: 0,
    tracer: { color: "#8ad7ff", width: 0, life: 0 },
    blurb: "Hits everyone within 9 m. No lock.",
  },
  {
    id: "rocket-launcher", name: "Rocket Launcher", category: "explosive", kind: "projectile", manufacturer: null,
    damage: 35, rays: 0, range: 45, energy: 22, interval: 5, cone: 16 * DEG, lockTime: 0.3, spread: 0.6 * DEG,
    projectileSpeed: 62, blastRadius: 6, knockback: 7,
    tracer: { color: "#ff9a3a", width: 0, life: 0 },
    blurb: "Unguided rocket. Explodes on impact.",
  },
  {
    id: "railgun", name: "Railgun", category: "projectile", kind: "hitscan", manufacturer: null,
    damage: 45, rays: 1, range: 60, energy: 35, interval: 7, cone: 6 * DEG, lockTime: 0.5, spread: 0.3 * DEG,
    pierce: true, ignoresShield: true,
    tracer: { color: "#e6c8ff", width: 0.5, life: 0.4 },
    blurb: "Pierces cars and shields. 0.5 s lock.",
  },

  // ============================ Relics: fit every car, but cost twice the energy on anything that is not a Relic
  {
    id: "null-lance", name: "Null Lance", category: "long", kind: "hitscan", manufacturer: "relic",
    damage: 34, rays: 1, range: 65, energy: 20, interval: 4, cone: 6.5 * DEG, lockTime: 0.4, spread: 0.5 * DEG,
    ignoresShield: true,
    tracer: { color: "#ff2a3a", width: 0.36, life: 0.32 },
    blurb: "Long-range beam. Ignores shields; stops at the first car.",
  },
  {
    id: "phase-mine", name: "Phase Mine", category: "deployable", kind: "mine", manufacturer: "relic",
    damage: 10, rays: 0, range: 3.5, energy: 16, interval: 6, cone: 0, lockTime: 0, spread: 0,
    triggerRadius: 3.5, blastRadius: 0, knockback: 0, armTime: 0.5, lifetime: 40, seesThroughDecoys: true,
    phase: { seconds: 3 },
    tracer: { color: "#ff2a3a", width: 0, life: 0 },
    blurb: "Ignores decoys. Victim goes intangible with reversed controls.",
  },

  // ============================ Vantage Industries: the Nuke's signature weapon (bought separately)
  {
    id: "decimator", name: "Decimator", category: "short", kind: "hitscan", manufacturer: "vantage",
    damage: 9, rays: 1, range: 16, energy: 7, interval: 0.75, cone: 14 * DEG, lockTime: 0.15, spread: 1 * DEG,
    stack: { perHit: 4, max: 5, window: 2.5 },
    tracer: { color: "#b6ff3a", width: 0.22, life: 0.12 },
    blurb: "Fuel-rod slugs at short range. Each hit in a row on the same car does 4 more damage (up to +20).",
  },

  // ============================ Redline Dynamics: speed, acceleration, kinetic attacks
  {
    id: "razor-darts", name: "Razor Darts", category: "medium", kind: "hitscan", manufacturer: "redline",
    damage: 7, rays: 3, range: 35, energy: 15, interval: 1.8, cone: 12 * DEG, lockTime: 0.2, spread: 2.4 * DEG, spreadAtSpeed: 0.2,
    tracer: { color: "#ff5a6a", width: 0.14, life: 0.12 },
    blurb: "Three darts. Far more accurate at high speed.",
  },
  {
    id: "vector-field", name: "Vector Field", category: "aoe", kind: "radial", radial: "vector", manufacturer: "redline",
    damage: 10, rays: 0, range: 8, energy: 20, interval: 5, cone: 0, lockTime: 0, spread: 0, shove: 5.5, shoveSpeedScale: 0.6,
    tracer: { color: "#ff5a6a", width: 0, life: 0 },
    blurb: "Kinetic shockwave. Shoves harder the faster you go.",
  },
  // ============================ Bastion Systems: defence, electronic warfare, stability
  {
    id: "emp-pulse", name: "EMP Pulse", category: "aoe", kind: "radial", radial: "emp", manufacturer: "bastion",
    damage: 8, rays: 0, range: 9, energy: 28, interval: 6, cone: 0, lockTime: 0, spread: 0, energyDrain: 18, jam: 1.25,
    tracer: { color: "#6aa8ff", width: 0, life: 0 },
    blurb: "8 HP, -18 energy, 1.25 s jam. Destroys shields.",
  },
  {
    id: "sensor-mine", name: "Sensor Mine", category: "deployable", kind: "mine", manufacturer: "bastion",
    damage: 22, rays: 0, range: 3.5, energy: 14, interval: 5, cone: 0, lockTime: 0, spread: 0,
    triggerRadius: 3.5, blastRadius: 5, knockback: 4, armTime: 0.5, lifetime: 40, seesThroughDecoys: true,
    inflicts: { type: "slow", amount: 0.3, seconds: 2.5 },
    tracer: { color: "#6aa8ff", width: 0, life: 0 },
    blurb: "Ignores decoys. Damages and slows.",
  },
  // ============================ Vantage Industries: interception, close combat, track hazards
  {
    id: "flamethrower", name: "Flamethrower", category: "short", kind: "flame", manufacturer: "vantage",
    damage: 20, rays: 0, range: 10, energy: 15, interval: 0, cone: 37.5 * DEG, lockTime: 0, spread: 0, continuous: true,
    tracer: { color: "#ff8a2a", width: 0, life: 0 },
    blurb: "20 HP/s to everything in a 75° cone. No lock.",
  },
  {
    id: "snare-lance", name: "Snare Lance", category: "projectile", kind: "projectile", payload: "snare", manufacturer: "vantage",
    damage: 16, rays: 0, range: 35, energy: 14, interval: 3.2, cone: 14 * DEG, lockTime: 0.25, spread: 0.5 * DEG, projectileSpeed: 72,
    inflicts: { type: "snare", amount: 0.4, seconds: 3 },
    tracer: { color: "#b6ff1a", width: 0, life: 0 },
    blurb: "Lance that cuts acceleration and handling.",
  },
  {
    id: "spike-strip", name: "Spike Strip", category: "deployable", kind: "strip", manufacturer: "vantage",
    damage: 12, rays: 0, range: 2.6, energy: 14, interval: 6, cone: 0, lockTime: 0, spread: 0, size: 2.6, armTime: 0.3, lifetime: 20,
    inflicts: { type: "snare", amount: 0.35, seconds: 3 },
    tracer: { color: "#b6ff1a", width: 0, life: 0 },
    blurb: "5 m strip behind you. Damage, then poor handling.",
  },
  {
    id: "oil-slick", name: "Oil Slick", category: "deployable", kind: "slick", manufacturer: "vantage",
    damage: 0, rays: 0, range: 3, energy: 12, interval: 6, cone: 0, lockTime: 0, spread: 0, size: 3, armTime: 0.2, lifetime: 15,
    inflicts: { type: "tractionLoss", amount: 0.55, seconds: 1.2 },
    tracer: { color: "#b6ff1a", width: 0, life: 0 },
    blurb: "Slippery patch. Cars slide wide.",
  },
  // ============================ Parallax Labs: experimental physics and deception
  {
    id: "gravity-well", name: "Gravity Well", category: "projectile", kind: "projectile", payload: "gravity", manufacturer: "parallax",
    damage: 0, rays: 0, range: 35, energy: 24, interval: 8, cone: 16 * DEG, lockTime: 0.3, spread: 0.5 * DEG, projectileSpeed: 48,
    field: { radius: 11, seconds: 4, pull: 30 },
    tracer: { color: "#a23bff", width: 0, life: 0 },
    blurb: "Opens a field that drags nearby rivals in.",
  },
  {
    id: "displacement-pulse", name: "Displacement Pulse", category: "aoe", kind: "radial", radial: "displace", manufacturer: "parallax",
    damage: 4, rays: 0, range: 9, energy: 16, interval: 5, cone: 0, lockTime: 0, spread: 0, shove: 17,
    tracer: { color: "#22e6ff", width: 0, life: 0 },
    blurb: "Shifts everyone nearby sideways. Little damage.",
  },
];

// ============================ Supertruck systems: fixed fit, never sold separately
WEAPONS.push(
  // X-52 (Relic supertruck): one weapon on the cab, three on the trailer.
  {
    id: "pulse-ram", name: "Pulse Ram", category: "short", kind: "radial", radial: "ram", manufacturer: "supertruck",
    damage: 14, rays: 0, range: 11, energy: 26, interval: 6, cone: 0, lockTime: 0, spread: 0, arc: 24 * DEG,
    tracer: { color: "#ff3a3a", width: 0, life: 0 },
    blurb: "Short-range ram pulse from the cab: throws every car it hits sideways into the wall for triple impact damage.",
  },
  {
    id: "shredder", name: "Shredder", category: "medium", kind: "hitscan", manufacturer: "supertruck", mount: "trailer",
    damage: 4, rays: 7, range: 28, energy: 14, interval: 1.8, cone: 18 * DEG, lockTime: 0.15, spread: 1.5 * DEG, fan: 5 * DEG,
    tracer: { color: "#ff5a3a", width: 0.14, life: 0.1 },
    blurb: "Medium-range shotgun on the trailer: seven heavy pellets.",
  },
  {
    id: "smasher", name: "Smasher", category: "explosive", kind: "projectile", manufacturer: "supertruck", mount: "trailer",
    damage: 38, rays: 0, range: 50, energy: 24, interval: 5.5, cone: 16 * DEG, lockTime: 0.3, spread: 0.6 * DEG,
    projectileSpeed: 60, blastRadius: 6, knockback: 7, scramble: { chance: 0.5, seconds: 3 },
    tracer: { color: "#ff3a3a", width: 0, life: 0 },
    blurb: "Trailer rocket. 50% chance to scramble whatever it hits: controls reversed for 3 s.",
  },
  {
    id: "boomer", name: "Boomer", category: "deployable", kind: "mine", manufacturer: "supertruck",
    damage: 42, rays: 0, range: 3.2, energy: 22, interval: 9, cone: 0, lockTime: 0, spread: 0,
    triggerRadius: 3.2, blastRadius: 7, knockback: 8, armTime: 0.6, lifetime: 40, scramble: { chance: 0.5, seconds: 3 },
    tracer: { color: "#ff3a3a", width: 0, life: 0 },
    blurb: "A huge mine dropped from the trailer. 50% chance to scramble: controls reversed for 3 s.",
  },
);
WEAPONS.push(
  {
    id: "neutron-blast", name: "Neutron Blast", category: "short", kind: "radial", radial: "blast", manufacturer: "supertruck",
    damage: 30, rays: 0, range: 15, energy: 22, interval: 3.5, cone: 0, lockTime: 0, spread: 0, arc: 38 * DEG, shove: 11,
    tracer: { color: "#7dff2a", width: 0, life: 0 },
    blurb: "Short-range blast that hits every car in front of the cab.",
  },
  {
    id: "neutron-stream", name: "Neutron Stream", category: "medium", kind: "stream", manufacturer: "supertruck",
    damage: 22, rays: 1, range: 34, energy: 12, interval: 0, cone: 9 * DEG, lockTime: 0, spread: 0, continuous: true,
    tracer: { color: "#7dff2a", width: 0.3, life: 0.05 },
    blurb: "Continuous green beam at the car in front. Damage and energy per second.",
  },
  {
    id: "neutron-ray", name: "Neutron Ray", category: "long", kind: "ray", manufacturer: "supertruck",
    damage: 9999, rays: 1, range: 55, energy: 50, interval: 30, cone: 7 * DEG, lockTime: 0.3, spread: 0, ignoresShield: true, chargeTime: 1.6,
    tracer: { color: "#b6ff3a", width: 0.7, life: 0.45 },
    blurb: "Hold to charge (1.6 s), then it fires: disables any car outright, shields or not. 30 s cooldown.",
  },
);

export const getWeapon = (id: string): WeaponDef => {
  const w = WEAPONS.find((w) => w.id === id);
  if (!w) throw new Error(`Unknown weapon: ${id}`);
  return w;
};

/** Combat constants shared by every vehicle. */
/** Rev-9 side thrusters: energy per burst, seconds between bursts, sideways speed added (m/s). */
export const THRUSTER = { energy: 12, cooldown: 1.5, burst: 14, decay: 4,
  /** Wall guard: the burst never carries the car closer than this to a barrier (m), and needs this much room to fire at all. */
  wallMargin: 0.45, minRoom: 0.9 };

/** Echo Cloak decoys run at this share of the user's speed. */
export const ECHO_DECOY_SPEED = 0.86;

export const COMBAT = {
  weaponSwitchTime: 0.2,
  healthRegen: 2,
  healthRegenDelay: 5,
  energyRegenCombat: 2,
  energyRegenIdle: 9,
  energyIdleDelay: 3,
  disableTime: 2.5,
  recoverHealthFraction: 0.6,
  recoverEnergyFraction: 0.4,
  recoverProtection: 1.5,
  /** Shield durability lost per point of incoming ordinary damage. */
  shieldDamageFactor: 0.9,
  /** Explosion damage at the outer edge, as a fraction of the centre (linear in between). */
  blastEdgeFraction: 2 / 3,
  /** Share of a blast's along-the-road push that is kept (knockback is mainly sideways). */
  blastLongitudinal: 0.35,
  /** Railgun: full damage to this many cars, then 20% less per further car. */
  pierceFullDamageCars: 3,
  pierceFalloff: 0.8,
  maxMinesPerCar: 3,
  /** Collision damage: HP per m/s of impact speed above the threshold. */
  carImpactThreshold: 4,
  carImpactDamage: 2.2,
  wallImpactThreshold: 5,
  wallImpactDamage: 1.6,
};
