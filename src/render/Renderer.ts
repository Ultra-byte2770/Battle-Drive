import type { ShotEvent } from "../combat/CombatSystem.js";
import { lerp, lerpAngle } from "../core/math.js";
import { Race } from "../race/Race.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import { Assets } from "./Assets.js";
import { Camera } from "./Camera.js";
import { TrackLayer } from "./TrackRenderer.js";

interface Tracer {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  max: number;
  color: string;
  width: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
}

/**
 * Canvas 2D renderer. Reads simulation state, never writes it. Vehicles are drawn
 * interpolated between their previous and current simulation positions.
 */
export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private layer: TrackLayer | null = null;
  private sparks: Spark[] = [];
  private tracers: Tracer[] = [];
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
    this.sparks.length = 0;
    this.tracers.length = 0;
  }

  /** Weapon fire: a brief tracer along the ray, a muzzle flash, and sparks where it lands. */
  addShot(s: ShotEvent): void {
    const t = s.weapon.tracer;
    this.tracers.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, life: t.life, max: t.life, color: t.color, width: t.width });
    if (s.hit) this.addSparks(s.x2, s.y2, s.weapon.damage * 0.25, s.hit.def.color);
    else if (s.blocked) this.addSparks(s.x2, s.y2, 0.6, "#9fb4ff");
    if (this.tracers.length > 200) this.tracers.splice(0, this.tracers.length - 200);
  }

  /** Visual-only particles for impacts. */
  addSparks(x: number, y: number, intensity: number, color = "#ffd27a"): void {
    const n = Math.min(18, 4 + Math.round(intensity * 2.5));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (2 + Math.random() * 7) * (0.6 + intensity * 0.12);
      const max = 0.25 + Math.random() * 0.3;
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: max, max, color });
    }
    if (this.sparks.length > 400) this.sparks.splice(0, this.sparks.length - 400);
  }

  draw(race: Race, camera: Camera, alpha: number, frameDt: number, simPaused: boolean): void {
    const ctx = this.ctx;
    const { viewW, viewH, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = race.track.def.theme.ground;
    ctx.fillRect(0, 0, viewW, viewH);

    // World transform.
    const z = camera.zoom;
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (viewW / 2 - camera.x * z), dpr * (viewH / 2 - camera.y * z));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (this.layer) {
      const l = this.layer;
      ctx.drawImage(l.canvas, l.originX, l.originY, l.width, l.height);
    }

    // Draw back-to-front by elevation so overpass traffic layers correctly later.
    const cars = [...race.vehicles].sort((a, b) => a.level - b.level);
    for (const car of cars) this.drawCar(ctx, car, alpha, z);

    // Tracers (drawn separately from the vehicle sprites).
    if (!simPaused) {
      this.clock += frameDt;
      for (const t of this.tracers) t.life -= frameDt;
      this.tracers = this.tracers.filter((t) => t.life > 0);
    }
    ctx.lineCap = "round";
    for (const t of this.tracers) {
      const a = t.life / t.max;
      ctx.globalAlpha = a;
      ctx.strokeStyle = t.color;
      ctx.lineWidth = t.width * 2.6;
      ctx.globalAlpha = a * 0.25;
      ctx.beginPath();
      ctx.moveTo(t.x1, t.y1);
      ctx.lineTo(t.x2, t.y2);
      ctx.stroke();
      ctx.globalAlpha = a;
      ctx.lineWidth = t.width;
      ctx.stroke();
      // muzzle flash
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(t.x1, t.y1, 0.28 + t.width, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Sparks.
    if (!simPaused) {
      for (const s of this.sparks) {
        s.life -= frameDt;
        s.x += s.vx * frameDt;
        s.y += s.vy * frameDt;
        s.vx *= 0.94;
        s.vy *= 0.94;
      }
      this.sparks = this.sparks.filter((s) => s.life > 0);
    }
    ctx.lineCap = "round";
    for (const s of this.sparks) {
      ctx.globalAlpha = Math.max(0, s.life / s.max);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 0.14;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * 0.05, s.y - s.vy * 0.05);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Screen-space markers.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawMarkers(ctx, race, camera, alpha);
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
    if (cs.disabled) ctx.globalAlpha = 0.45 + 0.12 * Math.sin(this.clock * 30);

    // The sprite files have the nose pointing DOWN (+y). Rotating by (heading - 90deg)
    // maps image +y onto the direction of travel.
    ctx.rotate(p.h + SPRITE_ROTATION[car.def.spriteFront]);

    // Drop shadow.
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    roundRect(ctx, -wid * 0.42 + 0.25, -len * 0.46 + 0.3, wid * 0.84, len * 0.92, 0.5);
    ctx.fill();

    if (sprite) {
      const img = len * zoom < 90 ? sprite.small : sprite.image;
      ctx.drawImage(img, -wid / 2, -len / 2, wid, len);
    } else {
      // Artwork failed to load: show an obvious placeholder outline, never a fake car.
      ctx.strokeStyle = car.def.color;
      ctx.lineWidth = 0.15;
      ctx.strokeRect(-car.halfWidth, -car.halfLength, car.halfWidth * 2, car.halfLength * 2);
    }
    ctx.globalAlpha = 1;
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

  private drawMarkers(ctx: CanvasRenderingContext2D, race: Race, camera: Camera, alpha: number): void {
    const full = camera.mode === "full";
    const combat = race.combat.enabled;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const car of race.vehicles) {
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
        if (cs.disabled) {
          ctx.font = "italic 800 10px 'Segoe UI', system-ui, sans-serif";
          ctx.fillStyle = "#ff6b6b";
          ctx.fillText("DISABLED", sx, hy + 12);
        }
      }
      if (full || carPx < 40) {
        // Small cars: ring + position badge so every vehicle stays readable.
        const r = Math.max(13, carPx * 0.75);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.strokeStyle = car.def.color;
        ctx.lineWidth = car.isPlayer ? 2.5 : 1.5;
        ctx.globalAlpha = car.isPlayer ? 1 : 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
        const label = car.isPlayer ? `P${car.place} YOU` : `P${car.place}`;
        ctx.font = "italic 700 11px 'Segoe UI', system-ui, sans-serif";
        const tw = ctx.measureText(label).width + 10;
        const ly = sy - r - 11;
        ctx.fillStyle = "rgba(6,8,16,0.85)";
        roundRect(ctx, sx - tw / 2, ly - 8, tw, 16, 3);
        ctx.fill();
        ctx.fillStyle = car.isPlayer ? "#ffffff" : car.def.color;
        ctx.fillText(label, sx, ly + 0.5);
      } else if (!car.isPlayer) {
        const ly = sy - carPx * 0.62 - 10;
        const label = `P${car.place}  ${car.driverName.toUpperCase()}`;
        ctx.font = "italic 700 11px 'Segoe UI', system-ui, sans-serif";
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = "rgba(6,8,16,0.7)";
        roundRect(ctx, sx - tw / 2, ly - 8, tw, 16, 3);
        ctx.fill();
        ctx.fillStyle = car.def.color;
        ctx.fillText(label, sx, ly + 0.5);
      }
    }

    // Target marker for the player's selected weapon: yellow while acquiring, red once locked.
    const pc = race.player.combat;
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
  }
}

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
