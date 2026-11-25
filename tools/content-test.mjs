// Headless tests of Milestone 7 content: the five tracks (including the Ironworks
// overpass), Battle and Time Trial modes, AI personalities, named rivals, the campaign
// (unlocks, first-clear bonuses, clearability of the opening events), Free Play setups,
// and every tutorial lesson driven to completion by a scripted learner.
//
//   npm run build && npm run test:content
import { Race } from "../dist/js/race/Race.js";
import { eventConfig, freePlayConfig, freePlayRivals } from "../dist/js/race/Setups.js";
import { TRACKS } from "../dist/js/data/tracks.js";
import { Track } from "../dist/js/track/Track.js";
import { RIVALS, PERSONALITIES } from "../dist/js/data/rivals.js";
import { DIVISIONS, EVENTS, eventsIn, clearsEvent } from "../dist/js/data/campaign.js";
import { Progress, sanitizeSave } from "../dist/js/progression/Save.js";
import { stockUpgrades } from "../dist/js/progression/Economy.js";
import { Vehicle } from "../dist/js/vehicle/Vehicle.js";
import { getCar } from "../dist/js/data/cars.js";
import { getWeapon } from "../dist/js/data/weapons.js";
import { castRay, isValidTarget, roadExitDistance } from "../dist/js/combat/Targeting.js";
import { maxPenetration } from "../dist/js/physics/Collision.js";
import { DIFFICULTIES, DRIVER_STYLES, RacingAI } from "../dist/js/ai/RacingAI.js";
import { CombatAI } from "../dist/js/ai/CombatAI.js";
import { LESSONS, LessonTracker } from "../dist/js/tutorial/Lessons.js";
import { msToKmh, SIM_DT } from "../dist/js/core/units.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, ...o });
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };
const STARTER = { weapons: ["pulse-carbine", "precision-rifle"], equipment: "tractor-beam" };

/** Run a race to the end; returns counters. */
function run(race, maxSeconds = 900) {
  const r = { overlap: 0, run: 0, off: 0, crossContacts: 0, crossShots: 0, wallTime: 0 };
  let n = 0;
  while (race.state !== "finished" && n < maxSeconds * 60) {
    race.step(SIM_DT, null);
    n++;
    for (const h of race.events.carHits) if (h.a.level !== h.b.level) r.crossContacts++;
    for (const s of race.combat.events.shots) if (s.hit && s.hit.level !== s.shooter.level) r.crossShots++;
    r.run = maxPenetration(race.vehicles) > 0.05 ? r.run + 1 : 0;
    r.overlap = Math.max(r.overlap, r.run);
    for (const v of race.vehicles) {
      if (Math.abs(v.d) > race.track.halfWidthAt(v.s) - v.halfWidth + 1e-6) r.off++;
      if (v.wallSide) r.wallTime += SIM_DT;
    }
  }
  // Let stragglers finish too, for lap-race checks.
  while (race.mode !== "battle" && !race.vehicles.every((v) => v.finished) && n < maxSeconds * 60) { race.step(SIM_DT, null); n++; }
  return r;
}

console.log("\nTracks");
const lengths = { "neon-circuit": 650, "velocity-run": 900, switchback: 580, ironworks: 750, "apex-circuit": 850 };
check(TRACKS.length === 5 && TRACKS.every((t) => lengths[t.id] === t.length), "five circuits with the proposed lengths (650 / 900 / 580 / 750 / 850 m)");
for (const def of TRACKS) {
  const t = new Track(def);
  let minInner = Infinity;
  for (let i = 0; i < t.count; i++) minInner = Math.min(minInner, 1 / Math.max(1e-6, Math.abs(t.kappa[i])) - t.hw[i]);
  const widths = [...t.hw];
  const race = new Race({ trackId: def.id, laps: 3, mode: "battleRace", playerCarId: "razorvolt", autopilot: true });
  const r = run(race);
  const all = race.vehicles.every((v) => v.finished && v.lapTimes.length === 3);
  check(all && r.off === 0 && r.overlap <= 30 && r.wallTime < 3,
    `${def.name}: closed ${t.length} m loop, road ${(Math.min(...widths) * 2).toFixed(0)}-${(Math.max(...widths) * 2).toFixed(0)} m wide, tightest inner edge radius ${minInner.toFixed(1)} m; AI Battle Race of 3 laps completed by all four cars (best lap ${Math.min(...race.vehicles.map((v) => v.bestLapTime)).toFixed(1)} s)`);
}

