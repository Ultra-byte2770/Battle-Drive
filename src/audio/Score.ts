/**
 * The Battle Drive soundtrack: the score.
 *
 * Five pieces, written to sit beside the Secret tracks: 144 BPM, built around A minor and its
 * neighbours (C major, D minor), with the darker, softer pieces for the menus and the bright,
 * driving ones for racing. The engine in Soundtrack.ts plays them with synthesized instruments,
 * and fades the race pieces' layers in and out with the action.
 *
 *   garage     menus, garage             D minor, half-time; pads, a soft arpeggio, a bell melody
 *   overdrive  races                     A minor; driving bass, arpeggios and a lead (adaptive)
 *   crossfire  Battle and Takeover        A harmonic minor; galloping bass, toms (adaptive)
 *   prototype  Contracts (the Rev-9 duel)  A Phrygian; relentless 16ths, distorted lead
 *   debrief    results                   C major; pads and bells
 *
 * Notation (all in 16th-note steps, 16 to a bar):
 *   chords     one per bar: "Am", "F", "C", "G", "E", "Dm", "Bb", "Gm", "A", or a power chord "A5"
 *   melody     one string per bar: "E5:3 A5:3 G5:2 ..." (note:length, "-" a rest); lengths add to 16
 *   drums      16 characters per bar: "x" a hit, "o" a soft hit, "." nothing
 */

export type PieceId = "garage" | "overdrive" | "crossfire" | "prototype" | "debrief";

export interface Section {
  /** One chord per bar; the section's length in bars. */
  chords: string[];
  /** One bar of melody per bar (same length as chords), or none. */
  melody?: string[];
  /** Which layers play in this section (adaptive pieces also gate them by intensity). */
  drums?: boolean;
  bass?: boolean;
  arp?: boolean;
  pad?: boolean;
  /** A drum fill in the last bar. */
  fill?: boolean;
  /** A crash cymbal on the first bar. */
  crash?: boolean;
  /** A rising noise sweep over the section (into the next one). */
  riser?: boolean;
}

export interface Piece {
  id: PieceId;
  name: string;
  bpm: number;
  /** Fades layers with the race (intensity). Otherwise everything the section asks for plays. */
  adaptive: boolean;
  /** Play-through order; after the last section it goes back to `loopFrom`. */
  form: Section[];
  loopFrom: number;
  drums: { kick: string; snare: string; hat: string; open?: string; tom?: string };
  /** Bass rhythm for one bar ("x" root, "o" octave up, "f" fifth). */
  bass: string;
  bassWave: OscillatorType;
  /** Bass through a distortion stage. */
  bassDrive: number;
  /** Arpeggio: step spacing (2 = 8ths, 1 = 16ths) and order of chord tones. */
  arp: { every: number; order: number[]; octave: number; wave: OscillatorType };
  lead: { wave: OscillatorType; drive: number; octaveShift: number; release: number; bright: number };
  /** Pads: brightness (low-pass cutoff in Hz) and octave. */
  pad: { cutoff: number; octave: number; wave: OscillatorType };
  /** The drum kit's character: kick weight, how bright the hats are. */
  kit: { kick: number; snare: number; hat: number };
}

const RACE_A = ["Am", "Am", "F", "F", "C", "C", "G", "G"];
const RACE_B = ["F", "G", "Am", "Am", "F", "G", "E", "E"];
const RACE_MEL_A = [
  "E5:3 A5:3 G5:2 E5:3 D5:2 C5:3",
  "D5:2 E5:6 -:4 C5:2 D5:2",
  "C5:3 F5:3 E5:2 C5:3 A4:2 C5:3",
  "D5:2 C5:6 -:8",
  "E5:3 G5:3 A5:2 G5:3 E5:2 C5:3",
  "D5:2 E5:6 -:4 G5:2 A5:2",
  "B5:3 A5:3 G5:2 D5:3 G5:2 B5:3",
  "A5:4 G5:4 D5:8",
];
const RACE_MEL_B = [
  "A5:4 C6:4 A5:2 G5:2 F5:4",
  "G5:4 B5:4 D6:4 B5:4",
  "C6:6 B5:2 A5:4 E5:4",
  "A5:12 -:4",
  "A5:4 C6:4 D6:2 C6:2 A5:4",
  "B5:4 D6:4 G5:4 B5:4",
  "G#5:4 B5:4 E6:4 D6:4",
  "B5:8 G#5:4 E5:4",
];

