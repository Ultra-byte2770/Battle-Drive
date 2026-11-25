import type { PulseKind, ShotEvent } from "../combat/CombatSystem.js";
import { clamp, lerp, lerpAngle } from "../core/math.js";
import type { CarDef } from "../data/cars.js";
import { Race, TEAMS } from "../race/Race.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import { Assets } from "./Assets.js";
import { Effects, PK } from "./Effects.js";
import { Camera } from "./Camera.js";
import { TrackLayer } from "./TrackRenderer.js";

interface Pulse {
  x: number;
  y: number;
  radius: number;
  kind: PulseKind;
  life: number;
  max: number;
  heading?: number;
  arc?: number;
}

/**
 * Canvas 2D renderer. Reads simulation state, never writes it. Vehicles are drawn
 * interpolated between their previous and current simulation positions.
 */
export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private layer: TrackLayer | null = null;
  /** Particles, beams, lightning and road decals (visual only). */
  readonly fx = new Effects();
  private race: Race | null = null;
  /** Per-car state the effects need between frames (previous speed, wheel keys, emission clocks). */
  private carFx = new WeakMap<Vehicle, { prevSpeed: number; wheels: object[]; smokeClock: number; arcClock: number }>();
  private vignette: HTMLCanvasElement | null = null;
  private headlight: HTMLCanvasElement | null = null;
  /** Screen shake (view only): current strength in pixels. */
  private shake = 0;
  shakeEnabled = true;
  minimapEnabled = true;
  /** Frame-rate readout (Settings). */
  showFps = false;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fpsText = "";
  private minimap: { canvas: HTMLCanvasElement; scale: number; ox: number; oy: number; w: number; h: number } | null = null;
  private pulses: Pulse[] = [];
  private clock = 0;
  viewW = 0;
  viewH = 0;
  private dpr = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly assets: Assets,
  ) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = this.canvas.clientWidth || window.innerWidth;
    this.viewH = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
  }

  setRace(race: Race): void {
    this.layer = new TrackLayer(race.track, race.gridSlots);
    this.race = race;
    this.fx.clear();
    this.carFx = new WeakMap();
    this.pulses.length = 0;
    this.shake = 0;
    this.minimap = null;
  }

  /** Kick the camera (takedowns, nearby explosions, hard impacts). Purely visual. */
  /** Takeover: the supertruck's tag names whoever is driving it. */
  private truckLabel(race: Race): string {
    const d = race.truckDriver;
    return !d ? "SUPERTRUCK · NEUTRAL" : d.isPlayer ? "TRUCK · YOU" : `TRUCK · ${d.driverName.toUpperCase()}`;
  }

  /** Small one-off effects: a Smasher / Boomer scramble, or a Nuke Phantom radiant burn. */
  addSpark(x: number, y: number, kind: "scramble" | "radiant"): void {
    const fx = this.fx;
    if (kind === "scramble") {
      fx.ring(x, y, 0.5, 3.5, 0.35, "#ff4a8a", 0.25, 0.8);
      fx.chips(x, y, 14, "#ff4a8a", 7, 0.15, 0.35);
    } else {
      fx.flash(x, y, 3, "#ff3a3a", 0.16, 0.8);
      fx.chips(x, y, 18, "#ff6a3a", 8, 0.2, 0.4);
      fx.ring(x, y, 0.4, 3, 0.3, "#ffffff", 0.18, 0.7);
    }
  }

  addShake(px: number): void {
    if (this.shakeEnabled) this.shake = Math.min(14, Math.max(this.shake, px));
  }

  /** Effects quality from Settings: "full" or "reduced" (fewer particles, no smoke trails). */
  set effectsQuality(q: "full" | "reduced") {
    this.fx.density = q === "full" ? 1 : 0.4;
  }

  /** Level (ground or bridge) of whatever is nearest to a point, for decals. */
  private levelNear(x: number, y: number): number {
    if (!this.race || !this.layer?.overlay) return 0;
    let best = 0, bd = 14;
    for (const v of this.race.vehicles) {
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < bd) {
        bd = d;
        best = v.level;
      }
    }
    return best;
  }

  /** Area effect: explosion, shock pulse, jammer pulse and the rest. */
  addPulse(x: number, y: number, radius: number, kind: PulseKind, heading?: number, arc?: number): void {
    const max = kind === "explosion" ? 0.45 : 0.35;
    this.pulses.push({ x, y, radius, kind, life: max, max, heading, arc });
    if (this.pulses.length > 32) this.pulses.splice(0, this.pulses.length - 32);
    const fx = this.fx;
    switch (kind) {
      case "explosion":
        fx.explosion(x, y, radius, this.levelNear(x, y));
        break;
      case "shock":
        fx.flash(x, y, radius * 0.7, "#8ad7ff", 0.16, 0.8);
        fx.ring(x, y, 1, radius, 0.3, "#bfe9ff", 0.4);
        fx.ring(x, y, 0.5, radius * 0.75, 0.42, "#4aa8ff", 0.2, 0.6);
        fx.lightning(x, y, radius, "#bfe9ff", 0.22, 9);
        fx.sparks(x, y, 18, "#9fdcff", radius * 3.2, undefined, Math.PI, 0.3);
        break;
      case "emp":
        fx.flash(x, y, radius * 0.8, "#6aa8ff", 0.2, 0.7);
        for (const [d, w] of [[0, 0.45], [0.08, 0.25], [0.16, 0.15]] as const) fx.ring(x, y, 0.5 + d * 10, radius, 0.36 + d, "#8ab8ff", w, 0.85);
        fx.lightning(x, y, radius * 0.9, "#a8c8ff", 0.3, 12);
        break;
      case "jam":
        fx.ring(x, y, 1, radius, 0.36, "#c878ff", 0.25);
        fx.ring(x, y, 0.5, radius * 0.6, 0.5, "#ff5ad8", 0.12, 0.6);
        fx.chips(x, y, 30, "#c878ff", radius * 2.4, 0.3, 0.5);
        fx.chips(x, y, 14, "#ff5ad8", radius * 1.6, 0.22, 0.5);
        break;
      case "vector":
        fx.flash(x, y, radius * 0.6, "#ff5a6e", 0.14, 0.7);
        fx.ring(x, y, 1, radius, 0.3, "#ff8a9a", 0.35);
        fx.sparks(x, y, 26, "#ff5a6e", radius * 3.5, undefined, Math.PI, 0.32);
        break;
      case "ram":
      case "blast": {
        // Neutron Blast: a green shockwave fanning out ahead of the cab. Pulse Ram: the same in red.
        const h = heading ?? 0, a = arc ?? 0.6;
        const ram = kind === "ram";
        fx.flash(x, y, 3.5, ram ? "#ff5a3a" : "#b6ff3a", 0.12, 0.9);
        for (let i = 0; i < Math.round(40 * fx.density); i++) {
          const ang = h + (Math.random() * 2 - 1) * a, sp = radius * (1.4 + Math.random() * 1.6);
          fx.add(PK.Glow, x, y, Math.cos(ang) * sp, Math.sin(ang) * sp, 0.25 + Math.random() * 0.2, 0.5 + Math.random() * 0.4, 0.1, Math.random() < 0.4 ? "#ffffff" : ram ? "#ff3a3a" : "#7dff2a", 0.85, 0.5);
        }
        break;
      }
      case "phase":
        // Phase Mine: a red tear in space that folds inward.
        fx.flash(x, y, radius * 0.8, "#ff2a3a", 0.2, 0.75);
        fx.ring(x, y, radius, 0.4, 0.4, "#ff5a6a", 0.32);
        fx.ring(x, y, radius * 0.7, 0.2, 0.5, "#ffffff", 0.12, 0.6);
        fx.chips(x, y, 26, "#ff2a3a", radius * 2.2, 0.22, 0.5);
        fx.chips(x, y, 12, "#ffffff", radius * 1.4, 0.14, 0.4);
        break;
      case "displace":
        fx.flash(x, y, radius * 0.7, "#22e6ff", 0.18, 0.7);
        fx.ring(x, y, radius, 0.6, 0.36, "#7ff4ff", 0.3);
        fx.ring(x, y, 1, radius, 0.3, "#22e6ff", 0.3);
        fx.sparks(x, y, 20, "#7ff4ff", radius * 3, undefined, Math.PI, 0.32);
        break;
    }
  }

  /** Weapon fire: the shot itself, a muzzle flash, and what happens where it lands. */
  addShot(s: ShotEvent): void {
    const fx = this.fx;
    const w = s.weapon;
    const col = w.tracer.color;
    const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    switch (w.id) {
      case "railgun":
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: col, life: 0.5, width: 0.45, style: "rail" });
        fx.flash(s.x1, s.y1, 3.4, col, 0.16);
        fx.ring(s.x1, s.y1, 0.4, 3.2, 0.28, col, 0.3, 0.8);
        // Ionised air left hanging along the path.
        for (let d = 0; d < len; d += 1.2 / Math.max(0.4, fx.density)) {
          const u = d / len;
          fx.add(PK.Glow, s.x1 + (s.x2 - s.x1) * u, s.y1 + (s.y2 - s.y1) * u, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.5, 0.35, 0.9, col, 0.35, 0.3);
        }
        break;
      case "neutron-ray":
        // A thick column of green light, a blinding flash at both ends, and a shockwave.
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: "#7dff2a", life: 0.6, width: 1.1, style: "beam" });
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: "#f4ffe0", life: 0.4, width: 0.35, style: "rail" });
        fx.flash(s.x1, s.y1, 5, "#b6ff3a", 0.22);
        fx.flash(s.x2, s.y2, 6, "#ffffff", 0.2);
        fx.ring(s.x2, s.y2, 0.5, 7, 0.4, "#7dff2a", 0.5, 0.8);
        fx.chips(s.x2, s.y2, 30, "#b6ff3a", 14, 0.25, 0.5);
        for (let d = 0; d < len; d += 1 / Math.max(0.4, fx.density)) {
          const u = d / len;
          fx.add(PK.Glow, s.x1 + (s.x2 - s.x1) * u, s.y1 + (s.y2 - s.y1) * u, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 0.6 + Math.random() * 0.5, 0.5, 1.2, "#7dff2a", 0.3, 0.3);
        }
        break;
      case "null-lance":
        // A crimson void beam: a hard core with a dark fringe, and red glitch chips where it lands.
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: col, life: 0.34, width: 0.32, style: "rail" });
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: "#ffffff", life: 0.16, width: 0.1, style: "beam" });
        fx.flash(s.x1, s.y1, 2.8, col, 0.14);
        fx.ring(s.x1, s.y1, 0.3, 2.4, 0.24, col, 0.22, 0.8);
        for (let d = 0; d < len; d += 1.6 / Math.max(0.4, fx.density)) {
          const u = d / len;
          fx.add(PK.Glow, s.x1 + (s.x2 - s.x1) * u, s.y1 + (s.y2 - s.y1) * u, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.4, 0.3, 0.9, col, 0.28, 0.3);
        }
        fx.chips(s.x2, s.y2, 10, col, 9, 0.2, 0.35);
        break;
      case "precision-rifle":
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: col, life: 0.26, width: 0.24, style: "beam" });
        fx.flash(s.x1, s.y1, 2.2, "#ffe9a8", 0.1);
        fx.sparks(s.x1, s.y1, 4, "#fff3b0", 10, ang, 0.35, 0.18);
        // Vapour trail.
        if (fx.density > 0.5) for (let d = 1; d < len; d += 1.6) {
          const u = d / len;
          fx.add(PK.Smoke, s.x1 + (s.x2 - s.x1) * u, s.y1 + (s.y2 - s.y1) * u, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, 0.8 + Math.random() * 0.4, 0.25, 0.8, "rgb(150,150,160)", 0.16, 0.5);
        }
        break;
      case "scattergun":
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: col, life: 0.09, width: 0.09, style: "bolt" });
        fx.flash(s.x1, s.y1, 1.3, "#ffcf7a", 0.06, 0.5);
        if (Math.random() < 0.3) fx.smoke(s.x1, s.y1, 1, 0.5, 0.5, 90, 1, 0.2);
        break;
      case "vulcan-cannon":
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: col, life: 0.07, width: 0.14, style: "bolt" });
        fx.flash(s.x1, s.y1, 1.2, "#ffb070", 0.05);
        // Spent casing flicked out to the side.
        fx.add(PK.Chip, s.x1, s.y1, Math.cos(ang + Math.PI / 2) * 5 + (Math.random() - 0.5) * 2, Math.sin(ang + Math.PI / 2) * 5 + (Math.random() - 0.5) * 2, 0.4, 0.14, 0.12, "#d9b45a", 1, 0.05);
        break;
      default:
        fx.bolt({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, color: col, life: Math.max(0.08, w.tracer.life), width: Math.max(0.1, w.tracer.width), style: "bolt" });
        fx.flash(s.x1, s.y1, 1.1, col, 0.06);
    }
    // Where it lands.
    const heavy = w.id === "railgun" || w.id === "precision-rifle";
    if (s.hit) {
      fx.flash(s.x2, s.y2, heavy ? 2.6 : 1.1, col, heavy ? 0.14 : 0.07);
      fx.sparks(s.x2, s.y2, heavy ? 14 : 4, "#ffd27a", heavy ? 18 : 11, ang + Math.PI, 1.1, 0.3);
      fx.sparks(s.x2, s.y2, heavy ? 6 : 2, s.hit.def.color, 9, ang + Math.PI, 1.3, 0.3);
      if (heavy) fx.ring(s.x2, s.y2, 0.3, 2.2, 0.22, col, 0.2, 0.7);
      if (w.id === "razor-darts") fx.chips(s.x2, s.y2, 2, "#ff5a6a", 6, 0.12, 0.3);
    } else if (s.blocked) {
      fx.flash(s.x2, s.y2, 0.9, col, 0.06, 0.7);
      fx.sparks(s.x2, s.y2, heavy ? 8 : 3, "#c8d4ff", 9, ang + Math.PI, 1.2, 0.25);
      fx.smoke(s.x2, s.y2, heavy ? 3 : 1, 0.6, 0.6, 110, 1, 0.22);
    }
  }

  /** Visual-only particles for impacts (collisions, wall strikes, shield breaks). */
  addSparks(x: number, y: number, intensity: number, color = "#ffd27a"): void {
    const n = Math.min(18, 4 + Math.round(intensity * 2.5));
    this.fx.sparks(x, y, n, color, (2 + intensity) * 2.2, undefined, Math.PI, 0.4);
    this.fx.sparks(x, y, Math.ceil(n / 3), "#fff2c8", (2 + intensity) * 2.5, undefined, Math.PI, 0.25);
    if (intensity > 3) {
      this.fx.flash(x, y, 0.8 + intensity * 0.15, color, 0.08, 0.6);
      this.fx.chips(x, y, Math.round(intensity / 2), "#3a3f4c", 6 + intensity, 0.16, 0.5);
    }
  }

  /** Police light bars alternate red and blue. */
  private policeColor(): string {
    return Math.floor(this.clock * 6) % 2 ? "#ff3340" : "#3a7bff";
  }

  /** ??? arrives: a burst of fire and a shockwave where it appears. */
  addBossArrival(v: Vehicle): void {
    this.fx.ring(v.x, v.y, 1, 22, 0.8, "#ff5014", 0.5, 0.9);
    this.fx.ring(v.x, v.y, 0.5, 14, 1, "#ffb02a", 0.25, 0.7);
    this.fx.fire(v.x, v.y, 24, 2.2, 0.9, 7);
    this.fx.flash(v.x, v.y, 10, "#ff7a2a", 0.3, 0.9);
    this.fx.lightning(v.x, v.y, 7, "#ffb02a", 0.6, 8);
  }

  /** Out of an Elimination race: the car blows apart and is gone. */
  addElimination(v: Vehicle): void {
    this.fx.explosion(v.x, v.y, 8, v.level, true);
    this.fx.ring(v.x, v.y, 1, 16, 0.7, "#ff5a6a", 0.4, 0.9);
    this.fx.chips(v.x, v.y, 26, v.def.color, 18, 0.35, 1.1);
    this.fx.lightning(v.x, v.y, 6, "#ff8a9a", 0.4, 8);
  }

  /** A car knocked out: a burst at the car with crackling arcs. */
  addTakedown(v: Vehicle): void {
    this.fx.explosion(v.x, v.y, 7, v.level, true);
    this.fx.lightning(v.x, v.y, 5, "#bfe9ff", 0.5, 6);
  }

  /** A conventional shield absorbing a hit, or collapsing. */
  addShieldHit(v: Vehicle, broke: boolean): void {
    const len = v.def.visualLength;
    if (broke) {
      this.fx.ring(v.x, v.y, len * 0.5, len * 1.4, 0.4, "#8ad0ff", 0.25);
      this.fx.chips(v.x, v.y, 18, "#9fd8ff", 12, 0.3, 0.6);
      this.fx.flash(v.x, v.y, len, "#6ab8ff", 0.16, 0.8);
    } else {
      this.fx.ring(v.x, v.y, len * 0.55, len * 0.75, 0.18, "#bfe2ff", 0.14, 0.7);
    }
  }

  /**
   * Continuous effects driven by the state of the race (not by events): exhaust and smoke
   * trails, fire, damaged and disabled cars, boosts, tyre marks, beams.
   */
  private ambient(race: Race, dt: number, alpha: number): void {
    const fx = this.fx;
    const rate = (perSecond: number): number => {
      const k = perSecond * dt * fx.density;
      return Math.floor(k) + (Math.random() < k % 1 ? 1 : 0);
    };
    // Projectiles.
    for (const p of race.combat.projectiles) {
      const payload = p.def.payload ?? "rocket";
      if (payload === "rocket") {
        for (let i = rate(70); i > 0; i--) {
          const back = Math.random() * 1.2 + 0.6;
          fx.add(PK.Smoke, p.x - p.dx * back, p.y - p.dy * back, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, 0.9 + Math.random() * 0.6, 0.35, 1.5, "rgb(118,116,122)", 0.32, 0.4);
        }
        for (let i = rate(40); i > 0; i--) fx.add(PK.Fire, p.x - p.dx * 0.8, p.y - p.dy * 0.8, -p.dx * 6, -p.dy * 6, 0.1, 0.35, 0.6, "#ffe9a8", 0.9, 0.3);
      } else if (payload === "snare") {
        for (let i = rate(60); i > 0; i--) fx.add(PK.Glow, p.x - p.dx * 0.6, p.y - p.dy * 0.6, (Math.random() - 0.5), (Math.random() - 0.5), 0.35, 0.3, 0.1, "#b6ff1a", 0.6, 0.3);
      } else {
        // Gravity orb: motes spiralling in.
        for (let i = rate(40); i > 0; i--) {
          const a = Math.random() * Math.PI * 2, r = 2.2;
          fx.add(PK.Glow, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, -Math.cos(a) * 4 + -Math.sin(a) * 3 + p.dx * p.speed, -Math.sin(a) * 4 + Math.cos(a) * 3 + p.dy * p.speed, 0.4, 0.25, 0.1, "#c58bff", 0.8, 0.5);
        }
      }
    }
    // Gravity Well fields: motes drawn in from the edge.
    for (const f of race.combat.fields) {
      for (let i = rate(50); i > 0; i--) {
        const a = Math.random() * Math.PI * 2, r = f.radius * (0.7 + Math.random() * 0.3);
        const sp = r / 0.8;
        fx.add(PK.Glow, f.x + Math.cos(a) * r, f.y + Math.sin(a) * r, -Math.cos(a) * sp - Math.sin(a) * sp * 0.6, -Math.sin(a) * sp + Math.cos(a) * sp * 0.6, 0.75, 0.3, 0.12, "#b07cff", 0.7, 0.9);
      }
    }
    for (const car of race.vehicles) {
      if (car.eliminated) continue;
      const c = car.combat;
      let st = this.carFx.get(car);
      if (!st) this.carFx.set(car, (st = { prevSpeed: car.speed, wheels: [{}, {}, {}, {}], smokeClock: 0, arcClock: 0 }));
      const p = this.carPos(car, alpha);
      const ch = Math.cos(p.h), sh = Math.sin(p.h);
      const vx = ch * car.speed, vy = sh * car.speed;
      const len = car.def.visualLength;
      const rearX = p.x - ch * len * 0.45, rearY = p.y - sh * len * 0.45;

      // Flamethrower: the cone shows exactly what burns; the particles make it look like fire.
      if (c.flame > 0 && c.weapon.def.kind === "flame") {
        const def = c.weapon.def;
        const ox = p.x + ch * car.halfLength, oy = p.y + sh * car.halfLength;
        for (let i = rate(160); i > 0; i--) {
          const a = p.h + (Math.random() * 2 - 1) * def.cone * 0.85;
          const sp = def.range / 0.32;
          fx.add(PK.Fire, ox, oy, vx + Math.cos(a) * sp, vy + Math.sin(a) * sp, 0.3 + Math.random() * 0.08, 0.25, 1.5 + Math.random(), Math.random() < 0.4 ? "#fff1b8" : "#ffb347", 0.75, 0.25);
        }
        for (let i = rate(18); i > 0; i--) {
          const a = p.h + (Math.random() * 2 - 1) * def.cone;
          fx.add(PK.Smoke, ox + Math.cos(a) * def.range * 0.9, oy + Math.sin(a) * def.range * 0.9, vx * 0.5, vy * 0.5, 0.7, 0.6, 2, "rgb(40,36,36)", 0.3, 0.4);
        }
      }

      // Boost exhaust.
      const s = c.status;
      const boost = s.has("boostSpeed") ? "#ffb347" : s.has("boostAccel") ? "#b6ff1a" : s.has("boostHandling") ? "#22e6ff" : null;
      if (boost) {
        for (let i = rate(70); i > 0; i--) {
          const side = (Math.random() - 0.5) * car.halfWidth * 1.2;
          fx.add(PK.Glow, rearX - sh * side, rearY + ch * side, vx * 0.4 - ch * 8, vy * 0.4 - sh * 8, 0.22, 0.45, 0.15, boost, 0.8, 0.2);
        }
      }

      // Damage: smoke from a hurt car, fire when it is nearly done, a heavy plume and arcs when disabled.
      const f = c.health / c.maxHealth;
      if (c.disabled) {
        for (let i = rate(26); i > 0; i--) fx.add(PK.Smoke, p.x + (Math.random() - 0.5) * 1.5, p.y + (Math.random() - 0.5) * 1.5, vx * 0.3 + (Math.random() - 0.5) * 1.5 + 1.2, vy * 0.3 + (Math.random() - 0.5) * 1.5 + 1.6, 1.4 + Math.random() * 0.8, 0.8, 3.4, "rgb(58,58,64)", 0.55, 0.5);
        for (let i = rate(10); i > 0; i--) fx.fire(p.x, p.y, 1, 0.8, 0.35, 1.5, vx * 0.3, vy * 0.3);
        st.arcClock -= dt;
        if (st.arcClock <= 0) {
          st.arcClock = 0.25 + Math.random() * 0.5;
          fx.lightning(p.x, p.y, 2.4, "#9fd8ff", 0.12, 3);
        }
      } else if (f < 0.4 && !car.finished) {
        const k = (0.4 - f) / 0.4;
        for (let i = rate(6 + k * 26); i > 0; i--) fx.add(PK.Smoke, rearX, rearY, vx * 0.55 + (Math.random() - 0.5) * 1.2, vy * 0.55 + (Math.random() - 0.5) * 1.2, 0.8 + k * 0.6, 0.4, 1.6 + k * 1.2, `rgb(${Math.round(110 - k * 50)},${Math.round(110 - k * 50)},${Math.round(116 - k * 50)})`, 0.35 + k * 0.2, 0.3);
        if (f < 0.15) for (let i = rate(10); i > 0; i--) fx.fire(rearX, rearY, 1, 0.45, 0.25, 1, vx * 0.6, vy * 0.6);
      }

      // Tyre marks while sliding beyond grip or braking hard.
      const decel = (st.prevSpeed - car.speed) / Math.max(1e-3, dt);
      st.prevSpeed = car.speed;
      const marking = !car.intangible && car.speed > 4 && (car.sliding > 1.2 || decel > 14 || s.has("tractionLoss"));
      const wheelPts: [number, number][] = [
        [-0.32, -0.36],
        [-0.32, 0.36],
        [0.3, -0.36],
        [0.3, 0.36],
      ];
      const wid = len * car.def.spriteAspect;
      if (car.def.supertruck) {
        // Supertrucks: marks under the cab's wheels and the trailer's, wherever the trailer has swung.
        const pts = this.truckWheels(car, p.x, p.y, p.h);
        while (st.wheels.length < pts.length) st.wheels.push({});
        pts.forEach(([wx, wy], k) => fx.skid(st!.wheels[k], wx, wy, car.level, marking && (k >= 2 || car.sliding > 3)));
      } else wheelPts.forEach(([al, ac], k) => {
        const front = k >= 2;
        const on = marking && (!front || car.sliding > 3);
        fx.skid(st!.wheels[k], p.x + ch * al * len - sh * ac * wid, p.y + sh * al * len + ch * ac * wid, car.level, on);
      });
      if (marking && car.sliding > 2.5) for (let i = rate(14); i > 0; i--) fx.add(PK.Smoke, rearX, rearY, vx * 0.2, vy * 0.2, 0.7, 0.4, 1.6, "rgb(150,150,158)", 0.14, 0.3);

      // Tractor beam: motes flowing from the target back to the beam's owner.
      const eq = c.equip;
      if (eq && eq.engaged && eq.target && eq.def.kind === "tractor") {
        const b = this.carPos(eq.target, alpha);
        for (let i = rate(40); i > 0; i--) {
          const dx = p.x - b.x, dy = p.y - b.y;
          fx.add(PK.Glow, b.x, b.y, dx / 0.4 + vx, dy / 0.4 + vy, 0.4, 0.3, 0.2, "#5ae6ff", 0.8, 1);
        }
      }
    }
  }

  draw(race: Race, camera: Camera, alpha: number, frameDt: number, simPaused: boolean): void {
    const ctx = this.ctx;
    const { viewW, viewH, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = race.track.def.theme.ground;
    ctx.fillRect(0, 0, viewW, viewH);

    // World transform (plus a little shake, which never touches the simulation).
    const z = camera.zoom;
    let sx = 0, sy = 0;
    if (this.shake > 0.1 && !simPaused) {
      sx = (Math.random() * 2 - 1) * this.shake;
      sy = (Math.random() * 2 - 1) * this.shake;
      this.shake *= Math.exp(-9 * frameDt);
    }
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (viewW / 2 - camera.x * z + sx), dpr * (viewH / 2 - camera.y * z + sy));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // Visible world rectangle: only that part of the pre-rendered layers is drawn.
    const view = { x: camera.x - (viewW / 2 + 20) / z, y: camera.y - (viewH / 2 + 20) / z, w: (viewW + 40) / z, h: (viewH + 40) / z };
    if (this.layer) {
      const l = this.layer;
      // Zoomed out, the half-resolution copy looks the same and costs a quarter as much.
      const useHalf = z * this.dpr < l.scale * 0.75;
      // Bilinear filtering is plenty for the background and several times cheaper than "high".
      ctx.imageSmoothingQuality = "low";
      this.blitPart(ctx, useHalf ? l.half : l.canvas, useHalf ? l.scale / 2 : l.scale, l.originX, l.originY, l.width, l.height, view);
      ctx.imageSmoothingQuality = "high";
    }

    if (!simPaused) {
      this.clock += frameDt;
      this.ambient(race, frameDt, alpha);
      this.fx.update(frameDt);
    }
    // Ground level first, then any bridge deck, then whatever is up on the bridge.
    const bridge = this.layer?.overlay ?? null;
    this.drawFields(ctx, race);
    for (const level of bridge ? [0, 1] : [-1]) {
      if (level === 1 && this.layer && bridge) {
        const r = this.layer.overlayRect;
        ctx.imageSmoothingQuality = "low";
        this.blitPart(ctx, bridge, this.layer.scale, r.x, r.y, r.w, r.h, view);
        ctx.imageSmoothingQuality = "high";
      }
      this.fx.drawDecals(ctx, level);
      this.drawLights(ctx, race, alpha, level);
      this.drawHazards(ctx, race, z, level);
      for (const car of race.vehicles) if ((level < 0 || car.level === level) && !car.eliminated) this.drawCar(ctx, car, alpha, z);
      for (const d of race.combat.decoys) if (level < 0 || d.level === level) this.drawCar(ctx, d, alpha, z);
    }
    this.drawFlames(ctx, race, alpha);
    this.drawNeutron(ctx, race, alpha);
    this.drawBeams(ctx, race, alpha);
    this.drawProjectiles(ctx, race, alpha, z);

    // Particles, beams and lightning.
    this.fx.draw(ctx, this.clock);

    // Faint outline of each area effect's true radius, so its reach stays readable.
    if (!simPaused) {
      for (const p of this.pulses) p.life -= frameDt;
      this.pulses = this.pulses.filter((p) => p.life > 0);
    }
    for (const p of this.pulses) {
      const t = 1 - p.life / p.max;
      const col = PULSE_COLORS[p.kind];
      if ((p.kind === "blast" || p.kind === "ram") && p.heading !== undefined) {
        // A wedge that sweeps outwards: the Neutron Blast's reach.
        const a = p.arc ?? 0.6, r = p.radius * (0.35 + 0.65 * t);
        const g = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, r);
        g.addColorStop(0, `rgba(230,255,200,${0.5 * (1 - t)})`);
        g.addColorStop(0.6, `rgba(${col},${0.3 * (1 - t)})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.arc(p.x, p.y, r, p.heading - a, p.heading + a);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = `rgba(${col},${0.7 * (1 - t)})`;
        ctx.lineWidth = 0.16;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, p.heading - a, p.heading + a);
        ctx.stroke();
        continue;
      }
      if (p.kind === "jam" || p.kind === "emp") ctx.setLineDash([0.9, 0.6]);
      ctx.strokeStyle = `rgba(${col},${0.35 * (1 - t)})`;
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Screen-space: vignette, then markers.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawVignette(ctx);
    this.drawMarkers(ctx, race, camera, alpha);
    if (this.minimapEnabled && camera.mode === "follow") this.drawMinimap(ctx, race, alpha);
    if (this.showFps) {
      this.fpsFrames++;
      this.fpsTime += frameDt;
      if (this.fpsTime >= 0.5) {
        this.fpsText = `${Math.round(this.fpsFrames / this.fpsTime)} fps · ${((this.fpsTime / this.fpsFrames) * 1000).toFixed(1)} ms`;
        this.fpsFrames = 0;
        this.fpsTime = 0;
      }
      ctx.font = "600 11px Consolas, monospace";
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(6,8,16,0.75)";
      ctx.fillRect(this.viewW / 2 - 70, this.viewH - 64, 140, 18);
      ctx.fillStyle = "#7dffb0";
      ctx.fillText(this.fpsText, this.viewW / 2 - 64, this.viewH - 55);
    }
  }

  private carPos(car: Vehicle, alpha: number): { x: number; y: number; h: number } {
    return {
      x: lerp(car.prevX, car.x, alpha),
      y: lerp(car.prevY, car.y, alpha),
      h: lerpAngle(car.prevHeading, car.heading, alpha),
    };
  }

  private drawCar(ctx: CanvasRenderingContext2D, car: Vehicle, alpha: number, zoom: number): void {
    const p = this.carPos(car, alpha);
    const len = car.def.visualLength;
    const wid = len * car.def.spriteAspect;
    const sprite = this.assets.cars.get(car.def.id);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Coloured under-glow so cars read clearly against the asphalt.
    const g = ctx.createRadialGradient(0, 0, 0.4, 0, 0, len * 0.95);
    g.addColorStop(0, hexA(car.def.color, car.isPlayer ? 0.42 : 0.3));
    g.addColorStop(1, hexA(car.def.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, len * 0.95, 0, Math.PI * 2);
    ctx.fill();

    const cs = car.combat;
    if (cs.protectedNow) {
      // Recovery protection: pulsing ring.
      ctx.strokeStyle = "rgba(190,240,255,0.9)";
      ctx.lineWidth = 0.14;
      ctx.setLineDash([0.5, 0.35]);
      ctx.beginPath();
      ctx.arc(0, 0, len * (0.62 + 0.04 * Math.sin(this.clock * 14)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (cs.shield > 0) {
      // Conventional shield: a visible field around the car, fading as it weakens.
      const f = cs.shield / Math.max(1, cs.shieldMax);
      ctx.fillStyle = `rgba(90,170,255,${0.1 + 0.14 * f})`;
      ctx.strokeStyle = `rgba(150,210,255,${0.5 + 0.4 * f})`;
      ctx.lineWidth = 0.12;
      ctx.beginPath();
      ctx.ellipse(0, 0, len * 0.66, len * 0.5, p.h, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const st = cs.status;
    if (st.has("veil")) {
      // Ember Veil: a shimmering heat haze out to the burn radius, a white-hot rim on the body,
      // and embers lifting off it.
      const r = cs.equip?.def.range ?? 8.5;
      const flick = 0.85 + 0.15 * Math.sin(this.clock * 17) * Math.sin(this.clock * 7.3);
      const g = ctx.createRadialGradient(0, 0, len * 0.3, 0, 0, r);
      g.addColorStop(0, `rgba(255,210,120,${0.7 * flick})`);
      g.addColorStop(0.4, `rgba(255,110,30,${0.42 * flick})`);
      g.addColorStop(0.85, `rgba(230,40,10,${0.22 * flick})`);
      g.addColorStop(1, "rgba(160,20,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,140,50,${0.75 * flick})`;
      ctx.lineWidth = 0.18;
      ctx.setLineDash([0.9, 0.6]);
      ctx.lineDashOffset = -this.clock * 4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      if (Math.random() < 0.7 * this.fx.density) {
        const a = Math.random() * Math.PI * 2, rr = len * (0.4 + Math.random() * 0.3);
        this.fx.add(PK.Glow, car.x + Math.cos(a) * rr, car.y + Math.sin(a) * rr, Math.cos(a) * (2 + Math.random() * 4), Math.sin(a) * (2 + Math.random() * 4),
          0.5 + Math.random() * 0.5, 0.22 + Math.random() * 0.18, 0.04, Math.random() < 0.5 ? "#ffb03a" : "#ff4a1a", 0.9, 0.25);
      }
    }
    // Intangible cars are drawn as ghosts: flickering while disabled, steady while phased.
    if (car.intangible) ctx.globalAlpha = cs.disabled ? 0.32 + 0.1 * Math.sin(this.clock * 30) : st.has("phase") ? 0.36 : 0.55;
    // A hologram looks almost like the real car: slightly translucent with a faint shimmer.
    // An Echo Cloak double is drawn exactly like a solid car.
    if (car.isDecoy) ctx.globalAlpha = car.decoySolid ? 1 : 0.72 + 0.1 * Math.sin(this.clock * 23);
    const echo = st.has("echo");
    if (echo) ctx.globalAlpha = 0.3;

    // The sprite files have the nose pointing DOWN (+y). Rotating by (heading - 90deg)
    // maps image +y onto the direction of travel.
    ctx.rotate(p.h + SPRITE_ROTATION[car.def.spriteFront]);

    const truck = car.def.supertruck;
    if (truck && sprite) {
      this.drawTruck(ctx, car, p.h, zoom, truck, sprite);
      if (echo) this.drawGlitch(ctx, len * zoom < 90 ? sprite.small : sprite.image, wid, len);
    } else {
    // Drop shadow.
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    roundRect(ctx, -wid * 0.42 + 0.25, -len * 0.46 + 0.3, wid * 0.84, len * 0.92, 0.5);
    ctx.fill();
    }

    if (truck && sprite) {
      // Drawn above.
    } else if (sprite) {
      const img = len * zoom < 90 ? sprite.small : sprite.image;
      ctx.drawImage(img, -wid / 2, -len / 2, wid, len);
      if (echo) this.drawGlitch(ctx, img, wid, len);
      if (st.has("veil")) {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.28 + 0.12 * Math.sin(this.clock * 23);
        ctx.drawImage(img, -wid / 2, -len / 2, wid, len);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      }
    } else {
      // Artwork failed to load: show an obvious placeholder outline, never a fake car.
      ctx.strokeStyle = car.def.color;
      ctx.lineWidth = 0.15;
      ctx.strokeRect(-car.halfWidth, -car.halfLength, car.halfWidth * 2, car.halfLength * 2);
    }
    ctx.globalAlpha = 1;
    if (st.has("reversed")) {
      // Phase Mine: controls reversed. Two red arrows chase each other round the car.
      ctx.strokeStyle = "rgba(255,60,80,0.85)";
      ctx.lineWidth = 0.14;
      const r = len * 0.62, a0 = -this.clock * 4;
      for (const k of [0, Math.PI]) {
        ctx.beginPath();
        ctx.arc(0, 0, r, a0 + k, a0 + k + 1.3);
        ctx.stroke();
        const ax = Math.cos(a0 + k), ay = Math.sin(a0 + k);
        ctx.beginPath();
        ctx.moveTo(ax * r, ay * r);
        ctx.lineTo(ax * r + (ay * 0.5 + ax * 0.3), ay * r + (-ax * 0.5 + ay * 0.3));
        ctx.moveTo(ax * r, ay * r);
        ctx.lineTo(ax * r + (ay * 0.5 - ax * 0.3), ay * r + (-ax * 0.5 - ay * 0.3));
        ctx.stroke();
      }
    }
    if (cs.thrustFx !== 0) {
      // Side thruster: a short jet from the side opposite the push (sprite space: x is across the car).
      const f = Math.abs(cs.thrustFx), side = Math.sign(cs.thrustFx);
      const flip = car.def.spriteFront === "down" || car.def.spriteFront === "up" ? (car.def.spriteFront === "down" ? 1 : -1) : 0;
      if (flip) {
        const x0 = side * flip * (wid / 2);
        ctx.globalCompositeOperation = "lighter";
        for (const yy of [-len * 0.25, len * 0.22]) {
          const g = ctx.createLinearGradient(x0, yy, x0 + side * flip * 2.4 * f, yy);
          g.addColorStop(0, `rgba(255,255,255,${0.9 * f})`);
          g.addColorStop(0.35, `rgba(120,200,255,${0.7 * f})`);
          g.addColorStop(1, "rgba(60,120,255,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(x0, yy - 0.28);
          ctx.lineTo(x0 + side * flip * 2.6 * f, yy);
          ctx.lineTo(x0, yy + 0.28);
          ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
      }
    }
    if (cs.hitFlash > 0) {
      // Brief white flash when struck.
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = `rgba(255,255,255,${Math.min(0.5, cs.hitFlash * 3.5)})`;
      roundRect(ctx, -wid * 0.4, -len * 0.46, wid * 0.8, len * 0.92, 0.5);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();
  }

  /** The trailer's drawn angle relative to the cab (radians, + = towards +y in the car's frame). */
  private trailerAngle(car: Vehicle, heading: number): number {
    const st = this.trailers.get(car);
    if (!st) return 0;
    return clamp(Math.atan2(Math.sin(st.h - heading), Math.cos(st.h - heading)), -TRAILER_MAX_ANGLE, TRAILER_MAX_ANGLE);
  }

  /** Trailer heading per supertruck (drawn articulation), and when it was last updated. */
  private trailers = new WeakMap<Vehicle, { h: number; t: number }>();

  /**
   * A supertruck: the trailer swings on its hitch behind the cab (a kinematic trailer: it
   * turns towards the cab's heading at a rate set by speed and its length), then the cab.
   * The frame here has +y pointing forward (the cab sprite's nose is down).
   */
  private drawTruck(ctx: CanvasRenderingContext2D, car: Vehicle, heading: number, zoom: number, t: NonNullable<CarDef["supertruck"]>, cab: { image: CanvasImageSource; small: CanvasImageSource }): void {
    const L = car.def.visualLength;
    const st = this.trailers.get(car) ?? { h: heading, t: this.clock };
    const dt = clamp(this.clock - st.t, 0, 0.1);
    const lever = Math.max(2, t.trailerLength - 1.6);
    const rel = Math.atan2(Math.sin(heading - st.h), Math.cos(heading - st.h));
    st.h += (car.speed / lever) * Math.sin(rel) * dt;
    // Never jack-knife further than the body (and its hitbox) can sensibly allow, and never so far
    // that the trailer's front corners swing into the cab.
    const art = clamp(Math.atan2(Math.sin(st.h - heading), Math.cos(st.h - heading)), -TRAILER_MAX_ANGLE, TRAILER_MAX_ANGLE);
    st.h = heading + art;
    st.t = this.clock;
    this.trailers.set(car, st);

    const hitchY = L / 2 - t.hitchFromFront;
    const trailer = this.assets.cars.get(car.def.id + ":trailer");
    const small = t.cabLength * zoom < 60;
    // Trailer: from just ahead of the hitch backwards, rotated by the articulation angle.
    ctx.save();
    ctx.translate(0, hitchY);
    ctx.rotate(art);
    const tw = t.trailerLength * t.trailerAspect;
    // The trailer starts at the hitch: its front edge is trailerGap behind the pivot.
    const tFront = -t.trailerGap, tCentre = tFront - t.trailerLength / 2;
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    roundRect(ctx, -tw * 0.45 + 0.25, tCentre - t.trailerLength * 0.47 + 0.3, tw * 0.9, t.trailerLength * 0.94, 0.4);
    ctx.fill();
    ctx.restore();
    const cw = t.cabLength * t.cabAspect;
    const cy = L / 2 - t.cabLength / 2;
    const drawTrailer = (): void => {
      if (!trailer) return;
      ctx.save();
      ctx.translate(0, hitchY);
      ctx.rotate(art);
      ctx.translate(0, tCentre);
      // Artwork with its hitch at the top is turned so the hitch faces the cab; "down" artwork already does.
      if (t.trailerFront !== "down") ctx.rotate(Math.PI);
      ctx.drawImage(small ? trailer.small : trailer.image, -tw / 2, -t.trailerLength / 2, tw, t.trailerLength);
      ctx.restore();
    };
    const drawCab = (): void => {
      ctx.fillStyle = "rgba(0,0,0,0.38)";
      roundRect(ctx, -cw * 0.42 + 0.25, cy - t.cabLength * 0.46 + 0.3, cw * 0.84, t.cabLength * 0.92, 0.5);
      ctx.fill();
      ctx.drawImage(small ? cab.small : cab.image, -cw / 2, cy - t.cabLength / 2, cw, t.cabLength);
    };
    // Usually the cab sits over the trailer's nose; the X-52's trailer coupling sits on top of the cab's hitch.
    if (t.trailerOver) {
      drawCab();
      drawTrailer();
    } else {
      drawTrailer();
      drawCab();
    }
  }

  /**
   * Supertruck wheel positions in world space (for skid marks): the cab's axles, then the
   * trailer's, following the trailer round its hitch. The first cab axle steers.
   */
  private truckWheels(car: Vehicle, x: number, y: number, h: number): [number, number][] {
    const t = car.def.supertruck!;
    const L = car.def.visualLength;
    const ch = Math.cos(h), sh = Math.sin(h);
    const local: [number, number][] = [];
    const cw = t.cabLength * t.cabAspect * 0.4;
    for (const a of t.cabAxles) for (const side of [-1, 1]) local.push([L / 2 - a, side * cw]);
    const art = this.trailerAngle(car, h);
    const ux = Math.cos(art), uy = Math.sin(art);
    const hx = L / 2 - t.hitchFromFront;
    const tw = t.trailerLength * t.trailerAspect * 0.42;
    for (const a of t.trailerAxles) {
      const back = t.trailerGap + a;
      for (const side of [-1, 1]) local.push([hx - ux * back - uy * side * tw, -uy * back + ux * side * tw]);
    }
    return local.map(([lx, ly]) => [x + ch * lx - sh * ly, y + sh * lx + ch * ly]);
  }

  /**
   * Echo Cloak: the car breaks into sliding horizontal bands with red / cyan colour
   * fringes and the odd stray block, re-rolled a dozen times a second.
   */
  private drawGlitch(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, wid: number, len: number): void {
    const tick = Math.floor(this.clock * 12);
    const rnd = (i: number): number => {
      const x = Math.sin(tick * 127.1 + i * 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const bands = 7;
    const prevA = ctx.globalAlpha;
    for (let i = 0; i < bands; i++) {
      const sy = (img.height / bands) * i, sh = img.height / bands;
      const y = -len / 2 + (len / bands) * i, h = len / bands;
      const off = (rnd(i) - 0.5) * wid * 0.5;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(img, 0, sy, img.width, sh, -wid / 2 + off, y, wid, h);
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.35;
    ctx.drawImage(img, -wid / 2 - 0.25, -len / 2, wid, len);
    ctx.globalCompositeOperation = "source-over";
    // Colour-split scan bars across the body, and stray blocks breaking off it.
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 5; i++) {
      const y = (rnd(i + 80) - 0.5) * len;
      const off = (rnd(i + 90) - 0.5) * wid * 0.6;
      ctx.globalAlpha = 0.35 + rnd(i + 95) * 0.3;
      ctx.fillStyle = i % 2 ? "#ff2a5a" : "#3af0ff";
      ctx.fillRect(-wid * 0.55 + off, y, wid * 1.1, 0.08 + rnd(i + 99) * 0.14);
    }
    ctx.globalCompositeOperation = "source-over";
    for (let i = 0; i < 7; i++) {
      if (rnd(i + 20) < 0.35) continue;
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = rnd(i + 30) < 0.5 ? "#ff2a5a" : "#3af0ff";
      ctx.fillRect((rnd(i + 40) - 0.5) * wid * 1.8, (rnd(i + 50) - 0.5) * len * 1.2, 0.25 + rnd(i + 60) * 1.0, 0.1 + rnd(i + 70) * 0.22);
    }
    // A faint outline flickers where the car "should" be.
    ctx.globalAlpha = 0.5 + 0.3 * rnd(7);
    ctx.strokeStyle = "#ff2a5a";
    ctx.lineWidth = 0.08;
    ctx.setLineDash([0.4, 0.25]);
    ctx.strokeRect(-wid / 2, -len / 2, wid, len);
    ctx.setLineDash([]);
    ctx.globalAlpha = prevA;
  }

  /** Additive light sprite at a point (world units). */
  private glowAt(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number): void {
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.drawImage(this.fx.glow(color), x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /** Headlight beams on the road ahead of each car, and red tail lights (brighter under braking). */
  private drawLights(ctx: CanvasRenderingContext2D, race: Race, alpha: number, level: number): void {
    const lite = this.fx.density < 0.5; // reduced effects: no headlight beams (police strobes stay)
    if (!this.headlight) {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 96;
      const g = c.getContext("2d")!;
      const gr = g.createRadialGradient(0, 48, 0, 0, 48, 128);
      gr.addColorStop(0, "rgba(255,248,230,0.9)");
      gr.addColorStop(0.35, "rgba(220,235,255,0.4)");
      gr.addColorStop(1, "rgba(200,225,255,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, 40);
      g.lineTo(128, 0);
      g.lineTo(128, 96);
      g.lineTo(0, 56);
      g.closePath();
      g.fill();
      this.headlight = c;
    }
    ctx.globalCompositeOperation = "lighter";
    for (const car of race.vehicles) {
      if ((level >= 0 && car.level !== level) || car.eliminated) continue;
      const p = this.carPos(car, alpha);
      const len = car.def.visualLength;
      const dim = car.intangible ? 0.3 : 1;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.h);
      ctx.globalAlpha = 0.2 * dim;
      const truck = car.def.supertruck;
      if (!lite) ctx.drawImage(this.headlight, truck ? len * 0.5 - 0.5 : len * 0.42, -3.2, 10, 6.4);
      const st = this.carFx.get(car);
      const braking = st ? st.prevSpeed - car.speed > 0.15 : false;
      ctx.globalAlpha = (braking ? 0.9 : 0.45) * dim;
      const tail = this.fx.glow("#ff2a3a");
      const tr = braking ? 1.1 : 0.7;
      if (truck) {
        // The tail lights are on the trailer: follow it round its hitch, at the lamps in its artwork.
        const art = this.trailerAngle(car, p.h);
        const hx = len / 2 - truck.hitchFromFront;
        const lamps = truck.tailLamps ?? { back: 0.965, half: 0.27 };
        const back = truck.trailerGap + truck.trailerLength * lamps.back;
        const ux = Math.cos(art), uy = Math.sin(art);
        const rx = hx - ux * back, ry = -uy * back;
        const half = truck.trailerLength * truck.trailerAspect * lamps.half;
        for (const side of [-1, 1]) ctx.drawImage(tail, rx - uy * side * half - tr, ry + ux * side * half - tr, tr * 2, tr * 2);
      } else {
        for (const side of [-0.45, 0.45]) ctx.drawImage(tail, -len * 0.5 - tr, side * car.halfWidth * 1.6 - tr, tr * 2, tr * 2);
      }
      if (car.police && !car.intangible) {
        // Light bar: red and blue strobes on the roof, washing the road around the car.
        const phase = Math.floor(this.clock * 8) % 4;
        const red = phase === 0 || phase === 2, blue = phase === 1 || phase === 3;
        ctx.globalAlpha = 0.9;
        const r1 = 1.4, rr = 6.5;
        if (red) {
          ctx.drawImage(this.fx.glow("#ff2a3a"), len * 0.02 - r1, -0.6 - r1, r1 * 2, r1 * 2);
          ctx.globalAlpha = 0.28;
          ctx.drawImage(this.fx.glow("#ff2a3a"), -rr, -rr - 1.5, rr * 2, rr * 2);
        }
        if (blue) {
          ctx.globalAlpha = 0.9;
          ctx.drawImage(this.fx.glow("#3a7bff"), len * 0.02 - r1, 0.6 - r1, r1 * 2, r1 * 2);
          ctx.globalAlpha = 0.3;
          ctx.drawImage(this.fx.glow("#3a7bff"), -rr, -rr + 1.5, rr * 2, rr * 2);
        }
      }
      if (car.boss && !car.intangible) {
        // ???: a hot glow that pulses.
        ctx.globalAlpha = 0.25 + 0.12 * Math.sin(this.clock * 7);
        const r = 7;
        ctx.drawImage(this.fx.glow("#ff5014"), -r, -r, r * 2, r * 2);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /** Darkened corners: focuses the eye on the action (cached per window size). */
  private drawVignette(ctx: CanvasRenderingContext2D): void {
    const W = Math.round(this.viewW), H = Math.round(this.viewH);
    if (!this.vignette || this.vignette.width !== W || this.vignette.height !== H) {
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const g = c.getContext("2d")!;
      const gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      gr.addColorStop(0, "rgba(0,0,0,0)");
      gr.addColorStop(1, "rgba(0,0,0,0.5)");
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
      this.vignette = c;
    }
    ctx.drawImage(this.vignette, 0, 0, this.viewW, this.viewH);
  }

  /**
   * Draw the part of a pre-rendered layer (covering world rect ox, oy, w, h at `ppm` pixels per
   * metre) that falls inside the visible world rectangle.
   */
  private blitPart(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, ppm: number, ox: number, oy: number, w: number, h: number, view: { x: number; y: number; w: number; h: number }): void {
    const x0 = Math.max(ox, view.x), y0 = Math.max(oy, view.y);
    const x1 = Math.min(ox + w, view.x + view.w), y1 = Math.min(oy + h, view.y + view.h);
    if (x1 <= x0 || y1 <= y0) return;
    const sx = (x0 - ox) * ppm, sy = (y0 - oy) * ppm;
    const sw = Math.min(img.width - sx, (x1 - x0) * ppm), sh = Math.min(img.height - sy, (y1 - y0) * ppm);
    if (sw <= 0 || sh <= 0) return;
    ctx.drawImage(img, sx, sy, sw, sh, x0, y0, sw / ppm, sh / ppm);
  }

  /** Small map of the whole circuit with every car on it (following camera only). */
  private drawMinimap(ctx: CanvasRenderingContext2D, race: Race, alpha: number): void {
    const t = race.track;
    const W = 230, H = 150, pad = 12;
    if (!this.minimap) {
      const b = t.bounds;
      const scale = Math.min((W - pad * 2) / (b.maxX - b.minX), (H - pad * 2) / (b.maxY - b.minY));
      const ox = (W - (b.maxX - b.minX) * scale) / 2 - b.minX * scale;
      const oy = (H - (b.maxY - b.minY) * scale) / 2 - b.minY * scale;
      const c = document.createElement("canvas");
      c.width = W * this.dpr;
      c.height = H * this.dpr;
      const m = c.getContext("2d")!;
      m.scale(this.dpr, this.dpr);
      m.fillStyle = "rgba(8,11,20,0.82)";
      m.fillRect(0, 0, W, H);
      m.strokeStyle = "rgba(140,170,255,0.22)";
      m.strokeRect(0.5, 0.5, W - 1, H - 1);
      m.lineJoin = m.lineCap = "round";
      for (const level of [0, 1]) {
        m.beginPath();
        let drawing = false;
        for (let i = 0; i <= t.count; i++) {
          const k = i % t.count;
          const on = t.levels[k] === level;
          const x = t.px[k] * scale + ox, y = t.py[k] * scale + oy;
          if (on && !drawing) { m.moveTo(x, y); drawing = true; }
          else if (on) m.lineTo(x, y);
          else drawing = false;
        }
        if (level === 1) { m.strokeStyle = "#0a0c12"; m.lineWidth = 8; m.stroke(); }
        m.strokeStyle = level === 0 ? "#3a4258" : "#8a7a64";
        m.lineWidth = 5;
        m.stroke();
      }
      // Start / finish tick.
      m.strokeStyle = "#ffffff";
      m.lineWidth = 2;
      m.beginPath();
      m.moveTo(t.px[0] * scale + ox - t.ty[0] * 5, t.py[0] * scale + oy + t.tx[0] * 5);
      m.lineTo(t.px[0] * scale + ox + t.ty[0] * 5, t.py[0] * scale + oy - t.tx[0] * 5);
      m.stroke();
      this.minimap = { canvas: c, scale, ox, oy, w: W, h: H };
    }
    const mm = this.minimap;
    const x0 = this.viewW - 16 - mm.w, y0 = 176;
    ctx.drawImage(mm.canvas, x0, y0, mm.w, mm.h);
    for (const car of [...race.vehicles].sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer))) {
      if (car.eliminated) continue;
      const p = this.carPos(car, alpha);
      const x = x0 + p.x * mm.scale + mm.ox, y = y0 + p.y * mm.scale + mm.oy;
      ctx.globalAlpha = car.intangible ? 0.45 : 1;
      ctx.fillStyle = car.police ? this.policeColor() : car.boss ? "#ff3a2a" : car.def.color;
      ctx.beginPath();
      ctx.arc(x, y, car.isPlayer ? 4.5 : car.boss ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      if (car.boss) {
        ctx.strokeStyle = "#ffb02a";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (car.isPlayer) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Mines and charges on the road. Never drawn smaller than a few pixels, so they stay visible in the full-track view. */
  private drawHazards(ctx: CanvasRenderingContext2D, race: Race, zoom: number, level: number): void {
    for (const h of race.combat.hazards) {
      if (level >= 0 && h.level !== level) continue;
      const r = Math.max(0.55, 4.5 / zoom);
      const armed = h.age >= (h.def.armTime ?? 0);
      if (h.def.kind === "strip") {
        // Spike strip: a row of teeth across part of the road.
        const tx = h.tx ?? 1, ty = h.ty ?? 0, half = h.def.size!;
        ctx.strokeStyle = "#20242e";
        ctx.lineWidth = Math.max(0.5, 3 / zoom);
        ctx.beginPath();
        ctx.moveTo(h.x + ty * half, h.y - tx * half);
        ctx.lineTo(h.x - ty * half, h.y + tx * half);
        ctx.stroke();
        ctx.fillStyle = armed ? "#d7ff5a" : "#7c8a52";
        const tooth = Math.max(0.28, 2.2 / zoom);
        for (let o = -half; o <= half + 0.01; o += tooth * 1.9) {
          const cx = h.x - ty * o, cy = h.y + tx * o;
          ctx.beginPath();
          ctx.moveTo(cx + tx * tooth, cy + ty * tooth);
          ctx.lineTo(cx - ty * tooth * 0.6 - tx * tooth * 0.5, cy + tx * tooth * 0.6 - ty * tooth * 0.5);
          ctx.lineTo(cx + ty * tooth * 0.6 - tx * tooth * 0.5, cy - tx * tooth * 0.6 - ty * tooth * 0.5);
          ctx.closePath();
          ctx.fill();
        }
        continue;
      }
      if (h.def.kind === "slick") {
        // Oil: a dark reflective patch.
        const R = h.def.size! * Math.min(1, 0.4 + h.age * 2);
        const g = ctx.createRadialGradient(h.x - R * 0.25, h.y - R * 0.3, R * 0.05, h.x, h.y, R);
        g.addColorStop(0, "rgba(120,140,200,0.55)");
        g.addColorStop(0.25, "rgba(20,22,40,0.92)");
        g.addColorStop(0.85, "rgba(6,7,14,0.9)");
        g.addColorStop(1, "rgba(6,7,14,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(h.x, h.y, R, R * 0.82, Math.atan2(h.ty ?? 0, h.tx ?? 1), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(150,120,255,0.35)";
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.ellipse(h.x, h.y, R * 0.62, R * 0.5, Math.atan2(h.ty ?? 0, h.tx ?? 1), 0.4, 2.2);
        ctx.stroke();
        continue;
      }
      if (h.def.kind === "mine") {
        if (armed) {
          ctx.strokeStyle = "rgba(255,90,90,0.16)";
          ctx.lineWidth = 0.08;
          ctx.beginPath();
          ctx.arc(h.x, h.y, h.def.triggerRadius!, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = "#151821";
        ctx.strokeStyle = "#8a93a8";
        ctx.lineWidth = r * 0.22;
        ctx.beginPath();
        ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const sensor = h.def.seesThroughDecoys;
        ctx.fillStyle = !armed ? "#ffd83a" : Math.sin(this.clock * 12) > 0 ? (sensor ? "#4d9bff" : "#ff3340") : sensor ? "#18335e" : "#7a1a20";
        ctx.beginPath();
        ctx.arc(h.x, h.y, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        if (!armed || Math.sin(this.clock * 12) > 0) this.glowAt(ctx, h.x, h.y, r * 2.6, !armed ? "#ffd83a" : sensor ? "#4d9bff" : "#ff3340", 0.7);
      } else {
        // Timed charge: a yellow diamond with a ring that drains as its life runs out.
        ctx.strokeStyle = "rgba(255,216,58,0.14)";
        ctx.lineWidth = 0.08;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.def.blastRadius!, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#ffd83a";
        ctx.beginPath();
        ctx.moveTo(h.x, h.y - r);
        ctx.lineTo(h.x + r, h.y);
        ctx.lineTo(h.x, h.y + r);
        ctx.lineTo(h.x - r, h.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#ff8a3a";
        ctx.lineWidth = r * 0.25;
        ctx.beginPath();
        ctx.arc(h.x, h.y, r * 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, 1 - h.age / h.def.lifetime!));
        ctx.stroke();
        // Blinks faster as the fuse runs down.
        const left = Math.max(0, 1 - h.age / h.def.lifetime!);
        if (Math.sin(this.clock * (8 + (1 - left) * 30)) > 0) this.glowAt(ctx, h.x, h.y, r * 2.4, "#ffd83a", 0.7);
      }
    }
  }

  /** Rockets: a visible moving projectile with a short exhaust trail. */
  private drawProjectiles(ctx: CanvasRenderingContext2D, race: Race, alpha: number, zoom: number): void {
    for (const p of race.combat.projectiles) {
      const x = lerp(p.prevX, p.x, alpha), y = lerp(p.prevY, p.y, alpha);
      const s = Math.max(1, 5 / zoom / 0.9);
      ctx.lineCap = "round";
      const payload = p.def.payload ?? "rocket";
      if (payload === "gravity") {
        // Gravity Well charge: a dark orb with a violet halo.
        ctx.fillStyle = "rgba(162,59,255,0.35)";
        ctx.beginPath();
        ctx.arc(x, y, 0.9 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#12041f";
        ctx.strokeStyle = "#c58bff";
        ctx.lineWidth = 0.12 * s;
        ctx.beginPath();
        ctx.arc(x, y, 0.45 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        this.glowAt(ctx, x, y, 2.4 * s, "#a23bff", 0.6 + 0.3 * Math.sin(this.clock * 20));
        continue;
      }
      if (payload === "snare") {
        // Snare Lance: a long thin green dart.
        ctx.strokeStyle = "rgba(182,255,26,0.35)";
        ctx.lineWidth = 0.22 * s;
        ctx.beginPath();
        ctx.moveTo(x - p.dx * 3.4 * s, y - p.dy * 3.4 * s);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.strokeStyle = "#e4ff9a";
        ctx.lineWidth = 0.16 * s;
        ctx.beginPath();
        ctx.moveTo(x - p.dx * 1.1 * s, y - p.dy * 1.1 * s);
        ctx.lineTo(x + p.dx * 1.1 * s, y + p.dy * 1.1 * s);
        ctx.stroke();
        this.glowAt(ctx, x + p.dx * 1.1 * s, y + p.dy * 1.1 * s, 1.2 * s, "#b6ff1a", 0.8);
        continue;
      }
      ctx.strokeStyle = "rgba(255,170,70,0.55)";
      ctx.lineWidth = 0.3 * s;
      ctx.beginPath();
      ctx.moveTo(x - p.dx * 0.6 * s, y - p.dy * 0.6 * s);
      ctx.lineTo(x - p.dx * 3.2 * s, y - p.dy * 3.2 * s);
      ctx.stroke();
      ctx.strokeStyle = "#f4f6fb";
      ctx.lineWidth = 0.34 * s;
      ctx.beginPath();
      ctx.moveTo(x - p.dx * 0.6 * s, y - p.dy * 0.6 * s);
      ctx.lineTo(x + p.dx * 0.6 * s, y + p.dy * 0.6 * s);
      ctx.stroke();
      ctx.fillStyle = "#ff5a3a";
      ctx.beginPath();
      ctx.arc(x + p.dx * 0.6 * s, y + p.dy * 0.6 * s, 0.2 * s, 0, Math.PI * 2);
      ctx.fill();
      this.glowAt(ctx, x - p.dx * 0.8 * s, y - p.dy * 0.8 * s, 1.6 * s, "#ffb347", 0.9);
    }
  }

  /** Gravity Well fields: rotating violet rings around a dark core. */
  private drawFields(ctx: CanvasRenderingContext2D, race: Race): void {
    for (const f of race.combat.fields) {
      const fade = Math.min(1, f.life / 0.5, (f.max - f.life) / 0.3);
      const g = ctx.createRadialGradient(f.x, f.y, 0.2, f.x, f.y, f.radius);
      g.addColorStop(0, `rgba(10,2,20,${0.85 * fade})`);
      g.addColorStop(0.25, `rgba(90,30,170,${0.3 * fade})`);
      g.addColorStop(1, "rgba(90,30,170,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 0.12;
      for (let i = 0; i < 4; i++) {
        // Rings shrink toward the centre to show which way the pull goes.
        const t = (this.clock * 0.55 + i / 4) % 1;
        const r = f.radius * (1 - t);
        ctx.strokeStyle = `rgba(190,130,255,${0.55 * fade * (1 - t * 0.6)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, r, this.clock * 2 + i, this.clock * 2 + i + Math.PI * 1.5);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(190,130,255,${0.3 * fade})`;
      ctx.setLineDash([0.6, 0.6]);
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /** Flamethrower: a continuous flame cone that covers exactly the area that burns. */
  private drawFlames(ctx: CanvasRenderingContext2D, race: Race, alpha: number): void {
    for (const car of race.vehicles) {
      const c = car.combat;
      if (c.flame <= 0) continue;
      const def = c.weapon.def;
      if (def.kind !== "flame") continue;
      const p = this.carPos(car, alpha);
      const ox = p.x + Math.cos(p.h) * car.halfLength, oy = p.y + Math.sin(p.h) * car.halfLength;
      const R = def.range;
      const g = ctx.createRadialGradient(ox, oy, 0.3, ox, oy, R);
      g.addColorStop(0, "rgba(255,250,200,0.55)");
      g.addColorStop(0.35, "rgba(255,170,50,0.3)");
      g.addColorStop(0.8, "rgba(255,80,20,0.14)");
      g.addColorStop(1, "rgba(255,60,10,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      const N = 14;
      for (let i = 0; i <= N; i++) {
        const a = p.h - def.cone + (2 * def.cone * i) / N;
        const flick = 0.86 + 0.14 * Math.sin(this.clock * 31 + i * 1.7) * Math.cos(this.clock * 17 + i);
        ctx.lineTo(ox + Math.cos(a) * R * flick, oy + Math.sin(a) * R * flick);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  /**
   * Freewheel systems: the Neutron Stream's green beam, the Neutron Ray charging at the nose,
   * and the Grav-Tow field holding a car behind the trailer.
   */
  private drawNeutron(ctx: CanvasRenderingContext2D, race: Race, alpha: number): void {
    for (const car of race.vehicles) {
      const c = car.combat;
      const p = this.carPos(car, alpha);
      const ox = p.x + Math.cos(p.h) * car.halfLength, oy = p.y + Math.sin(p.h) * car.halfLength;
      ctx.lineCap = "round";
      if (c.stream && c.weapon.def.kind === "stream") {
        const ex = c.stream.x + (p.x - car.x), ey = c.stream.y + (p.y - car.y);
        const dx = ex - ox, dy = ey - oy, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
        ctx.globalCompositeOperation = "lighter";
        for (const [w, col, amp] of [[1.1, "rgba(90,255,40,0.18)", 0], [0.45, "rgba(140,255,60,0.6)", 0.12], [0.14, "rgba(240,255,220,0.95)", 0]] as const) {
          ctx.strokeStyle = col;
          ctx.lineWidth = w * (0.9 + 0.1 * Math.sin(this.clock * 40));
          ctx.beginPath();
          const N = Math.max(4, Math.round(L / 1.5));
          for (let i = 0; i <= N; i++) {
            const t = i / N, wob = Math.sin(t * 18 - this.clock * 30) * amp;
            const x = ox + dx * t + nx * wob, y = oy + dy * t + ny * wob;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, 1.6);
        g.addColorStop(0, "rgba(220,255,180,0.8)");
        g.addColorStop(1, "rgba(90,255,40,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ex, ey, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
        if (Math.random() < 0.6 * this.fx.density) this.fx.add(PK.Glow, ex, ey, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, 0.25, 0.3, 0.05, "#b6ff3a", 0.9, 0.3);
      }
      if (c.rayCharge > 0) {
        // Neutron Ray charging: a ball of light growing at the nose, with sparks drawn inwards.
        const def = c.weapon.def;
        const f = clamp(c.rayCharge / (def.chargeTime ?? 1), 0, 1);
        const r = 0.5 + 1.6 * f;
        ctx.globalCompositeOperation = "lighter";
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, r * 1.8);
        g.addColorStop(0, `rgba(255,255,240,${0.6 + 0.4 * f})`);
        g.addColorStop(0.4, `rgba(170,255,60,${0.5 * f + 0.2})`);
        g.addColorStop(1, "rgba(90,255,40,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ox, oy, r * 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
        if (Math.random() < 0.8 * this.fx.density) {
          const a = Math.random() * Math.PI * 2, d = 3 + Math.random() * 2;
          this.fx.add(PK.Glow, ox + Math.cos(a) * d, oy + Math.sin(a) * d, -Math.cos(a) * d * 3, -Math.sin(a) * d * 3, 0.3, 0.25, 0.05, "#d6ff7a", 0.9, 0);
        }
      }
      const towed = c.towing;
      if (towed) {
        // Grav-Tow: a green field box around the captive and arcs back from the trailer.
        const q = this.carPos(towed, alpha);
        const rx = p.x - Math.cos(p.h) * car.halfLength, ry = p.y - Math.sin(p.h) * car.halfLength;
        const pulse = 0.5 + 0.5 * Math.sin(this.clock * 9);
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(q.h);
        ctx.fillStyle = `rgba(125,255,42,${0.12 + 0.08 * pulse})`;
        ctx.strokeStyle = `rgba(160,255,80,${0.7 + 0.3 * pulse})`;
        ctx.lineWidth = 0.14;
        ctx.setLineDash([0.6, 0.35]);
        ctx.lineDashOffset = -this.clock * 3;
        roundRect(ctx, -towed.halfLength - 0.5, -towed.halfWidth - 0.5, towed.halfLength * 2 + 1, towed.halfWidth * 2 + 1, 0.6);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
        ctx.restore();
        ctx.globalCompositeOperation = "lighter";
        for (const side of [-1, 1]) {
          const sx = rx - Math.sin(p.h) * side * car.halfWidth * 0.7, sy = ry + Math.cos(p.h) * side * car.halfWidth * 0.7;
          ctx.strokeStyle = `rgba(140,255,60,${0.5 + 0.3 * pulse})`;
          ctx.lineWidth = 0.18;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          const mx = (sx + q.x) / 2 + Math.sin(this.clock * 21 + side) * 0.4, my = (sy + q.y) / 2 + Math.cos(this.clock * 17 + side) * 0.4;
          ctx.quadraticCurveTo(mx, my, q.x - Math.sin(q.h) * side * towed.halfWidth, q.y + Math.cos(q.h) * side * towed.halfWidth);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = "source-over";
      }
    }
  }

  /** Tractor Beams and Grappling Hooks: a sustained connection between the two cars. */
  private drawBeams(ctx: CanvasRenderingContext2D, race: Race, alpha: number): void {
    for (const car of race.vehicles) {
      const eq = car.combat.equip;
      if (!eq) continue;
      if (eq.def.kind === "grapple" && (eq.hook || (eq.engaged && eq.target))) {
        // A physical cable: straight, with a hook head at the end.
        const a = this.carPos(car, alpha);
        const end = eq.hook ? { x: eq.hook.x, y: eq.hook.y } : this.carPos(eq.target!, alpha);
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(20,24,30,0.9)";
        ctx.lineWidth = 0.3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        ctx.strokeStyle = eq.engaged ? "#d7ff5a" : "#aab4c8";
        ctx.lineWidth = 0.13;
        ctx.setLineDash([0.5, 0.25]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#e9edf5";
        ctx.beginPath();
        ctx.arc(end.x, end.y, 0.38, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (!eq.engaged || !eq.target) continue;
      const a = this.carPos(car, alpha), b = this.carPos(eq.target, alpha);
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      ctx.lineCap = "round";
      for (const [w, al, amp] of [[0.7, 0.18, 0], [0.16, 0.9, 0.28], [0.16, 0.9, -0.28]] as const) {
        ctx.strokeStyle = `rgba(90,230,255,${al})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        const N = 14;
        for (let i = 0; i <= N; i++) {
          const t = i / N;
          const wob = Math.sin(t * Math.PI * 4 - this.clock * 14) * amp * Math.sin(t * Math.PI);
          const x = a.x + dx * t + nx * wob, y = a.y + dy * t + ny * wob;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }

  private drawMarkers(ctx: CanvasRenderingContext2D, race: Race, camera: Camera, alpha: number): void {
    const full = camera.mode === "full";
    const combat = race.combat.enabled;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Holograms carry the same tags as the car they copy; that is the point of them.
    for (const car of race.combat.decoys.length ? race.vehicles.concat(race.combat.decoys) : race.vehicles) {
      if (car.eliminated) continue;
      const p = this.carPos(car, alpha);
      const sx = camera.worldToScreenX(p.x, this.viewW);
      const sy = camera.worldToScreenY(p.y, this.viewH);
      const carPx = car.def.visualLength * camera.zoom;
      if (combat && !car.finished) {
        // Health pip under every car; "DISABLED" while knocked out.
        const cs = car.combat;
        const w = Math.max(26, carPx * 0.7), hy = sy + Math.max(15, carPx * 0.62);
        ctx.fillStyle = "rgba(6,8,16,0.8)";
        ctx.fillRect(sx - w / 2 - 1, hy - 1, w + 2, 5);
        const f = cs.health / cs.maxHealth;
        ctx.fillStyle = cs.disabled ? "#5a6072" : f > 0.5 ? "#4dff88" : f > 0.25 ? "#ffcf3a" : "#ff4d4d";
        ctx.fillRect(sx - w / 2, hy, w * (cs.disabled ? 1 - cs.disabledTimer / 2.5 : f), 3);
        if (cs.shield > 0) {
          ctx.fillStyle = "#6ab8ff";
          ctx.fillRect(sx - w / 2, hy - 4, w * (cs.shield / Math.max(1, cs.shieldMax)), 2);
        }
        const tag = cs.disabled ? "DISABLED" : cs.status.has("phase") ? "PHASED" : cs.status.has("jam") ? "JAMMED" : cs.status.has("snare") ? "SNARED" : cs.status.has("slow") ? "SLOWED" : cs.status.has("tractionLoss") ? "SLIDING" : "";
        if (tag) {
          ctx.font = "italic 800 10px 'Segoe UI', system-ui, sans-serif";
          ctx.fillStyle = cs.disabled ? "#ff6b6b" : cs.status.has("phase") ? "#6ae8ff" : "#d08bff";
          ctx.fillText(tag, sx, hy + 12);
        }
      }
      if (full || carPx < 40) {
        // Small cars: ring + position badge so every vehicle stays readable.
        const r = Math.max(13, carPx * 0.75);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.strokeStyle = car.team >= 0 ? TEAMS[car.team].color : car.def.color;
        ctx.lineWidth = car.isPlayer ? 2.5 : 1.5;
        ctx.globalAlpha = car.isPlayer ? 1 : 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
        const label = car === race.truck ? this.truckLabel(race) : car.parked ? "PARKED" : car.police ? "POLICE" : car.boss ? "???" : car.isPlayer || car.decoyOf?.isPlayer ? `P${car.place} YOU` : `P${car.place}`;
        ctx.font = "italic 700 11px 'Segoe UI', system-ui, sans-serif";
        const tw = ctx.measureText(label).width + 10;
        const ly = sy - r - 11;
        ctx.fillStyle = "rgba(6,8,16,0.85)";
        roundRect(ctx, sx - tw / 2, ly - 8, tw, 16, 3);
        ctx.fill();
        ctx.fillStyle = car.isPlayer || (car === race.truck && race.truckDriver?.isPlayer) ? "#ffffff" : car.boss ? "#ff3a2a" : car.police ? this.policeColor() : car.def.color;
        ctx.fillText(label, sx, ly + 0.5);
      } else if (!car.isPlayer && !car.decoyOf?.isPlayer && !(car === race.truck && race.truckDriver?.isPlayer)) {
        const ly = sy - carPx * 0.62 - 10;
        const label = car === race.truck ? this.truckLabel(race) : car.parked ? `PARKED  ${car.driverName.toUpperCase()}` : car.police ? `POLICE  ${car.driverName.toUpperCase()}` : car.boss ? `P${car.place}  ???` : `P${car.place}  ${car.driverName.toUpperCase()}`;
        ctx.font = "italic 700 11px 'Segoe UI', system-ui, sans-serif";
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = "rgba(6,8,16,0.7)";
        roundRect(ctx, sx - tw / 2, ly - 8, tw, 16, 3);
        ctx.fill();
        if (car.team >= 0) {
          // Team races: the tag is outlined in the team's colour (Blue is yours).
          ctx.strokeStyle = TEAMS[car.team].color;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.fillStyle = car.boss ? "#ff3a2a" : car.police ? this.policeColor() : car.def.color;
        ctx.fillText(label, sx, ly + 0.5);
      }
    }

    // Target marker for the player's selected weapon: yellow while acquiring, red once locked.
    const pc = race.driven.combat;
    if (combat && pc.target && !pc.switching) {
      const t = pc.target;
      const p = this.carPos(t, alpha);
      const sx = camera.worldToScreenX(p.x, this.viewW);
      const sy = camera.worldToScreenY(p.y, this.viewH);
      const locked = pc.locked;
      const progress = Math.min(1, pc.lock / Math.max(0.01, pc.weapon.def.lockTime));
      // Brackets close in on the target as the lock completes.
      const r = Math.max(14, t.def.visualLength * camera.zoom * 0.62) * (locked ? 1 : 1.5 - 0.5 * progress);
      const arm = r * 0.42;
      ctx.strokeStyle = locked ? "#ff3340" : "#ffd83a";
      ctx.lineWidth = locked ? 2.5 : 2;
      ctx.beginPath();
      for (const [ax, ay] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.moveTo(sx + ax * r, sy + ay * (r - arm));
        ctx.lineTo(sx + ax * r, sy + ay * r);
        ctx.lineTo(sx + ax * (r - arm), sy + ay * r);
      }
      ctx.stroke();
      if (locked) {
        ctx.fillStyle = "#ff3340";
        ctx.beginPath();
        ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Equipment target: cyan. When it is the same car as the weapon target the two
    // markers combine: the cyan one is drawn as small ticks inside the weapon brackets.
    const eq = pc.equip;
    if (combat && eq && eq.target) {
      const t = eq.target;
      const p = this.carPos(t, alpha);
      const sx = camera.worldToScreenX(p.x, this.viewW);
      const sy = camera.worldToScreenY(p.y, this.viewH);
      const base = Math.max(14, t.def.visualLength * camera.zoom * 0.62);
      const same = pc.target === t && !pc.switching;
      const r = same ? base * 0.72 : base * 1.05;
      ctx.strokeStyle = "#35e8ff";
      ctx.lineWidth = eq.engaged ? 3 : 2;
      ctx.beginPath();
      for (const [ax, ay] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        // four short ticks: top, right, bottom, left
        ctx.moveTo(sx + ax * r - ay * r * 0.28, sy + ay * r - ax * r * 0.28);
        ctx.lineTo(sx + ax * r + ay * r * 0.28, sy + ay * r + ax * r * 0.28);
      }
      ctx.stroke();
    }
  }
}

const PULSE_COLORS: Record<PulseKind, string> = {
  explosion: "255,150,60",
  shock: "120,210,255",
  jam: "200,120,255",
  emp: "110,160,255",
  vector: "255,90,110",
  displace: "60,230,255",
  phase: "255,50,70",
  blast: "125,255,42",
  ram: "255,58,58",
};

/** Largest drawn trailer swing (radians). */
const TRAILER_MAX_ANGLE = 0.35;

const SPRITE_ROTATION = { down: -Math.PI / 2, up: Math.PI / 2, right: 0, left: Math.PI } as const;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
