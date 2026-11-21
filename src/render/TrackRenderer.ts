import { makeRng, mod } from "../core/math.js";
import { Track } from "../track/Track.js";
import { Occupancy, paintScenery, paintStreetBase, paintStreetProps, RoadField, SCENERY_BY_TRACK, SceneryStyle, SHADOW_X, SHADOW_Y } from "./Scenery.js";
import { blotchTile, grainTile, hexToRgb, mix, pixelPattern, rgba } from "./textures.js";

export const PX_PER_M = 8;
const MARGIN = 55; // metres of scenery drawn around the track bounds

/**
 * Pre-renders the static circuit (ground, scenery, asphalt, kerbs, barriers,
 * start grid) into one offscreen canvas. The main renderer then draws that
 * bitmap through the camera transform every frame.
 */
export class TrackLayer {
  readonly canvas: HTMLCanvasElement;
  /** Elevated road (bridges), drawn above ground-level cars. Null when the track is flat. */
  readonly overlay: HTMLCanvasElement | null = null;
  /** World rectangle the bridge overlay covers (its canvas holds only this area). */
  readonly overlayRect = { x: 0, y: 0, w: 0, h: 0 };
  /** Half-resolution copy of the ground layer, drawn when zoomed out (much cheaper to scale). */
  readonly half: HTMLCanvasElement;
  /** Layer pixels per metre (PX_PER_M, or less for very large layers). */
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  readonly width: number;
  readonly height: number;

  constructor(
    readonly track: Track,
    gridSlots: { back: number; d: number }[],
  ) {
    const b = track.bounds;
    this.originX = b.minX - MARGIN;
    this.originY = b.minY - MARGIN;
    this.width = b.maxX - b.minX + MARGIN * 2;
    this.height = b.maxY - b.minY + MARGIN * 2;
    // Big layers (Street Race cities) drop resolution to stay within ~16 million pixels.
    this.scale = Math.min(PX_PER_M, Math.sqrt(16e6 / (this.width * this.height)));
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.ceil(this.width * this.scale);
    this.canvas.height = Math.ceil(this.height * this.scale);
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(this.scale, 0, 0, this.scale, -this.originX * this.scale, -this.originY * this.scale);
    this.paint(ctx, gridSlots);
    this.half = document.createElement("canvas");
    this.half.width = Math.ceil(this.canvas.width / 2);
    this.half.height = Math.ceil(this.canvas.height / 2);
    const hctx = this.half.getContext("2d")!;
    hctx.imageSmoothingQuality = "high";
    hctx.drawImage(this.canvas, 0, 0, this.half.width, this.half.height);

    if (track.levels.some((l) => l > 0)) {
      // Only the bridge's own area (plus room for its shadow) gets a canvas.
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < track.count; i++) {
        if (track.levels[i] === 0) continue;
        const r = track.hw[i] + 6;
        x0 = Math.min(x0, track.px[i] - r); x1 = Math.max(x1, track.px[i] + r);
        y0 = Math.min(y0, track.py[i] - r); y1 = Math.max(y1, track.py[i] + r);
      }
      Object.assign(this.overlayRect, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      this.overlay = document.createElement("canvas");
      this.overlay.width = Math.ceil((x1 - x0) * this.scale);
      this.overlay.height = Math.ceil((y1 - y0) * this.scale);
      const octx = this.overlay.getContext("2d")!;
      octx.setTransform(this.scale, 0, 0, this.scale, -x0 * this.scale, -y0 * this.scale);
      this.paintBridges(octx);
    }
  }

