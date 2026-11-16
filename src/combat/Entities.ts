import type { WeaponDef } from "../data/weapons.js";
import type { Vehicle } from "../vehicle/Vehicle.js";

/** A physical projectile travelling through the world (Rocket Launcher). */
export interface Projectile {
  def: WeaponDef;
  owner: Vehicle;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** Unit direction. */
  dx: number;
  dy: number;
  speed: number;
  travelled: number;
  level: number;
  dead: boolean;
}

/** Something left on the road: Proximity Mine or Timed Charge. */
export interface Hazard {
  def: WeaponDef;
  owner: Vehicle;
  x: number;
  y: number;
  s: number;
  d: number;
  level: number;
  /** Seconds since deployment. */
  age: number;
  /** When set, the hazard explodes once this reaches zero (chain reactions, release-to-detonate). */
  fuse: number | null;
  dead: boolean;
}
