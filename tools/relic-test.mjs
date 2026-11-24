// Headless tests for v1.5: Relic items (Null Lance, Phase Mine, Echo Cloak), Relic energy
// rules, Relic car traits (Extreme Wheelie, Rev-9, Boson), whole-number stats, Special
// Events, the Boson tutorial unlock and the Free Play lineup picker.
//
//   npm run build && node tools/relic-test.mjs
import { Race } from "../dist/js/race/Race.js";
import { Vehicle, energyMultiplier, EFFICIENT_GENERIC } from "../dist/js/vehicle/Vehicle.js";
import { SIM_DT } from "../dist/js/core/units.js";
import { SLIPSTREAM } from "../dist/js/vehicle/VehiclePhysics.js";
SLIPSTREAM.topSpeed = 0;
SLIPSTREAM.accel = 0;
import { getWeapon, THRUSTER, ECHO_DECOY_SPEED } from "../dist/js/data/weapons.js";
import { getEquipment, isCompatible } from "../dist/js/data/equipment.js";
import { CARS, getCar, PLAYER_CARS } from "../dist/js/data/cars.js";
import { getEvent, SPECIAL_EVENTS, DIVISIONS, eventsIn } from "../dist/js/data/campaign.js";
import { Progress, sanitizeSave } from "../dist/js/progression/Save.js";
import { LESSONS } from "../dist/js/tutorial/Lessons.js";
import { freePlayRivals, eventConfig } from "../dist/js/race/Setups.js";
import { stockUpgrades } from "../dist/js/progression/Economy.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, thrust: 0, ...o });
const secs = (s) => Math.round(s / SIM_DT);
const L = (w0, w1, eq = null) => ({ weapons: [w0, w1], equipment: eq });
const GEN = L("pulse-carbine", "precision-rifle");

function scene(playerCar, playerLoadout, positions = [[15, 0]], { speed = 0, dummyLoadout = GEN, dummyCar = "vexridge" } = {}) {
  const race = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: playerCar, opponentCarIds: positions.map(() => dummyCar), playerLoadout, rivalLoadouts: [dummyLoadout] });
  const dummies = race.vehicles.filter((v) => !v.isPlayer);
  for (const d of dummies) { race.drivers.delete(d); race.gunners.delete(d); }
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const p = race.player, S0 = 20;
  p.place_on(race.track, S0, 0);
  dummies.forEach((d, i) => d.place_on(race.track, S0 + positions[i][0], positions[i][1]));
  for (const v of race.vehicles) {
    v.speed = speed; v.throttle = speed / v.stats.topSpeed; v.control.throttle = 0;
    v.combat.target = null; v.combat.lock = 0;
    if (v.combat.equip) { v.combat.equip.target = null; v.combat.equip.lock = 0; }
  }
  const step = (c, n = 1) => { for (let i = 0; i < n; i++) race.step(SIM_DT, ctl(c)); };
  const lost = (d) => d.combat.maxHealth - d.combat.health;
  return { race, p, dummies, d: dummies[0], step, lost };
}

console.log("\nWhole-number statistics");
{
  const bad = CARS.filter((c) => !Object.values(c.stats).every((v) => Number.isInteger(v)));
  check(bad.length === 0, `every car's statistics are whole numbers${bad.length ? " (not: " + bad.map((c) => c.name).join(", ") + ")" : ""}`);
  const r = new Vehicle(0, getCar("razorvolt"), "x", false, GEN);
  check(Math.abs(r.stats.handling - 3.8) < 1e-9 && Math.abs(r.stats.mass - 0.85) < 1e-9, "handling 38 and 850 kg drive the same physics as before (3.8, 0.85)");
}

