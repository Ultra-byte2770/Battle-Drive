import { clamp, smoothing } from "../core/math.js";
import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";

export type CameraMode = "follow" | "full";

const FOLLOW_VIEW_METRES = 62; // metres visible across the smaller screen dimension at zoom 1
const scratch = { x: 0, y: 0 };

/**
 * View-only state. The camera never feeds back into physics, targeting or AI:
 * both modes look at the same world simulation.
 */
export class Camera {
  mode: CameraMode = "follow";
  x = 0;
  y = 0;
  /** CSS pixels per metre. */
  zoom = 10;
  private userZoom: Record<CameraMode, number> = { follow: 1, full: 1 };
  private snap = true;

  toggleMode(): void {
    this.mode = this.mode === "follow" ? "full" : "follow";
  }

  zoomBy(wheelDelta: number): void {
    const f = Math.exp(-wheelDelta * 0.0012);
    const range = this.mode === "follow" ? [0.45, 2.6] : [0.7, 5];
    this.userZoom[this.mode] = clamp(this.userZoom[this.mode] * f, range[0], range[1]);
  }

  resetZoom(): void {
    this.userZoom[this.mode] = 1;
  }

  jump(): void {
    this.snap = true;
  }

  update(dt: number, target: Vehicle, tx: number, ty: number, track: Track, viewW: number, viewH: number): void {
    let wantX: number, wantY: number, wantZoom: number;
    if (this.mode === "full") {
      const b = track.bounds;
      const margin = 10;
      // Keep the circuit clear of the HUD panels (left column, bottom hint bar).
      const padLeft = 228, padRight = 36, padTop = 26, padBottom = 52;
      const w = b.maxX - b.minX + margin * 2, h = b.maxY - b.minY + margin * 2;
      const fit = Math.max(0.5, Math.min((viewW - padLeft - padRight) / w, (viewH - padTop - padBottom) / h));
      wantZoom = fit * this.userZoom.full;
      const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
      // When zoomed in on the full-track view, drift toward the player so they stay visible.
      const t = clamp((this.userZoom.full - 1) / 1.5, 0, 1);
      wantX = cx + (tx - cx) * t - ((padLeft - padRight) / 2 / wantZoom) * (1 - t);
      wantY = cy + (ty - cy) * t - ((padTop - padBottom) / 2 / wantZoom) * (1 - t);
    } else {
      wantZoom = (Math.min(viewW, viewH) / FOLLOW_VIEW_METRES) * this.userZoom.follow;
      // Look ahead along the road (not just straight ahead) so upcoming corners are visible.
      const lookDist = clamp(target.speed * 0.9, 5, 28);
      track.toWorld(target.s + lookDist, target.d * 0.5, scratch);
      wantX = tx + (scratch.x - tx) * 0.55;
      wantY = ty + (scratch.y - ty) * 0.55;
    }
    if (this.snap) {
      this.x = wantX;
      this.y = wantY;
      this.zoom = wantZoom;
      this.snap = false;
      return;
    }
    const k = smoothing(this.mode === "follow" ? 5 : 4, dt);
    this.x += (wantX - this.x) * k;
    this.y += (wantY - this.y) * k;
    this.zoom += (wantZoom - this.zoom) * smoothing(6, dt);
  }

  worldToScreenX(wx: number, viewW: number): number {
    return (wx - this.x) * this.zoom + viewW / 2;
  }
  worldToScreenY(wy: number, viewH: number): number {
    return (wy - this.y) * this.zoom + viewH / 2;
  }
}
