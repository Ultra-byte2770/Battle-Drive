import { COMBAT, WeaponDef } from "../data/weapons.js";
import type { Vehicle } from "../vehicle/Vehicle.js";

export class WeaponSlot {
  /** Seconds until this weapon may fire again. Keeps counting down while the weapon is not selected. */
  cooldown = 0;
  constructor(readonly def: WeaponDef) {}
}

/**
 * Per-vehicle combat resources and weapon state. Health, energy (and, from
 * Milestone 4, shield durability) are three separate resources.
 */
export class CombatState {
  health: number;
  energy: number;
  /** Seconds since the last actual health damage (drives health regeneration). */
  sinceHealthDamage = 99;
  /** Seconds since attacking, spending equipment energy, or being attacked (drives energy regeneration). */
  sinceCombat = 99;
  /** > 0 while the vehicle is disabled. */
  disabledTimer = 0;
  /** > 0 while protected after recovering. */
  protectTimer = 0;

  slots: [WeaponSlot, WeaponSlot];
  /** Index of the selected weapon slot (0 or 1). Only this weapon can fire. */
  active = 0;
  /** > 0 while a weapon switch is in progress: neither weapon can fire. */
  switchTimer = 0;
  /** Current offensive target of the selected weapon. */
  target: Vehicle | null = null;
  /** Seconds the current target has been continuously valid. */
  lock = 0;

  // statistics
  takedowns = 0;
  timesDisabled = 0;
  damageDealt = 0;
  shotsFired = 0;
  shotsHit = 0;
  /** Visual: seconds remaining of the "just got hit" flash. */
  hitFlash = 0;

  constructor(
    readonly maxHealth: number,
    readonly maxEnergy: number,
    weapons: [WeaponDef, WeaponDef],
  ) {
    this.health = maxHealth;
    this.energy = maxEnergy;
    this.slots = [new WeaponSlot(weapons[0]), new WeaponSlot(weapons[1])];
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

  /** Begin switching to the other weapon. Returns false if a switch is already under way. */
  beginSwitch(): boolean {
    if (this.switchTimer > 0 || this.disabled) return false;
    this.active = 1 - this.active;
    this.switchTimer = COMBAT.weaponSwitchTime;
    this.target = null; // the new weapon must acquire its target again
    this.lock = 0;
    return true;
  }
}