console.log("\nRelic items: fit everything, double energy on non-Relic cars");
{
  const relicItems = [getWeapon("null-lance"), getWeapon("phase-mine"), getEquipment("echo-cloak")];
  check(relicItems.every((i) => i.manufacturer === "relic"), "Null Lance, Phase Mine and Echo Cloak are Relic items");
  check(CARS.every((c) => relicItems.every((i) => isCompatible(i, c.manufacturer))), "Relic items fit every car");
  const v = new Vehicle(0, getCar("razorvolt"), "x", false, L("null-lance", "phase-mine", "echo-cloak"));
  check(v.combat.slots[0].def.energy === getWeapon("null-lance").energy * 2, `Null Lance costs ${v.combat.slots[0].def.energy} on a Razorvolt (base ${getWeapon("null-lance").energy})`);
  check(v.combat.slots[1].def.energy === getWeapon("phase-mine").energy * 2, "Phase Mine costs double on a Razorvolt");
  check(v.combat.equip.def.energy === getEquipment("echo-cloak").energy * 2, "Echo Cloak costs double on a Razorvolt");
  const r9 = new Vehicle(0, getCar("rev-9"), "x", false, L("null-lance", "phase-mine", "echo-cloak"));
  check(r9.combat.slots[0].def.energy === getWeapon("null-lance").energy && r9.combat.equip.def.energy === getEquipment("echo-cloak").energy, "normal cost on a Relic car (Rev-9)");
  const ew = new Vehicle(0, getCar("extreme-wheelie"), "x", false, L("null-lance", "pulse-carbine"));
  check(ew.combat.slots[0].def.energy === getWeapon("null-lance").energy, "normal cost on the Extreme Wheelie");
}

console.log("\nBoson: generic weapons use less energy");
{
  const b = new Vehicle(0, getCar("boson"), "x", false, L("precision-rifle", "railgun", "overdrive"));
  check(b.combat.slots[0].def.energy === Math.round(12 * EFFICIENT_GENERIC), `Precision Rifle costs ${b.combat.slots[0].def.energy} (12 elsewhere)`);
  check(b.combat.slots[1].def.energy === Math.round(35 * EFFICIENT_GENERIC), `Railgun costs ${b.combat.slots[1].def.energy} (35 elsewhere)`);
  check(b.combat.equip.def.energy === getEquipment("overdrive").energy, "equipment costs are unchanged (the trait is for weapons)");
  const b2 = new Vehicle(0, getCar("boson"), "x", false, L("flamethrower", "null-lance"));
  check(b2.combat.slots[0].def.energy === getWeapon("flamethrower").energy && b2.combat.slots[1].def.energy === getWeapon("null-lance").energy, "exclusive and Relic weapons cost their usual energy on the Boson");
  check(energyMultiplier(getWeapon("pulse-carbine"), getCar("razorvolt"), true) === 1, "other cars pay the usual cost for generic weapons");
}

console.log("\nNull Lance: through shields, not through cars");
{
  const a = scene("razorvolt", L("null-lance", "pulse-carbine"), [[30, 0], [40, 0]]);
  const [d1, d2] = a.dummies;
  d1.combat.shield = d1.combat.shieldMax = 60;
  d1.combat.shieldTimer = 10;
  a.step({ fire: true }, secs(0.6));
  a.step({}, 1);
  const lance = getWeapon("null-lance");
  check(a.lost(d1) >= lance.damage - 0.01, `front car loses ${a.lost(d1).toFixed(0)} HP despite its shield`);
  check(d1.combat.shield === 60, "the shield is left standing");
  check(a.lost(d2) === 0, "the car behind it is untouched (no piercing)");
  check(a.p.combat.energy <= a.p.combat.maxEnergy - lance.energy * 2 + 2, "fired at double cost on a non-Relic car");
}

console.log("\nPhase Mine: ignores decoys, phases the victim and reverses its controls");
{
  const a = scene("rev-9", L("phase-mine", "pulse-carbine"), [[-14, 0]], { speed: 0 });
  const d = a.d;
  // Lay a mine, then put a hologram and later the real car over it.
  a.step({ fire: true }, 1);
  a.step({}, secs(0.7));
  const mine = a.race.combat.hazards.find((h) => h.def.id === "phase-mine");
  check(!!mine, "mine laid");
  a.race.combat["spawnDecoy"](d, 3);
  const holo = a.race.combat.decoys[0];
  holo.place_on(a.race.track, mine.s, mine.d);
  holo.speed = 0;
  a.race.combat["updateHazards"](0);
  check(!mine.dead, "a hologram driving over it does not set it off");
  d.place_on(a.race.track, mine.s, mine.d);
  d.speed = 0;
  a.race.combat.clearEvents();
  a.race.combat["updateHazards"](0);
  check(mine.dead, "the real car sets it off");
  check(d.combat.status.has("phase") && d.intangible, "victim is intangible");
  check(d.combat.status.has("reversed"), "victim's controls are reversed");
  check(a.lost(d) > 0 && a.lost(d) <= 15, `small damage (${a.lost(d).toFixed(0)} HP)`);
}
{
  // Reversed steering: steering right moves the car left.
  const a = scene("razorvolt", GEN, [[60, 0]], { speed: 25 });
  a.p.combat.status.add("reversed", 3);
  a.p.combat.status.apply(a.p.mods);
  const d0 = a.p.d;
  a.step({ steer: 1 }, secs(0.6));
  check(a.p.d < d0 - 0.3, `steering right with reversed controls moves the car left (${(a.p.d - d0).toFixed(1)} m)`);
  const t0 = a.p.throttle;
  a.step({ throttle: 1 }, secs(0.3));
  check(a.p.throttle < t0, "throttle up lowers the throttle while reversed");
}

