// Headless simulation test: runs full races with every car as the "player" on
// autopilot and checks that the AI completes all laps, nobody leaves the road,
// nothing becomes NaN and cars never stay overlapped.
//
//   npm run build && npm run test:sim
import { Race } from "../dist/js/race/Race.js";
import { maxPenetration } from "../dist/js/physics/Collision.js";
import { CARS } from "../dist/js/data/cars.js";
import { msToKmh, SIM_DT } from "../dist/js/core/units.js";

const fmt = (t) => (isFinite(t) ? t.toFixed(2) + "s" : "--");
let failures = 0;
const fail = (msg) => { failures++; console.log("  FAIL: " + msg); };

for (const car of CARS) {
  const race = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: car.id, autopilot: true });
  const track = race.track;
  let steps = 0, carHits = 0, wallHits = 0, worstPen = 0, overlapRun = 0, worstOverlapRun = 0, wallTime = 0;
  const maxSteps = 60 * 600;
  while (race.vehicles.some((v) => !v.finished) && steps < maxSteps) {
    race.step(SIM_DT, null);
    steps++;
    carHits += race.events.carHits.length;
    wallHits += race.events.wallHits.length;
    const pen = maxPenetration(race.vehicles);
    worstPen = Math.max(worstPen, pen);
    overlapRun = pen > 0.05 ? overlapRun + 1 : 0;
    worstOverlapRun = Math.max(worstOverlapRun, overlapRun);
    for (const v of race.vehicles) {
      if (![v.s, v.d, v.speed, v.x, v.y, v.heading].every(Number.isFinite)) { fail(`${v.def.name} has non-finite state`); steps = maxSteps; }
      if (Math.abs(v.d) > track.halfWidthAt(v.s) - v.halfWidth + 1e-6) fail(`${v.def.name} left the road at s=${v.s.toFixed(1)}`);
      if (v.wallSide !== 0) wallTime += SIM_DT;
    }
  }
  console.log(`\nPlayer car on autopilot: ${car.name}  (track ${track.length} m, min radius ${(1 / track.maxAbsKappa).toFixed(1)} m)`);
  for (const v of race.standings) {
    console.log(
      `  P${v.place} ${v.def.name.padEnd(10)} ${v.driverName.padEnd(8)} finish ${fmt(v.finishTime).padStart(8)}  best lap ${fmt(v.bestLapTime).padStart(7)}` +
        `  laps [${v.lapTimes.map((t) => t.toFixed(1)).join(", ")}]  vmax ${msToKmh(v.maxSpeedSeen).toFixed(0)} km/h`,
    );
    if (!v.finished) fail(`${v.def.name} did not finish`);
    if (v.lapTimes.length !== 5) fail(`${v.def.name} recorded ${v.lapTimes.length} laps`);
  }
  console.log(`  car contacts ${carHits}, wall impacts ${wallHits}, wall-scrape time ${wallTime.toFixed(1)}s, worst penetration ${worstPen.toFixed(3)} m, longest overlap ${worstOverlapRun} steps`);
  if (worstOverlapRun > 30) fail("cars stayed overlapped for more than half a second");
}

// Frame-rate independence sanity check: the simulation only ever advances in SIM_DT steps.
console.log(failures === 0 ? "\nALL SIMULATION CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
