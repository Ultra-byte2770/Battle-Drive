import { msToKmh } from "../core/units.js";
import type { Loadout } from "../data/equipment.js";
import type { GameMode, Race, RivalSpec } from "../race/Race.js";

/**
 * Tutorial lessons. Each one is a real race on a real track with the real rules:
 * the steps watch the simulation and tick off when the player has actually done
 * the thing (raised the throttle, got a lock, held the beam...). Nothing is faked.
 */
export interface LessonStep {
  text: string;
  /** Short key hint shown under the step. */
  keys?: string;
  /** True once the step is done. `t` holds per-lesson scratch state. */
  done(race: Race, t: LessonTracker): boolean;
}

export interface LessonDef {
  id: string;
  title: string;
  summary: string;
  track: string;
  mode: GameMode;
  laps: number;
  /** Loadout lent for the lesson (generic items, so it fits every car and needs no purchase). Omit to use the player's own preset. */
  loadout?: Loadout;
  rivals: RivalSpec[];
  difficulty?: "rookie";
  steps: LessonStep[];
}

/** Watches events across steps (shots, switches...) so a step can ask "has this happened since I started?". */
export class LessonTracker {
  step = 0;
  /** Seconds spent on the current step. */
  stepTime = 0;
  /** Seconds a condition has held continuously (for "hold it for a moment" steps). */
  held = 0;
  shieldSeen = false;
  rifleHits = 0;
  scatterHitsWhileBeam = 0;
  done = false;
  /** Snapshot taken when a step begins. */
  mark: Record<string, number> = {};

  constructor(readonly lesson: LessonDef) {}

  /** Call once per simulation step after race.step(). Returns true when a step completes. */
  update(race: Race, dt: number): boolean {
    if (this.done) return false; // steps may complete during the countdown (e.g. setting the throttle)
    const p = race.player;
    for (const s of race.combat.events.shots) {
      if (s.shooter !== p || !s.hit) continue;
      if (s.weapon.id === "precision-rifle") this.rifleHits++;
      if (s.weapon.id === "scattergun" && p.combat.equip?.engaged) this.scatterHitsWhileBeam++;
    }
    if (p.combat.shield > 0) this.shieldSeen = true;
    this.stepTime += dt;
    const step = this.lesson.steps[this.step];
    if (!step.done(race, this)) return false;
    this.step++;
    this.stepTime = 0;
    this.held = 0;
    this.mark = { lap: p.lap, takedowns: p.combat.takedowns, disabled: p.combat.timesDisabled, rifleHits: this.rifleHits, scatter: this.scatterHitsWhileBeam, shots: p.combat.shotsHit };
    if (this.step >= this.lesson.steps.length) this.done = true;
    return true;
  }

  /** Has `cond` held for `seconds` in a row? */
  holdFor(cond: boolean, seconds: number, dt = 1 / 60): boolean {
    this.held = cond ? this.held + dt : 0;
    return this.held >= seconds;
  }
}

const lim = (race: Race): number => race.track.halfWidthAt(race.player.s) - race.player.halfWidth - 0.2;
const target = (carId: string, kind: "lead" | "tail" | "cruise", extra: Partial<RivalSpec["script"]> = {}, loadout?: Loadout): RivalSpec => ({
  carId,
  name: "Target",
  loadout: loadout ?? { weapons: ["pulse-carbine", "precision-rifle"], equipment: null },
  personality: "tactical",
  script: { kind, ...extra },
});

