import { assetUrl } from "../render/Assets.js";

/**
 * The Secret soundtrack. Two looping tracks:
 *   prelude  menus
 *   action   races (after the countdown), and the Street Race boss encounter
 *
 * Streams through <audio> elements (no decoding of whole tracks into memory). When Web Audio
 * is available the music runs through a low-pass filter and a gain stage, so pausing a race
 * can muffle it rather than just turning it down.
 */
export type MusicTrack = "prelude" | "action";

const FILES: Record<MusicTrack, string> = {
  prelude: "assets/music/racer-prelude.ogg",
  action: "assets/music/racer-action.ogg",
};

export class Music {
  /** 0..1, from Settings. */
  volume = 0.6;
  private els = new Map<MusicTrack, HTMLAudioElement>();
  private current: MusicTrack | null = null;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private wired = new Set<MusicTrack>();
  private muffled = false;
  /** Fade level of the playing track (0..1), driven by update(). */
  private level = 0;
  private wanted: MusicTrack | null = null;
  private fadingOut: HTMLAudioElement | null = null;
  private fadeOutLevel = 0;

  constructor() {
    const unlock = (): void => {
      this.ensure();
      if (this.ctx?.state === "suspended") void this.ctx.resume();
      // A track asked for before the first click could not start: try again now.
      const el = this.current ? this.els.get(this.current) : null;
      if (el && el.paused && this.wanted) void el.play().catch(() => undefined);
    };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("keydown", unlock, { capture: true });
  }

  private ensure(): void {
    if (this.ctx) return;
    const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = "lowpass";
      this.filter.frequency.value = 20000;
      this.filter.Q.value = 0.7;
      this.gain = this.ctx.createGain();
      this.filter.connect(this.gain).connect(this.ctx.destination);
      for (const t of this.els.keys()) this.wire(t);
    } catch {
      this.ctx = null;
    }
  }

  private el(track: MusicTrack): HTMLAudioElement {
    let el = this.els.get(track);
    if (!el) {
      el = new window.Audio();
      el.src = assetUrl(FILES[track]);
      el.loop = true;
      el.preload = "auto";
      this.els.set(track, el);
      this.wire(track);
    }
    return el;
  }

  private wire(track: MusicTrack): void {
    if (!this.ctx || !this.filter || this.wired.has(track)) return;
    const el = this.els.get(track);
    if (!el) return;
    try {
      this.ctx.createMediaElementSource(el).connect(this.filter);
      this.wired.add(track);
    } catch {
      // Already routed, or the browser refuses: fall back to the element's own volume.
    }
  }

  /** What is (or is about to be) playing. */
  get playing(): MusicTrack | null {
    return this.wanted;
  }

  /**
   * Ask for a track (or silence). Asking for the track that is already playing does nothing,
   * so music carries on rather than restarting.
   */
  play(track: MusicTrack | null): void {
    if (track === this.wanted) return;
    this.wanted = track;
    if (this.current && this.current !== track) {
      // Fade the old one out over half a second.
      if (this.fadingOut && this.fadingOut !== this.els.get(this.current)) this.fadingOut.pause();
      this.fadingOut = this.els.get(this.current) ?? null;
      this.fadeOutLevel = this.level;
      this.current = null;
      this.level = 0;
    }
    if (track && this.current !== track) {
      const el = this.el(track);
      el.currentTime = 0;
      this.current = track;
      this.level = 0;
      void el.play().catch(() => undefined); // before the first click browsers refuse; unlock() retries
    }
  }

  /** Pausing a race muffles the music (lower and duller) instead of stopping it. */
  setMuffled(m: boolean): void {
    this.muffled = m;
  }

  /** Call every frame: fades, volume and the pause muffle. */
  update(dt: number): void {
    const mVol = this.muffled ? 0.45 : 1;
    if (this.current) this.level = Math.min(1, this.level + dt / 0.6);
    if (this.fadingOut) {
      this.fadeOutLevel -= dt / 0.5;
      if (this.fadeOutLevel <= 0) {
        this.fadingOut.pause();
        this.fadingOut = null;
      }
    }
    const routed = this.gain !== null;
    if (routed) {
      const now = this.ctx!.currentTime;
      this.gain!.gain.setTargetAtTime(this.volume * mVol, now, 0.08);
      this.filter!.frequency.setTargetAtTime(this.muffled ? 900 : 20000, now, 0.08);
    }
    for (const [t, el] of this.els) {
      const lvl = t === this.current ? this.level : el === this.fadingOut ? Math.max(0, this.fadeOutLevel) : 0;
      // With Web Audio the gain node does the master volume; otherwise the element does it all.
      const v = routed && this.wired.has(t) ? lvl : lvl * this.volume * mVol;
      el.volume = Math.max(0, Math.min(1, v));
    }
  }
}
