/** Data-driven weapon definitions (Level 1 values from the design document). */

export type WeaponCategory = "short" | "medium" | "long" | "deployable" | "aoe" | "projectile" | "explosive";
export type WeaponKind = "hitscan"; // Milestone 4 adds: projectile, deployable, radial

export interface WeaponDef {
  id: string;
  name: string;
  short: string;
  category: WeaponCategory;
  kind: WeaponKind;
  /** null = generic (fits every car); otherwise a manufacturer id. */
  manufacturer: string | null;
  /** Health damage per ray that connects. */
  damage: number;
  /** Rays fired per trigger pull (1 for single-shot weapons). */
  rays: number;
  /** Metres. */
  range: number;
  /** Energy per shot / volley. */
  energy: number;
  /** Seconds between shots (firing interval or cooldown). */
  interval: number;
  /** Half-angle of the invisible targeting cone, radians. */
  cone: number;
  /** Seconds a target must stay valid before the weapon can fire at it. */
  lockTime: number;
  /** Random aim error (radians, +/-). Automatic targeting does not guarantee a hit. */
  spread: number;
  tracer: { color: string; width: number; life: number };
}

const DEG = Math.PI / 180;

export const WEAPONS: WeaponDef[] = [
  {
    id: "pulse-carbine",
    name: "Pulse Carbine",
    short: "CARBINE",
    category: "medium",
    kind: "hitscan",
    manufacturer: null,
    damage: 4,
    rays: 1,
    range: 30,
    energy: 2,
    interval: 0.2,
    cone: 22 * DEG,
    lockTime: 0.15,
    spread: 3.2 * DEG,
    tracer: { color: "#7fe9ff", width: 0.16, life: 0.07 },
  },
  {
    id: "precision-rifle",
    name: "Precision Rifle",
    short: "RIFLE",
    category: "long",
    kind: "hitscan",
    manufacturer: null,
    damage: 25,
    rays: 1,
    range: 60,
    energy: 12,
    interval: 2.5,
    cone: 7 * DEG,
    lockTime: 0.35,
    spread: 0.8 * DEG,
    tracer: { color: "#fff3b0", width: 0.26, life: 0.22 },
  },
];

export const getWeapon = (id: string): WeaponDef => {
  const w = WEAPONS.find((w) => w.id === id);
  if (!w) throw new Error(`Unknown weapon: ${id}`);
  return w;
};

/** Combat constants shared by every vehicle (design document, section 8 and 9). */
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
  /** Collision damage: HP per m/s of impact speed above the threshold. */
  carImpactThreshold: 4,
  carImpactDamage: 2.2,
  wallImpactThreshold: 5,
  wallImpactDamage: 1.6,
};