  /** Raised road sections: shadow on the ground below, deck, barriers and end joints. */
  private paintBridges(ctx: CanvasRenderingContext2D): void {
    const t = this.track;
    const th = t.def.theme;
    const N = t.count;
    // Find contiguous runs of elevated samples (a run may wrap past the start line).
    const runs: number[][] = [];
    let start = 0;
    while (start < N && t.levels[start] > 0) start++; // begin on ground level
    for (let k = 0; k < N; k++) {
      const i = (start + k) % N;
      if (t.levels[i] > 0) {
        const prev = (i - 1 + N) % N;
        if (t.levels[prev] === 0 || !runs.length) runs.push([]);
        runs[runs.length - 1].push(i);
      }
    }
    const strip = (run: number[], extra: number): void => {
      ctx.beginPath();
      run.forEach((i, n) => {
        const [x, y] = this.edge(i, -(t.hw[i] + extra));
        if (n === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      for (let n = run.length - 1; n >= 0; n--) {
        const [x, y] = this.edge(run[n], t.hw[run[n]] + extra);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    const sideLine = (run: number[], off: (i: number) => number): void => {
      ctx.beginPath();
      run.forEach((i, n) => {
        const [x, y] = this.edge(i, off(i));
        if (n === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    };
    const grain = pixelPattern(ctx, grainTile(256, 5, 0.16, 0.18), this.scale);
    const blotch = pixelPattern(ctx, blotchTile(512, 21, 30, 0.28), this.scale, 1);
    for (const run of runs) {
      // Shadow cast on the road underneath (the deck stands several metres up).
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.95)";
      ctx.shadowBlur = 40;
      ctx.shadowOffsetX = 7 * SHADOW_X * this.scale;
      ctx.shadowOffsetY = 7 * SHADOW_Y * this.scale;
      strip(run, 1.0);
      ctx.fillStyle = "#0a0c12";
      ctx.fill();
      ctx.restore();
      // Deck edge girders, then asphalt with the same texture as the ground-level road.
      strip(run, 1.0);
      ctx.fillStyle = "#2a2e3a";
      ctx.fill();
      strip(run, 0);
      ctx.fillStyle = mix(th.asphalt, "#c8d0e0", 0.08);
      ctx.fill();
      ctx.save();
      strip(run, 0);
      ctx.clip();
      ctx.fillStyle = blotch;
      ctx.fillRect(this.overlayRect.x, this.overlayRect.y, this.overlayRect.w, this.overlayRect.h);
      ctx.fillStyle = grain;
      ctx.fillRect(this.overlayRect.x, this.overlayRect.y, this.overlayRect.w, this.overlayRect.h);
      // Expansion joints across the deck.
      ctx.strokeStyle = "rgba(0,0,0,0.45)";
      ctx.lineWidth = 0.2;
      for (let n = 0; n < run.length; n += Math.max(1, Math.round(9 / t.step))) {
        const i = run[n];
        const a = this.edge(i, -t.hw[i]), b = this.edge(i, t.hw[i]);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
      ctx.restore();
      // Edge lines and lane dashes, like the rest of the road.
      ctx.strokeStyle = "rgba(235,240,250,0.55)";
      ctx.lineWidth = 0.16;
      for (const side of [-1, 1]) {
        sideLine(run, (i) => side * (t.hw[i] - 0.45));
        ctx.stroke();
      }
      sideLine(run, () => 0);
      ctx.setLineDash([3, 6]);
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 0.18;
      ctx.stroke();
      ctx.setLineDash([]);
      // Hazard chevrons painted at both ends of the bridge.
      for (const end of [0, run.length - 1]) {
        const i = run[end];
        const a = this.edge(i, -t.hw[i]), b = this.edge(i, t.hw[i]);
        ctx.strokeStyle = "rgba(255,216,58,0.6)";
        ctx.lineWidth = 0.5;
        ctx.setLineDash([0.8, 0.8]);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Walls: concrete parapets with the same neon strip as the ground-level walls.
      for (const [side, color] of [[-1, th.left], [1, th.right]] as const) {
        ctx.fillStyle = "#343846";
        ctx.beginPath();
        run.forEach((i, n) => {
          const [x, y] = this.edge(i, side * (t.hw[i] + 0.05));
          if (n === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        for (let n = run.length - 1; n >= 0; n--) {
          const i = run[n];
          const [x, y] = this.edge(i, side * (t.hw[i] + 0.9));
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.save();
        ctx.strokeStyle = color;
        ctx.shadowColor = color;
        ctx.lineJoin = "round";
        for (const [blur, width, alpha] of [[20, 0.5, 0.85], [6, 0.32, 1]] as const) {
          ctx.shadowBlur = blur;
          ctx.lineWidth = width;
          ctx.globalAlpha = alpha;
          sideLine(run, (i) => side * (t.hw[i] + 0.18));
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 0.08;
        sideLine(run, (i) => side * (t.hw[i] + 0.18));
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private edge(i: number, offset: number): [number, number] {
    const t = this.track;
    return [t.px[i] - t.ty[i] * offset, t.py[i] + t.tx[i] * offset];
  }

  /** Closed path following the road at a signed lateral offset (or ± half-width + extra). */
  private loopPath(ctx: CanvasRenderingContext2D, side: -1 | 1, extra: number): void {
    const t = this.track;
    for (let i = 0; i < t.count; i++) {
      const [x, y] = this.edge(i, side * (t.hw[i] + extra));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  private band(ctx: CanvasRenderingContext2D, extra: number, fill: string): void {
    ctx.beginPath();
    this.loopPath(ctx, -1, extra);
    this.loopPath(ctx, 1, extra);
    ctx.fillStyle = fill;
    ctx.fill("evenodd");
  }

  /** Polyline along the road at lateral offset `offs(i)` for sample indices from..to (wrapping). */
  private along(ctx: CanvasRenderingContext2D, from: number, to: number, offs: (i: number) => number, move = true): void {
    const t = this.track;
    for (let k = from; k <= to; k++) {
      const i = mod(k, t.count);
      const [x, y] = this.edge(i, offs(i));
      if (k === from && move) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }

  /**
   * Offset of the rubbered-in racing line from the centreline: drivers swing wide before a
   * corner, clip the inside at the apex and run out wide again.
   */
  private racingLine(): Float64Array {
    const t = this.track;
    const N = t.count;
    const raw = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const k = t.kappa[i];
      raw[i] = Math.sign(k) * Math.min(1, Math.abs(k) / 0.025) * t.hw[i] * 0.62;
    }
    // Smooth over ~30 m so the line flows from outside to apex to outside.
    const win = Math.round(15 / t.step);
    const out = new Float64Array(N);
    let sum = 0;
    for (let k = -win; k <= win; k++) sum += raw[mod(k, N)];
    for (let i = 0; i < N; i++) {
      out[i] = Math.max(-t.hw[i] + 2, Math.min(t.hw[i] - 2, (sum / (2 * win + 1)) * 1.4));
      sum += raw[mod(i + win + 1, N)] - raw[mod(i - win, N)];
    }
    return out;
  }

  private paint(ctx: CanvasRenderingContext2D, gridSlots: { back: number; d: number }[]): void {
    const t = this.track;
    const th = t.def.theme;
    const city = t.def.city;
    const style: SceneryStyle = SCENERY_BY_TRACK[t.def.id] ?? "city";
    const x0 = this.originX, y0 = this.originY, w = this.width, h = this.height;
    const N = t.count;
    const rng = makeRng(0x5eed + t.def.id.length * 131);

    // --- ground -----------------------------------------------------------------
    ctx.fillStyle = th.ground;
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = pixelPattern(ctx, blotchTile(512, 7, 26, style === "forest" ? 0.5 : 0.35), this.scale, 1);
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = pixelPattern(ctx, blotchTile(512, 8, 18, style === "forest" ? 0.035 : 0.02, true), this.scale, 1);
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = pixelPattern(ctx, grainTile(256, 3, 0.12, 0.12), this.scale);
    ctx.fillRect(x0, y0, w, h);
    const glow = ctx.createRadialGradient(x0 + w / 2, y0 + h / 2, 10, x0 + w / 2, y0 + h / 2, Math.max(w, h) * 0.6);
    glow.addColorStop(0, rgba(th.glow, 0.16));
    glow.addColorStop(1, rgba(th.glow, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(x0, y0, w, h);
    if (style === "industrial") {
      // Concrete slabs.
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      for (let gx = Math.ceil(x0 / 6) * 6; gx < x0 + w; gx += 6) ctx.fillRect(gx, y0, 0.1, h);
      for (let gy = Math.ceil(y0 / 6) * 6; gy < y0 + h; gy += 6) ctx.fillRect(x0, gy, w, 0.1);
    } else if (city) {
      // Street Race: the city's own street grid replaces the survey grid.
      paintStreetBase(ctx, t, { x0, y0, w, h }, city);
    } else if (style !== "forest") {
      // The faint neon survey grid of the arena.
      for (let gx = Math.ceil(x0 / 10) * 10; gx < x0 + w; gx += 10) {
        ctx.fillStyle = gx % 50 === 0 ? rgba(mix(th.grid, "#3a5cff", 0.3), 0.8) : rgba(th.grid, 0.7);
        ctx.fillRect(gx - 0.06, y0, gx % 50 === 0 ? 0.2 : 0.12, h);
      }
      for (let gy = Math.ceil(y0 / 10) * 10; gy < y0 + h; gy += 10) {
        ctx.fillStyle = gy % 50 === 0 ? rgba(mix(th.grid, "#3a5cff", 0.3), 0.8) : rgba(th.grid, 0.7);
        ctx.fillRect(x0, gy - 0.06, w, gy % 50 === 0 ? 0.2 : 0.12);
      }
    }

    // --- verge outside the walls: pavement, gravel or grass depending on the setting ---------
    const verge = city ? "#1a1c24" : style === "forest" ? "#13201a" : style === "industrial" ? "#2a2522" : style === "boulevard" ? "#231d27" : "#151a28";
    this.band(ctx, 4.2, verge);
    ctx.fillStyle = pixelPattern(ctx, grainTile(256, 11, 0.16, 0.15), this.scale);
    ctx.beginPath();
    this.loopPath(ctx, -1, 4.2);
    this.loopPath(ctx, 1, 4.2);
    ctx.fill("evenodd");
    // Kerb line where the verge meets the ground.
    ctx.strokeStyle = style === "forest" ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.08)";
    ctx.lineWidth = 0.2;
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      this.loopPath(ctx, side, 4.2);
      ctx.stroke();
    }

    // --- scenery -----------------------------------------------------------------------------
    const field = new RoadField(t);
    const occ = new Occupancy();
    // Light poles just outside the walls, alternating sides; reserve their spots first.
    const poles: { x: number; y: number; i: number; side: number }[] = [];
    const poleStep = Math.round(26 / t.step);
    for (let i = 0, n = 0; i < N; i += poleStep, n++) {
      if (t.levels[i] > 0) continue;
      const side = n % 2 === 0 ? -1 : 1;
      const [x, y] = this.edge(i, side * (t.hw[i] + 1.7));
      if (field.clearance(x, y, 4) < 1.2) continue;
      poles.push({ x, y, i, side });
      occ.add(x, y, 1.5);
    }
    if (city) paintStreetProps(ctx, t, { x0, y0, w, h }, city, field, occ);
    else paintScenery(ctx, t, { x0: x0 + 4, y0: y0 + 4, w: w - 8, h: h - 8 }, style, field, occ);

    // --- wall shadows on the verge (walls are ~1 m tall) -------------------------------
    ctx.save();
    ctx.translate(0.5, 0.7);
    ctx.filter = "blur(4px)";
    this.band(ctx, 0.9, "rgba(0,0,0,0.6)");
    ctx.filter = "none";
    ctx.restore();

    // --- road --------------------------------------------------------------------------
    ctx.save();
    ctx.shadowColor = th.glow;
    ctx.shadowBlur = 50;
    this.band(ctx, 0, th.asphalt);
    ctx.restore();
    this.band(ctx, 0, th.asphalt);
    ctx.save();
    ctx.beginPath();
    this.loopPath(ctx, -1, 0);
    this.loopPath(ctx, 1, 0);
    ctx.clip("evenodd");
    // Texture: large tonal variation, then fine aggregate.
    ctx.fillStyle = pixelPattern(ctx, blotchTile(512, 21, 30, 0.28), this.scale, 1);
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = pixelPattern(ctx, blotchTile(512, 22, 14, 0.04, true), this.scale, 1);
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = pixelPattern(ctx, grainTile(256, 5, 0.16, 0.18), this.scale);
    ctx.fillRect(x0, y0, w, h);

    // Repair patches: slightly darker rectangles laid along the road.
    for (let n = 0; n < Math.round(t.length / 40); n++) {
      const i = Math.floor(rng() * N);
      const off = (rng() - 0.5) * t.hw[i] * 1.4;
      const [px, py] = this.edge(i, off);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.atan2(t.ty[i], t.tx[i]));
      const pw = 2 + rng() * 6, ph = 1.2 + rng() * 2.5;
      ctx.fillStyle = `rgba(0,0,0,${0.12 + rng() * 0.12})`;
      ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.lineWidth = 0.06;
      ctx.strokeRect(-pw / 2, -ph / 2, pw, ph);
      ctx.restore();
    }

    // Rubbered-in racing line.
    const line = this.racingLine();
    ctx.lineJoin = ctx.lineCap = "round";
    for (const [width, alpha] of [[4.2, 0.1], [2.6, 0.14], [1.4, 0.12]] as const) {
      ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      this.along(ctx, 0, N, (i) => line[i]);
      ctx.stroke();
    }

    // Old skid marks into the braking zones.
    for (let i = 0; i < N; i++) {
      const k0 = Math.abs(t.kappa[mod(i - Math.round(10 / t.step), N)]), k1 = Math.abs(t.kappa[i]);
      if (!(k1 > 0.03 && k0 < 0.012)) continue;
      const pairs = 2 + Math.floor(rng() * 3);
      for (let p = 0; p < pairs; p++) {
        const len = Math.round((14 + rng() * 22) / t.step);
        const base = line[i] + (rng() - 0.5) * 3;
        const wiggle = rng() * 0.6;
        ctx.strokeStyle = `rgba(0,0,0,${0.18 + rng() * 0.14})`;
        ctx.lineWidth = 0.3;
        for (const wheel of [-0.8, 0.8]) {
          ctx.beginPath();
          this.along(ctx, i - len, i, (j) => base + wheel + Math.sin(j * 0.11) * wiggle);
          ctx.stroke();
        }
      }
      i += Math.round(20 / t.step);
    }
    ctx.restore();

    // Edge lines (track limits) and the faint lane dashes.
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(235,240,250,0.55)";
    ctx.lineWidth = 0.16;
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      this.loopPath(ctx, side, -0.45);
      ctx.stroke();
    }
    ctx.beginPath();
    this.along(ctx, 0, N, () => 0);
    ctx.setLineDash([3, 6]);
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 0.18;
    ctx.stroke();
    ctx.setLineDash([]);

    // Kerbs: wide on the inside of corners, narrow on the outside, raised (lit top, shaded lip).
    const kerbRun = (side: number, inner: number, outer: number, test: (k: number) => boolean): void => {
      for (let i = 0; i < N; i++) {
        const k = t.kappa[i];
        if (!test(k)) continue;
        const sd = side * Math.sign(k);
        const j = (i + 1) % N;
        const a = this.edge(i, sd * (t.hw[i] - outer)), b = this.edge(j, sd * (t.hw[j] - outer));
        const c = this.edge(j, sd * (t.hw[j] - inner)), d = this.edge(i, sd * (t.hw[i] - inner));
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(c[0], c[1]);
        ctx.lineTo(d[0], d[1]);
        ctx.closePath();
        ctx.fillStyle = Math.floor(i / 3) % 2 === 0 ? "#d8334a" : "#e4e8f0";
        ctx.fill();
      }
      // Lip shadow along the road side of the kerb.
      ctx.strokeStyle = "rgba(0,0,0,0.45)";
      ctx.lineWidth = 0.14;
      let open = false;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const k = t.kappa[i];
        if (!test(k)) {
          open = false;
          continue;
        }
        const [x, y] = this.edge(i, side * Math.sign(k) * (t.hw[i] - inner));
        if (!open) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        open = true;
      }
      ctx.stroke();
    };
    kerbRun(1, 1.3, 0.12, (k) => Math.abs(k) >= 0.02);
    kerbRun(-1, 0.75, 0.12, (k) => Math.abs(k) >= 0.032);

    // Direction chevrons on the asphalt (subtle).
    ctx.strokeStyle = rgba(th.left, 0.13);
    ctx.lineWidth = 0.35;
    ctx.lineJoin = "miter";
    const stepIdx = Math.round(40 / t.step);
    for (let i = Math.round(20 / t.step); i < N; i += stepIdx) {
      const cx = t.px[i], cy = t.py[i], tx = t.tx[i], ty = t.ty[i];
      for (const o of [0, 1.6]) {
        ctx.beginPath();
        ctx.moveTo(cx + tx * (o - 1) + ty * 1.3, cy + ty * (o - 1) - tx * 1.3);
        ctx.lineTo(cx + tx * (o + 0.4), cy + ty * (o + 0.4));
        ctx.lineTo(cx + tx * (o - 1) - ty * 1.3, cy + ty * (o - 1) + tx * 1.3);
        ctx.stroke();
      }
    }

    // Start / finish: chequered band, grid boxes with slot numbers, the track name painted on the straight.
    {
      const tx = t.tx[0], ty = t.ty[0], hw = t.hw[0];
      const cell = 0.9;
      const cols = Math.floor((hw * 2) / cell);
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < cols; c++) {
          const along = (r - 1) * cell, across = -hw + c * cell + (hw * 2 - cols * cell) / 2;
          const bx = t.px[0] + tx * along - ty * across, by = t.py[0] + ty * along + tx * across;
          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(Math.atan2(ty, tx));
          ctx.fillStyle = (r + c) % 2 === 0 ? "#eef1f6" : "#0e1119";
          ctx.fillRect(0, 0, cell, cell);
          ctx.restore();
        }
      }
    }
    ctx.lineWidth = 0.18;
    gridSlots.forEach((slot, n) => {
      const i = mod(Math.round((t.length - slot.back) / t.step), N);
      const tx = t.tx[i], ty = t.ty[i];
      const cx = t.px[i] - ty * slot.d, cy = t.py[i] + tx * slot.d;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.atan2(ty, tx));
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.beginPath();
      ctx.moveTo(-2.6, -1.5);
      ctx.lineTo(2.8, -1.5);
      ctx.lineTo(2.8, 1.5);
      ctx.lineTo(-2.6, 1.5);
      ctx.stroke();
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      ctx.font = "italic 800 1.3px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(n + 1), 0, 4.1);
      ctx.restore();
    });
    {
      // Track name across the straight just after the line.
      const i = mod(Math.round(30 / t.step), N);
      ctx.save();
      ctx.translate(t.px[i], t.py[i]);
      // Painted to read along the road, never upside down on screen.
      ctx.rotate(Math.atan2(t.ty[i], t.tx[i]) + (t.tx[i] < -0.2 ? Math.PI : 0));
      ctx.font = `italic 900 ${Math.min(3.4, t.hw[i] * 0.4)}px 'Segoe UI', system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(255,255,255,0.1)";
      ctx.fillText(t.def.name.toUpperCase(), 0, 0);
      ctx.restore();
    }

    // --- light pools from the poles (additive, very soft) -----------------------------
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const lamp = style === "industrial" ? "#ffb066" : style === "boulevard" ? "#ffc89a" : style === "forest" ? "#d6ffd0" : "#bfe2ff";
    for (const p of poles) {
      const i = p.i;
      // The lamp head hangs out over the road edge.
      const [lx, ly] = this.edge(i, p.side * (t.hw[i] - 1.2));
      const R = 13;
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, R);
      g.addColorStop(0, rgba(lamp, 0.13));
      g.addColorStop(0.5, rgba(lamp, 0.05));
      g.addColorStop(1, rgba(lamp, 0));
      ctx.fillStyle = g;
      ctx.fillRect(lx - R, ly - R, R * 2, R * 2);
    }
    ctx.restore();

    // --- walls: concrete with a neon strip along the road side ------------------------
    for (const [side, color] of [[-1, th.left], [1, th.right]] as const) {
      ctx.beginPath();
      this.loopPath(ctx, side, 0.05);
      this.loopPath(ctx, side, 0.85);
      ctx.fillStyle = "#2a2e3a";
      ctx.fill("evenodd");
      // Top face catches the light on its outer edge.
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 0.18;
      ctx.beginPath();
      this.loopPath(ctx, side, 0.75);
      ctx.stroke();
      // Panel joints every few metres.
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      for (let i = 0; i < N; i += Math.round(4 / t.step)) {
        const a = this.edge(i, side * (t.hw[i] + 0.25)), b = this.edge(i, side * (t.hw[i] + 0.85));
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineJoin = "round";
      ctx.shadowColor = color;
      for (const [blur, width, alpha] of [[24, 0.5, 0.85], [7, 0.32, 1]] as const) {
        ctx.shadowBlur = blur;
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        this.loopPath(ctx, side, 0.18);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      this.loopPath(ctx, side, 0.18);
      ctx.stroke();
      ctx.restore();
    }

    // Tyre walls on the outside of the tightest corners.
    for (let i = 0; i < N; i += 2) {
      const k = t.kappa[i];
      if (Math.abs(k) < 0.045) continue;
      const side = -Math.sign(k);
      for (const row of [0, 1]) {
        const [x, y] = this.edge(i, side * (t.hw[i] + 1.45 + row * 0.95));
        if (field.clearance(x, y, 3) < 0.9) continue;
        ctx.fillStyle = "#0d0f14";
        ctx.beginPath();
        ctx.arc(x, y, 0.46, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = (Math.floor(i / 4) + row) % 2 ? "rgba(230,235,245,0.6)" : "rgba(216,51,74,0.75)";
        ctx.lineWidth = 0.1;
        ctx.stroke();
      }
    }

    // --- light poles: mast shadow and lamp head ----------------------------------------
    for (const p of poles) {
      const i = p.i;
      const [lx, ly] = this.edge(i, p.side * (t.hw[i] - 1.2));
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 0.25;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 9 * SHADOW_X, p.y + 9 * SHADOW_Y);
      ctx.stroke();
      ctx.strokeStyle = "#3a4050";
      ctx.lineWidth = 0.22;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.fillStyle = "#1a1d26";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.35, 0, Math.PI * 2);
      ctx.fill();
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 1.6);
      g.addColorStop(0, rgba(lamp, 0.9));
      g.addColorStop(0.3, rgba(lamp, 0.35));
      g.addColorStop(1, rgba(lamp, 0));
      ctx.fillStyle = g;
      ctx.fillRect(lx - 1.6, ly - 1.6, 3.2, 3.2);
    }

    // --- start gantry: towers either side and the beam's shadow across the road -------------
    {
      const i = mod(Math.round(-6 / t.step), N);
      const a = this.edge(i, -(t.hw[i] + 2.2)), b = this.edge(i, t.hw[i] + 2.2);
      ctx.save();
      ctx.strokeStyle = "rgba(0,0,0,0.3)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(a[0] + 6 * SHADOW_X, a[1] + 6 * SHADOW_Y);
      ctx.lineTo(b[0] + 6 * SHADOW_X, b[1] + 6 * SHADOW_Y);
      ctx.stroke();
      ctx.restore();
      for (const [x, y] of [a, b]) {
        ctx.fillStyle = "#2a2e3a";
        ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
        ctx.strokeStyle = rgba(th.glow, 0.8);
        ctx.lineWidth = 0.12;
        ctx.strokeRect(x - 0.8, y - 0.8, 1.6, 1.6);
      }
    }

    // Fade the scenery out toward the layer border so it blends into the background colour.
    const fade = 22;
    const edges: [number, number, number, number, number, number, number, number][] = [
      [x0, y0, x0 + fade, y0, x0, y0, fade, h],
      [x0 + w, y0, x0 + w - fade, y0, x0 + w - fade, y0, fade, h],
      [x0, y0, x0, y0 + fade, x0, y0, w, fade],
      [x0, y0 + h, x0, y0 + h - fade, x0, y0 + h - fade, w, fade],
    ];
    const [gr, gg, gb] = hexToRgb(th.ground);
    for (const [gx0, gy0, gx1, gy1, rx, ry, rw, rh] of edges) {
      const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      g.addColorStop(0, th.ground);
      g.addColorStop(1, `rgba(${gr},${gg},${gb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    }
  }
}
