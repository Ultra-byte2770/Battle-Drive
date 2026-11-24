import { clamp, lerp, makeRng } from "../core/math.js";
import { Track } from "../track/Track.js";
import { Vehicle } from "../vehicle/Vehicle.js";
import { THRUSTER } from "../data/weapons.js";

/**
 * Racing controller. It only produces a ControlInput (throttle change + steer),
 * the same interface the keyboard drives, so AI cars obey the same physics.
 *
 * Difficulty changes decision quality (how close to the grip limit the driver
 * dares to go, how late it brakes, how quickly it notices traffic, how good its
 * line is, how often it misjudges a corner). It never changes the car's physical
 * statistics. Driver style (below) is separate from difficulty.
 *
 * Later milestones add a combat controller and a tactical controller beside this one.
 */
export type Difficulty = "rookie" | "standard" | "expert" | "master";

export interface DifficultyDef {
  label: string;
  /** Fraction of the grip limit used in corners. */
  cornerCommit: number;
  /** Fraction of real braking power the driver trusts when choosing braking points. */
  brakeTrust: number;
  /** Seconds between looks at the traffic around the car (reaction time). */
  reaction: number;
  /** 0..1: how close the driver's cornering lane is to the fastest one. */
  lineQuality: number;
  /** Corner-speed misjudgement amplitude (fraction), re-rolled every couple of seconds. */
  error: number;
  /** Seconds of look-ahead used when predicting closing traffic. */
  prediction: number;
  /** Covers the inside line when a rival closes from behind. */
  defends: boolean;
  // --- combat decision quality (no effect on damage, energy or switch time) ---
  /** Seconds the driver needs after a lock before pulling the trigger. */
  aimDelay: number;
  /** Switches between its two weapons to suit the situation. */
  usesBothWeapons: boolean;
  /** Stops firing below this energy fraction (unless finishing a target)... */
  energyReserve: number;
  /** ...and resumes above this one. */
  energyResume: number;
  /** Seconds of aiming at a Holo Decoy before the driver realises and looks elsewhere. */
  decoySense: number;
  /**
   * Trigger discipline: share of the time the driver is actually ready to fire (the rest it is
   * busy driving, hesitating or looking elsewhere). Decision quality only: no effect on damage.
   */
  fireDuty: number;
  /** Personality: raise defensive equipment below this health fraction when under fire (default 0.8). */
  shieldBelow?: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyDef> = {
  rookie: { label: "Rookie", cornerCommit: 0.8, brakeTrust: 0.7, reaction: 0.45, lineQuality: 0.15, error: 0.07, prediction: 0.3, defends: false, aimDelay: 0.55, usesBothWeapons: false, energyReserve: 0.08, energyResume: 0.3, decoySense: Infinity, fireDuty: 0.4 },
  standard: { label: "Standard", cornerCommit: 0.92, brakeTrust: 0.84, reaction: 0.25, lineQuality: 0.55, error: 0.03, prediction: 0.7, defends: true, aimDelay: 0.25, usesBothWeapons: true, energyReserve: 0.18, energyResume: 0.45, decoySense: 1.6, fireDuty: 0.75 },
  expert: { label: "Expert", cornerCommit: 0.98, brakeTrust: 0.92, reaction: 0.14, lineQuality: 0.85, error: 0.012, prediction: 1.0, defends: true, aimDelay: 0.1, usesBothWeapons: true, energyReserve: 0.22, energyResume: 0.5, decoySense: 0.7, fireDuty: 0.92 },
  master: { label: "Master", cornerCommit: 1.02, brakeTrust: 0.97, reaction: 0.08, lineQuality: 1, error: 0, prediction: 1.3, defends: true, aimDelay: 0.03, usesBothWeapons: true, energyReserve: 0.25, energyResume: 0.5, decoySense: 0.3, fireDuty: 1 },
};

/** Per-driver habits, independent of difficulty. */
export interface DriverStyle {
  /** Preferred lane on straights, metres from the centreline. */
  straightLane: number;
  /** Scales how far toward the apex the driver cuts (0.7 .. 1). */
  apexUse: number;
  /** Willingness to dive into small gaps and to cover the line (0 .. 1). */
  aggression: number;
}

export const DRIVER_STYLES: DriverStyle[] = [
  { straightLane: -1.5, apexUse: 1.0, aggression: 0.75 },
  { straightLane: 1.8, apexUse: 0.85, aggression: 0.4 },
  { straightLane: 0, apexUse: 0.92, aggression: 0.55 },
  { straightLane: 0.8, apexUse: 0.96, aggression: 0.65 },
];

/**
 * Line-shape constants, from solo-lap sweeps on Neon Circuit. In this driving model the
 * inside lane is shorter but tighter (lower grip-limited speed), so the fastest lane is
 * a moderate cut toward the apex; a wide entry gains nothing and is kept small.
 */
export const LINE = {
  /** Fastest apex offset as a fraction of the usable half-width. */
  apex: 0.3,
  /** Apex offset used by a driver with lineQuality 0 (hugs the inside too tightly). */
  apexPoor: 0.78,
  /** Corner-entry offset toward the outside, as a fraction of the usable half-width. */
  entry: 0.15,
  /** Curvature (1/m) at which a bend counts as a full corner. */
  fullCorner: 0.03,
  cornerThreshold: 0.012,
};

const CAR_GAP_SIDE = 2.9; // lateral centre-to-centre spacing wanted when alongside
const SCAN_STEP = 2.5; // metres between look-ahead probes

export class RacingAI {
  private targetD: number;
  private rng: () => number;
  private judge = 1;
  private judgeTimer = 0;
  private perceiveTimer = 0;
  // --- cached traffic picture (refreshed every `reaction` seconds) ---
  private blocker: Vehicle | null = null;
  private passSide = 0;
  private passTimer = 0;
  private defendTarget: number | null = null;
  /** Lane requested by the combat controller to line up a shot (used only on straights with no traffic issue). */
  tacticalLane: number | null = null;
  private reversedFor = 0;
  /** Set by the combat controller for one burst (break manoeuvre): -1 / +1. */
  forceThrust = 0;
  /** Optional cap on the speed the driver aims for, m/s (tutorial drivers holding station). */
  speedLimit: number | null = null;
  /** A car to drive into on purpose (Street Race police): no avoiding, no following, aim straight at it. */
  ramTarget: Vehicle | null = null;

