import { PIECES, Piece, PieceId, Section, parseBar, parseChord } from "./Score.js";

/**
 * The Battle Drive soundtrack: music generated in the game, from the score in Score.ts.
 *
 * Everything is synthesized with Web Audio as it plays: drums from noise and swept sine waves,
 * bass, pads, arpeggios and lead lines from oscillators through filters, with a little
 * distortion, delay and reverb. Notes are scheduled a fraction of a second ahead of time
 * (lookahead scheduling), so timing stays sample-accurate whatever the frame rate.
 *
 * The race pieces adapt: `intensity` (0..1, set by the game from what is happening in the race)
 * fades the arpeggio and lead in and out and thickens the drums. A switch of piece waits for the
 * next bar line, so music never cuts off mid-phrase. There are also two special layers:
 *   - truck: while the player drives the Takeover supertruck, a heavy sub-bass pulse and drone.
 *   - duck: while the player's car is disabled, the music drops and turns dull until it is back.
 */

/** Layer buses. */
type Bus = "drums" | "bass" | "pad" | "arp" | "lead" | "truck";
const BUS_LEVEL: Record<Bus, number> = { drums: 0.6, bass: 0.5, pad: 0.3, arp: 0.18, lead: 0.26, truck: 0.45 };

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024, k = amount * 60;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = k > 0 ? ((1 + k) * x) / (1 + k * Math.abs(x)) : x;
  }
  return c;
}

/** The master bus: gentle compression, then a limiter so the mix never clips, into `dest`. Returns its input. */
function masterBus(ctx: BaseAudioContext, dest: AudioNode): AudioNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -4.5;
  lim.knee.value = 0;
  lim.ratio.value = 20;
  lim.attack.value = 0.002;
  lim.release.value = 0.1;
  comp.connect(lim).connect(dest);
  return comp;
}

/** Gain that brings a typical level `x` back to itself after driveCurve(amount). */
function makeup(amount: number, x: number): number {
  const k = amount * 60;
  return (1 + k * x) / (1 + k);
}

/**
 * Plays the score on any audio context, the real one or an OfflineAudioContext (used to
 * render previews and to check the mix in tests).
 */
export class SoundtrackEngine {
  /** 0..1: how much is going on in the race (adaptive pieces only). */
  intensity = 0.5;
  /** Takeover: the player is driving the supertruck. */
  truck = false;
  /** Mixing aid: play only this layer. */
  static solo: Bus | null = null;

  private buses = {} as Record<Bus, GainNode>;
  private bassShaper: WaveShaperNode;
  private leadShaper: WaveShaperNode;
  /** Make-up gains after the distortion stages, so more drive means more grit, not more volume. */
  private bassMakeup: GainNode;
  private leadMakeup: GainNode;
  private reverb: ConvolverNode;
  private noise: AudioBuffer;

