/**
 * Reusable timed status effects. Same-category effects do not stack: the
 * strongest one applies, and the totals are capped (design document, section 16).
 */
export type StatusType =
  | "boostSpeed"
  | "boostAccel"
  | "boostHandling"
  | "slow" // reduces top speed
  | "snare" // reduces acceleration and lateral handling
  | "tractionLoss"
  | "jam" // no target locks, no targeted equipment
  | "phase" // intangible (Phase Shield, Phase Mine, Echo Cloak)
  | "reversed" // steering and throttle work backwards (Phase Mine)
  | "echo" // cloaked by an Echo Cloak (only changes how the car is drawn)
  | "veil"; // Ember Veil active: the car's skin is burning hot

interface Effect {
  type: StatusType;
  time: number;
  value: number;
}

/** Multipliers the driving model applies on top of a car's base statistics. */
export interface Mods {
  topSpeed: number;
  accel: number;
  handling: number;
  traction: number;
  jammed: boolean;
  /** Phase Mine: steering and throttle inputs are reversed. */
  reversed: boolean;
}

export const neutralMods = (): Mods => ({ topSpeed: 1, accel: 1, handling: 1, traction: 1, jammed: false, reversed: false });

export const STATUS_CAPS = { speedReduction: 0.45, handlingReduction: 0.5, tractionReduction: 0.6 };

export class StatusSet {
  readonly effects: Effect[] = [];

  /** Add or refresh an effect. A weaker duplicate never shortens or weakens an existing one. */
  add(type: StatusType, time: number, value = 1): void {
    const e = this.effects.find((e) => e.type === type && e.value === value);
    if (e) e.time = Math.max(e.time, time);
    else this.effects.push({ type, time, value });
  }

  has(type: StatusType): boolean {
    return this.effects.some((e) => e.type === type);
  }

  remaining(type: StatusType): number {
    let t = 0;
    for (const e of this.effects) if (e.type === type && e.time > t) t = e.time;
    return t;
  }

  /** Strongest active value of a category (0 when none). */
  strongest(type: StatusType): number {
    let v = 0;
    for (const e of this.effects) if (e.type === type && e.value > v) v = e.value;
    return v;
  }

  clear(type?: StatusType): void {
    if (!type) this.effects.length = 0;
    else for (let i = this.effects.length - 1; i >= 0; i--) if (this.effects[i].type === type) this.effects.splice(i, 1);
  }

  step(dt: number): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].time -= dt;
      if (this.effects[i].time <= 0) this.effects.splice(i, 1);
    }
  }

  apply(m: Mods): void {
    const slow = Math.min(STATUS_CAPS.speedReduction, this.strongest("slow"));
    const snare = this.strongest("snare");
    m.topSpeed = (1 + this.strongest("boostSpeed")) * (1 - slow);
    m.accel = (1 + this.strongest("boostAccel")) * (1 - Math.min(0.6, snare));
    m.handling = (1 + this.strongest("boostHandling")) * (1 - Math.min(STATUS_CAPS.handlingReduction, snare));
    m.traction = 1 - Math.min(STATUS_CAPS.tractionReduction, this.strongest("tractionLoss"));
    m.jammed = this.has("jam");
    m.reversed = this.has("reversed");
  }
}