  constructor(
    readonly vehicle: Vehicle,
    readonly style: DriverStyle,
    readonly difficulty: DifficultyDef,
  ) {
    this.targetD = vehicle.d;
    this.rng = makeRng(0x51ed + vehicle.id * 7919);
  }

  update(track: Track, others: Vehicle[], dt: number): void {
    const v = this.vehicle;
    const st = v.stats;
    const diff = this.difficulty;
    const hwHere = track.halfWidthAt(v.s);
    const laneLimit = Math.max(0.5, hwHere - v.halfWidth - 0.9);

    // Occasional misjudgement of how much speed a corner will take.
    this.judgeTimer -= dt;
    if (this.judgeTimer <= 0) {
      this.judgeTimer = 1.5 + this.rng() * 2;
      this.judge = 1 + (this.rng() * 2 - 1) * diff.error;
    }

    // ---- 1. corner-speed planning + next-corner detection -------------------------
    const brake = st.brake * diff.brakeTrust;
    const commit = st.grip * v.traction * diff.cornerCommit * this.judge;
    const topSpeed = st.topSpeed * v.mods.topSpeed;
    const horizon = Math.max((v.speed * v.speed) / (2 * brake) + 30, 70);
    let allowed = topSpeed;
    // First significant corner ahead: sign, where it starts, how sharp it gets.
    let cornerSign = 0, cornerStart = 0, cornerPeak = 0, cornerDone = false;
    for (let dist = 0; dist <= horizon; dist += SCAN_STEP) {
      const k = track.curvatureAt(v.s + dist);
      const ak = Math.abs(k);
      if (ak > 1e-4) {
        // Near the car use where it really is; further out, where it plans to be.
        const dA = clamp(this.targetD, -laneLimit, laneLimit);
        let kEff = ak / Math.max(0.4, 1 - dA * k);
        if (dist < 20) kEff = Math.max(kEff, ak / Math.max(0.4, 1 - v.d * k));
        const vCorner = Math.sqrt(commit / kEff);
        const vNow = Math.sqrt(vCorner * vCorner + 2 * brake * dist);
        if (vNow < allowed) allowed = vNow;
      }
      if (!cornerDone) {
        const sgn = k > 0 ? 1 : -1;
        if (cornerSign === 0) {
          if (ak > LINE.cornerThreshold) {
            cornerSign = sgn;
            cornerStart = dist;
            cornerPeak = ak;
          }
        } else if (sgn === cornerSign && ak > LINE.cornerThreshold * 0.6) {
          if (ak > cornerPeak) cornerPeak = ak;
        } else {
          cornerDone = true;
        }
      }
    }

    // ---- 2. racing line: slight outside on entry, cut toward the apex -----------------
    let desiredD = this.style.straightLane;
    let insideSign = 0;
    if (cornerSign !== 0) {
      insideSign = cornerSign;
      const strength = clamp(cornerPeak / LINE.fullCorner, 0, 1);
      const apexD = cornerSign * laneLimit * lerp(LINE.apexPoor, LINE.apex, diff.lineQuality) * this.style.apexUse;
      const entryD = -cornerSign * laneLimit * LINE.entry * diff.lineQuality;
      const entryLen = 12 + v.speed * 0.8;
      const t = clamp(cornerStart / entryLen, 0, 1); // 1 = corner still far away
      const cornerD = lerp(apexD, entryD, t);
      desiredD = cornerD * strength + this.style.straightLane * (1 - strength);
    }
    if (this.tacticalLane !== null && cornerSign === 0) desiredD = this.tacticalLane;
    const lineD = desiredD;

    // ---- 3. traffic ---------------------------------------------------------------------
    this.passTimer -= dt;
    if (this.passTimer <= 0) this.passSide = 0;
    this.perceiveTimer -= dt;
    if (this.perceiveTimer <= 0) {
      this.perceiveTimer = diff.reaction;
      this.perceive(track, others, lineD, insideSign);
    }

    // Alongside checks run every step: this is car control, not planning.
    let squeezed = false;
    for (const o of others) {
      // Intangible cars (disabled) can be driven straight through: not traffic.
      if (o === v || o.level !== v.level || o.intangible || v.intangible || o === this.ramTarget) continue;
      const ahead = track.delta(v.s, o.s);
      const side = o.d - v.d;
      const lengthGap = v.halfLength + o.halfLength;
      if (Math.abs(ahead) < lengthGap + 1.5 && Math.abs(side) < CAR_GAP_SIDE + 0.6) {
        const away = side >= 0 ? -1 : 1;
        const need = CAR_GAP_SIDE - Math.abs(side);
        if (need > 0) desiredD = v.d + away * (need + 0.4);
        else if ((desiredD - v.d) * side > 0) desiredD = v.d; // wanted to move toward them: wait
        squeezed = true;
      }
    }

    const blocker = this.blocker;
    if (blocker && blocker.intangible) this.blocker = null;
    const ram = this.ramTarget && !this.ramTarget.intangible ? this.ramTarget : null;
    if (ram && ram.level === v.level) {
      // Ramming: steer at them and keep the foot down until the hit lands.
      const ahead = track.delta(v.s, ram.s);
      if (ahead > -v.halfLength * 2 && ahead < 30) {
        desiredD = ram.d + (ahead < v.halfLength + ram.halfLength ? Math.sign(ram.d - v.d) * 0.8 : 0);
        this.blocker = null;
      }
    } else if (this.blocker && !squeezed) {
      const o = this.blocker;
      const ahead = track.delta(v.s, o.s);
      const lengthGap = v.halfLength + o.halfLength;
      if (ahead < -lengthGap || ahead > 60) {
        this.blocker = null; // passed them, or they pulled away
      } else {
        const limThere = Math.max(0.5, track.halfWidthAt(o.s) - v.halfWidth - 0.6);
        if (this.passSide !== 0) {
          desiredD = clamp(o.d + this.passSide * CAR_GAP_SIDE, -limThere, limThere);
          this.passTimer = Math.max(this.passTimer, 0.5);
        }
        // Until clear laterally, do not drive into the back of them.
        if (Math.abs(o.d - v.d) < CAR_GAP_SIDE - 0.5 && ahead > 0) {
          const gap = ahead - lengthGap;
          const follow = o.speed + Math.max(0, gap - 1.0) * 1.8;
          if (follow < allowed) allowed = follow;
        }
      }
    } else if (!this.blocker && !squeezed && this.defendTarget !== null) {
      desiredD = this.defendTarget;
    }

    if (this.speedLimit !== null && this.speedLimit < allowed) allowed = this.speedLimit;
    desiredD = clamp(desiredD, -laneLimit, laneLimit);
    // Smooth the plan so the car does not twitch between lanes.
    this.targetD += clamp(desiredD - this.targetD, -9 * dt, 9 * dt);

    // ---- 4. controls -------------------------------------------------------------------
    const err = this.targetD - v.d;
    const wantLat = clamp(err * 2.2, -st.handling, st.handling);
    let steer = clamp((wantLat - (v.latVel + v.slipVel * 0.6)) / (st.handling * 0.5), -1, 1);
    if (Math.abs(err) < 0.12 && Math.abs(v.latVel) < 0.3) steer = 0;

    const wantThrottle = clamp(allowed / topSpeed, 0, 1);
    let throttleIn = clamp((wantThrottle - v.throttle) * 12, -1, 1);
    // Phase Mine: the controls work backwards. Like a person, the driver needs a moment to
    // notice and then drives "inverted" until the effect wears off.
    const rev = v.combat.status.remaining("reversed");
    if (rev > 0) {
      this.reversedFor += dt;
      if (this.reversedFor > 0.6 + diff.reaction * 3) {
        steer = -steer;
        throttleIn = -throttleIn;
      }
    } else this.reversedFor = 0;
    v.control.steer = steer;
    v.control.throttle = throttleIn;
    v.control.thrust = this.decideThrust(track, err, laneLimit, dt);
  }

