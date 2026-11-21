/** Data-driven track definitions. Control points form a closed loop; the
 *  loader fits a smooth closed spline through them and rescales the result
 *  so the centreline is exactly `length` metres long. */
import { generateCity, isStreetTrack } from "../track/City.js";
import type { CityLayout } from "../track/City.js";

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
  /**
   * Figure-8 layouts: where the centreline crosses itself, the first pass is raised onto a
   * bridge (level 1) for `halfSpan` metres either side of the crossing. The loader finds the
   * crossing and adds the elevation span, so the data stays correct if the layout is edited.
   */
  overpass?: { halfSpan: number };
  /** Solid obstacles that block line of sight / projectiles (used from Milestone 3 on). */
  obstacles: { x: number; y: number; r: number }[];
  theme: { ground: string; grid: string; asphalt: string; left: string; right: string; glow: string };
  /** Street Race cities: the street grid the route was cut from (drives the scenery). */
  city?: CityLayout;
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

export const VELOCITY_RUN: TrackDef = {
  id: "velocity-run",
  name: "Velocity Run",
  description: "Long straights and fast sweepers. Top speed and slipstream duels.",
  length: 900,
  points: [
    { x: 60, y: 30, hw: 8.5 }, // start / finish
    { x: 130, y: 28, hw: 8.5 },
    { x: 210, y: 28, hw: 8.5 },
    { x: 290, y: 30, hw: 8.5 },
    { x: 345, y: 44, hw: 8 }, // long right-hander
    { x: 368, y: 84, hw: 8 },
    { x: 345, y: 124, hw: 8 },
    { x: 290, y: 136, hw: 8.5 }, // back straight
    { x: 220, y: 134, hw: 8.5 },
    { x: 165, y: 122, hw: 8 }, // fast kink
    { x: 115, y: 132, hw: 8 },
    { x: 60, y: 138, hw: 8 },
    { x: 20, y: 118, hw: 7.5 }, // final loop back
    { x: 6, y: 80, hw: 7.5 },
    { x: 18, y: 44, hw: 8 },
  ],
  checkpoints: 8,
  elevation: [],
  obstacles: [],
  theme: { ground: "#0a0712", grid: "#1c1430", asphalt: "#1a1826", left: "#ffb347", right: "#ff3b6b", glow: "#ff6a3a" },
};

export const SWITCHBACK: TrackDef = {
  id: "switchback",
  name: "Switchback",
  description: "Tight hairpins stacked on top of each other. Close combat everywhere.",
  length: 580,
  points: [
    { x: 30, y: 22, hw: 7.5 }, // start / finish
    { x: 80, y: 20, hw: 7.5 },
    { x: 128, y: 24, hw: 7 },
    { x: 152, y: 44, hw: 6.8 }, // hairpin 1
    { x: 138, y: 68, hw: 6.8 },
    { x: 104, y: 70, hw: 6.8 },
    { x: 72, y: 66, hw: 6.8 },
    { x: 50, y: 84, hw: 6.8 }, // hairpin 2
    { x: 62, y: 108, hw: 6.8 },
    { x: 98, y: 112, hw: 6.8 },
    { x: 134, y: 110, hw: 6.8 },
    { x: 156, y: 130, hw: 6.8 }, // hairpin 3
    { x: 140, y: 154, hw: 6.8 },
    { x: 100, y: 158, hw: 7 },
    { x: 54, y: 156, hw: 7 },
    { x: 20, y: 138, hw: 7 }, // long return
    { x: 8, y: 100, hw: 7 },
    { x: 8, y: 60, hw: 7 },
  ],
  checkpoints: 8,
  elevation: [],
  obstacles: [],
  theme: { ground: "#06100c", grid: "#10261c", asphalt: "#161f1c", left: "#b6ff1a", right: "#22e6ff", glow: "#2bd97a" },
};

export const IRONWORKS: TrackDef = {
  id: "ironworks",
  name: "Ironworks",
  description: "Industrial figure-eight. The first pass crosses the second on a bridge.",
  length: 750,
  points: [
    { x: 34, y: 34, hw: 8 }, // start / finish
    { x: 76, y: 28, hw: 8 },
    { x: 104, y: 46, hw: 7.5 },
    { x: 122, y: 76, hw: 7.5 }, // bridge: crosses over the return leg here
    { x: 140, y: 106, hw: 7.5 },
    { x: 172, y: 124, hw: 7.5 },
    { x: 212, y: 116, hw: 7.5 },
    { x: 232, y: 80, hw: 7.5 },
    { x: 214, y: 42, hw: 7.5 },
    { x: 172, y: 30, hw: 7.5 },
    { x: 142, y: 48, hw: 7.5 },
    { x: 122, y: 76, hw: 7.5 }, // passes underneath the bridge
    { x: 102, y: 106, hw: 7.5 },
    { x: 70, y: 124, hw: 7.5 },
    { x: 30, y: 116, hw: 7.5 },
    { x: 10, y: 78, hw: 7.5 },
  ],
  checkpoints: 8,
  elevation: [],
  overpass: { halfSpan: 26 },
  obstacles: [],
  theme: { ground: "#100a06", grid: "#2a1a10", asphalt: "#1f1b19", left: "#ff8a2a", right: "#ffd83a", glow: "#c2551a" },
};

export const APEX_CIRCUIT: TrackDef = {
  id: "apex-circuit",
  name: "Apex Circuit",
  description: "Championship layout: a long straight, sweepers, a chicane and a hairpin.",
  length: 850,
  points: [
    { x: 50, y: 26, hw: 8.5 }, // start / finish
    { x: 120, y: 22, hw: 8.5 },
    { x: 190, y: 24, hw: 8.5 },
    { x: 242, y: 40, hw: 7.5 }, // turn 1
    { x: 258, y: 76, hw: 7.5 },
    { x: 236, y: 104, hw: 7 },
    { x: 200, y: 98, hw: 7 }, // chicane
    { x: 176, y: 78, hw: 7 },
    { x: 146, y: 76, hw: 7 },
    { x: 128, y: 98, hw: 7 },
    { x: 140, y: 126, hw: 7.5 },
    { x: 178, y: 138, hw: 7.5 }, // sweeper
    { x: 218, y: 146, hw: 7.5 },
    { x: 240, y: 172, hw: 7 }, // hairpin
    { x: 218, y: 196, hw: 7 },
    { x: 170, y: 194, hw: 7.5 },
    { x: 120, y: 186, hw: 7.5 },
    { x: 82, y: 164, hw: 7.5 },
    { x: 70, y: 132, hw: 7 },
    { x: 44, y: 116, hw: 7 },
    { x: 20, y: 92, hw: 7.5 },
    { x: 14, y: 58, hw: 7.5 },
    { x: 24, y: 34, hw: 8 },
  ],
  checkpoints: 10,
  elevation: [],
  obstacles: [],
  theme: { ground: "#070812", grid: "#151a3a", asphalt: "#181a2a", left: "#a23bff", right: "#22e6ff", glow: "#5a4bff" },
};

export const TRACKS: TrackDef[] = [NEON_CIRCUIT, VELOCITY_RUN, SWITCHBACK, IRONWORKS, APEX_CIRCUIT];
export const getTrack = (id: string): TrackDef => {
  if (isStreetTrack(id)) return generateCity(Number(id.slice(id.indexOf(":") + 1))).def;
  const t = TRACKS.find((t) => t.id === id);
  if (!t) throw new Error(`Unknown track: ${id}`);
  return t;
};
