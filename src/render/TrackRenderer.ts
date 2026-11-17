import { makeRng, mod } from "../core/math.js";
import { Track } from "../track/Track.js";

export const PX_PER_M = 8;
const MARGIN = 45; // metres of scenery drawn around the track bounds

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
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.ceil(this.width * PX_PER_M);
    this.canvas.height = Math.ceil(this.height * PX_PER_M);
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(PX_PER_M, 0, 0, PX_PER_M, -this.originX * PX_PER_M, -this.originY * PX_PER_M);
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
      this.overlay.width = Math.ceil((x1 - x0) * PX_PER_M);
      this.overlay.height = Math.ceil((y1 - y0) * PX_PER_M);
      const octx = this.overlay.getContext("2d")!;
      octx.setTransform(PX_PER_M, 0, 0, PX_PER_M, -x0 * PX_PER_M, -y0 * PX_PER_M);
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
    for (const run of runs) {
      // Shadow cast on the road underneath.
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 34;
      ctx.shadowOffsetX = 10;
      ctx.shadowOffsetY = 14;
      strip(run, 1.4);
      ctx.fillStyle = "#0a0c12";
      ctx.fill();
      ctx.restore();
      strip(run, 1.4);
      ctx.fillStyle = "#2a241f";
      ctx.fill();
      strip(run, 0);
      ctx.fillStyle = "#24262f";
      ctx.fill();
      // Centre dashes.
      ctx.beginPath();
      run.forEach((i, n) => (n === 0 ? ctx.moveTo(t.px[i], t.py[i]) : ctx.lineTo(t.px[i], t.py[i])));
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = "rgba(255,255,255,0.3)";
      ctx.lineWidth = 0.22;
      ctx.stroke();
      ctx.setLineDash([]);
      // Barriers.
      for (const [side, color] of [[-1, th.left], [1, th.right]] as const) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 14;
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        run.forEach((i, n) => {
          const [x, y] = this.edge(i, side * (t.hw[i] + 0.1));
          if (n === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }
      // Expansion joints where the bridge meets the ground, and girders across the deck.
      ctx.strokeStyle = "rgba(255,200,120,0.35)";
      ctx.lineWidth = 0.3;
      for (let n = 0; n < run.length; n += Math.max(1, Math.round(6 / t.step))) {
        const i = run[n];
        const a = this.edge(i, -t.hw[i]), b = this.edge(i, t.hw[i]);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.globalAlpha = n === 0 ? 1 : 0.35;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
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

  private paint(ctx: CanvasRenderingContext2D, gridSlots: { back: number; d: number }[]): void {
    const t = this.track;
    const th = t.def.theme;
    const x0 = this.originX, y0 = this.originY, w = this.width, h = this.height;

    // --- ground + grid ---------------------------------------------------------
    ctx.fillStyle = th.ground;
    ctx.fillRect(x0, y0, w, h);
    const glow = ctx.createRadialGradient(x0 + w / 2, y0 + h / 2, 10, x0 + w / 2, y0 + h / 2, Math.max(w, h) * 0.6);
    glow.addColorStop(0, "rgba(40,70,160,0.28)");
    glow.addColorStop(1, "rgba(40,70,160,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x0, y0, w, h);
    for (let gx = Math.ceil(x0 / 10) * 10; gx < x0 + w; gx += 10) {
      ctx.fillStyle = gx % 50 === 0 ? "#1a2850" : th.grid;
      ctx.fillRect(gx - 0.08, y0, gx % 50 === 0 ? 0.22 : 0.14, h);
    }
    for (let gy = Math.ceil(y0 / 10) * 10; gy < y0 + h; gy += 10) {
      ctx.fillStyle = gy % 50 === 0 ? "#1a2850" : th.grid;
      ctx.fillRect(x0, gy - 0.08, w, gy % 50 === 0 ? 0.22 : 0.14);
    }

    // --- scenery: neon city blocks, kept clear of the road ---------------------------
    const rng = makeRng(0xbd01);
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const clearOfRoad = (cx: number, cy: number, r: number): boolean => {
      for (let i = 0; i < t.count; i += 3) {
        const need = t.hw[i] + 7 + r;
        if ((t.px[i] - cx) ** 2 + (t.py[i] - cy) ** 2 < need * need) return false;
      }
      return true;
    };
    const blockColors = [th.left, th.right, th.glow, "#8a5bff"];
    for (let attempt = 0; attempt < 420 && placed.length < 46; attempt++) {
      const bw = 9 + rng() * 20, bh = 9 + rng() * 20;
      const bx = x0 + 6 + rng() * (w - bw - 12), by = y0 + 6 + rng() * (h - bh - 12);
      if (!clearOfRoad(bx + bw / 2, by + bh / 2, Math.hypot(bw, bh) / 2)) continue;
      if (placed.some((p) => bx < p.x + p.w + 3 && bx + bw + 3 > p.x && by < p.y + p.h + 3 && by + bh + 3 > p.y)) continue;
      placed.push({ x: bx, y: by, w: bw, h: bh });
      const color = blockColors[Math.floor(rng() * blockColors.length)];
      ctx.fillStyle = "#0b1022";
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = "#0f1730";
      ctx.fillRect(bx + 1.2, by + 1.2, bw - 2.4, bh - 2.4);
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.28;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 0.18;
      for (let ly = by + 3; ly < by + bh - 2; ly += 3) {
        ctx.beginPath();
        ctx.moveTo(bx + 2, ly);
        ctx.lineTo(bx + bw - 2, ly);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // --- road -------------------------------------------------------------------
    // Soft glow under the circuit, then the run-off apron, then asphalt.
    ctx.save();
    ctx.shadowColor = th.glow;
    ctx.shadowBlur = 60;
    this.band(ctx, 1.6, "#0a0d1c");
    ctx.restore();
    this.band(ctx, 1.6, "#0c1020");
    this.band(ctx, 0, th.asphalt);

    // Subtle lighter racing surface down the middle for depth.
    ctx.beginPath();
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < t.count; i++) {
        const [x, y] = this.edge(i, side * t.hw[i] * 0.55);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    ctx.fill("evenodd");

    // Centre lane dashes.
    ctx.beginPath();
    for (let i = 0; i < t.count; i++) {
      if (i === 0) ctx.moveTo(t.px[i], t.py[i]);
      else ctx.lineTo(t.px[i], t.py[i]);
    }
    ctx.closePath();
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 0.22;
    ctx.stroke();
    ctx.setLineDash([]);

    // Kerbs on the inside of real corners.
    for (let i = 0; i < t.count; i++) {
      const k = t.kappa[i];
      if (Math.abs(k) < 0.02) continue;
      const side = k > 0 ? 1 : -1;
      const j = (i + 1) % t.count;
      const outer = side * (t.hw[i] - 0.15), inner = side * (t.hw[i] - 1.25);
      const outerJ = side * (t.hw[j] - 0.15), innerJ = side * (t.hw[j] - 1.25);
      const a = this.edge(i, outer), b = this.edge(j, outerJ), c = this.edge(j, innerJ), d = this.edge(i, inner);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]);
      ctx.lineTo(d[0], d[1]);
      ctx.closePath();
      ctx.fillStyle = Math.floor(i / 3) % 2 === 0 ? "#e8364a" : "#e9edf5";
      ctx.fill();
    }

    // Direction chevrons on the asphalt.
    ctx.strokeStyle = "rgba(120,200,255,0.20)";
    ctx.lineWidth = 0.35;
    ctx.lineJoin = "miter";
    const stepIdx = Math.round(32 / t.step);
    for (let i = Math.round(16 / t.step); i < t.count; i += stepIdx) {
      const cx = t.px[i], cy = t.py[i], tx = t.tx[i], ty = t.ty[i];
      for (const o of [0, 1.6]) {
        ctx.beginPath();
        ctx.moveTo(cx + tx * (o - 1) + ty * 1.3, cy + ty * (o - 1) - tx * 1.3);
        ctx.lineTo(cx + tx * (o + 0.4), cy + ty * (o + 0.4));
        ctx.lineTo(cx + tx * (o - 1) - ty * 1.3, cy + ty * (o - 1) + tx * 1.3);
        ctx.stroke();
      }
    }

    // Checkpoint markers (faint) and the start/finish line (chequered).
    for (let c = 1; c < t.checkpoints.length; c++) {
      const i = Math.round(t.checkpoints[c] / t.step) % t.count;
      const a = this.edge(i, -t.hw[i]), b = this.edge(i, t.hw[i]);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = "rgba(120,200,255,0.13)";
      ctx.lineWidth = 0.3;
      ctx.stroke();
    }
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
          ctx.fillStyle = (r + c) % 2 === 0 ? "#f2f4f8" : "#10131c";
          ctx.fillRect(0, 0, cell, cell);
          ctx.restore();
        }
      }
    }

    // Grid boxes.
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 0.18;
    for (const slot of gridSlots) {
      const i = mod(Math.round((t.length - slot.back) / t.step), t.count);
      const tx = t.tx[i], ty = t.ty[i];
      const cx = t.px[i] - ty * slot.d, cy = t.py[i] + tx * slot.d;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.atan2(ty, tx));
      ctx.beginPath();
      ctx.moveTo(-2.6, -1.5);
      ctx.lineTo(2.8, -1.5);
      ctx.lineTo(2.8, 1.5);
      ctx.lineTo(-2.6, 1.5);
      ctx.stroke();
      ctx.restore();
    }

    // Neon barriers: left edge and right edge in the two theme colours.
    for (const [side, color] of [[-1, th.left], [1, th.right]] as const) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineJoin = "round";
      ctx.shadowColor = color;
      for (const [blur, width, alpha] of [[26, 0.7, 0.9], [8, 0.45, 1]] as const) {
        ctx.shadowBlur = blur;
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        this.loopPath(ctx, side, 0.1);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 0.12;
      ctx.beginPath();
      this.loopPath(ctx, side, 0.1);
      ctx.stroke();
      ctx.restore();
    }

    // Fade the scenery out toward the layer border so it blends into the background colour.
    const fade = 22;
    const edges: [number, number, number, number, number, number, number, number][] = [
      [x0, y0, x0 + fade, y0, x0, y0, fade, h],
      [x0 + w, y0, x0 + w - fade, y0, x0 + w - fade, y0, fade, h],
      [x0, y0, x0, y0 + fade, x0, y0, w, fade],
      [x0, y0 + h, x0, y0 + h - fade, x0, y0 + h - fade, w, fade],
    ];
    for (const [gx0, gy0, gx1, gy1, rx, ry, rw, rh] of edges) {
      const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      g.addColorStop(0, th.ground);
      g.addColorStop(1, "rgba(7,10,20,0)");
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    }
  }
}