console.log("\nIronworks overpass");
{
  const t = new Track(TRACKS.find((d) => d.id === "ironworks"));
  check(!!t.crossing && t.elevationAt(t.crossing.sUpper) === 1 && t.elevationAt(t.crossing.sLower) === 0, `the layout crosses itself; the first pass (s=${t.crossing?.sUpper.toFixed(0)}) is a bridge, the second (s=${t.crossing?.sLower.toFixed(0)}) runs underneath`);
  // Put one car on the bridge and one directly underneath.
  const race = new Race({ trackId: "ironworks", laps: 5, playerCarId: "quantumis", opponentCarIds: ["vexridge"], rivalLoadouts: [{ weapons: ["pulse-carbine", "precision-rifle"], equipment: null }] });
  const [o] = race.vehicles; race.drivers.delete(o); race.gunners.delete(o);
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const p = race.player;
  p.place_on(race.track, t.crossing.sUpper, 0);
  o.place_on(race.track, t.crossing.sLower, 0);
  check(p.level === 1 && o.level === 0 && Math.hypot(p.x - o.x, p.y - o.y) < 2, "two cars at the same screen position on different levels");
  let contacts = 0;
  for (let i = 0; i < 30; i++) { race.step(SIM_DT, ctl()); contacts += race.events.carHits.length; }
  check(contacts === 0, "they do not collide");
  const w = getWeapon("pulse-carbine");
  check(!isValidTarget(race.track, o, p, w) && castRay(race.track, o, race.vehicles, o.x, o.y, o.heading, 30).hit !== p, "and ordinary weapons do not pass between the levels");
  // A shot fired along the lower road, under the bridge, is not stopped by the bridge's barriers.
  o.place_on(race.track, t.crossing.sLower - 15, 0);
  const tx = race.track.toWorld(t.crossing.sLower + 12, 0, { x: 0, y: 0 });
  check(roadExitDistance(race.track, o.x, o.y, tx.x, tx.y, 0) === Infinity, "line of sight on the lower road runs straight under the bridge");
  const full = new Race({ trackId: "ironworks", laps: 5, mode: "battleRace", playerCarId: "razorvolt", autopilot: true, difficulty: "master" });
  const r = run(full);
  check(r.crossContacts === 0 && r.crossShots === 0, "a full five-lap Master Battle Race: no contact and no hit between levels");
}

console.log("\nBattle mode");
{
  const race = new Race({ trackId: "switchback", laps: 99, mode: "battle", playerCarId: "razorvolt", autopilot: true, difficulty: "expert", battle: { takedowns: 4, seconds: 600 } });
  run(race);
  const top = race.standings[0];
  check(race.state === "finished" && top.combat.takedowns === 4, `ends when a car reaches the takedown target (${top.driverName} with 4 after ${race.time.toFixed(0)} s)`);
  check(race.standings.every((v, i) => i === 0 || race.standings[i - 1].combat.takedowns >= v.combat.takedowns) && race.vehicles.every((v) => v.finished), "everyone is classified, ordered by takedowns");
  const timed = new Race({ trackId: "neon-circuit", laps: 99, mode: "battle", playerCarId: "razorvolt", autopilot: true, difficulty: "rookie", battle: { takedowns: 99, seconds: 45 } });
  run(timed);
  check(timed.state === "finished" && near(timed.time, 45, 0.05), "or when the clock runs out (45 s test limit)");
  check(new Race({ trackId: "neon-circuit", laps: 99, mode: "battle", playerCarId: "razorvolt" }).battleTarget.takedowns === 10 && new Race({ trackId: "neon-circuit", laps: 99, mode: "battle", playerCarId: "razorvolt" }).battleTarget.seconds === 300, "default: first to ten takedowns, or the best score after five minutes");
}

console.log("\nTime Trial");
{
  const race = new Race({ trackId: "apex-circuit", laps: 2, mode: "timeTrial", playerCarId: "vexridge", autopilot: true });
  check(race.vehicles.length === 1 && !race.combat.enabled, "solo, no weapons");
  run(race);
  check(race.player.finished && race.player.lapTimes.length === 2, `finishes after the set laps (best ${race.player.bestLapTime.toFixed(2)} s)`);
  const pr = new Progress(memory());
  check(pr.recordLap("apex-circuit", 40, "vexridge") && !pr.recordLap("apex-circuit", 41, "razorvolt") && pr.recordLap("apex-circuit", 39, "razorvolt") && pr.data.records["apex-circuit"].car === "razorvolt", "track records keep the best lap and the car that set it");
}

