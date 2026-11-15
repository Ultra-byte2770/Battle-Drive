// Headless simulation test. Runs full 5-lap races for every AI difficulty over
// several fields (mixed cars, identical cars, fast car starting behind slow ones)
// with all four cars AI-driven, and checks that:
//   - every car finishes all laps and records every lap time
//   - nobody leaves the road, nothing becomes NaN
//   - cars never stay overlapped, and nobody ends up grinding along a barrier
//   - higher difficulties are actually faster
// Also drives one car flat-out with no braking to confirm that is slower than racing properly.
//
//   npm run build && npm run test:sim
import { Race } from "../dist/js/race/Race.js";
import { maxPenetration } from "../dist/js/physics/Collision.js";
import { SIM_DT } from "../dist/js/core/units.js";

let failures = 0;
const fail = (msg) => { failures++; console.log("  FAIL: " + msg); };
const LAPS = 5;

function run(config, playerControl = null) {
  const race = new Race({ trackId: "neon-circuit", laps: LAPS, mode: "race", ...config });
  const track = race.track;
  const r = { race, steps: 0, contacts: 0, hard: 0, walls: 0, overtakes: 0, worstOverlap: 0, wallTime: 0 };
  let overlapRun = 0;
  const done = () => (playerControl ? race.player.finished : race.vehicles.every((v) => v.finished));
  while (!done() && r.steps < 60 * 600) {
    race.step(SIM_DT, playerControl);
    r.steps++;
    r.contacts += race.events.carHits.length;
    r.hard += race.events.carHits.filter((h) => h.impact > 3).length;
    r.walls += race.events.wallHits.length;
    r.overtakes += race.events.overtakes.length;
    overlapRun = maxPenetration(race.vehicles) > 0.05 ? overlapRun + 1 : 0;
    r.worstOverlap = Math.max(r.worstOverlap, overlapRun);
    for (const v of race.vehicles) {
      if (![v.s, v.d, v.speed, v.x, v.y, v.heading].every(Number.isFinite)) { fail(`${v.def.name} has non-finite state`); r.steps = Infinity; }
      if (Math.abs(v.d) > track.halfWidthAt(v.s) - v.halfWidth + 1e-6) fail(`${v.def.name} left the road at s=${v.s.toFixed(1)}`);
      if (v.wallSide !== 0) r.wallTime += SIM_DT;
    }
  }
  return r;
}

const fields = {
  "mixed (player Razorvolt at back)": { playerCarId: "razorvolt" },
  "identical Vexridges": { playerCarId: "vexridge", opponentCarIds: ["vexridge", "vexridge", "vexridge"] },
  "fast behind slow": { playerCarId: "razorvolt", opponentCarIds: ["aegisfall", "aegisfall", "quantumis"] },
  "identical Aegisfalls": { playerCarId: "aegisfall", opponentCarIds: ["aegisfall", "aegisfall", "aegisfall"] },
};

const bestByDifficulty = {};
for (const difficulty of ["rookie", "standard", "expert", "master"]) {
  console.log(`\n=== AI difficulty: ${difficulty} ===`);
  for (const [name, cfg] of Object.entries(fields)) {
    const r = run({ ...cfg, difficulty, autopilot: true });
    const { race } = r;
    const line = race.standings.map((v) => `${v.isPlayer ? "*" : ""}${v.def.name.slice(0, 5)} ${isFinite(v.finishTime) ? v.finishTime.toFixed(1) : "DNF"}`).join(" | ");
    console.log(`  ${name.padEnd(34)} ${line}  | overtakes ${r.overtakes}, contacts ${r.contacts} (hard ${r.hard}), wall hits ${r.walls}`);
    for (const v of race.vehicles) {
      if (!v.finished) fail(`${v.def.name} did not finish (${name}, ${difficulty})`);
      else if (v.lapTimes.length !== LAPS) fail(`${v.def.name} recorded ${v.lapTimes.length} laps`);
    }
    if (r.worstOverlap > 30) fail(`cars stayed overlapped for ${r.worstOverlap} steps (${name}, ${difficulty})`);
    if (r.wallTime > 5) fail(`AI spent ${r.wallTime.toFixed(1)}s against barriers (${name}, ${difficulty})`);
    if (name.startsWith("mixed")) bestByDifficulty[difficulty] = race.player.bestLapTime;
  }
}
console.log("\nBest Razorvolt lap by difficulty:", Object.entries(bestByDifficulty).map(([d, t]) => `${d} ${t.toFixed(2)}s`).join(", "));
const order = ["rookie", "standard", "expert", "master"].map((d) => bestByDifficulty[d]);
if (!(order[0] > order[1] && order[1] > order[2] && order[2] > order[3])) fail("difficulty levels are not ordered by pace");

// Flat-out, never braking, never steering: must finish, and must be slower than driving properly.
{
  const r = run({ playerCarId: "razorvolt", opponentCarIds: [], difficulty: "standard" }, { throttle: 1, steer: 0 });
  const proper = run({ playerCarId: "razorvolt", opponentCarIds: [], difficulty: "standard", autopilot: true });
  const a = r.race.player.finishTime, b = proper.race.player.finishTime;
  console.log(`\nSolo Razorvolt, 5 laps: flat-out with no braking ${a.toFixed(1)}s (${r.walls} wall hits) vs Standard AI driving ${b.toFixed(1)}s`);
  if (!r.race.player.finished) fail("flat-out driver did not finish");
  if (!(a > b)) fail("flat-out wall-riding is faster than braking for corners");
}

console.log(failures === 0 ? "\nALL SIMULATION CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
