import { hexToRgb } from "./textures.js";

/**
 * Visual-only particle effects: muzzle flashes, tracers, impacts, fire, smoke,
 * shockwaves, lightning, debris, and ground decals (skid marks and scorch marks).
 * Nothing here is read by the simulation.
 *
 * Particles are drawn from small pre-rendered sprites; bright effects use additive
 * blending so overlapping light adds up the way real light does.
 */

export const enum PK {
  /** Additive soft light blob. */
  Glow,
  /** Additive streak along its velocity. */
  Spark,
  /** Additive fire puff: hot core, cooling colour, grows then fades. */
  Fire,
  /** Alpha-blended smoke puff: grows and thins out. */
  Smoke,
  /** Expanding ring (stroke). */
  Ring,
  /** Solid square chip (debris, glitch pixels). */
  Chip,
}

interface Particle {
  kind: PK;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  /** Radius (or streak length scale) at birth and at death. */
  r0: number;
  r1: number;
  color: string;
  alpha: number;
  /** Velocity kept per second (0..1). */
  drag: number;
  /** Ring line width. */
  width: number;
  rot: number;
  spin: number;
}

export interface Bolt {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  max: number;
  width: number;
  /** Visual style: plain bolt, a heavy beam, or a beam with a corkscrew around it. */
  style: "bolt" | "beam" | "rail";
  seed: number;
}

interface Arc {
  x: number;
  y: number;
  r: number;
  color: string;
  life: number;
  max: number;
  count: number;
}

interface SkidStreak {
  pts: number[];
  age: number;
  /** Still being laid down this frame. */
  open: boolean;
  level: number;
}

interface Scorch {
  x: number;
  y: number;
  r: number;
  age: number;
  max: number;
  level: number;
  rot: number;
}

const SPRITE = 64;

export class Effects {
  private parts: Particle[] = [];
  private bolts: Bolt[] = [];
  private arcs: Arc[] = [];
  private skids: SkidStreak[] = [];
  private scorches: Scorch[] = [];
  private glowCache = new Map<string, HTMLCanvasElement>();
  private smokeSprite: HTMLCanvasElement;
  private scorchSprite: HTMLCanvasElement;
  /** 1 = full effects, lower = fewer particles (Settings). */
  density = 1;
  private cap = 2200;

  constructor() {
    this.smokeSprite = this.makeSprite((g) => {
      const gr = g.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
      gr.addColorStop(0, "rgba(255,255,255,0.9)");
      gr.addColorStop(0.45, "rgba(255,255,255,0.45)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      return gr;
    });
    this.scorchSprite = document.createElement("canvas");
    this.scorchSprite.width = this.scorchSprite.height = 128;
    const g = this.scorchSprite.getContext("2d")!;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(4,3,3,0.85)");
    gr.addColorStop(0.5, "rgba(10,8,8,0.55)");
    gr.addColorStop(1, "rgba(10,8,8,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    // Burst streaks.
    g.strokeStyle = "rgba(0,0,0,0.5)";
    g.lineCap = "round";
    for (let k = 0; k < 18; k++) {
      const a = Math.random() * Math.PI * 2, l = 34 + Math.random() * 28;
      g.lineWidth = 2 + Math.random() * 4;
      g.beginPath();
      g.moveTo(64 + Math.cos(a) * 14, 64 + Math.sin(a) * 14);
      g.lineTo(64 + Math.cos(a) * l, 64 + Math.sin(a) * l);
      g.stroke();
    }
  }

  private makeSprite(fill: (g: CanvasRenderingContext2D) => CanvasGradient): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = c.height = SPRITE;
    const g = c.getContext("2d")!;
    g.fillStyle = fill(g);
    g.fillRect(0, 0, SPRITE, SPRITE);
    return c;
  }

  /** Additive light sprite in a colour: white-hot centre fading through the colour to nothing. */
  glow(color: string): HTMLCanvasElement {
    let s = this.glowCache.get(color);
    if (!s) {
      const [r, g, b] = hexToRgb(color);
      s = this.makeSprite((ctx) => {
        const gr = ctx.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
        gr.addColorStop(0, `rgba(${Math.min(255, r + 140)},${Math.min(255, g + 140)},${Math.min(255, b + 140)},1)`);
        gr.addColorStop(0.18, `rgba(${r},${g},${b},0.75)`);
        gr.addColorStop(0.5, `rgba(${r},${g},${b},0.2)`);
        gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
        return gr;
      });
      this.glowCache.set(color, s);
    }
    return s;
  }

  clear(): void {
    this.parts.length = 0;
    this.bolts.length = 0;
    this.arcs.length = 0;
    this.skids.length = 0;
    this.scorches.length = 0;
  }

  // ------------------------------------------------------------------ emitters

  /** Raw particle. Most callers use the helpers below. */
  add(kind: PK, x: number, y: number, vx: number, vy: number, life: number, r0: number, r1: number, color: string, alpha = 1, drag = 0.1, width = 0.1): void {
    if (this.parts.length >= this.cap) return;
    this.parts.push({ kind, x, y, vx, vy, life, max: life, r0, r1, color, alpha, drag, width, rot: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 8 });
  }

  /** How many of `n` particles to actually emit at the current density (keeps at least one). */
  private n(n: number): number {
    const k = n * this.density;
    return Math.max(n > 0 ? 1 : 0, Math.floor(k) + (Math.random() < k % 1 ? 1 : 0));
  }

  sparks(x: number, y: number, count: number, color: string, speed: number, dir?: number, spread = Math.PI, life = 0.35): void {
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = dir === undefined ? Math.random() * Math.PI * 2 : dir + (Math.random() * 2 - 1) * spread;
      const sp = speed * (0.35 + Math.random() * 0.9);
      this.add(PK.Spark, x, y, Math.cos(a) * sp, Math.sin(a) * sp, life * (0.5 + Math.random()), 0.11, 0.05, color, 1, 0.02);
    }
  }

