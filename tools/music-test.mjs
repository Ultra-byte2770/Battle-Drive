// Headless checks of the Battle Drive soundtrack's score (src/audio/Score.ts): the notation is
// well formed, every piece is in time and in key, and melodies agree with the chords under them.
// The sound itself is checked in a browser by tools/music-check.py.
//
//   npm run build && node tools/music-test.mjs
import { PIECES, parseBar, parseChord, barLength, noteMidi } from "../dist/js/audio/Score.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };

// The notes each piece may use (pitch classes): its key, plus the chromatic notes its chords bring.
const KEYS = {
  garage: [2, 4, 5, 7, 9, 10, 0, 1], // D minor (natural), plus C# from the A major chord
  overdrive: [9, 11, 0, 2, 4, 5, 7, 8], // A minor, plus G# from the E major chord
  crossfire: [9, 11, 0, 2, 4, 5, 7, 8], // A harmonic minor (G#) and natural minor (G)
  prototype: [9, 10, 0, 2, 4, 5, 7, 1], // A Phrygian (Bb), plus C# at the cadence
  debrief: [0, 2, 4, 5, 7, 9, 11], // C major
};

console.log("\nThe score");
check(Object.keys(PIECES).join() === "garage,overdrive,crossfire,prototype,debrief", "five pieces: menus, races, battles, Contracts, results");
for (const p of Object.values(PIECES)) {
  console.log(`\n${p.name} (${p.id}, ${p.bpm} BPM${p.adaptive ? ", adaptive" : ""})`);
  check(p.bpm === 144, "144 BPM, like the Secret tracks");
  const pats = [p.drums.kick, p.drums.snare, p.drums.hat, p.drums.open, p.drums.tom, p.bass].filter(Boolean);
  check(pats.every((x) => x.length === 16 && /^[xo.f]+$/.test(x)), "drum and bass patterns are a bar of 16 steps");
  check(p.loopFrom >= 0 && p.loopFrom < p.form.length, "it loops back to a section that exists");
  let bars = 0, notes = 0, strong = 0, clash = 0, outOfKey = 0, lo = 999, hi = 0;
  const clashes = [];
  for (const [si, s] of p.form.entries()) {
    bars += s.chords.length;
    for (const c of s.chords) parseChord(c); // throws on a bad chord
    if (!s.melody) continue;
    check(s.melody.length === s.chords.length, `section ${si + 1}: a bar of melody for every chord`);
    for (const [bi, bar] of s.melody.entries()) {
      if (barLength(bar) !== 16) check(false, `section ${si + 1} bar ${bi + 1} adds up to ${barLength(bar)} steps, not 16`);
      const ch = parseChord(s.chords[bi]);
      // A power chord has no third, so the melody supplies it (minor or major).
      const power = /5$/.test(s.chords[bi]);
      const chordPcs = [...ch.tones, ...(power ? [3, 4] : [])].map((t) => (ch.root + t) % 12);
      for (const n of parseBar(bar)) {
        notes++;
        lo = Math.min(lo, n.midi);
        hi = Math.max(hi, n.midi);
        if (!KEYS[p.id].includes(n.midi % 12)) outOfKey++;
        // Long notes on the beat should belong to the chord (passing notes between are free).
        if (n.step % 4 === 0 && n.len >= 4) {
          strong++;
          if (!chordPcs.includes(n.midi % 12)) {
            clash++;
            clashes.push(`s${si + 1}b${bi + 1} ${s.chords[bi]}:${n.midi}`);
          }
        }
      }
    }
  }
  check(bars >= 12, `${bars} bars before it repeats (${(bars * 16 * 60 / p.bpm / 4).toFixed(0)} s)`);
  if (notes) {
    check(outOfKey === 0, `all ${notes} melody notes in key`);
    check(clash <= Math.max(1, strong * 0.15), `long notes on the beat fit the chord (${strong - clash}/${strong}${clashes.length ? `; suspensions: ${clashes.join(", ")}` : ""})`);
    check(lo >= noteMidi("E4") && hi <= noteMidi("E6"), `melody range ${lo}-${hi} sits in the lead's register`);
  }
}

console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL MUSIC CHECKS PASSED");
process.exit(failures ? 1 : 0);