console.log("\nEcho Cloak: intangible, glitching, with a solid-looking slower decoy");
{
  const a = scene("rev-9", L("null-lance", "pulse-carbine", "echo-cloak"), [[20, 0]], { speed: 30 });
  a.step({ equipment: true }, 1);
  a.step({}, 1);
  const c = a.p.combat;
  check(c.status.has("phase") && c.status.has("echo") && a.p.intangible, "user is intangible and cloaked");
  const dec = a.race.combat.decoys[0];
  check(!!dec && dec.decoyOf === a.p && dec.decoySolid, "a solid-looking decoy of the user's car is left behind");
  check(dec && dec.def.id === "rev-9", "the decoy is a Rev-9 when a Rev-9 cloaks");
  check(dec && Math.abs(dec.speed - 30 * ECHO_DECOY_SPEED) < 0.5, `decoy is slightly slower (${dec?.speed.toFixed(1)} m/s vs 30)`);
  a.step({}, secs(4));
  check(!c.status.has("echo"), "cloak ends after its duration");
}

console.log("\nRev-9 side thrusters");
{
  const a = scene("rev-9", GEN, [[80, 0]], { speed: 30 });
  const e0 = a.p.combat.energy, d0 = a.p.d;
  a.step({ thrust: 1 }, 1);
  check(a.p.combat.energy <= e0 - THRUSTER.energy + 0.5, `a burst costs ${THRUSTER.energy} energy`);
  check(a.p.thrustLat > THRUSTER.burst * 0.8, `sudden sideways speed (${a.p.thrustLat.toFixed(1)} m/s)`);
  a.step({}, secs(1));
  check(a.p.d - d0 > 2.8, `moves sideways well over a lane (${(a.p.d - d0).toFixed(1)} m)`);
  check(Math.abs(a.p.thrustLat) < 0.5, "it is a burst, not a sustained push");
  a.p.place_on(a.race.track, a.p.s, 0);
  const e1 = a.p.combat.energy;
  a.step({ thrust: -1 }, 1);
  check(Math.abs(a.p.combat.energy - e1) < 0.5, "no second burst inside the recharge time");
  a.step({}, secs(THRUSTER.cooldown));
  a.step({ thrust: -1 }, 1);
  check(a.p.thrustLat < -THRUSTER.burst * 0.8, "fires again after recharging");
  const b = scene("razorvolt", GEN, [[80, 0]], { speed: 30 });
  const be = b.p.combat.energy;
  b.step({ thrust: 1 }, 1);
  check(b.p.thrustLat === 0 && b.p.combat.energy >= be - 1e-9, "cars without thrusters ignore the input");
  const race = new Race({ trackId: "neon-circuit", laps: 3, playerCarId: "rev-9", mode: "race" });
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  race.step(SIM_DT, ctl({ thrust: 1, throttle: 1 }));
  check(race.player.thrustLat > THRUSTER.burst * 0.8, "thrusters work in a plain Race too");
}
console.log("\nThruster wall guard");
{
  // From every starting point across the road, a burst (and steering) towards the nearer wall never hits it.
  let hits = 0, worst = Infinity, refused = 0, shortest = Infinity;
  for (const frac of [0, 0.3, 0.5, 0.7, 0.85, 1]) for (const dir of [-1, 1]) {
    const a = scene("rev-9", GEN, [[120, 0]], { speed: 35 });
    const lim = a.p.lateralLimit(a.race.track);
    a.p.place_on(a.race.track, a.p.s, -dir * lim + dir * frac * 2 * lim * 0.5 + (frac === 1 ? dir * lim * 0.95 : 0));
    const startRoom = lim - dir * a.p.d;
    const e0 = a.p.combat.energy;
    for (let i = 0; i < secs(1.2); i++) {
      // Steering the same way while the burst lasts (after it, steering into a wall is ordinary driving).
      a.step({ thrust: i === 0 ? dir : 0, steer: i === 0 || a.p.thrustLat !== 0 ? dir : 0 });
      hits += a.race.events.wallHits.filter((w) => w.vehicle === a.p && w.impact > 1.2).length;
      worst = Math.min(worst, lim - Math.abs(a.p.d));
    }
    if (a.p.combat.energy >= e0 - 1e-9) refused++;
    else shortest = Math.min(shortest, startRoom);
  }
  check(hits === 0, `no wall impacts from thruster bursts (${hits})`);
  check(refused > 0 && shortest >= THRUSTER.minRoom + THRUSTER.wallMargin - 0.01, `with no room the thrusters refuse to fire and cost nothing (${refused} of 12 tries)`);
  const a = scene("rev-9", GEN, [[120, 0]], { speed: 35 });
  const lim = a.p.lateralLimit(a.race.track);
  a.p.place_on(a.race.track, a.p.s, lim - 2.2);
  a.step({ thrust: 1 }, 1);
  a.step({}, secs(1));
  check(lim - a.p.d >= THRUSTER.wallMargin - 0.05 && lim - a.p.d < 0.8, `a burst towards a close wall stops just short of it (${(lim - a.p.d).toFixed(2)} m)`);
}