export const LESSONS: LessonDef[] = [
  {
    id: "throttle",
    title: "Automatic driving and persistent throttle",
    summary: "The car steers itself around the circuit. You set the throttle, and it stays where you leave it.",
    track: "neon-circuit",
    mode: "race",
    laps: 99,
    rivals: [],
    steps: [
      { text: "Hold W to raise the throttle above 70%. You can do this during the countdown.", keys: "W", done: (r) => r.player.throttle >= 0.7 },
      { text: "Let go of W. The throttle stays put, and the car keeps accelerating to match it. Reach 110 km/h.", keys: "release W", done: (r) => msToKmh(r.player.speed) >= 110 },
      { text: "Corners have a speed limit set by grip. Tap S to bring the throttle below 55% before the next bend.", keys: "S", done: (r) => r.player.throttle <= 0.55 },
      { text: "Complete a lap. Raise the throttle on straights, lower it for corners, and watch the speed bar follow the white marker.", keys: "W / S", done: (r, t) => r.player.lap >= (t.mark.lap ?? 1) + 1 },
    ],
  },
  {
    id: "steering",
    title: "Lateral steering",
    summary: "A and D move the car across the road. Releasing them lets the sideways movement settle.",
    track: "neon-circuit",
    mode: "race",
    laps: 99,
    rivals: [],
    steps: [
      { text: "Set a comfortable throttle (around 50%), then hold A to move to the left edge of the road.", keys: "W, then A", done: (r) => r.state === "racing" && r.player.d < -lim(r) * 0.8 },
      { text: "Now hold D to cross to the right edge.", keys: "D", done: (r) => r.player.d > lim(r) * 0.8 },
      { text: "Steer back to the middle and let go: the car settles in its lane by itself. Hold the centre for two seconds.", keys: "A, then release", done: (r, t) => t.holdFor(Math.abs(r.player.d) < 1.6 && r.player.control.steer === 0 && Math.abs(r.player.latVel) < 0.4, 2) },
      { text: "Barriers cost speed. Run a full lap without scraping either barrier.", keys: "A / D", done: (r, t) => {
        if (r.player.wallSide !== 0) t.mark.lap = r.player.lap; // touching a barrier restarts the lap
        return r.player.lap >= (t.mark.lap ?? 1) + 1 && r.player.wallSide === 0;
      } },
    ],
  },
  {
    id: "targeting",
    title: "Automatic targeting and firing",
    summary: "Weapons find targets by themselves. Yellow brackets mean the lock is building; red means locked.",
    track: "neon-circuit",
    mode: "battleRace",
    laps: 99,
    loadout: { weapons: ["pulse-carbine", "precision-rifle"], equipment: null },
    rivals: [target("vexridge", "lead", { gap: 16 })],
    steps: [
      { text: "A target car is driving just ahead. Raise the throttle and keep it in front of you until the brackets turn red.", keys: "W", done: (r) => r.player.combat.locked },
      { text: "Hold the left mouse button to fire the Pulse Carbine. Land ten hits.", keys: "Left mouse (or J)", done: (r, t) => r.player.combat.shotsHit - (t.mark.shots ?? 0) >= 10 },
      { text: "Keep firing until the target is disabled. Watch your energy bar: each shot costs 2.", keys: "Left mouse", done: (r, t) => r.player.combat.takedowns > (t.mark.takedowns ?? 0) },
    ],
  },
  {
    id: "switching",
    title: "Weapon switching",
    summary: "Two weapons, one selected at a time. Switching takes 0.2 s and the new weapon must lock again.",
    track: "velocity-run",
    mode: "battleRace",
    laps: 99,
    loadout: { weapons: ["pulse-carbine", "precision-rifle"], equipment: null },
    rivals: [target("aegisfall", "lead", { gap: 42 })],
    steps: [
      { text: "The target is about 40 m ahead: out of Pulse Carbine range (30 m). Right-click to switch to the Precision Rifle.", keys: "Right mouse (or K)", done: (r) => r.player.combat.active === 1 && !r.player.combat.switching },
      { text: "The Rifle needs its own lock (0.35 s). Line the target up, wait for red brackets, and land a hit.", keys: "A / D to line up, left mouse", done: (r, t) => t.rifleHits > (t.mark.rifleHits ?? 0) },
      { text: "The Rifle now cools down for 2.5 s. Switch back to the Carbine: the Rifle's cooldown keeps running while it is put away.", keys: "Right mouse", done: (r) => r.player.combat.active === 0 && !r.player.combat.switching },
      { text: "Land two more Rifle hits, switching back to it whenever its cooldown is over.", keys: "Right mouse, left mouse", done: (r, t) => t.rifleHits - (t.mark.rifleHits ?? 0) >= 2 },
    ],
  },
  {
    id: "tractor",
    title: "Tractor Beam and energy",
    summary: "The beam drags a car into the range of a short-range weapon. It runs on the same energy as your guns.",
    track: "neon-circuit",
    mode: "battleRace",
    laps: 99,
    loadout: { weapons: ["scattergun", "pulse-carbine"], equipment: "tractor-beam" },
    rivals: [target("vexridge", "lead", { gap: 20 })],
    steps: [
      { text: "The target holds about 20 m ahead: out of Scattergun range (12 m). Set a steady throttle; cyan ticks show the beam has it (25 m reach).", keys: "W", done: (r) => !!r.player.combat.equip?.target },
      { text: "Hold Space to pull it toward you. It fights back with its engine, and the beam eases off before the cars touch.", keys: "Space", done: (r) => !!r.player.combat.equip?.engaged },
      { text: "Keep holding Space and fire the Scattergun once the target is inside 12 m. Land two hits with the beam on.", keys: "Space + left mouse", done: (r, t) => t.scatterHitsWhileBeam - (t.mark.scatter ?? 0) >= 2 },
      { text: "The beam costs 8 energy per second. Let go of everything and wait for energy to recharge above 80% (faster after 3 s out of combat).", keys: "release Space and the mouse", done: (r) => !r.player.combat.equip?.engaged && r.player.combat.energy >= r.player.combat.maxEnergy * 0.8 },
    ],
  },
  {
    id: "recovery",
    title: "Health, shields and recovery",
    summary: "Health, energy and shield durability are separate. A disabled car is out for 2.5 s, then comes back protected.",
    track: "neon-circuit",
    mode: "battleRace",
    laps: 99,
    loadout: { weapons: ["pulse-carbine", "precision-rifle"], equipment: "standard-barrier" },
    rivals: [target("razorvolt", "tail", { gap: 11, armed: true }, { weapons: ["pulse-carbine", "precision-rifle"], equipment: null })],
    steps: [
      { text: "A car behind you is opening fire. Press Space to raise your Standard Barrier: hits now drain the shield instead of your health.", keys: "Space", done: (r) => r.player.combat.shield > 0 },
      { text: "Watch the shield bar. It lasts up to 4 s, then your health takes the damage again.", done: (r, t) => t.shieldSeen && r.player.combat.shield <= 0 },
      { text: "Let your health run out. At zero you are disabled for 2.5 s: you cannot steer or fire, and you become intangible.", done: (r) => r.player.combat.disabled },
      { text: "You come back with 60% health, some energy, and 1.5 s of protection, then accelerate to your throttle setting. Health regenerates 2 per second after 5 s without damage.", done: (r) => !r.player.combat.disabled && !r.player.combat.protectedNow && r.player.combat.timesDisabled > 0 },
    ],
  },
  {
    id: "elimination",
    title: "Elimination",
    summary: "The last car across the line at the end of each lap is out, and so is a car disabled three times. Be the last car running.",
    track: "neon-circuit",
    mode: "elimination",
    laps: 3,
    rivals: [
      { ...target("aegisfall", "cruise", { throttle: 0.7 }), name: "Slowpoke" },
      { ...target("quantumis", "cruise", { throttle: 0.77 }), name: "Steady" },
      { ...target("vexridge", "cruise", { throttle: 0.84 }), name: "Quick" },
    ],
    steps: [
      { text: "Four cars, three laps. At the end of every lap the last car still running is eliminated. Get off the grid and out of last place.", keys: "W", done: (r, t) => r.state === "racing" && t.holdFor(r.standings.indexOf(r.player) < r.alive.length - 1, 2) },
      { text: "The car marked DANGER in the standings is the one going out. Stay ahead of it until the first lap ends.", done: (r) => r.eliminations.length >= 1 && !r.player.eliminated },
      { text: "Strikes: every time you are disabled counts, and three strikes knock you out wherever you are. They are shown under the lap counter. Survive the second lap.", done: (r) => r.eliminations.length >= 2 && !r.player.eliminated },
      { text: "One rival left. Be the last car running.", done: (r) => r.player.finished && !r.player.eliminated && r.player.place === 1 },
    ],
  },
  {
    id: "practice",
    title: "Practice Battle Race",
    summary: "Three laps against three Rookie drivers with everything enabled. Your own car and preset.",
    track: "neon-circuit",
    mode: "battleRace",
    laps: 3,
    difficulty: "rookie",
    rivals: [
      { carId: "aegisfall", name: "Bulwark", personality: "defensive" },
      { carId: "vexridge", name: "Riot", personality: "reckless" },
      { carId: "razorvolt", name: "Blitz", personality: "aggressive" },
    ],
    steps: [{ text: "Finish the race. Everything you have learned applies.", done: (r) => r.player.finished }],
  },
];

export const getLesson = (id: string): LessonDef => {
  const l = LESSONS.find((l) => l.id === id);
  if (!l) throw new Error(`Unknown lesson: ${id}`);
  return l;
};
