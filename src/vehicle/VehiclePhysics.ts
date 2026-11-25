import { approach, clamp, smoothing } from "../core/math.js";
import { newSample, Track } from "../track/Track.js";
import { MAX_EXTERNAL_LATERAL, Vehicle } from "./Vehicle.js";
import { THRUSTER } from "../data/weapons.js";

/** Tunable driving-model constants (identical for player and AI cars). */
export const PHYS = {
  /** Throttle setting change per second while W / S is held. */
  throttleRate: 0.9,
  /** A disabled car decelerates at braking * this. */
  disabledDrag: 1.4,
  /** Engine force fades toward top speed: accel * (1 - fade * (v/vmax)^2). */
  accelFade: 0.55,
  /** Lateral acceleration toward the requested steering velocity = handling * this. */
  steerResponse: 4.5,
  /** Lateral deceleration when steering is released = handling * this. */
  steerSettle: 3.5,
  /** Below this forward speed (m/s) steering authority fades to zero. */
  steerMinSpeed: 6,
  /** Outward acceleration per m/s^2 of grip deficit when cornering too fast. */
  slidePush: 1.0,
  /** Forward speed scrubbed per m/s^2 of grip deficit, capped at a fraction of grip
   *  (sliding tyres decelerate the car, but never more than tyre friction allows). */
  slideScrub: 0.5,
  slideScrubMaxGrip: 0.8,
  slideRecover: 5,
  maxSlipVel: 16,
  /** External velocity decay rates (1/s). */
  extLatDecay: 3.2,
  /** Strong pushes fade a little slower, so they carry the car further. */
  pushLatDecay: 2.6,
  extLongDecay: 2.5,
  /** Barrier contact. */
  wallRestitution: 0.25,
  wallImpactLoss: 0.11, // fraction of speed lost per m/s of impact velocity
  wallMaxImpactLoss: 0.7,
  /** A hard barrier hit unsettles the car: seconds of reduced drive per m/s of impact. */
  wallStaggerPerMs: 0.2,
  wallStaggerMax: 1.5,
  staggerAccel: 0.3,
  wallScrape: 9, // m/s^2 while pressed against a barrier
  /** Extra scrape per m/s^2 of grip deficit: sliding into a barrier flat-out is very costly. */
  wallScrapeSlide: 0.6,
};

/** Slipstream tuning: strongest right behind a car, fading to nothing at `range` metres. */
export const SLIPSTREAM = { topSpeed: 0.07, accel: 0.2, minGap: 3, range: 26, laneWidth: 2.6 };

/**
 * Work out each car's slipstream for this step: the strongest tow from a solid car on the same
 * level that is ahead, close, and roughly in the same lane.
 */
export function computeDrafts(cars: Vehicle[], track: Track): void {
  for (const v of cars) {
    let best = 0;
    if (!v.intangible) {
      for (const o of cars) {
        if (o === v || o.level !== v.level || o.intangible || o.speed < 8) continue;
        const gap = track.delta(v.s, o.s) - (v.halfLength + o.halfLength);
        if (gap < SLIPSTREAM.minGap - 2 || gap > SLIPSTREAM.range) continue;
        const lane = 1 - Math.abs(o.d - v.d) / SLIPSTREAM.laneWidth;
        if (lane <= 0) continue;
        const near = 1 - Math.max(0, gap - SLIPSTREAM.minGap) / (SLIPSTREAM.range - SLIPSTREAM.minGap);
        best = Math.max(best, Math.min(1, near * Math.min(1, lane * 1.6)));
      }
    }
    // Ease in and out so the tow does not flicker on and off.
    v.draft += (best - v.draft) * 0.15;
  }
}

export interface WallHit {
  vehicle: Vehicle;
  x: number;
  y: number;
  /** Lateral impact speed, m/s. */
  impact: number;
}

const sm = newSample();

/**
 * Advance one vehicle by dt.
 * `canDrive` is false during the countdown (and, later, while disabled): the
 * persistent throttle can still be adjusted but the car does not move.
 */