  private piece: Piece | null = null;
  private pending: Piece | null | undefined = undefined;
  private section = 0;
  private bar = 0;
  private step = 0;
  /** When the next 16th-note step starts (context time). */
  private nextTime = 0;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode) {
    const mix = ctx.createGain();
    mix.gain.value = 0.9;
    mix.connect(out);

    // Reverb: a generated decaying-noise impulse; delay on the lead.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(1.9);
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    this.reverb.connect(wet).connect(mix);
    const delay = ctx.createDelay(1);
    const fb = ctx.createGain();
    const dWet = ctx.createGain();
    fb.gain.value = 0.32;
    dWet.gain.value = 0.22;
    delay.connect(fb).connect(delay);
    delay.connect(dWet).connect(mix);

    this.bassShaper = ctx.createWaveShaper();
    this.leadShaper = ctx.createWaveShaper();
    for (const b of Object.keys(BUS_LEVEL) as Bus[]) {
      const g = ctx.createGain();
      g.gain.value = 0;
      this.buses[b] = g;
    }
    this.bassMakeup = ctx.createGain();
    this.leadMakeup = ctx.createGain();
    this.buses.bass.connect(this.bassShaper).connect(this.bassMakeup).connect(mix);
    this.buses.lead.connect(this.leadShaper).connect(this.leadMakeup).connect(mix);
    const arpPan = ctx.createStereoPanner();
    arpPan.pan.value = 0.18;
    this.buses.arp.connect(arpPan).connect(mix);
    for (const b of ["drums", "pad", "truck"] as Bus[]) this.buses[b].connect(mix);
    // Reverb sends.
    const send = (b: Bus, amt: number): void => {
      const s = ctx.createGain();
      s.gain.value = amt;
      this.buses[b].connect(s).connect(this.reverb);
    };
    send("pad", 0.5);
    send("arp", 0.35);
    send("lead", 0.35);
    send("drums", 0.08);
    this.leadMakeup.connect(delay);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  private impulse(seconds: number): AudioBuffer {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  get current(): PieceId | null {
    return this.piece?.id ?? null;
  }

  /** The piece that will be playing once any pending switch lands. */
  get wanted(): PieceId | null {
    return this.pending === undefined ? this.current : this.pending?.id ?? null;
  }

  /** Ask for a piece (or silence). It starts at once if nothing is playing, else at the next bar. */
  play(id: PieceId | null, at: number): void {
    const p = id ? PIECES[id] : null;
    if (p === this.piece && this.pending === undefined) return;
    if (!this.piece) {
      this.start(p, at);
      return;
    }
    this.pending = p;
  }

  private start(p: Piece | null, at: number): void {
    this.piece = p;
    this.pending = undefined;
    this.section = this.bar = this.step = 0;
    this.nextTime = at;
    if (!p) return;
    this.bassShaper.curve = driveCurve(p.bassDrive);
    this.leadShaper.curve = driveCurve(p.lead.drive);
    this.bassMakeup.gain.value = makeup(p.bassDrive, 0.27);
    this.leadMakeup.gain.value = makeup(p.lead.drive, 0.2);
  }

  /** Schedule every step that starts before `until` (context time). */
  scheduleUntil(until: number): void {
    // After a stall (hidden tab, slow frame) skip ahead rather than playing a burst of late notes.
    if (this.nextTime < this.ctx.currentTime - 0.1) this.nextTime = this.ctx.currentTime + 0.05;
    while (this.piece && this.nextTime < until) {
      if (this.step === 0 && this.pending !== undefined) {
        const at = this.nextTime;
        this.start(this.pending, at);
        if (!this.piece) {
          this.silence(at);
          return;
        }
      }
      const p = this.piece!;
      const stepDur = 60 / p.bpm / 4;
      this.playStep(p, p.form[this.section], this.nextTime, stepDur);
      this.nextTime += stepDur;
      if (++this.step >= 16) {
        this.step = 0;
        if (++this.bar >= p.form[this.section].chords.length) {
          this.bar = 0;
          this.section = this.section + 1 >= p.form.length ? p.loopFrom : this.section + 1;
        }
      }
    }
  }

  private silence(t: number): void {
    for (const b of Object.values(this.buses)) b.gain.setTargetAtTime(0, t, 0.15);
  }

  // ---------------------------------------------------------------- layers

  /** How loud each layer should be right now (adaptive pieces fade with intensity). */
  private levels(p: Piece, s: Section): Record<Bus, number> {
    const I = p.adaptive ? this.intensity : 1;
    const ramp = (lo: number, hi: number): number => clamp01((I - lo) / (hi - lo));
    return {
      drums: s.drums ? (p.adaptive ? ramp(0.08, 0.2) : 1) : 0,
      bass: s.bass ? (p.adaptive ? 0.6 + 0.4 * ramp(0, 0.3) : 1) : 0,
      pad: s.pad ? (p.adaptive ? 1 - 0.35 * I : 1) : 0,
      arp: s.arp ? (p.adaptive ? ramp(0.3, 0.55) : 1) : 0,
      lead: s.melody ? (p.adaptive ? ramp(0.5, 0.72) : 1) : 0,
      truck: this.truck ? 1 : 0,
    };
  }

  private playStep(p: Piece, s: Section, t: number, sd: number): void {
    const step = this.step, bar = this.bar;
    const chord = parseChord(s.chords[bar]);
    const lv = this.levels(p, s);
    if (step === 0) {
      for (const b of Object.keys(lv) as Bus[]) this.buses[b].gain.setTargetAtTime(SoundtrackEngine.solo && SoundtrackEngine.solo !== b ? 0 : lv[b] * BUS_LEVEL[b], t, 0.25);
      if (lv.pad > 0) this.padChord(p, chord, t, sd * 16);
      if (bar === 0 && s.crash && lv.drums > 0) this.crash(t, 0.55);
      if (bar === 0 && s.riser) this.riser(t, sd * 16 * s.chords.length);
      if (lv.truck > 0) this.voice("truck", t, 24 + chord.root, sd * 16, { wave: "sawtooth", cutoff: 220, gain: 0.5, attack: 0.05, release: 0.3 });
    }
    const I = p.adaptive ? this.intensity : 1;

    // Drums.
    if (lv.drums > 0) {
      const fill = s.fill && bar === s.chords.length - 1 && step >= 12;
      const hit = (pat: string | undefined): number => (pat ? (pat[step] === "x" ? 1 : pat[step] === "o" ? 0.55 : 0) : 0);
      const k = hit(p.drums.kick);
      if (k) this.kick(t, k * p.kit.kick);
      if (fill) this.snare(t, (0.45 + (step - 12) * 0.15) * p.kit.snare);
      else {
        const sn = hit(p.drums.snare);
        if (sn) this.snare(t, sn * p.kit.snare);
      }
      const h = hit(p.drums.hat);
      if (h) this.hat(t, h * p.kit.hat, false);
      else if (p.adaptive && I > 0.75 && step % 2 === 1) this.hat(t, 0.3 * p.kit.hat, false); // busier hats when it's hot
      if (hit(p.drums.open)) this.hat(t, 0.7 * p.kit.hat, true);
      const tm = hit(p.drums.tom);
      if (tm && (p.adaptive ? I > 0.45 : true) && (bar % 2 === 1 || fill)) this.tom(t, tm, step);
    }
    if (lv.truck > 0 && step % 4 === 0) this.kick(t, 0.9, 30);

    // Bass.
    if (lv.bass > 0) {
      const ch = p.bass[step];
      const light = p.adaptive && I < 0.3 && step % 4 !== 0; // calmer: only on the beat
      if (ch !== "." && !light) {
        let gap = 1;
        while (gap < 4 && p.bass[(step + gap) % 16] === ".") gap++;
        const midi = 36 + chord.root + (chord.root > 6 ? -12 : 0) + (ch === "o" ? 12 : ch === "f" ? 7 : 0);
        this.voice("bass", t, midi, sd * gap * 0.92, { wave: p.bassWave, cutoff: 500 + 700 * I, envCutoff: 1600, gain: 0.55, attack: 0.004, release: 0.05, q: 0.6 });
      }
    }

    // Arpeggio.
    if (lv.arp > 0 && step % p.arp.every === 0) {
      const i = (step / p.arp.every) % p.arp.order.length;
      const tone = chord.tones[p.arp.order[i] % chord.tones.length];
      const midi = 12 * (p.arp.octave + 1) + chord.root + tone;
      this.voice("arp", t, midi, sd * p.arp.every * 0.7, { wave: p.arp.wave, cutoff: 1400, envCutoff: 4200, gain: 0.32, attack: 0.003, release: 0.08 });
    }

    // Lead.
    if (lv.lead > 0 && s.melody) {
      for (const n of parseBar(s.melody[bar])) {
        if (n.step !== step) continue;
        const midi = n.midi + 12 * p.lead.octaveShift;
        this.voice("lead", t, midi, sd * n.len * 0.95, {
          wave: p.lead.wave, cutoff: 900 + 3200 * p.lead.bright, envCutoff: 1200 + 5000 * p.lead.bright,
          gain: 0.4, attack: 0.008, release: p.lead.release, unison: p.lead.wave !== "sine", vibrato: n.len >= 6,
        });
      }
    }
  }

  // ---------------------------------------------------------------- instruments

  private voice(bus: Bus, t: number, midi: number, dur: number, o: {
    wave: OscillatorType; cutoff: number; envCutoff?: number; gain: number; attack: number; release: number; unison?: boolean; vibrato?: boolean; q?: number;
  }): void {
    const ctx = this.ctx;
    const f = mtof(midi);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = o.q ?? 1.4;
    filter.frequency.setValueAtTime(o.envCutoff ?? o.cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, o.cutoff), t + Math.min(dur, 0.25) + 0.01);
    const g = ctx.createGain();
    const end = t + dur;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.gain, t + o.attack);
    g.gain.setValueAtTime(o.gain, Math.max(t + o.attack, end));
    g.gain.exponentialRampToValueAtTime(0.0001, end + o.release);
    filter.connect(g).connect(this.buses[bus]);
    const detunes = o.unison ? [-8, 8] : [0];
    for (const dt of detunes) {
      const osc = ctx.createOscillator();
      osc.type = o.wave;
      osc.frequency.value = f;
      osc.detune.value = dt;
      if (o.vibrato) {
        const lfo = ctx.createOscillator();
        const lg = ctx.createGain();
        lfo.frequency.value = 5.5;
        lg.gain.setValueAtTime(0, t);
        lg.gain.linearRampToValueAtTime(14, t + Math.min(0.5, dur)); // cents, easing in
        lfo.connect(lg).connect(osc.detune);
        lfo.start(t);
        lfo.stop(end + o.release + 0.05);
      }
      osc.connect(filter);
      osc.start(t);
      osc.stop(end + o.release + 0.05);
    }
  }

  private padChord(p: Piece, chord: { root: number; tones: number[] }, t: number, dur: number): void {
    const base = 12 * (p.pad.octave + 1) + chord.root;
    for (const tone of chord.tones.slice(0, 3)) {
      this.voice("pad", t, base + tone, dur * 0.98, { wave: p.pad.wave, cutoff: p.pad.cutoff, gain: 0.16, attack: 0.18, release: 0.5, unison: true });
    }
  }

  private noiseSource(t: number, dur: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur);
    return src;
  }

  private kick(t: number, v: number, low = 42): void {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(low, t + 0.09);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    osc.connect(g).connect(this.buses[low < 40 ? "truck" : "drums"]);
    osc.start(t);
    osc.stop(t + 0.4);
  }

  private snare(t: number, v: number): void {
    const n = this.noiseSource(t, 0.22);
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(v * 0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    n.connect(hp).connect(g).connect(this.buses.drums);
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(200, t);
    osc.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    og.gain.setValueAtTime(v * 0.45, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(og).connect(this.buses.drums);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private hat(t: number, v: number, open: boolean): void {
    const len = open ? 0.24 : 0.045;
    const n = this.noiseSource(t, len + 0.02);
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(v * 0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    n.connect(hp).connect(g).connect(this.buses.drums);
  }

  private tom(t: number, v: number, step: number): void {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const f = step >= 14 ? 95 : step >= 12 ? 120 : 150;
    osc.frequency.setValueAtTime(f * 1.5, t);
    osc.frequency.exponentialRampToValueAtTime(f, t + 0.12);
    g.gain.setValueAtTime(v * 0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g).connect(this.buses.drums);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  private crash(t: number, v: number): void {
    const n = this.noiseSource(t, 1.6);
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 4500;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(v * 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    n.connect(hp).connect(g).connect(this.buses.drums);
  }

  /** A noise sweep rising over `dur` seconds, into the next section. */
  private riser(t: number, dur: number): void {
    const n = this.noiseSource(t, dur);
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 3;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(7000, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + dur * 0.97);
    g.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp).connect(g).connect(this.buses.pad);
  }
}

/**
 * The live soundtrack: one engine on the page's audio context, scheduled from a timer (so it
 * keeps time even when frames are slow), behind a pause muffle, a "disabled" duck and the
 * music volume.
 */
export class Soundtrack {
  /** 0..1, from Settings. */
  volume = 0.6;
  private ctx: AudioContext | null = null;
  private engine: SoundtrackEngine | null = null;
  private filter: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  private wantedPiece: PieceId | null = null;
  private muffled = false;
  private ducked = false;
  private intensity = 0.4;
  private truck = false;
  private timer: number | null = null;

  constructor() {
    const unlock = (): void => {
      this.ensure();
      if (this.ctx?.state === "suspended") void this.ctx.resume();
    };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("keydown", unlock, { capture: true });
  }

  private ensure(): void {
    if (this.ctx) return;
    const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    if (!Ctor) return;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      const comp = masterBus(ctx, ctx.destination);
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      this.filter = ctx.createBiquadFilter();
      this.filter.type = "lowpass";
      this.filter.frequency.value = 20000;
      this.filter.connect(this.gain).connect(comp);
      this.engine = new SoundtrackEngine(ctx, this.filter);
      this.engine.play(this.wantedPiece, ctx.currentTime + 0.1);
      this.timer = window.setInterval(() => this.tick(), 25);
    } catch {
      this.ctx = null;
    }
  }

  private tick(): void {
    if (!this.ctx || !this.engine || this.ctx.state !== "running") return;
    this.engine.intensity = this.intensity;
    this.engine.truck = this.truck;
    this.engine.scheduleUntil(this.ctx.currentTime + 0.18);
  }

  /** What is (or is about to be) playing. */
  get playing(): PieceId | null {
    return this.wantedPiece;
  }

  /** Ask for a piece, or silence. The same piece carries on; a new one comes in on the next bar. */
  play(id: PieceId | null): void {
    if (id === this.wantedPiece) return;
    this.wantedPiece = id;
    if (this.engine && this.ctx) this.engine.play(id, this.ctx.currentTime + 0.05);
  }

  /** 0..1: how hot the race is (only the race pieces listen). */
  setIntensity(x: number): void {
    this.intensity = clamp01(x);
  }

  setTruck(on: boolean): void {
    this.truck = on;
  }

  /** Pausing a race muffles the music. */
  setMuffled(m: boolean): void {
    this.muffled = m;
  }

  /** The player's car is disabled: quieter and dull until it is back. */
  setDucked(d: boolean): void {
    this.ducked = d;
  }

  /** Call every frame: volume, muffle and duck. */
  update(_dt: number): void {
    if (!this.ctx || !this.gain || !this.filter) return;
    const now = this.ctx.currentTime;
    const on = this.wantedPiece !== null;
    const vol = on ? this.volume * (this.muffled ? 0.45 : this.ducked ? 0.7 : 1) : 0;
    this.gain.gain.setTargetAtTime(vol, now, on ? 0.15 : 0.25);
    this.filter.frequency.setTargetAtTime(this.muffled ? 900 : this.ducked ? 650 : 20000, now, 0.12);
  }

  /**
   * Render a piece offline (previews and tests): `seconds` of it at a fixed intensity, as an
   * AudioBuffer. Optionally switch the intensity part-way through.
   */
  static async render(id: PieceId, seconds: number, intensity: number | ((t: number) => number) = 0.8, truck = false): Promise<AudioBuffer> {
    const sr = 44100;
    const ctx = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
    const comp = masterBus(ctx, ctx.destination);
    const g = ctx.createGain();
    g.gain.value = 0.8;
    g.connect(comp);
    const eng = new SoundtrackEngine(ctx, g);
    eng.truck = truck;
    eng.play(id, 0.02);
    for (let t = 0; t < seconds; t += 0.05) {
      eng.intensity = typeof intensity === "function" ? intensity(t) : intensity;
      eng.scheduleUntil(t + 0.05);
    }
    return ctx.startRendering();
  }
}