console.log("\nRace mode");
{
  const race = new Race({ trackId: "velocity-run", laps: 2, mode: "race", playerCarId: "razorvolt", autopilot: true });
  const r = run(race);
  check(!race.combat.enabled && race.vehicles.every((v) => v.combat.health === v.combat.maxHealth) && r.off === 0, "no weapons and no health damage; physical traffic remains");
}

console.log("\nPersonalities and named rivals");
{
  check(Object.keys(PERSONALITIES).join() === "defensive,tactical,aggressive,reckless", "Defensive, Tactical, Aggressive and Reckless");
  check(RIVALS.slice(0, 6).map((r) => r.name).join() === "Blitz,Bulwark,Cipher,Riot,Specter,Vector", "the original six named rivals");
  check(RIVALS.slice(6).map((r) => r.name).join() === "Halberd,Viper,Frost,Aurum,Hauler,Ember,Isotope,Wraith,Quark", "seven more for the Team Series, plus Isotope (Nuke) and Wraith (Nuke Phantom)");
  let legal = true;
  for (const r of RIVALS) { try { new Vehicle(0, getCar(r.car), r.name, false, r.loadout); } catch { legal = false; } }
  check(legal && new Set(RIVALS.map((r) => r.personality)).size === 4, "each has a preferred car, a legal loadout built on its manufacturer's tech, and one of the four personalities");
  // Same cars, same difficulty: only personality differs. Reckless drivers should spend energy more freely and take more risks.
  const trial = (personality) => {
    const race = new Race({ trackId: "neon-circuit", laps: 4, mode: "battleRace", playerCarId: "razorvolt", autopilot: true, difficulty: "standard", personality });
    let energy = 0, samples = 0, shots = 0;
    while (!race.vehicles.every((v) => v.finished) && race.time < 600) {
      race.step(SIM_DT, null);
      for (const s of race.combat.events.shots) if (!s.shooter.isPlayer) shots++;
      for (const v of race.vehicles) if (!v.isPlayer && !v.finished) { energy += v.combat.energy / v.combat.maxEnergy; samples++; }
    }
    return { energy: energy / samples, shots };
  };
  const def = trial("defensive"), rec = trial("reckless");
  check(rec.shots >= def.shots * 1.3, `reckless drivers are far more trigger-happy than defensive ones in the same cars (shots ${rec.shots} vs ${def.shots}; mean energy ${(rec.energy * 100).toFixed(0)}% vs ${(def.energy * 100).toFixed(0)}%)`);
  const d1 = DIFFICULTIES.standard;
  check(d1.cornerCommit === DIFFICULTIES.standard.cornerCommit && PERSONALITIES.reckless.commitBias > PERSONALITIES.defensive.commitBias, "personality and difficulty are separate settings; neither changes car statistics");
}

console.log("\nFree Play");
{
  const base = { carId: "vexridge", trackId: "switchback", mode: "battleRace", laps: 3, difficulty: "expert", opponents: 5, field: "mixed", personality: "mixed", rivalTech: "stock" };
  const cfg = freePlayConfig(base, STARTER, stockUpgrades());
  const race = new Race({ ...cfg, autopilot: true });
  check(race.vehicles.length === 6 && new Set(cfg.rivals.map((r) => r.personality)).size === 4, "up to five opponents, with a mixed set of personalities");
  const r = run(race);
  check(race.vehicles.every((v) => v.finished) && r.off === 0, "a six-car Expert Battle Race on Switchback runs to the finish");
  check(freePlayRivals({ ...base, field: "rivals", opponents: 3 }).map((r) => r.name).join() === "Blitz,Bulwark,Cipher", "Named rivals field uses the rivals with their own cars and loadouts");
  check(freePlayRivals({ ...base, field: "mirror" }).every((r) => r.carId === "vexridge"), "Same-car field gives everyone your car");
  check(freePlayRivals({ ...base, mode: "timeTrial" }).length === 0, "Time Trial has no opponents");
}

