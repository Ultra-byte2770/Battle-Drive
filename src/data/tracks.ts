/** Data-driven track definitions. Control points form a closed loop; the
 *  loader fits a smooth closed spline through them and rescales the result
 *  so the centreline is exactly `length` metres long. */

export interface TrackPoint {
  x: number;
  y: number;
  /** Road half-width in metres at this control point. */
  hw: number;
}

export interface ElevationSpan {
  /** Fractions of lap distance (0..1). */
  from: number;
  to: number;
  level: number;
}

export interface TrackDef {
  id: string;
  name: string;
  description: string;
  /** Target centreline length, metres. */
  length: number;
  points: TrackPoint[];
  /** Number of evenly spaced checkpoints (checkpoint 0 is the start/finish line). */
  checkpoints: number;
  /** Elevation metadata for overpasses. Empty = everything on level 0. */
  elevation: ElevationSpan[];
  /** Solid obstacles that block line of sight / projectiles (used from Milestone 3 on). */
  obstacles: { x: number; y: number; r: number }[];
  theme: { ground: string; grid: string; asphalt: string; left: string; right: string; glow: string };
}

const W = 7.5; // default half-width

export const NEON_CIRCUIT: TrackDef = {
  id: "neon-circuit",
  name: "Neon Circuit",
  description: "Balanced starter circuit: a long main straight, a fast sweeper, an S-bend and a hairpin.",
  length: 650,
  // Clockwise on screen (y grows downward). First point is the start/finish line.
  points: [
    { x: 95, y: 22, hw: 8.5 }, // start / finish (main straight)
    { x: 140, y: 22, hw: 8.5 },
    { x: 185, y: 23, hw: 8 },
    { x: 220, y: 34, hw: W }, // turn 1: fast right-hand sweeper
    { x: 236, y: 62, hw: W },
    { x: 226, y: 92, hw: W },
    { x: 200, y: 107, hw: 7 }, // S-bend
    { x: 174, y: 98, hw: 6.8 },
    { x: 150, y: 88, hw: 6.8 },
    { x: 131, y: 102, hw: 7 },
    { x: 129, y: 126, hw: W },
    { x: 108, y: 142, hw: W }, // bottom sweep
    { x: 76, y: 140, hw: W },
    { x: 57, y: 120, hw: 7 }, // hairpin complex
    { x: 62, y: 97, hw: 6.8 },
    { x: 52, y: 77, hw: 6.8 },
    { x: 31, y: 68, hw: 7 },
    { x: 17, y: 47, hw: W },
    { x: 26, y: 28, hw: W }, // final corner back onto the straight
    { x: 55, y: 22, hw: 8 },
  ],
  checkpoints: 8,
  elevation: [],
  obstacles: [],
  theme: { ground: "#070a14", grid: "#111a33", asphalt: "#171b28", left: "#22e6ff", right: "#ff2bd6", glow: "#3a6bff" },
};

export const TRACKS: TrackDef[] = [NEON_CIRCUIT];
export const getTrack = (id: string): TrackDef => {
  const t = TRACKS.find((t) => t.id === id);
  if (!t) throw new Error(`Unknown track: ${id}`);
  return t;
};