console.log("\nExtreme Wheelie: double damage to police");
{
  const a = scene("extreme-wheelie", GEN, [[20, 0], [30, 4]]);
  const [cop, rival] = a.dummies;
  cop.police = true; // stands in for a Heatshield unit
  a.race.combat.attack(cop, 10, a.p);
  check(Math.abs(a.lost(cop) - 20) < 1e-6, `10 damage becomes ${a.lost(cop).toFixed(0)} against police`);
  a.race.combat.attack(rival, 10, a.p);
  check(Math.abs(a.lost(rival) - 10) < 1e-6, "normal damage against other racers");
  const b = scene("razorvolt", GEN, [[20, 0]]);
  b.d.police = true;
  b.race.combat.attack(b.d, 10, b.p);
  check(Math.abs(b.lost(b.d) - 10) < 1e-6, "other cars do normal damage to police");
}

console.log("\nRelic cars and traits");
{
  for (const id of ["extreme-wheelie", "rev-9", "boson"]) {
    const c = getCar(id);
    check(c.special === "relic" && !!c.trait && !!c.unlockHint, `${c.name}: Relic with a trait (${c.trait?.name})`);
  }
  check(PLAYER_CARS().some((c) => c.id === "rev-9") && PLAYER_CARS().some((c) => c.id === "boson"), "Rev-9 and Boson appear among the player's cars");
}

console.log("\nSpecial Events and unlocks");
{
  const e = getEvent("s-rev9");
  check(SPECIAL_EVENTS.length === 1 && e.mode === "battle" && e.rivals.length === 1 && e.rivals[0] === "rev9", "one Special Event: a 1-on-1 Battle against the Rev-9");
  check(!DIVISIONS.some((d) => eventsIn(d.id).includes(e)), "it is not part of any campaign division");
  const cfg = eventConfig(e, "razorvolt", GEN, stockUpgrades());
  check(cfg.rivals.length === 1 && cfg.rivals[0].carId === "rev-9" && cfg.rivals[0].loadout.weapons.includes("null-lance"), "the prototype drives a Rev-9 with Relic weapons");
  const pr = new Progress(null);
  check(!pr.ownsCar("rev-9") && !pr.owns("null-lance"), "nothing is unlocked at the start");
  pr.recordEvent("s-rev9", { finished: true, place: 2, bestLap: 0 });
  check(!pr.data.campaign["s-rev9"].cleared, "second place does not win the duel");
  pr.recordEvent("s-rev9", { finished: true, place: 1, bestLap: 0 });
  const got = pr.grantUnlocks("s-rev9");
  check(pr.ownsCar("rev-9") && ["null-lance", "phase-mine", "echo-cloak"].every((id) => pr.owns(id)), `winning unlocks ${got.join(", ")}`);
  const pre = pr.data.cars["rev-9"].presets[0];
  check(pre.weapons.join() === "null-lance,phase-mine" && pre.equipment === "echo-cloak", "the won Rev-9 comes with its own systems in preset 1");
  const back = sanitizeSave(JSON.parse(pr.exportText()));
  check(back.ownedCars.includes("rev-9") && back.owned.includes("echo-cloak"), "kept through export / import");
  const forged = JSON.parse(new Progress(null).exportText());
  forged.ownedCars.push("rev-9", "boson");
  forged.owned.push("null-lance");
  const fs = sanitizeSave(forged);
  check(!fs.ownedCars.includes("rev-9") && !fs.ownedCars.includes("boson") && !fs.owned.includes("null-lance"), "a save that lists them without earning them loses them");
}