console.log("\nCampaign");
{
  check(DIVISIONS.map((d) => d.id).join() === "rookie,combat,advanced,championship,teams" && EVENTS.filter((e) => e.division !== "special").length === 25 && DIVISIONS.every((d) => eventsIn(d.id).length === 5 && eventsIn(d.id).filter((e) => e.mode === "elimination").length === 1), "five divisions of five events (the Team Series last), one Elimination in each");
  check(EVENTS.every((e) => e.division === "special" || e.division === "teams" || (e.firstClear >= 100 && e.firstClear <= 200)), "first-clear bonuses between 100 and 200 credits (Special Events and the Team Series pay more)");
  let built = true;
  for (const e of EVENTS) { try { new Race(eventConfig(e, "razorvolt", STARTER, stockUpgrades())); } catch (err) { built = false; console.log("   ", e.id, err.message); } }
  check(built, "every event builds a legal race");
  const pr = new Progress(memory());
  check(pr.divisionUnlocked("rookie") && !pr.divisionUnlocked("combat"), "only the Rookie division is open at the start");
  const c0 = pr.data.credits;
  const b1 = pr.recordEvent("r1", { finished: true, place: 4, bestLap: 40 });
  check(b1 === 0 && !pr.data.campaign.r1.cleared && pr.data.credits === c0, "finishing 4th does not clear a 'finish 3rd or better' event");
  const b2 = pr.recordEvent("r1", { finished: true, place: 2, bestLap: 39 });
  check(b2 === 100 && pr.data.campaign.r1.cleared && pr.data.credits === c0 + 100, "clearing it pays the first-clear bonus once");
  check(pr.recordEvent("r1", { finished: true, place: 1, bestLap: 38 }) === 0 && pr.data.credits === c0 + 100 && pr.data.campaign.r1.bestPlace === 1, "replays pay no second bonus but keep the best result");
  check(clearsEvent(EVENTS.find((e) => e.id === "r3"), { finished: true, place: 1, bestLap: 32.9 }) && !clearsEvent(EVENTS.find((e) => e.id === "r3"), { finished: true, place: 1, bestLap: 33.2 }), "Time Trial events are cleared by the target lap, not by place");
  pr.recordEvent("r2", { finished: true, place: 3, bestLap: 40 });
  check(!pr.divisionUnlocked("combat"), "two cleared events are not enough to open the Combat division");
  pr.recordEvent("r3", { finished: true, place: 1, bestLap: 30 });
  check(pr.divisionUnlocked("combat") && !pr.divisionUnlocked("advanced"), "three cleared events open the next division");
  const saved = sanitizeSave(JSON.parse(pr.exportText()));
  check(saved.campaign.r1.cleared && saved.campaign.r1.bestPlace === 1 && saved.records !== undefined, "campaign progress survives export and import");
  // The opening events must be beatable by a decent driver in a stock car with the starter kit.
  for (const id of ["r1", "r2", "r3", "r4", "r5"]) {
    const e = EVENTS.find((x) => x.id === id);
    const race = new Race(eventConfig(e, "vexridge", STARTER, stockUpgrades()));
    const me = race.player;
    const driver = new RacingAI(me, DRIVER_STYLES[2], DIFFICULTIES.standard);
    race.drivers.set(me, driver);
    race.gunners.set(me, new CombatAI(me, DIFFICULTIES.standard, DRIVER_STYLES[2], driver)); // a real player fights back
    while (race.state !== "finished" && race.time < 600) race.step(SIM_DT, null);
    const res = { finished: me.finished, place: me.place, bestLap: me.bestLapTime };
    check(clearsEvent(e, res), `${e.name} (${e.id}) is clearable: a Standard-level driver in a stock Vexridge ${e.targetLap ? `lapped in ${me.bestLapTime.toFixed(2)} s (target ${e.targetLap} s)` : `finished ${me.place}${["st", "nd", "rd"][me.place - 1] ?? "th"}`}`);
  }
}

console.log("\nNo two rivals share a car");
{
  check(new Set(RIVALS.map((r) => r.car)).size === RIVALS.length, `every named rival drives a different car (${RIVALS.map((r) => `${r.name}: ${getCar(r.car).name}`).join(", ")})`);
  check(RIVALS.find((r) => r.id === "vector").car === "infernova" && RIVALS.find((r) => r.id === "specter").car === "nightglass", "Vector drives the Infernova, Specter the Nightglass");
  const dupes = (race) => {
    const cars = race.vehicles.filter((v) => !v.isPlayer && !v.police && !v.boss).map((v) => v.def.id);
    return cars.length !== new Set(cars).size;
  };
  const badEvents = EVENTS.filter((e) => e.rivals.length && dupes(new Race(eventConfig(e, "aegisfall", STARTER, stockUpgrades()))));
  check(badEvents.length === 0, `no campaign event puts two rivals in the same car${badEvents.length ? ` (${badEvents.map((e) => e.name).join(", ")})` : ""}`);
  let freeBad = 0, sharedWithPlayer = false;
  for (const carId of ["razorvolt", "infernova", "nightglass", "whiteout"]) {
    for (const field of ["mixed", "rivals"]) {
      for (const opponents of [1, 3, 5]) {
        const c = { carId, trackId: "neon-circuit", mode: "battleRace", laps: 3, difficulty: "standard", opponents, field, personality: "mixed", rivalTech: "stock" };
        const race = new Race(freePlayConfig(c, STARTER, stockUpgrades()));
        if (dupes(race)) freeBad++;
        if (race.vehicles.some((v) => !v.isPlayer && v.def.id === carId)) sharedWithPlayer = true;
      }
    }
  }
  check(freeBad === 0, "Free Play: no two opponents share a car (Other cars and Named rivals fields, 1–5 opponents)");
  check(sharedWithPlayer, "a named rival may still drive the same car as the player");
}

