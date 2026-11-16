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
  /** Road direction where it lies (spike strips are drawn and tested across it). */
  tx?: number;
  ty?: number;
  /** Cars already caught by this spike strip (each car is hit once). */
  hit?: Set<Vehicle>;
}

/** A persistent area effect: the Gravity Well's field. */
export interface Field {
  owner: Vehicle;
  x: number;
  y: number;
  radius: number;
  pull: number;
  life: number;
  max: number;
  level: number;
}

/** Grappling Hook in flight. */
export interface Hook {
  x: number;
  y: number;
  dx: number;
  dy: number;
  travelled: number;
}
