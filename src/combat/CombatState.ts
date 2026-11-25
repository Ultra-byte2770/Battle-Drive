import type { EquipmentDef } from "../data/equipment.js";
import { COMBAT, WeaponDef } from "../data/weapons.js";
import type { Vehicle } from "../vehicle/Vehicle.js";
import type { Hazard, Hook } from "./Entities.js";
import { StatusSet } from "./StatusEffects.js";

export class WeaponSlot {
  /** Seconds until this weapon may fire again. Keeps counting down while the weapon is not selected. */
  cooldown = 0;
  /** Timed Charge currently on the road and held by the trigger. */
  charge: Hazard | null = null;
  constructor(readonly def: WeaponDef) {}
}

export class EquipmentSlot {
  cooldown = 0;
  /** Held-type equipment (Tractor Beam) currently engaged. */
  engaged = false;
  /** Equipment keeps its own target, independent of the selected weapon. */
  target: Vehicle | null = null;
  lock = 0;
  /** Edge detection so one press gives one activation. */
  wasHeld = false;
  /** Grappling Hook currently flying toward its target. */
  hook: Hook | null = null;
  constructor(readonly def: EquipmentDef) {}
}

/**
 * Per-vehicle combat resources and hardware state. Health, energy and shield
 * durability are three separate resources.
 */
export class CombatState {
  health: number;
  energy: number;
  /** Conventional shield durability (0 = no shield up). */
  shield = 0;
  shieldMax = 0;
  shieldTimer = 0;
  /** Fraction of knockback the current shield lets through. */
  shieldKnockTaken = 1;
  /** Seconds since the last actual health damage (drives health regeneration). */
  sinceHealthDamage = 99;
  /** Seconds since attacking, spending equipment energy, or being attacked (drives energy regeneration). */
  sinceCombat = 99;
  /** Seconds since last being attacked, and by whom (used by the AI to react). */
  sinceAttacked = 99;
  lastAttacker: Vehicle | null = null;
  /** > 0 while the vehicle is disabled. */
  disabledTimer = 0;
  /** > 0 while protected after recovering. */
  protectTimer = 0;
  /** True after recovery until the car no longer overlaps another one: it stays intangible meanwhile. */
  ghost = false;
  /** > 0 while a Tractor Beam or Grappling Hook is pulling this car (HUD / effects). */
  tractored = 0;
  /** > 0 while inside a Gravity Well. */
  gravity = 0;
  /** Side thrusters: seconds until the next burst, and the last burst (-1/+1, fades for effects). */
  thrusterCooldown = 0;
  thrustFx = 0;
  /** > 0 while the Flamethrower is burning (effects). */
  flame = 0;
  /** The car's active Holo Decoy, if any. */
  decoy: Vehicle | null = null;

  readonly status = new StatusSet();

  /** Weapon slots: two on a car, three on the Freewheel's cab. */
  slots: WeaponSlot[];
  equip: EquipmentSlot | null;
  /** Index of the selected weapon slot. Only this weapon can fire. */
  active = 0;
  /** The slot selected before the current switch (a held Timed Charge in it is released). */
  previous = 0;
  /** Decimator: the car hit last, how many hits in a row, and seconds until the streak lapses. */
  stackTarget: Vehicle | null = null;
  stacks = 0;
  stackTimer = 0;
  /** Neutron Ray: seconds the trigger has been held towards a full charge (0 = not charging). */
  rayCharge = 0;
  /** Grav-Tow: the car this truck is towing, and (on the towed car) the truck holding it. */
  towing: Vehicle | null = null;
  towedBy: Vehicle | null = null;
  /** Seconds left of the current tow. */
  towTimer = 0;
  /** After a Grav-Tow throw: wall impacts do triple damage while this is running. */
  thrownTimer = 0;
  /** Neutron Stream: where the beam ended this step (effects), or null when not firing. */
  stream: { x: number; y: number } | null = null;
  /** > 0 while a weapon switch is in progress: neither weapon can fire. */
  switchTimer = 0;
  /** Current offensive target of the selected weapon. */
  target: Vehicle | null = null;
  /** AI only (Takeover): lock on to this car whenever the selected weapon can reach it. */
  preferTarget: Vehicle | null = null;
  /** Seconds the current target has been continuously valid. */
  lock = 0;
  fireWasHeld = false;

  // statistics
  takedowns = 0;
  timesDisabled = 0;
  damageDealt = 0;
  shotsFired = 0;
  shotsHit = 0;
  /** Visual: seconds remaining of the "just got hit" flash. */
  hitFlash = 0;

  constructor(
    /** Not readonly: Street Race bosses come with twice the usual health. */
    public maxHealth: number,
    readonly maxEnergy: number,
    weapons: WeaponDef[],
    equipment: EquipmentDef | null,
  ) {
    this.health = maxHealth;
    this.energy = maxEnergy;
    this.slots = weapons.map((w) => new WeaponSlot(w));
    this.equip = equipment ? new EquipmentSlot(equipment) : null;
  }

  get disabled(): boolean {
    return this.disabledTimer > 0;
  }
  get protectedNow(): boolean {
    return this.protectTimer > 0;
  }
  get switching(): boolean {
    return this.switchTimer > 0;
  }
  get weapon(): WeaponSlot {
    return this.slots[this.active];
  }
  get locked(): boolean {
    return this.target !== null && this.lock >= this.weapon.def.lockTime;
  }
  get shielded(): boolean {
    return this.shield > 0;
  }

  /** Begin switching to the next weapon (or to slot `to`). Returns false if a switch is already under way. */
  beginSwitch(to?: number): boolean {
    if (this.switchTimer > 0 || this.disabled) return false;
    const next = to ?? (this.active + 1) % this.slots.length;
    if (next === this.active || next < 0 || next >= this.slots.length) return false;
    this.previous = this.active;
    this.active = next;
    this.rayCharge = 0;
    this.switchTimer = COMBAT.weaponSwitchTime;
    this.target = null; // the new weapon must acquire its target again
    this.lock = 0;
    return true;
  }
}