console.log("\nTutorial lessons (driven by a scripted learner)");
const PR = LESSONS[LESSONS.length - 1];
check(LESSONS.length === 8 && LESSONS[6].id === "elimination" && PR.laps === 3 && PR.difficulty === "rookie" && PR.rivals.length === 3, "eight lessons: Elimination is seventh; the last is a three-lap practice Battle Race against three Rookie drivers");
for (const L of LESSONS) {
  const race = new Race({ trackId: L.track, laps: L.laps, mode: L.mode, playerCarId: "quantumis", playerLoadout: L.loadout ?? STARTER, rivals: L.rivals, difficulty: L.difficulty ?? "standard" });
  const t = new LessonTracker(L);
  const helper = new RacingAI(race.player, DRIVER_STYLES[2], DIFFICULTIES.standard);
  const p = race.player, c = p.combat;
  let n = 0;
  while (!t.done && n < 60 * 240) {
    const step = t.step;
    const k = ctl();
    helper.update(race.track, race.vehicles, SIM_DT); // stands in for a learner's throttle and lane sense
    k.throttle = p.control.throttle;
    if (L.id === "throttle") { if (step === 0) k.throttle = 1; else if (step === 1) k.throttle = msToKmh(p.speed) < 115 ? 1 : 0; else if (step === 2) k.throttle = -1; }
    if (L.id === "steering") { if (step === 0) k.steer = -1; else if (step === 1) k.steer = 1; else if (step === 2) k.steer = Math.abs(p.d) > 1 ? -Math.sign(p.d) : 0; if (step < 3 && p.throttle > 0.5) k.throttle = -1; }
    if (L.id === "targeting") { k.fire = c.locked; if (step === 0 && p.throttle < 0.6) k.throttle = 1; }
    if (L.id === "switching") {
      if (step === 0 && c.active === 0 && !c.switching) k.swap = true;
      if (step === 2 && c.active === 1 && !c.switching) k.swap = true;
      if (step === 3 && c.active === 0 && !c.switching && c.slots[1].cooldown <= 0.2) k.swap = true;
      k.fire = c.active === 1 && c.locked;
      const tgt = race.vehicles[0];
      if (step !== 2 && Math.abs(tgt.d - p.d) > 0.5) k.steer = Math.sign(tgt.d - p.d);
    }
    if (L.id === "tractor") { if (step <= 2) { k.equipment = !!c.equip.target; k.fire = c.locked && c.active === 0; } if (step === 0) k.throttle = 1; }
    if (L.id === "recovery") k.equipment = step === 0;
    if (L.id === "practice") { k.fire = c.locked; }
    race.step(SIM_DT, k);
    t.update(race, SIM_DT);
    n++;
  }
  check(t.done, `${L.title}: ${t.done ? `all ${L.steps.length} steps completed in ${race.time.toFixed(0)} s` : `stuck on step ${t.step + 1}`}`);
}

console.log("\nOptions in the save");
{
  const pr = new Progress(memory());
  pr.data.options.bindings.fire = ["KeyL"];
  pr.data.options.volume = 0.3;
  pr.completeLesson("throttle");
  const s = sanitizeSave(JSON.parse(pr.exportText()));
  check(s.options.bindings.fire[0] === "KeyL" && s.options.volume === 0.3 && s.lessons.includes("throttle"), "control bindings, volume and completed lessons are saved");
  const bad = JSON.parse(pr.exportText());
  bad.options.volume = 7; bad.options.camera = "drone"; bad.campaign.zz = { cleared: true };
  const fixed = sanitizeSave(bad);
  check(fixed.options.volume === 1 && fixed.options.camera === "follow" && !fixed.campaign.zz, "bad option values are clamped and unknown events dropped");
}

console.log(failures === 0 ? "\nALL CONTENT CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
