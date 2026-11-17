import type { PulseKind, ShotEvent } from "../combat/CombatSystem.js";
import { lerp, lerpAngle } from "../core/math.js";
import { Race } from "../race/Race.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import { Assets } from "./Assets.js";
import { Camera } from "./Camera.js";
import { PX_PER_M, TrackLayer } from "./TrackRenderer.js";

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

interface Pulse {
  x: number;
  y: number;
  radius: number;
  kind: PulseKind;
  life: number;
  max: number;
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
    this.sparks.length = 0;
    this.tracers.length = 0;
    this.pulses.length = 0;
    this.shake = 0;
    this.minimap = null;
  }

  /** Kick the camera (takedowns, nearby explosions, hard impacts). Purely visual. */
  addShake(px: number): void {
    if (this.shakeEnabled) this.shake = Math.min(14, Math.max(this.shake, px));
  }

  /** Area effect: explosion, shock pulse or jammer pulse. */
  addPulse(x: number, y: number, radius: number, kind: PulseKind): void {
    const max = kind === "explosion" ? 0.45 : 0.35;
    this.pulses.push({ x, y, radius, kind, life: max, max });
    if (this.pulses.length > 32) this.pulses.splice(0, this.pulses.length - 32);
    if (kind === "explosion") this.addSparks(x, y, 8, "#ffb347");
  }

  /** Weapon fire: a brief tracer along the ray, a muzzle flash, and sparks where it lands. */
  addShot(s: ShotEvent): void {
    const t = s.weapon.tracer;
    this.tracers.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, life: t.life, max: t.life, color: t.color, width: t.width });
    if (s.hit) this.addSparks(s.x2, s.y2, s.weapon.damage * 0.25, s.hit.def.color);
    else if (s.blocked) this.addSparks(s.x2, s.y2, 0.6, "#9fb4ff");
    if (this.tracers.length > 120) this.tracers.splice(0, this.tracers.length - 120);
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
      const useHalf = z * this.dpr < PX_PER_M * 0.75;
      // Bilinear filtering is plenty for the background and several times cheaper than "high".
      ctx.imageSmoothingQuality = "low";
      this.blitPart(ctx, useHalf ? l.half : l.canvas, useHalf ? PX_PER_M / 2 : PX_PER_M, l.originX, l.originY, l.width, l.height, view);
      ctx.imageSmoothingQuality = "high";
    }

    if (!simPaused) this.clock += frameDt;
    // Ground level first, then any bridge deck, then whatever is up on the bridge.
    const bridge = this.layer?.overlay ?? null;
    this.drawFields(ctx, race);
    for (const level of bridge ? [0, 1] : [-1]) {
      if (level === 1 && this.layer && bridge) {
        const r = this.layer.overlayRect;
        ctx.imageSmoothingQuality = "low";
        this.blitPart(ctx, bridge, PX_PER_M, r.x, r.y, r.w, r.h, view);
        ctx.imageSmoothingQuality = "high";
      }
      this.drawHazards(ctx, race, z, level);
      for (const car of race.vehicles) if (level < 0 || car.level === level) this.drawCar(ctx, car, alpha, z);
      for (const d of race.combat.decoys) if (level < 0 || d.level === level) this.drawCar(ctx, d, alpha, z);
    }
    this.drawFlames(ctx, race, alpha);
    this.drawBeams(ctx, race, alpha);
    this.drawProjectiles(ctx, race, alpha, z);

    // Area effects: expanding rings.
    if (!simPaused) {
      for (const p of this.pulses) p.life -= frameDt;
      this.pulses = this.pulses.filter((p) => p.life > 0);
    }
    for (const p of this.pulses) {
      const t = 1 - p.life / p.max; // 0 -> 1
      const r = p.radius * (0.25 + 0.75 * Math.sqrt(t));
      const col = PULSE_COLORS[p.kind];
      if (p.kind === "explosion") {
        ctx.fillStyle = `rgba(255,200,120,${0.35 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (p.kind === "jam" || p.kind === "emp") ctx.setLineDash([0.9, 0.6]);
      ctx.strokeStyle = `rgba(${col},${0.9 * (1 - t)})`;
      ctx.lineWidth = 0.35 * (1 - t) + 0.08;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Faint outline of the true radius so the reach of the effect is readable.
      ctx.strokeStyle = `rgba(${col},${0.25 * (1 - t)})`;
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Tracers (drawn separately from the vehicle sprites).
    if (!simPaused) {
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
    // Boost trails behind the car.
    const st = cs.status;
    const boost = st.has("boostSpeed") ? "#ffb347" : st.has("boostAccel") ? "#b6ff1a" : st.has("boostHandling") ? "#22e6ff" : null;
    if (boost) {
      ctx.save();
      ctx.rotate(p.h);
      ctx.strokeStyle = boost;
      ctx.lineCap = "round";
      for (const o of [-0.55, 0, 0.55]) {
        ctx.globalAlpha = 0.5 + 0.3 * Math.sin(this.clock * 40 + o * 5);
        ctx.lineWidth = 0.16;
        ctx.beginPath();
        ctx.moveTo(-len * 0.5, o);
        ctx.lineTo(-len * (0.85 + 0.25 * Math.random()), o);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Intangible cars are drawn as ghosts: flickering while disabled, steady while phased.
    if (car.intangible) ctx.globalAlpha = cs.disabled ? 0.32 + 0.1 * Math.sin(this.clock * 30) : st.has("phase") ? 0.36 : 0.55;
    // A hologram looks almost like the real car: slightly translucent with a faint shimmer.
    if (car.isDecoy) ctx.globalAlpha = 0.72 + 0.1 * Math.sin(this.clock * 23);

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
      const p = this.carPos(car, alpha);
      const x = x0 + p.x * mm.scale + mm.ox, y = y0 + p.y * mm.scale + mm.oy;
      ctx.globalAlpha = car.intangible ? 0.45 : 1;
      ctx.fillStyle = car.def.color;
      ctx.beginPath();
      ctx.arc(x, y, car.isPlayer ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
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
      g.addColorStop(0, "rgba(255,250,200,0.85)");
      g.addColorStop(0.35, "rgba(255,170,50,0.6)");
      g.addColorStop(0.8, "rgba(255,80,20,0.32)");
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
        ctx.strokeStyle = car.def.color;
        ctx.lineWidth = car.isPlayer ? 2.5 : 1.5;
        ctx.globalAlpha = car.isPlayer ? 1 : 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
        const label = car.isPlayer || car.decoyOf?.isPlayer ? `P${car.place} YOU` : `P${car.place}`;
        ctx.font = "italic 700 11px 'Segoe UI', system-ui, sans-serif";
        const tw = ctx.measureText(label).width + 10;
        const ly = sy - r - 11;
        ctx.fillStyle = "rgba(6,8,16,0.85)";
        roundRect(ctx, sx - tw / 2, ly - 8, tw, 16, 3);
        ctx.fill();
        ctx.fillStyle = car.isPlayer ? "#ffffff" : car.def.color;
        ctx.fillText(label, sx, ly + 0.5);
      } else if (!car.isPlayer && !car.decoyOf?.isPlayer) {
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
};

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
