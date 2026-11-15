import { clamp } from "../core/math.js";
import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";

/**
 * Racing controller. It only produces a ControlInput (throttle change + steer),
 * the same interface the keyboard drives, so AI cars obey the same physics.
 *
 * Later milestones add a combat controller and a tactical controller that sit
 * beside this one; difficulty/personality will tune the profile below.
 */
export interface RacingProfile {
  /** Fraction of the theoretical grip limit the driver is willing to use (0.8 .. 1.0). */
  cornerCommit: number;
  /** How strongly the driver hugs the inside of corners (0 .. 1). */
  lineUse: number;
  /** Preferred lane on straights, in metres from the centreline. */
  straightLane: number;
  /** How much braking capability the driver assumes when planning (0.7 .. 1.0). */
  brakeTrust: number;
  /** Willingness to dive into small gaps when overtaking (0 .. 1). */
  aggression: number;
}

export const DEFAULT_PROFILES: RacingProfile[] = [
  { cornerCommit: 0.99, lineUse: 0.75, straightLane: -1.5, brakeTrust: 0.92, aggression: 0.7 },
  { cornerCommit: 0.96, lineUse: 0.55, straightLane: 1.8, brakeTrust: 0.9, aggression: 0.45 },
  { cornerCommit: 0.94, lineUse: 0.65, straightLane: 0, brakeTrust: 0.88, aggression: 0.55 },
  { cornerCommit: 0.97, lineUse: 0.6, straightLane: 0.8, brakeTrust: 0.9, aggression: 0.6 },
];

const CAR_GAP_SIDE = 2.9; // lateral centre-to-centre spacing wanted when alongside
const SCAN_STEP = 2.5; // metres between look-ahead probes

export class RacingAI {
  private targetD = 0;
  private passSide = 0;
  private passTimer = 0;

  constructor(
    readonly vehicle: Vehicle,
    readonly profile: RacingProfile,
  ) {
    this.targetD = vehicle.d;
  }

  update(track: Track, others: Vehicle[], dt: number): void {
    const v = this.vehicle;
    const st = v.stats;
    const p = this.profile;
    const hwHere = track.halfWidthAt(v.s);
    const laneLimit = Math.max(0.5, hwHere - v.halfWidth - 0.9);

    // ---- 1. corner-speed planning ------------------------------------------------
    // For every point ahead inside the braking horizon, compute the fastest speed the
    // grip limit allows there, and from it the fastest speed we may carry right now.
    const brake = st.brake * p.brakeTrust;
    const horizon = (v.speed * v.speed) / (2 * brake) + 30;
    let allowed = st.topSpeed;
    let peakKappa = 0; // signed curvature of the most significant bend ahead (for line choice)
    let peakWeight = 0;
    for (let dist = 0; dist <= horizon; dist += SCAN_STEP) {
      const k = track.curvatureAt(v.s + dist);
      const ak = Math.abs(k);
      if (ak > 1e-4) {
        // Assume we will be near our planned lane when we get there.
        const dPlan = clamp(this.targetD, -laneLimit, laneLimit);
        const kEff = ak / Math.max(0.4, 1 - dPlan * k);
        const vCorner = Math.sqrt((st.grip * v.traction * p.cornerCommit) / kEff);
        const vNow = Math.sqrt(vCorner * vCorner + 2 * brake * dist);
        if (vNow < allowed) allowed = vNow;
      }
      if (dist >= 4 && dist <= 50) {
        const w = ak * (1 - dist / 70);
        if (w > peakWeight) {
          peakWeight = w;
          peakKappa = k;
        }
      }
    }

    // ---- 2. lane choice: racing line ------------------------------------------------
    const bend = clamp(Math.abs(peakKappa) / 0.035, 0, 1);
    const inside = Math.sign(peakKappa) * laneLimit * p.lineUse;
    let desiredD = inside * bend + p.straightLane * (1 - bend);

    // ---- 3. traffic: overtake, follow, keep clear -------------------------------------
    this.passTimer -= dt;
    if (this.passTimer <= 0) this.passSide = 0;
    let blocker: Vehicle | null = null;
    let blockerGap = Infinity;
    for (const o of others) {
      if (o === v || o.level !== v.level) continue;
      const ahead = track.delta(v.s, o.s); // > 0: other car is in front
      const side = o.d - v.d;
      const lengthGap = v.halfLength + o.halfLength;

      // Alongside: hold a lane's distance, do not turn into them.
      if (Math.abs(ahead) < lengthGap + 1.5 && Math.abs(side) < CAR_GAP_SIDE + 0.6) {
        const away = side >= 0 ? -1 : 1;
        const need = CAR_GAP_SIDE - Math.abs(side);
        if (need > 0) desiredD = v.d + away * (need + 0.4);
        else if ((desiredD - v.d) * side > 0) desiredD = v.d; // wanted to move toward them: wait
        continue;
      }

      // A slower car ahead in (roughly) our lane.
      const closing = v.speed - o.speed;
      const range = lengthGap + 6 + Math.max(0, closing) * 1.4;
      if (ahead > 0 && ahead < range && Math.abs(o.d - desiredD) < CAR_GAP_SIDE - 0.2 && closing > -1.5) {
        if (ahead < blockerGap) {
          blockerGap = ahead;
          blocker = o;
        }
      }
    }

    if (blocker) {
      const o = blocker;
      const hwThere = track.halfWidthAt(o.s);
      const limThere = Math.max(0.5, hwThere - v.halfWidth - 0.6);
      const roomRight = limThere - (o.d + CAR_GAP_SIDE);
      const roomLeft = o.d - CAR_GAP_SIDE + limThere;
      const minRoom = -0.6 * p.aggression; // aggressive drivers accept a tighter squeeze
      if (this.passSide === 0) {
        // Prefer the side with more room, with a nudge toward the racing line.
        const bias = Math.sign(inside) * bend * 1.5;
        const right = roomRight + bias, left = roomLeft - bias;
        if (right >= left && roomRight > minRoom) this.passSide = 1;
        else if (roomLeft > minRoom) this.passSide = -1;
        else if (roomRight > minRoom) this.passSide = 1;
        if (this.passSide !== 0) this.passTimer = 1.4;
      }
      if (this.passSide !== 0) {
        desiredD = clamp(o.d + this.passSide * CAR_GAP_SIDE, -limThere, limThere);
        this.passTimer = Math.max(this.passTimer, 0.5);
      }
      // Until we are clear laterally, do not drive into the back of them.
      if (Math.abs(o.d - v.d) < CAR_GAP_SIDE - 0.5) {
        const gap = blockerGap - (v.halfLength + o.halfLength);
        const follow = o.speed + Math.max(0, gap - 1.2) * 1.6;
        if (follow < allowed) allowed = follow;
      }
    }

    desiredD = clamp(desiredD, -laneLimit, laneLimit);
    // Smooth the plan so the car does not twitch between lanes.
    this.targetD += clamp(desiredD - this.targetD, -9 * dt, 9 * dt);

    // ---- 4. controls ---------------------------------------------------------------
    const err = this.targetD - v.d;
    const wantLat = clamp(err * 2.2, -st.handling, st.handling);
    let steer = clamp((wantLat - (v.latVel + v.slipVel * 0.6)) / (st.handling * 0.5), -1, 1);
    if (Math.abs(err) < 0.12 && Math.abs(v.latVel) < 0.3) steer = 0;

    const wantThrottle = clamp(allowed / st.topSpeed, 0, 1);
    const throttle = clamp((wantThrottle - v.throttle) * 12, -1, 1);

    v.control.steer = steer;
    v.control.throttle = throttle;
  }
}