  flash(x: number, y: number, r: number, color: string, life = 0.08, alpha = 1): void {
    this.add(PK.Glow, x, y, 0, 0, life, r, r * 1.3, color, alpha, 1);
  }

  smoke(x: number, y: number, count: number, r: number, life: number, shade = 40, spread = 1.5, alpha = 0.5, vx = 0, vy = 0): void {
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = Math.random() * spread;
      const s = shade + Math.round((Math.random() - 0.5) * 20);
      this.add(PK.Smoke, x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r, vx + Math.cos(a) * sp, vy + Math.sin(a) * sp, life * (0.7 + Math.random() * 0.6), r * 0.6, r * (1.8 + Math.random()), `rgb(${s},${s},${s + 6})`, alpha, 0.35);
    }
  }

  fire(x: number, y: number, count: number, r: number, life: number, speed: number, vx = 0, vy = 0): void {
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = Math.random() * speed;
      const hot = Math.random();
      const col = hot < 0.3 ? "#ffe9a8" : hot < 0.7 ? "#ff9a3a" : "#ff5a1f";
      this.add(PK.Fire, x + (Math.random() - 0.5) * r * 0.5, y + (Math.random() - 0.5) * r * 0.5, vx + Math.cos(a) * sp, vy + Math.sin(a) * sp, life * (0.6 + Math.random() * 0.7), r * (0.5 + Math.random() * 0.5), r * (1.2 + Math.random() * 0.8), col, 0.9, 0.08);
    }
  }

  ring(x: number, y: number, r0: number, r1: number, life: number, color: string, width: number, alpha = 0.9): void {
    this.add(PK.Ring, x, y, 0, 0, life, r0, r1, color, alpha, 1, width);
  }

  chips(x: number, y: number, count: number, color: string, speed: number, size = 0.18, life = 0.6): void {
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.9);
      this.add(PK.Chip, x, y, Math.cos(a) * sp, Math.sin(a) * sp, life * (0.6 + Math.random() * 0.8), size, size * 0.6, color, 1, 0.04);
    }
  }

  bolt(b: Omit<Bolt, "seed" | "max">): void {
    this.bolts.push({ ...b, max: b.life, seed: Math.random() * 1000 });
    if (this.bolts.length > 160) this.bolts.splice(0, this.bolts.length - 160);
  }

  /** Lightning arcs jumping out from a point (shock / EMP pulses, disabled cars). */
  lightning(x: number, y: number, r: number, color: string, life: number, count: number): void {
    this.arcs.push({ x, y, r, color, life, max: life, count: Math.max(1, Math.round(count * Math.min(1, 0.4 + this.density * 0.6))) });
    if (this.arcs.length > 40) this.arcs.shift();
  }

  /** A full explosion: flash, fireball, shockwave, debris, lingering smoke and a scorch mark. */
  explosion(x: number, y: number, radius: number, level: number, big = false): void {
    const s = Math.max(0.6, radius / 6) * (big ? 1.4 : 1);
    this.flash(x, y, 6 * s, "#ffd9a0", 0.14);
    this.flash(x, y, 2.6 * s, "#ffffff", 0.07);
    this.ring(x, y, 0.5, radius * 1.05, 0.32, "#ffe2b8", 0.35 * s, 0.75);
    this.ring(x, y, 0.3, radius * 0.7, 0.5, "#ff8a3a", 0.18 * s, 0.4);
    this.fire(x, y, 18 * s, 1.8 * s, 0.8, 5 * s);
    this.fire(x, y, 8 * s, 1.1 * s, 0.35, 9 * s);
    this.sparks(x, y, 22 * s, "#ffcf7a", 26 * s, undefined, Math.PI, 0.5);
    this.chips(x, y, 10 * s, "#2a2a30", 16 * s, 0.22, 0.8);
    // Smoke has to read against a night-time track, so it is a lit grey, not black.
    this.smoke(x, y, 14 * s, 2.2 * s, 2.4, 92, 2.2 * s, 0.5);
    this.smoke(x, y, 6 * s, 1.6 * s, 1.6, 150, 1.5 * s, 0.28);
    this.scorch(x, y, Math.min(radius * 0.55, 5) * (big ? 1.2 : 1), level);
  }

  scorch(x: number, y: number, r: number, level: number): void {
    this.scorches.push({ x, y, r, age: 0, max: 18, level, rot: Math.random() * Math.PI * 2 });
    if (this.scorches.length > 40) this.scorches.shift();
  }

  /** Extend (or start) the skid streak of one wheel. `key` identifies the wheel between frames. */
  skid(key: object, x: number, y: number, level: number, active: boolean): void {
    let st = this.openSkids.get(key);
    if (!active) {
      if (st) {
        st.open = false;
        this.openSkids.delete(key);
      }
      return;
    }
    if (!st || st.level !== level) {
      if (st) st.open = false;
      st = { pts: [x, y], age: 0, open: true, level };
      this.skids.push(st);
      this.openSkids.set(key, st);
      if (this.skids.length > 220) this.skids.shift();
      return;
    }
    const n = st.pts.length;
    if (Math.hypot(x - st.pts[n - 2], y - st.pts[n - 1]) > 0.35) st.pts.push(x, y);
    if (st.pts.length > 120) {
      // Long slides: start a new streak so old segments can fade independently.
      st.open = false;
      const ns: SkidStreak = { pts: [x, y], age: 0, open: true, level };
      this.skids.push(ns);
      this.openSkids.set(key, ns);
    }
  }
  private openSkids = new WeakMap<object, SkidStreak>();

  // ------------------------------------------------------------------ simulation

  update(dt: number): void {
    const parts = this.parts;
    let w = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const k = Math.pow(p.drag, dt);
      p.vx *= k;
      p.vy *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      parts[w++] = p;
    }
    parts.length = w;
    for (const b of this.bolts) b.life -= dt;
    this.bolts = this.bolts.filter((b) => b.life > 0);
    for (const a of this.arcs) a.life -= dt;
    this.arcs = this.arcs.filter((a) => a.life > 0);
    for (const s of this.skids) if (!s.open) s.age += dt;
    this.skids = this.skids.filter((s) => s.age < 7);
    for (const s of this.scorches) s.age += dt;
    this.scorches = this.scorches.filter((s) => s.age < s.max);
  }

  // ------------------------------------------------------------------ drawing

  /** Marks on the road surface: drawn before the cars on that level. */
  drawDecals(ctx: CanvasRenderingContext2D, level: number): void {
    for (const s of this.scorches) {
      if (level >= 0 && s.level !== level) continue;
      ctx.globalAlpha = Math.min(1, s.age / 0.15) * Math.min(1, (s.max - s.age) / 4) * 0.85;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.drawImage(this.scorchSprite, -s.r, -s.r, s.r * 2, s.r * 2);
      ctx.restore();
    }
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = "#050507";
    ctx.lineWidth = 0.26;
    for (const s of this.skids) {
      if ((level >= 0 && s.level !== level) || s.pts.length < 4) continue;
      ctx.globalAlpha = 0.42 * Math.min(1, (7 - s.age) / 3);
      ctx.beginPath();
      ctx.moveTo(s.pts[0], s.pts[1]);
      for (let i = 2; i < s.pts.length; i += 2) ctx.lineTo(s.pts[i], s.pts[i + 1]);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Smoke (normal blending) then everything bright (additive). Drawn above the cars. */
  draw(ctx: CanvasRenderingContext2D, clock: number): void {
    const parts = this.parts;
    // Smoke and debris first, so light and fire sit on top of them.
    for (const p of parts) {
      const t = 1 - p.life / p.max;
      if (p.kind === PK.Smoke) {
        const r = p.r0 + (p.r1 - p.r0) * Math.sqrt(t);
        ctx.globalAlpha = p.alpha * (1 - t) * Math.min(1, t * 8 + 0.2);
        ctx.filter = "none";
        ctx.drawImage(this.tinted(p.color), p.x - r, p.y - r, r * 2, r * 2);
      } else if (p.kind === PK.Chip) {
        ctx.globalAlpha = Math.min(1, p.life / p.max * 2);
        ctx.fillStyle = p.color;
        const r = p.r0 + (p.r1 - p.r0) * t;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-r / 2, -r / 2, r, r * 0.7);
        ctx.restore();
      }
    }
    ctx.globalCompositeOperation = "lighter";
    for (const b of this.bolts) this.drawBolt(ctx, b, clock);
    for (const a of this.arcs) this.drawArc(ctx, a);
    ctx.lineCap = "round";
    for (const p of parts) {
      const t = 1 - p.life / p.max;
      if (p.kind === PK.Glow) {
        const r = p.r0 + (p.r1 - p.r0) * t;
        ctx.globalAlpha = p.alpha * (1 - t) * (1 - t);
        ctx.drawImage(this.glow(p.color), p.x - r, p.y - r, r * 2, r * 2);
      } else if (p.kind === PK.Fire) {
        const r = p.r0 + (p.r1 - p.r0) * t;
        ctx.globalAlpha = p.alpha * (1 - t);
        ctx.drawImage(this.glow(t < 0.25 ? p.color : t < 0.6 ? "#ff7a2a" : "#b8321a"), p.x - r, p.y - r, r * 2, r * 2);
      } else if (p.kind === PK.Spark) {
        const sp = Math.hypot(p.vx, p.vy);
        const len = Math.min(1.6, 0.04 + sp * 0.035);
        ctx.globalAlpha = p.alpha * Math.min(1, (p.life / p.max) * 1.6);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.r0;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - (p.vx / (sp || 1)) * len, p.y - (p.vy / (sp || 1)) * len);
        ctx.stroke();
      } else if (p.kind === PK.Ring) {
        const e = 1 - (1 - t) * (1 - t);
        const r = p.r0 + (p.r1 - p.r0) * e;
        ctx.globalAlpha = p.alpha * (1 - t);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.04, p.width * (1 - t * 0.7));
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  private tintCache = new Map<string, HTMLCanvasElement>();
  /** Smoke sprite tinted to a shade (cached; shades are quantised). */
  private tinted(color: string): HTMLCanvasElement {
    let c = this.tintCache.get(color);
    if (!c) {
      c = document.createElement("canvas");
      c.width = c.height = SPRITE;
      const g = c.getContext("2d")!;
      g.drawImage(this.smokeSprite, 0, 0);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = color;
      g.fillRect(0, 0, SPRITE, SPRITE);
      this.tintCache.set(color, c);
    }
    return c;
  }

  private drawBolt(ctx: CanvasRenderingContext2D, b: Bolt, clock: number): void {
    const a = b.life / b.max;
    const dx = b.x2 - b.x1, dy = b.y2 - b.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    ctx.lineCap = "round";
    // Wide soft halo, a coloured body, and a white-hot core.
    const layers: [number, number, string][] =
      b.style === "bolt"
        ? [[b.width * 5, 0.18, b.color], [b.width * 2, 0.55, b.color], [b.width * 0.7, 1, "#ffffff"]]
        : [[b.width * 7, 0.16, b.color], [b.width * 3, 0.45, b.color], [b.width * 1.1, 1, "#ffffff"]];
    for (const [w, al, col] of layers) {
      ctx.globalAlpha = al * a;
      ctx.strokeStyle = col;
      ctx.lineWidth = w * (b.style === "bolt" ? 1 : 0.6 + 0.4 * a);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
    }
    if (b.style === "rail") {
      // Corkscrew of energy wound round the beam.
      ctx.globalAlpha = 0.8 * a;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 0.12;
      for (const phase of [0, Math.PI]) {
        ctx.beginPath();
        const steps = Math.min(240, Math.ceil(len * 2.5));
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const w = Math.sin(u * len * 1.1 + phase + clock * 9 + b.seed) * (0.45 + (1 - a) * 0.6);
          const x = b.x1 + dx * u + nx * w, y = b.y1 + dy * u + ny * w;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }

  private drawArc(ctx: CanvasRenderingContext2D, a: Arc): void {
    const f = a.life / a.max;
    ctx.strokeStyle = a.color;
    ctx.lineCap = ctx.lineJoin = "round";
    for (let k = 0; k < a.count; k++) {
      // Re-randomised every frame: the crackle is the point.
      const ang = Math.random() * Math.PI * 2;
      const reach = a.r * (0.45 + Math.random() * 0.55);
      const segs = 6;
      let x = a.x, y = a.y;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 1; i <= segs; i++) {
        const d = (reach * i) / segs;
        const jit = (Math.random() - 0.5) * reach * 0.28;
        x = a.x + Math.cos(ang) * d - Math.sin(ang) * jit;
        y = a.y + Math.sin(ang) * d + Math.cos(ang) * jit;
        ctx.lineTo(x, y);
      }
      ctx.globalAlpha = 0.35 * f;
      ctx.lineWidth = 0.45;
      ctx.stroke();
      ctx.globalAlpha = 0.95 * f;
      ctx.lineWidth = 0.1;
      ctx.stroke();
    }
  }
}