export function stepVehicle(v: Vehicle, track: Track, dt: number, canDrive: boolean, wallHits: WallHit[]): void {
  v.prevX = v.x;
  v.prevY = v.y;
  v.prevHeading = v.heading;

  const st = v.stats;
  const ctl = v.control;

  // Persistent throttle: only changes while a throttle input is held. A Phase Mine reverses
  // the controls: throttle up lowers the setting and steering pushes the other way.
  const rev = v.mods.reversed ? -1 : 1;
  v.throttle = clamp(v.throttle + rev * clamp(ctl.throttle, -1, 1) * PHYS.throttleRate * dt, 0, 1);

  if (!canDrive) {
    v.speed = 0;
    v.latVel = v.slipVel = v.extLat = v.extLong = v.thrustLat = v.pushLat = 0;
    v.sliding = 0;
    v.wallSide = 0;
    v.stagger = 0;
    v.syncWorld(track);
    return;
  }

  track.sample(v.s, sm);
  const m = v.mods;
  v.traction = m.traction;
  const traction = clamp(v.traction, 0.05, 1);
  // Slipstream: running close behind another car cuts drag, so a little more top speed and pull.
  const topSpeed = st.topSpeed * m.topSpeed * (1 + SLIPSTREAM.topSpeed * v.draft);
  const handling = st.handling * m.handling;

  if (v.stagger > 0) v.stagger = Math.max(0, v.stagger - dt);

  // --- longitudinal ---------------------------------------------------------
  // A disabled car loses drive and rolls to a stop; the throttle setting is kept for recovery.
  const disabled = v.combat.disabled;
  const target = disabled ? 0 : v.throttle * topSpeed;
  if (v.speed < target) {
    const r = Math.min(1, v.speed / topSpeed);
    const drive = v.stagger > 0 ? PHYS.staggerAccel : 1;
    const a = st.accel * m.accel * (1 + SLIPSTREAM.accel * v.draft) * (1 - PHYS.accelFade * r * r) * (0.4 + 0.6 * traction) * drive;
    v.speed = Math.min(target, v.speed + a * dt);
  } else if (v.speed > target) {
    v.speed = Math.max(target, v.speed - st.brake * (disabled ? PHYS.disabledDrag : 1) * (0.4 + 0.6 * traction) * dt);
  }

  // --- cornering grip ---------------------------------------------------------
  // The car follows the road automatically, but the tyres can only supply so much
  // centripetal acceleration. Beyond that the car slides toward the outside.
  const denom0 = Math.max(0.35, 1 - v.d * sm.kappa);
  const kEff = sm.kappa / denom0;
  const demand = v.speed * v.speed * Math.abs(kEff);
  const grip = st.grip * traction;
  const deficit = demand - grip;
  let steerAuthority = clamp(v.speed / PHYS.steerMinSpeed, 0, 1) * traction;
  if (deficit > 0) {
    const outward = sm.kappa > 0 ? -1 : 1;
    v.slipVel = clamp(v.slipVel + outward * deficit * PHYS.slidePush * dt, -PHYS.maxSlipVel, PHYS.maxSlipVel);
    v.speed = Math.max(0, v.speed - Math.min(deficit * PHYS.slideScrub, grip * PHYS.slideScrubMaxGrip) * dt);
    steerAuthority *= clamp(1 - (deficit / grip) * 2, 0.2, 1);
    v.sliding = deficit;
  } else {
    v.slipVel = approach(v.slipVel, 0, (PHYS.slideRecover + -deficit * 0.4) * traction * dt);
    v.sliding = 0;
  }

  // --- lateral steering -------------------------------------------------------
  const steer = disabled ? 0 : rev * clamp(ctl.steer, -1, 1); // steering has no effect while disabled
  if (Math.abs(steer) > 0.02) {
    v.latVel = approach(v.latVel, steer * handling, handling * PHYS.steerResponse * steerAuthority * dt);
  } else {
    v.latVel = approach(v.latVel, 0, handling * PHYS.steerSettle * Math.max(0.25, traction) * dt);
  }

  // --- external impulses decay naturally ---------------------------------------
  v.extLat = clamp(v.extLat, -MAX_EXTERNAL_LATERAL, MAX_EXTERNAL_LATERAL) * Math.exp(-PHYS.extLatDecay * dt);
  v.extLong *= Math.exp(-PHYS.extLongDecay * dt);
  v.pushLat *= Math.exp(-PHYS.pushLatDecay * dt);
  if (Math.abs(v.pushLat) < 0.05) v.pushLat = 0;

  // --- side thrusters: a fast-fading burst, with a wall guard -------------------------
  // The burst may carry the car at most to a safety margin short of the barrier: as the
  // remaining room shrinks, so does the thrust (and steering into that wall is held off),
  // so a thruster dodge never slams the car into the wall.
  if (v.thrustLat !== 0) {
    v.thrustLat *= Math.exp(-THRUSTER.decay * dt);
    if (Math.abs(v.thrustLat) < 0.05) v.thrustLat = 0;
    const side = Math.sign(v.thrustLat);
    const room = Math.max(0, v.lateralLimit(track) - THRUSTER.wallMargin - side * v.d);
    const cap = room * THRUSTER.decay;
    if (Math.abs(v.thrustLat) > cap) v.thrustLat = side * cap;
    if (room < 0.6) {
      if (v.latVel * side > 0) v.latVel = 0;
      if (v.slipVel * side > 0) v.slipVel *= 0.5;
    }
  }

  // --- integrate in track space -------------------------------------------------
  const lat = v.lateralVelocity;
  v.d += lat * dt;
  // A car on the inside of a bend covers centreline distance faster than one on the outside.
  const denom = Math.max(0.35, 1 - v.d * sm.kappa);
  const ds = (Math.max(0, v.speed + v.extLong) * dt) / denom;
  v.s = track.wrap(v.s + ds);
  v.totalDist += ds;

  // --- barriers -------------------------------------------------------------------
  const lim = v.lateralLimit(track);
  v.wallSide = 0;
  if (Math.abs(v.d) >= lim) {
    const side = v.d > 0 ? 1 : -1;
    v.d = side * lim;
    const into = lat * side; // lateral speed into the barrier
    if (into > 0) {
      v.wallSide = side;
      if (into > 1.2) {
        v.speed *= 1 - Math.min(PHYS.wallMaxImpactLoss, into * PHYS.wallImpactLoss);
        if (into > 3) v.stagger = Math.max(v.stagger, Math.min(PHYS.wallStaggerMax, into * PHYS.wallStaggerPerMs));
        const p = track.toWorld(v.s, v.d + side * v.halfWidth, { x: 0, y: 0 });
        wallHits.push({ vehicle: v, x: p.x, y: p.y, impact: into });
      }
      v.speed = Math.max(0, v.speed - (PHYS.wallScrape + v.sliding * PHYS.wallScrapeSlide) * dt);
      // Kill velocity into the wall; bounce a fraction of it back as an external impulse.
      if (v.latVel * side > 0) v.latVel = 0;
      if (v.slipVel * side > 0) v.slipVel *= 0.5;
      if (v.extLat * side > 0) v.extLat = 0;
      if (v.thrustLat * side > 0) v.thrustLat = 0;
      if (v.pushLat * side > 0) v.pushLat = 0;
      if (into > 1.2) v.extLat -= side * into * PHYS.wallRestitution;
    }
  }

  // --- visual slip angle (also orients the collision body) ---------------------------
  const yawTarget = Math.atan2(v.lateralVelocity, Math.max(v.speed, 8)) * 0.9;
  v.yaw += (yawTarget - v.yaw) * smoothing(10, dt);
  if (v.speed > v.maxSpeedSeen) v.maxSpeedSeen = v.speed;

  v.syncWorld(track);
}