  /**
   * Rev-9 side thrusters: a sideways kick to get round the car in front, or to jink out of
   * the line of fire. Never into a wall, and never when the energy is needed for weapons.
   */
  private decideThrust(track: Track, err: number, laneLimit: number, dt: number): number {
    const v = this.vehicle;
    const c = v.combat;
    if (v.def.trait?.id !== "thrusters" || c.thrusterCooldown > 0 || c.disabled) return 0;
    const forced = this.forceThrust;
    this.forceThrust = 0;
    if (forced) {
      // Break manoeuvre: the combat controller asked for this burst (the wall guard keeps it off the barrier).
      if (c.energy < THRUSTER.energy) return 0;
      return c.status.has("reversed") && this.reversedFor > 0.6 + this.difficulty.reaction * 3 ? -forced : forced;
    }
    if (c.energy < THRUSTER.energy + c.maxEnergy * this.difficulty.energyReserve) return 0;
    const room = (dir: number): boolean => Math.abs(v.d + dir * 2.4) < laneLimit;
    let dir = 0;
    const o = this.blocker;
    if (o && this.passSide !== 0 && !o.intangible) {
      const ahead = track.delta(v.s, o.s);
      if (ahead > 0 && ahead < 14 && Math.abs(o.d - v.d) < CAR_GAP_SIDE) dir = this.passSide;
    }
    if (!dir && c.sinceAttacked < dt * 1.5 && this.rng() < 0.35 * this.difficulty.prediction) dir = this.rng() < 0.5 ? -1 : 1;
    if (!dir && Math.abs(err) > 3 && this.rng() < 0.02) dir = Math.sign(err);
    if (!dir) return 0;
    if (!room(dir)) dir = room(-dir) && c.sinceAttacked < 0.2 ? -dir : 0;
    // Reversed controls also reverse the thrusters.
    if (dir && c.status.has("reversed") && this.reversedFor > 0.6 + this.difficulty.reaction * 3) dir = -dir;
    return dir;
  }