const BATTLE_A = ["Am", "Am", "Dm", "E", "Am", "Am", "F", "E"];
const BATTLE_B = ["F", "G", "Am", "Am", "Dm", "E", "Am", "Am"];
const BATTLE_MEL_A = [
  "A4:2 A4:2 C5:2 A4:2 E5:4 D5:2 C5:2",
  "B4:2 C5:2 B4:2 A4:2 E4:8",
  "D5:2 D5:2 F5:2 D5:2 A5:4 G5:2 F5:2",
  "E5:2 F5:2 E5:2 D5:2 G#4:8",
  "A4:2 A4:2 C5:2 A4:2 E5:4 D5:2 C5:2",
  "B4:2 C5:2 D5:2 E5:2 A5:8",
  "C6:2 B5:2 A5:2 F5:2 A5:4 G#5:4",
  "B5:4 G#5:4 E5:8",
];
const BATTLE_MEL_B = [
  "A5:8 C6:4 A5:4",
  "B5:8 D6:4 B5:4",
  "C6:4 B5:4 A5:4 E5:4",
  "A5:16",
  "F5:4 A5:4 D6:4 C6:4",
  "B5:4 G#5:4 E5:4 B5:4",
  "C6:6 B5:2 A5:8",
  "E5:4 A5:4 C6:4 E6:4",
];

