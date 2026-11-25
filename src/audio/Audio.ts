import type { CombatEvents } from "../combat/CombatSystem.js";
import type { Race, RaceEvents } from "../race/Race.js";
import type { Vehicle } from "../vehicle/Vehicle.js";

/**
 * All sound is synthesised with the Web Audio API (no audio files), so the
 * single-file build stays self-contained. Browsers only allow audio after a user
 * gesture, so the context is created on the first click or key press.
 *
 * Sounds are placed relative to the player: quieter with distance, panned left / right.
 */
export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engines: { osc: OscillatorNode; sub: OscillatorNode; filter: BiquadFilterNode; gain: GainNode }[] = [];
  /** Limits how many copies of one sound start per frame (four cars firing carbines at once). */
  private budget = new Map<string, number>();
  volume = 0.7;
  engineVolume = 0.5;
  private enginesOn = false;

  constructor() {
    const unlock = (): void => {
      this.ensure();
      if (this.ctx?.state === "suspended") void this.ctx.resume();
    };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("keydown", unlock, { capture: true });
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      this.engineBus = ctx.createGain();
      this.engineBus.connect(this.master);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.applyVolumes();
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  setVolumes(volume: number, engine: number): void {
    this.volume = volume;
    this.engineVolume = engine;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master || !this.engineBus) return;
    this.master.gain.value = this.volume;
    this.engineBus.gain.value = this.engineVolume * 0.5;
  }

  // ---------------------------------------------------------------- building blocks
  /** A tone with an envelope, optionally sweeping in pitch. */
  private tone(freq: number, dur: number, opts: { type?: OscillatorType; to?: number; gain?: number; pan?: number; delay?: number; attack?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? "square";
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + dur);
    const g = ctx.createGain();
    const peak = opts.gain ?? 0.2;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (opts.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    this.out(g, opts.pan ?? 0);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** A filtered noise burst (shots, impacts, explosions). */
  private burst(dur: number, opts: { freq?: number; q?: number; type?: BiquadFilterType; gain?: number; pan?: number; sweepTo?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.sfx) return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? "bandpass";
    f.frequency.setValueAtTime(opts.freq ?? 1800, t0);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t0 + dur);
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.3, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g);
    this.out(g, opts.pan ?? 0);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }

  private out(node: AudioNode, pan: number): void {
    const ctx = this.ctx!;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p).connect(this.sfx!);
    } else node.connect(this.sfx!);
  }

  private allow(key: string, max: number): boolean {
    const n = this.budget.get(key) ?? 0;
    if (n >= max) return false;
    this.budget.set(key, n + 1);
    return true;
  }

  /** Volume and pan for a sound at a world position, heard from the player's car. */
  private place(listener: Vehicle, x: number, y: number): { g: number; pan: number } {
    const dx = x - listener.x, dy = y - listener.y;
    const dist = Math.hypot(dx, dy);
    // Pan by which side of the listener's heading the sound is on.
    const side = (-dx * Math.sin(listener.heading) + dy * Math.cos(listener.heading)) / Math.max(1, dist);
    return { g: 1 / (1 + dist / 22), pan: side * 0.7 };
  }

  // ---------------------------------------------------------------- interface sounds
  click(): void {
    if (!this.ensure()) return;
    this.tone(1400, 0.05, { type: "triangle", to: 900, gain: 0.08 });
  }
  confirm(): void {
    if (!this.ensure()) return;
    this.tone(660, 0.08, { type: "triangle", gain: 0.12 });
    this.tone(990, 0.12, { type: "triangle", gain: 0.12, delay: 0.07 });
  }
  deny(): void {
    if (!this.ensure()) return;
    this.tone(220, 0.16, { type: "square", to: 160, gain: 0.08 });
  }
  countdownBeep(go: boolean): void {
    if (!this.ensure()) return;
    this.tone(go ? 1320 : 660, go ? 0.45 : 0.18, { type: "square", gain: 0.12 });
  }
  lap(final: boolean): void {
    this.tone(880, 0.12, { type: "triangle", gain: 0.12 });
    this.tone(final ? 1320 : 1175, 0.2, { type: "triangle", gain: 0.12, delay: 0.1 });
  }
  finish(won: boolean): void {
    const notes = won ? [523, 659, 784, 1047] : [523, 659, 784];
    notes.forEach((f, i) => this.tone(f, 0.22, { type: "triangle", gain: 0.13, delay: i * 0.11 }));
  }
  lessonStep(): void {
    this.tone(990, 0.09, { type: "sine", gain: 0.14 });
    this.tone(1480, 0.14, { type: "sine", gain: 0.12, delay: 0.07 });
  }

  // ---------------------------------------------------------------- race sounds
  /** Play this simulation step's events. */
  raceEvents(race: Race, ev: RaceEvents, cev: CombatEvents): void {
    if (!this.ctx) return;
    const me = race.player;
    if (ev.go) this.countdownBeep(true);
    for (const h of ev.carHits) {
      const { g, pan } = this.place(me, h.x, h.y);
      if (this.allow("hit", 2)) this.burst(0.12 + Math.min(0.2, h.impact * 0.02), { freq: 400, type: "lowpass", gain: Math.min(0.5, 0.06 * h.impact) * g, pan });
    }
    for (const h of ev.wallHits) {
      const { g, pan } = this.place(me, h.x, h.y);
      if (this.allow("wall", 2)) this.burst(0.18, { freq: 2600, q: 3, gain: Math.min(0.35, 0.04 * h.impact) * g, pan, sweepTo: 900 });
    }
    for (const l of ev.lapsCompleted) if (l.vehicle === me) this.lap(l.lap === race.config.laps - 1);
    for (const e of ev.eliminations) {
      // Elimination horn: two falling notes, louder (and lower) when it is you.
      const mine = e.vehicle === me;
      this.tone(mine ? 440 : 660, 0.35, { type: "sawtooth", to: mine ? 110 : 330, gain: mine ? 0.16 : 0.09 });
      this.tone(mine ? 330 : 495, 0.4, { type: "sawtooth", to: mine ? 80 : 250, gain: mine ? 0.14 : 0.08, delay: 0.18 });
    }
    // Freewheel: the Neutron Stream hums while it burns, the Ray whines as it charges, the Grav-Tow thrums.
    for (const v of race.vehicles) {
      if (!v.combat.stream || !this.allow("stream", 1)) continue;
      const { g, pan } = this.place(me, v.x, v.y);
      this.tone(140 + Math.random() * 20, 0.14, { type: "sawtooth", gain: 0.07 * g, pan });
      this.tone(880 + Math.random() * 60, 0.12, { type: "sine", gain: 0.03 * g, pan });
    }
    for (const v of cev.rayCharges) {
      const { g, pan } = this.place(me, v.x, v.y);
      this.tone(200, 1.6, { type: "sawtooth", to: 1800, gain: 0.1 * g, pan, attack: 0.3 });
      this.tone(400, 1.6, { type: "sine", to: 3200, gain: 0.05 * g, pan, attack: 0.3 });
    }
    for (const t of cev.tows) {
      const { g, pan } = this.place(me, t.victim.x, t.victim.y);
      if (t.what === "grab") {
        this.tone(70, 0.7, { type: "sine", to: 140, gain: 0.35 * g, pan });
        this.tone(520, 0.5, { type: "triangle", to: 260, gain: 0.08 * g, pan });
      } else if (t.what === "throw") {
        this.burst(0.5, { freq: 700, type: "lowpass", gain: 0.4 * g, pan, sweepTo: 120 });
        this.tone(300, 0.4, { type: "sawtooth", to: 60, gain: 0.12 * g, pan });
      } else this.tone(300, 0.3, { type: "sine", to: 120, gain: 0.08 * g, pan });
    }
    for (const t of cev.thrusts) {
      const { g, pan } = this.place(me, t.vehicle.x, t.vehicle.y);
      if (this.allow("thrust", 3)) this.burst(0.22, { freq: 1800, q: 0.7, gain: 0.3 * g, pan, sweepTo: 500 });
    }
    for (const v of cev.phased) {
      const { g, pan } = this.place(me, v.x, v.y);
      this.tone(900, 0.5, { type: "sine", to: 120, gain: 0.18 * g, pan });
      this.tone(600, 0.5, { type: "square", to: 1500, gain: 0.05 * g, pan, delay: 0.05 });
    }
    for (const s of cev.shots) {
      const { g, pan } = this.place(me, s.x1, s.y1);
      const id = s.weapon.id;
      if (!this.allow("shot:" + id, 2)) continue;
      if (id === "railgun") {
        this.tone(1800, 0.5, { type: "sawtooth", to: 90, gain: 0.25 * g, pan });
        this.burst(0.4, { freq: 6000, type: "highpass", gain: 0.15 * g, pan });
      } else if (id === "neutron-ray") {
        this.burst(1.1, { freq: 1500, q: 0.5, gain: 0.55 * g, pan, sweepTo: 90 });
        this.tone(1600, 0.9, { type: "sawtooth", to: 50, gain: 0.22 * g, pan });
        this.tone(60, 0.8, { type: "sine", to: 30, gain: 0.4 * g, pan });
      } else if (id === "null-lance") {
        // A falling hollow whine with a crackle: something tearing rather than firing.
        this.tone(1200, 0.45, { type: "sawtooth", to: 60, gain: 0.2 * g, pan });
        this.tone(1800, 0.3, { type: "square", to: 400, gain: 0.06 * g, pan, delay: 0.03 });
        this.burst(0.3, { freq: 3500, q: 1.2, gain: 0.14 * g, pan, sweepTo: 800 });
      } else if (id === "precision-rifle") {
        this.burst(0.22, { freq: 2500, q: 0.8, gain: 0.35 * g, pan, sweepTo: 600 });
        this.tone(220, 0.15, { type: "square", to: 70, gain: 0.12 * g, pan });
      } else if (id === "scattergun") {
        this.burst(0.25, { freq: 900, type: "lowpass", gain: 0.45 * g, pan });
      } else if (id === "razor-darts") {
        this.tone(2400, 0.07, { type: "triangle", to: 1200, gain: 0.12 * g, pan });
      } else {
        // Carbine, Vulcan and other light hitscan: a short zap.
        this.tone(id === "vulcan-cannon" ? 700 : 1300, 0.07, { type: "square", to: 260, gain: 0.07 * g, pan });
      }
      if (s.hit && s.hit === me) this.burst(0.08, { freq: 3200, q: 2, gain: 0.12, pan: 0 });
    }
    for (const p of cev.launches) {
      const { g, pan } = this.place(me, p.x, p.y);
      this.burst(0.5, { freq: 500, q: 0.7, gain: 0.25 * g, pan, sweepTo: 1600 });
    }
    for (const p of cev.pulses) {
      const { g, pan } = this.place(me, p.x, p.y);
      if (!this.allow("pulse", 3)) continue;
      if (p.kind === "blast" || p.kind === "ram") {
        // Neutron Blast: a hard, bright boom.
        this.burst(0.5, { freq: 2200, q: 0.8, gain: 0.45 * g, pan, sweepTo: 200 });
        this.tone(120, 0.45, { type: "square", to: 40, gain: 0.2 * g, pan });
        continue;
      }
      if (p.kind === "explosion") {
        this.burst(0.7, { freq: 900, type: "lowpass", gain: 0.6 * g, pan, sweepTo: 80 });
        this.tone(90, 0.5, { type: "sine", to: 35, gain: 0.35 * g, pan });
      } else if (p.kind === "emp" || p.kind === "jam") {
        this.tone(120, 0.5, { type: "sawtooth", to: 1200, gain: 0.12 * g, pan });
        this.tone(1250, 0.4, { type: "square", to: 140, gain: 0.06 * g, pan });
      } else {
        this.tone(160, 0.35, { type: "sine", to: 60, gain: 0.35 * g, pan });
        this.burst(0.3, { freq: 300, type: "lowpass", gain: 0.25 * g, pan });
      }
    }
    for (const h of cev.deploys) {
      const { g, pan } = this.place(me, h.x, h.y);
      this.tone(420, 0.08, { type: "square", to: 300, gain: 0.1 * g, pan });
    }
    for (const e of cev.equipment) {
      const { g, pan } = this.place(me, e.vehicle.x, e.vehicle.y);
      const k = e.def.kind;
      if (k === "shield") this.tone(300, 0.35, { type: "sine", to: 900, gain: 0.18 * g, pan, attack: 0.05 });
      else if (k === "boost") this.burst(0.6, { freq: 300, q: 0.8, gain: 0.3 * g, pan, sweepTo: 2400 });
      else if (k === "phase" || k === "decoy") this.tone(1200, 0.4, { type: "sine", to: 300, gain: 0.15 * g, pan });
      else if (k === "veil") {
        // Ember Veil: a roaring whoosh of heat.
        this.burst(0.9, { freq: 600, q: 0.6, gain: 0.32 * g, pan, sweepTo: 1800 });
        this.tone(90, 0.8, { type: "sawtooth", to: 140, gain: 0.12 * g, pan });
      } else if (k === "cloak") {
        // Echo Cloak: a stuttering digital chirp.
        for (let i = 0; i < 4; i++) this.tone(1400 - i * 260, 0.06, { type: "square", gain: 0.07 * g, pan, delay: i * 0.05 });
        this.tone(1000, 0.4, { type: "sine", to: 200, gain: 0.12 * g, pan, delay: 0.1 });
      }
      else this.tone(500, 0.2, { type: "triangle", to: 900, gain: 0.12 * g, pan });
    }
    for (const v of cev.shieldHits) {
      if (v !== me || !this.allow("shieldhit", 1)) continue;
      this.tone(1600, 0.1, { type: "sine", to: 1200, gain: 0.1 });
    }
    for (const v of cev.shieldBreaks) {
      const { g, pan } = this.place(me, v.x, v.y);
      this.tone(900, 0.3, { type: "sawtooth", to: 120, gain: 0.18 * g, pan });
    }
    for (const t of cev.takedowns) {
      if (t.victim === me) this.tone(330, 0.6, { type: "sawtooth", to: 55, gain: 0.25 });
      else if (t.attacker === me) {
        this.tone(784, 0.12, { type: "square", gain: 0.12 });
        this.tone(1175, 0.25, { type: "square", gain: 0.12, delay: 0.1 });
      }
    }
    for (const v of cev.recoveries) if (v === me) this.tone(440, 0.3, { type: "triangle", to: 880, gain: 0.14 });
    for (const f of ev.finishers) if (f === me) this.finish(me.place === 1);
  }

  /** Called once per display frame while racing: engine tones and the per-frame sound budget. */
  private sirenClock = 0;

  frame(race: Race | null, active: boolean): void {
    this.budget.clear();
    const ctx = this.ctx;
    if (!ctx || !this.engineBus) return;
    // Police sirens: a two-tone wail, louder the closer the nearest unit is to you.
    if (race && active && race.state === "racing") {
      const me = race.player;
      let near = Infinity;
      for (const v of race.vehicles) if (v.police && !v.eliminated) near = Math.min(near, Math.hypot(v.x - me.x, v.y - me.y));
      const now = ctx.currentTime;
      if (near < 110 && now >= this.sirenClock) {
        this.sirenClock = now + 1.2;
        const g = 0.07 * Math.max(0.15, 1 - near / 110);
        this.tone(720, 0.58, { type: "triangle", to: 1080, gain: g });
        this.tone(1080, 0.58, { type: "triangle", to: 720, gain: g, delay: 0.6 });
      }
    }
    if (!race || !active) {
      if (this.enginesOn) for (const e of this.engines) e.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      this.enginesOn = false;
      return;
    }
    this.enginesOn = true;
    // Player engine plus the two nearest rivals.
    const me = race.player;
    const others = race.vehicles.filter((v) => v !== me).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
    const cars = [me, ...others.slice(0, 2)];
    while (this.engines.length < cars.length) this.engines.push(this.makeEngine());
    const now = ctx.currentTime;
    this.engines.forEach((e, i) => {
      const car = cars[i];
      if (!car) {
        e.gain.gain.setTargetAtTime(0, now, 0.05);
        return;
      }
      const r = car.speed / car.stats.topSpeed;
      // Pitch climbs with speed and drops between "gears", like a sequential gearbox.
      const gear = Math.min(4, Math.floor(r * 5));
      const inGear = r * 5 - gear;
      const f = 45 + gear * 10 + inGear * 55 + (car.def.id === "aegisfall" ? -10 : car.def.id === "razorvolt" ? 8 : 0);
      e.osc.frequency.setTargetAtTime(f, now, 0.04);
      e.sub.frequency.setTargetAtTime(f / 2, now, 0.04);
      e.filter.frequency.setTargetAtTime(500 + car.throttle * 1400 + r * 600, now, 0.05);
      const { g } = i === 0 ? { g: 1 } : this.place(me, car.x, car.y);
      const level = car.combat.disabled ? 0.02 : (0.05 + 0.13 * car.throttle + 0.06 * r) * g * (i === 0 ? 1 : 0.6);
      e.gain.gain.setTargetAtTime(level, now, 0.06);
    });
  }

  private makeEngine(): { osc: OscillatorNode; sub: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    const sub = ctx.createOscillator();
    sub.type = "square";
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 3;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    osc.connect(filter);
    sub.connect(subGain).connect(filter);
    filter.connect(gain).connect(this.engineBus!);
    osc.start();
    sub.start();
    return { osc, sub, filter, gain };
  }
}
