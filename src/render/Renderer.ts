import { lerp, lerpAngle } from "../core/math.js";
import { Race } from "../race/Race.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import { Assets } from "./Assets.js";
import { Camera } from "./Camera.js";
import { TrackLayer } from "./TrackRenderer.js";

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
    ctx.restore();
  }

  private drawMarkers(ctx: CanvasRenderingContext2D, race: Race, camera: Camera, alpha: number): void {
    const full = camera.mode === "full";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const car of race.vehicles) {
      const p = this.carPos(car, alpha);
      const sx = camera.worldToScreenX(p.x, this.viewW);
      const sy = camera.worldToScreenY(p.y, this.viewH);
      const carPx = car.def.visualLength * camera.zoom;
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