  /**
   * Look at the traffic and decide: is someone in the way, which side to pass on,
   * is someone attacking from behind. Runs at the driver's reaction rate.
   */
  private perceive(track: Track, others: Vehicle[], lineD: number, insideSign: number): void {
    const v = this.vehicle;
    const diff = this.difficulty;
    let blocker: Vehicle | null = null;
    let blockerGap = Infinity;
    let attacker: Vehicle | null = null;
    let attackerGap = Infinity;

    for (const o of others) {
      if (o === v || o.level !== v.level || o.intangible) continue;
      const ahead = track.delta(v.s, o.s);
      const lengthGap = v.halfLength + o.halfLength;
      const closing = v.speed - o.speed;
      if (ahead > lengthGap) {
        // Will we reach them soon, and are they where we want to drive?
        const reach = lengthGap + 5 + Math.max(0, closing) * (0.8 + diff.prediction);
        const inPath = Math.abs(o.d - lineD) < CAR_GAP_SIDE - 0.2 || Math.abs(o.d - v.d) < CAR_GAP_SIDE - 0.4;
        if (ahead < reach && inPath && closing > -1.5 && ahead < blockerGap) {
          blockerGap = ahead;
          blocker = o;
        }
      } else if (ahead < -lengthGap) {
        const behind = -ahead;
        if (behind < 14 && -closing > 0.5 && behind < attackerGap) {
          attackerGap = behind;
          attacker = o;
        }
      }
    }

    if (blocker !== this.blocker) {
      this.blocker = blocker;
      this.passSide = 0;
    }
    if (blocker && this.passSide === 0) {
      const o = blocker;
      const limThere = Math.max(0.5, track.halfWidthAt(o.s) - v.halfWidth - 0.6);
      const minRoom = -0.7 * this.style.aggression; // aggressive drivers accept a tighter squeeze
      const room = (side: number): number => {
        let r = side > 0 ? limThere - (o.d + CAR_GAP_SIDE) : o.d - CAR_GAP_SIDE + limThere;
        // A third car already sitting in that gap closes the door.
        const lane = o.d + side * CAR_GAP_SIDE;
        for (const c of others) {
          if (c === v || c === o || c.level !== v.level) continue;
          const da = track.delta(o.s, c.s);
          if (Math.abs(da) < 9 && Math.abs(c.d - lane) < CAR_GAP_SIDE - 0.3) r = -99;
        }
        return r;
      };
      const right = room(1), left = room(-1);
      // Better drivers prefer the inside of the next corner; everyone wants more room.
      const insideBonus = insideSign * 2.2 * diff.lineQuality;
      const scoreR = right + insideBonus, scoreL = left - insideBonus;
      if (scoreR >= scoreL && right > minRoom) this.passSide = 1;
      else if (left > minRoom) this.passSide = -1;
      else if (right > minRoom) this.passSide = 1;
      if (this.passSide !== 0) this.passTimer = 1.6;
    }

    // Defending: one move toward the attacker's side of the inside line, never off the line entirely.
    this.defendTarget = null;
    if (!blocker && attacker && diff.defends) {
      const cover = 1.6 * this.style.aggression;
      const toward = clamp(attacker.d - lineD, -cover, cover);
      this.defendTarget = lineD + toward;
    }
  }
}