export const PIECES: Record<PieceId, Piece> = {
  garage: {
    id: "garage",
    name: "Garage Lights",
    bpm: 144,
    adaptive: false,
    form: [
      { chords: ["Dm", "Dm", "Bb", "Bb"], pad: true, arp: true },
      { chords: ["Dm", "Dm", "Bb", "Bb", "F", "F", "C", "C"], pad: true, arp: true, bass: true, drums: true },
      {
        chords: ["Gm", "Gm", "Bb", "Bb", "Dm", "Dm", "A", "A"], pad: true, arp: true, bass: true, drums: true,
        melody: ["D5:6 Bb4:2 G4:4 D5:4", "G4:12 -:4", "F5:6 D5:2 Bb4:4 D5:4", "Bb4:12 -:4", "A5:6 F5:2 D5:4 A5:4", "D5:12 -:4", "E5:4 C#5:4 E5:4 A5:4", "G5:8 E5:4 C#5:4"],
      },
      {
        chords: ["Dm", "Dm", "Bb", "Bb", "F", "F", "C", "C"], pad: true, arp: true, bass: true, drums: true,
        melody: ["A4:4 D5:4 F5:4 E5:4", "D5:12 -:4", "Bb4:4 D5:4 F5:4 G5:4", "F5:12 -:4", "A5:4 G5:4 F5:4 C5:4", "F5:12 -:4", "E5:4 G5:4 C6:4 Bb5:4", "G5:12 -:4"],
      },
    ],
    loopFrom: 1,
    drums: { kick: "x.........x.....", snare: "........x.......", hat: "o.o.o.o.o.o.o.o." },
    bass: "x...........f...",
    bassWave: "triangle",
    bassDrive: 0,
    arp: { every: 2, order: [0, 1, 2, 3, 2, 1, 0, 2], octave: 4, wave: "triangle" },
    lead: { wave: "sine", drive: 0, octaveShift: 0, release: 1.2, bright: 0.3 },
    pad: { cutoff: 1400, octave: 3, wave: "sawtooth" },
    kit: { kick: 0.7, snare: 0.5, hat: 0.35 },
  },

  overdrive: {
    id: "overdrive",
    name: "Overdrive",
    bpm: 144,
    adaptive: true,
    form: [
      { chords: RACE_A, drums: true, bass: true, pad: true, arp: true, crash: true, fill: true },
      { chords: RACE_A, melody: RACE_MEL_A, drums: true, bass: true, pad: true, arp: true, crash: true },
      { chords: RACE_B, melody: RACE_MEL_B, drums: true, bass: true, pad: true, arp: true, crash: true, fill: true },
      { chords: RACE_A, melody: RACE_MEL_A, drums: true, bass: true, pad: true, arp: true, crash: true },
      { chords: RACE_B, melody: RACE_MEL_B, drums: true, bass: true, pad: true, arp: true, crash: true, fill: true },
      { chords: ["F", "G", "Am", "Am"], pad: true, arp: true, bass: true, riser: true, fill: true },
    ],
    loopFrom: 1,
    drums: { kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.", open: "..............x." },
    bass: "x.o.x.o.x.o.x.ox",
    bassWave: "sawtooth",
    bassDrive: 0.15,
    arp: { every: 1, order: [0, 1, 2, 3, 2, 1, 2, 3], octave: 4, wave: "square" },
    lead: { wave: "sawtooth", drive: 0.1, octaveShift: 0, release: 0.25, bright: 0.75 },
    pad: { cutoff: 1800, octave: 3, wave: "sawtooth" },
    kit: { kick: 1, snare: 0.8, hat: 0.6 },
  },

  crossfire: {
    id: "crossfire",
    name: "Crossfire",
    bpm: 144,
    adaptive: true,
    form: [
      { chords: ["Am", "Am", "Am", "E"], drums: true, bass: true, pad: true, crash: true, fill: true },
      { chords: BATTLE_A, drums: true, bass: true, pad: true, arp: true, crash: true },
      { chords: BATTLE_A, melody: BATTLE_MEL_A, drums: true, bass: true, pad: true, arp: true, crash: true, fill: true },
      { chords: BATTLE_B, melody: BATTLE_MEL_B, drums: true, bass: true, pad: true, arp: true, crash: true, fill: true },
      { chords: ["Dm", "Dm", "E", "E"], bass: true, pad: true, riser: true, fill: true, drums: true },
    ],
    loopFrom: 1,
    drums: { kick: "x..x..x.x..x..x.", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", tom: "..........x.x.xx" },
    bass: "x.xxx.xxx.xxx.xo",
    bassWave: "square",
    bassDrive: 0.35,
    arp: { every: 1, order: [0, 2, 1, 3, 0, 2, 1, 3], octave: 4, wave: "sawtooth" },
    lead: { wave: "square", drive: 0.2, octaveShift: 0, release: 0.15, bright: 0.8 },
    pad: { cutoff: 1500, octave: 3, wave: "sawtooth" },
    kit: { kick: 0.95, snare: 0.85, hat: 0.55 },
  },

  prototype: {
    id: "prototype",
    name: "Prototype",
    bpm: 144,
    adaptive: false,
    form: [
      { chords: ["A5", "Bb5", "A5", "Bb5"], bass: true, drums: true, pad: true, crash: true, fill: true },
      {
        chords: ["A5", "Bb5", "A5", "Bb5", "G5", "Bb5", "A5", "A5"], bass: true, drums: true, pad: true, arp: true, crash: true,
        melody: ["E5:2 F5:2 E5:2 C5:2 A4:4 -:4", "F5:2 G5:2 F5:2 D5:2 Bb4:4 -:4", "E5:2 F5:2 A5:2 C6:2 E6:4 C6:4", "F5:4 D5:4 Bb4:4 F5:4", "D5:2 G5:2 Bb5:2 G5:2 D6:4 Bb5:4", "Bb5:4 F5:4 D5:4 F5:4", "E5:4 F5:2 E5:2 C#5:4 E5:4", "A5:12 -:4"],
      },
      {
        chords: ["A5", "Bb5", "A5", "Bb5", "G5", "Bb5", "A5", "A5"], bass: true, drums: true, pad: true, arp: true, crash: true, fill: true,
        melody: ["A5:2 Bb5:2 A5:2 E5:2 C6:4 A5:4", "Bb5:2 C6:2 Bb5:2 F5:2 D6:4 Bb5:4", "E6:4 D6:2 C6:2 E6:4 A5:4", "F5:2 G5:2 A5:2 Bb5:2 D6:4 Bb5:4", "D6:4 Bb5:4 G5:4 D5:4", "F5:2 G5:2 Bb5:2 C6:2 D6:8", "C#6:4 E6:4 C#6:4 A5:4", "A5:8 E5:4 A4:4"],
      },
      { chords: ["A5", "A5", "Bb5", "Bb5"], bass: true, pad: true, riser: true, fill: true, drums: true },
    ],
    loopFrom: 1,
    drums: { kick: "x.x.x.x.x.x.x.x.", snare: "....x.......x...", hat: "xxxxxxxxxxxxxxxx", tom: "............xxxx" },
    bass: "xxxxxxxxxxxxxxxx",
    bassWave: "sawtooth",
    bassDrive: 0.6,
    arp: { every: 1, order: [0, 1, 0, 2, 0, 1, 0, 2], octave: 3, wave: "sawtooth" },
    lead: { wave: "sawtooth", drive: 0.55, octaveShift: 0, release: 0.2, bright: 0.9 },
    pad: { cutoff: 900, octave: 2, wave: "sawtooth" },
    kit: { kick: 1, snare: 0.9, hat: 0.5 },
  },

  debrief: {
    id: "debrief",
    name: "Debrief",
    bpm: 144,
    adaptive: false,
    form: [
      {
        chords: ["C", "C", "G", "G", "Am", "Am", "F", "F"], pad: true, arp: true, bass: true,
        melody: ["E5:4 G5:4 C6:8", "-:16", "D5:4 G5:4 B5:8", "-:16", "C5:4 E5:4 A5:8", "-:16", "C5:4 F5:4 A5:4 G5:4", "-:16"],
      },
      { chords: ["C", "C", "G", "G", "Am", "Am", "F", "G"], pad: true, arp: true, bass: true, drums: true },
    ],
    loopFrom: 0,
    drums: { kick: "x.........x.....", snare: "........o.......", hat: "..o...o...o...o." },
    bass: "x.......f.......",
    bassWave: "triangle",
    bassDrive: 0,
    arp: { every: 2, order: [0, 1, 2, 1, 3, 1, 2, 1], octave: 4, wave: "sine" },
    lead: { wave: "sine", drive: 0, octaveShift: 0, release: 1.4, bright: 0.3 },
    pad: { cutoff: 1600, octave: 3, wave: "sawtooth" },
    kit: { kick: 0.6, snare: 0.4, hat: 0.3 },
  },
};

// ---------------------------------------------------------------- notation

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C#5" → MIDI number (C4 = 60). */
export function noteMidi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + PC[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

/** One bar of melody: notes with their start step and length (rests left out). */
export function parseBar(bar: string): { step: number; midi: number; len: number }[] {
  const out: { step: number; midi: number; len: number }[] = [];
  let step = 0;
  for (const tok of bar.trim().split(/\s+/)) {
    const [n, l] = tok.split(":");
    const len = Number(l);
    if (n !== "-") out.push({ step, midi: noteMidi(n), len });
    step += len;
  }
  return out;
}

/** Length of a melody bar in steps (should be 16). */
export const barLength = (bar: string): number => bar.trim().split(/\s+/).reduce((a, t) => a + Number(t.split(":")[1]), 0);

/**
 * A chord's notes, as semitones above its root, and the root's pitch class.
 * "Am" minor, "A" major, "A5" power chord (root, fifth, octave).
 */
export function parseChord(name: string): { root: number; tones: number[] } {
  const m = /^([A-G])([#b]?)(m|5)?$/.exec(name);
  if (!m) throw new Error(`Bad chord ${name}`);
  const root = (PC[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12) % 12;
  const tones = m[3] === "m" ? [0, 3, 7, 12] : m[3] === "5" ? [0, 7, 12, 19] : [0, 4, 7, 12];
  return { root, tones };
}