console.log("\nBoson: complete every tutorial lesson");
{
  const pr = new Progress(null);
  let unlocked = false;
  LESSONS.forEach((l, i) => {
    const u = pr.completeLesson(l.id);
    if (i < LESSONS.length - 1) check(!u && !pr.ownsCar("boson"), `not yet after ${i + 1} / ${LESSONS.length}`);
    else unlocked = u;
  });
  check(unlocked && pr.ownsCar("boson"), "unlocked by the last lesson");
  check(pr.completeLesson(LESSONS[0].id) === false, "replaying a lesson does not announce it again");
}

console.log("\nFree Play: choose the opponents");
{
  const base = { carId: "razorvolt", trackId: "neon-circuit", mode: "battleRace", laps: 3, difficulty: "standard", opponents: 5, field: "pick", personality: "tactical", rivalTech: "stock" };
  const r1 = freePlayRivals({ ...base, lineup: ["rival:cipher", "car:goldveil", "random", "rival:riot", "random"] });
  check(r1.length === 5, "five opponents");
  check(r1[0].name === "Cipher" && r1[0].carId === "quantumis" && r1[3].name === "Riot", "named rivals come with their own car");
  check(r1[1].carId === "goldveil", "a chosen car is used");
  const cars = r1.map((r) => r.carId);
  check(new Set(cars).size === cars.length, `no two opponents share a car (${cars.join(", ")})`);
  check(!cars.includes("razorvolt"), "random slots avoid the player's car");
  const r2 = freePlayRivals({ ...base, opponents: 3, lineup: ["rival:blitz", "car:razorvolt", "car:quantumis"] });
  check(r2[0].carId === "razorvolt" && r2[1].carId === "razorvolt", "the player's car may be shared (Blitz and a Razorvolt alongside a Razorvolt player)");
  const r3 = freePlayRivals({ ...base, opponents: 3, lineup: ["rival:cipher", "car:quantumis", "rival:cipher"] });
  const c3 = r3.map((r) => r.carId);
  check(new Set(c3).size === 3 && r3.filter((r) => r.name === "Cipher").length === 1, `clashing picks are replaced (${r3.map((r) => r.name + "/" + r.carId).join(", ")})`);
  const r4 = freePlayRivals({ ...base, opponents: 2, lineup: ["car:rev-9", "rival:rev9"] });
  check(r4[0].carId === "rev-9" && r4[0].loadout.equipment === "echo-cloak" && r4[1].carId !== "rev-9", "a Rev-9 pick brings its own systems; a second Rev-9 is replaced");
  const race = new Race({ trackId: "neon-circuit", laps: 1, playerCarId: "razorvolt", rivals: r1 });
  check(race.vehicles.length === 6, "the lineup races");
}

console.log("\nRev-9 duel runs to a result");
{
  const e = getEvent("s-rev9");
  const cfg = eventConfig(e, "razorvolt", GEN, stockUpgrades());
  const race = new Race({ ...cfg, autopilot: true });
  let n = 0, thrusts = 0, lances = 0, cloaks = 0, mines = 0;
  while (race.state !== "finished" && n < secs(e.battle.seconds + 10)) {
    race.step(SIM_DT, null);
    n++;
    const ev = race.combat.events;
    thrusts += ev.thrusts.length;
    lances += ev.shots.filter((s) => s.weapon.id === "null-lance").length;
    cloaks += ev.equipment.filter((q) => q.def.id === "echo-cloak").length;
    mines += ev.deploys.filter((h) => h.def.id === "phase-mine").length;
  }
  check(race.state === "finished", `finished after ${(n * SIM_DT).toFixed(0)} s`);
  console.log(`       takedowns: ${race.vehicles.map((v) => `${v.driverName} ${v.combat.takedowns}`).join(", ")} · Rev-9 thrusts ${thrusts}, lances ${lances}, cloaks ${cloaks}`);
  check(thrusts > 0 && lances > 0 && cloaks > 0, "the Rev-9 uses its thrusters, Null Lance and Echo Cloak");
  check(mines <= Math.ceil(e.battle.seconds / 10) && mines < lances, `Phase Mines are a trick, not its main weapon (${mines} mines, ${lances} lance shots)`);
}

console.log(failures === 0 ? "\nALL RELIC CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
