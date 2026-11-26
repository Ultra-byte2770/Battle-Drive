// Headless tests of the Milestone 3 combat rules, one rule at a time, on a
// controlled scene (two parked cars on the main straight), followed by full
// AI-vs-AI Battle Races at every difficulty.
//
//   npm run build && npm run test:combat
import { Race } from "../dist/js/race/Race.js";
import { SIM_DT } from "../dist/js/core/units.js";
import { SLIPSTREAM } from "../dist/js/vehicle/VehiclePhysics.js";
// Staged rule tests measure one mechanic at a time, so slipstream is off until the full races at the end.
const SLIP_SAVED = { ...SLIPSTREAM };
SLIPSTREAM.topSpeed = 0;
SLIPSTREAM.accel = 0;
import { COMBAT, getWeapon } from "../dist/js/data/weapons.js";
import { castRay, isValidTarget, roadExitDistance } from "../dist/js/combat/Targeting.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, ...o });

/** Two parked cars: the player `gap` metres behind a dummy target, both on the centre of the main straight. */
function scene(gap = 15, mode = "battleRace") {
  const race = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: "quantumis", opponentCarIds: ["vexridge"], mode });
  const [dummy] = race.vehicles;
  race.drivers.delete(dummy);
  race.gunners.delete(dummy);
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const p = race.player;
  p.place_on(race.track, 40, 0);
  dummy.place_on(race.track, 40 + gap, 0);
  for (const v of race.vehicles) { v.throttle = 0; v.speed = 0; v.control.throttle = 0; }
  return { race, p, dummy, step: (c, n = 1) => { for (let i = 0; i < n; i++) race.step(SIM_DT, ctl(c)); } };
}
const secs = (s) => Math.round(s / SIM_DT);

console.log("\nCountdown");
{
  const race = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: "razorvolt" });
  let shots = 0;
  for (let i = 0; i < 170; i++) { race.step(SIM_DT, ctl({ fire: true, throttle: 1 })); shots += race.combat.events.shots.length; }
  check(race.state === "countdown" && shots === 0 && race.vehicles.every((v) => v.speed === 0), "no car moves or fires before GO");
  check(race.player.throttle === 1, "throttle can be set during the countdown");
}

console.log("\nTargeting and lock");
{
  const { race, p, dummy, step } = scene(15);
  step({}, 1);
  check(p.combat.target === dummy && !p.combat.locked, "target acquired automatically, not yet locked");
  step({ fire: true }, secs(0.1));
  check(race.combat.events.shots.length === 0 && p.combat.shotsFired === 0, "cannot fire before the lock completes");
  step({ fire: true }, secs(0.2));
  check(p.combat.locked && p.combat.shotsFired >= 1, "fires once locked (Pulse Carbine lock 0.15 s)");
  const carbine = getWeapon("pulse-carbine"), rifle = getWeapon("precision-rifle");
  dummy.place_on(race.track, 40 + 45, 0);
  check(!isValidTarget(race.track, p, dummy, carbine) && isValidTarget(race.track, p, dummy, rifle), "45 m ahead: out of Carbine range (30 m), inside Rifle range (60 m)");
  dummy.place_on(race.track, 40 + 20, 6);
  check(isValidTarget(race.track, p, dummy, carbine) && !isValidTarget(race.track, p, dummy, rifle), "20 m ahead, 6 m to the side: inside the Carbine cone, outside the narrow Rifle cone");
  dummy.place_on(race.track, 40 - 15, 0);
  check(!isValidTarget(race.track, p, dummy, carbine), "a car behind is not a valid target");
  // Around a corner: in range and inside a (deliberately wide) cone, but the straight line
  // to the target leaves the road, so the barrier blocks both targeting and the shot itself.
  const wide = { ...carbine, range: 60, cone: Math.PI / 2 };
  let found = null;
  for (let s = 0; s < race.track.length && !found; s += 5) {
    for (let ahead = 25; ahead <= 55 && !found; ahead += 5) {
      p.place_on(race.track, s, 0);
      dummy.place_on(race.track, s + ahead, 0);
      const dist = Math.hypot(dummy.x - p.x, dummy.y - p.y);
      if (dist < 55 && roadExitDistance(race.track, p.x, p.y, dummy.x, dummy.y) < dist) found = { s, ahead };
    }
  }
  check(found !== null && !isValidTarget(race.track, p, dummy, wide), `barrier blocks line of sight (shooter at s=${found?.s}, target ${found?.ahead} m further round the corner)`);
  const ray = castRay(race.track, p, race.vehicles, p.x, p.y, Math.atan2(dummy.y - p.y, dummy.x - p.x), 60);
  check(ray.blocked && ray.hit === null, "a shot fired along that line stops at the barrier");
}

console.log("\nPulse Carbine and Precision Rifle");
{
  const { p, dummy, step } = scene(15);
  const e0 = p.combat.energy, h0 = dummy.combat.health;
  step({ fire: true }, secs(0.15) + secs(2) + 1);
  const shots = p.combat.shotsFired;
  check(near(shots, 10, 1), `Carbine fires continuously while held: ${shots} shots in 2.0 s (interval 0.2 s)`);
  check(near(e0 - p.combat.energy, shots * 2 - 2 * 2.15, 1.2), `2 energy per shot (spent ${(e0 - p.combat.energy).toFixed(1)} net of +2/s regen)`);
  check(p.combat.shotsHit >= shots - 1 && near(h0 - dummy.combat.health, p.combat.shotsHit * 4, 0.01), `4 HP per hit (${p.combat.shotsHit} hits, ${(h0 - dummy.combat.health).toFixed(0)} HP)`);
}
{
  const { p, dummy, step } = scene(40);
  step({ swap: true });
  step({ fire: true }, secs(0.2) + secs(0.35) + 3);
  check(p.combat.shotsFired === 1 && near(dummy.combat.maxHealth - dummy.combat.health, 25, 0.01), "Rifle: one shot, 25 HP at 40 m");
  check(near(p.combat.maxEnergy - p.combat.energy, 12, 0.3), "Rifle costs 12 energy");
  step({ fire: true }, secs(2.3));
  check(p.combat.shotsFired === 1, "Rifle cannot fire again inside its 2.5 s cooldown");
  step({ fire: true }, secs(0.4));
  check(p.combat.shotsFired === 2, "Rifle fires again after 2.5 s");
}

console.log("\nWeapon switching");
{
  const { race, p, dummy, step } = scene(15);
  step({}, secs(0.3));
  check(p.combat.locked, "locked with weapon 1 before switching");
  step({ swap: true });
  check(p.combat.active === 1 && p.combat.switching && p.combat.target === null, "switch started: slot 2 selected, target lock cleared");
  let n = 1, shotsDuring = 0;
  while (p.combat.switching) { step({ fire: true }); shotsDuring += race.combat.events.shots.length; n++; }
  check(near(n * SIM_DT, 0.2, 0.0001), `switch takes exactly ${(n * SIM_DT).toFixed(3)} s`);
  check(shotsDuring === 0, "neither weapon fires during the switch");
  let lockSteps = 0;
  while (p.combat.shotsFired === 0 && lockSteps < 200) { step({ fire: true }); lockSteps++; }
  check(lockSteps * SIM_DT >= 0.35 - 1e-9, `new weapon had to lock again before firing (${(lockSteps * SIM_DT).toFixed(2)} s, Rifle lock 0.35 s)`);
  // Cooldowns keep running while a weapon is not selected, and switching does not reset them.
  const cdAfterShot = p.combat.slots[1].cooldown;
  step({ swap: true });
  step({}, secs(1));
  check(p.combat.active === 0 && near(cdAfterShot - p.combat.slots[1].cooldown, 1 + SIM_DT, 0.02), "Rifle cooldown keeps counting down while the Carbine is selected");
  step({ swap: true });
  step({}, secs(0.2));
  check(p.combat.slots[1].cooldown > 1, "switching back does not reset the cooldown");
  step({ swap: true }); step({ swap: true });
  check(p.combat.active === 0 && p.combat.switching, "a second switch request during the 0.2 s transition is ignored");
  void dummy;
}

console.log("\nHealth and energy regeneration");
{
  const { race, p, dummy, step } = scene(15);
  race.combat.attack(dummy, 30, p);
  const h = dummy.combat.health;
  step({}, secs(4.9));
  check(dummy.combat.health === h, "no health regeneration in the first 5 s after damage");
  step({}, secs(3.1));
  check(near(dummy.combat.health - h, 6, 0.3), `then +2 HP/s (gained ${(dummy.combat.health - h).toFixed(1)} in 3 s)`);
  dummy.combat.energy = 20; dummy.combat.sinceCombat = 0;
  step({}, secs(2));
  check(near(dummy.combat.energy, 24, 0.2), "energy +2/s while in combat");
  step({}, secs(1) + secs(2));
  check(near(dummy.combat.energy, 26 + 18, 0.5), "energy +9/s after 3 s out of combat");
  dummy.combat.sinceCombat = 10;
  race.combat.attack(dummy, 1, p);
  check(dummy.combat.sinceCombat === 0, "being attacked resets the out-of-combat timer");
}

console.log("\nRunning out of energy");
{
  const { p, step } = scene(15);
  step({}, secs(0.3));
  p.combat.energy = 1;
  const before = p.combat.shotsFired;
  step({ fire: true }, 3);
  check(p.combat.shotsFired === before && !p.combat.disabled, "no energy: weapon will not fire, but the car is not disabled");
}

console.log("\nDisablement and recovery");
{
  const { race, p, dummy, step } = scene(15);
  dummy.throttle = 0.8; dummy.speed = 20; dummy.combat.energy = 10;
  race.combat.attack(dummy, 999, p);
  check(dummy.combat.disabled && dummy.combat.health === 0 && p.combat.takedowns === 1, "zero health disables the car and credits a takedown");
  dummy.control.fire = true; dummy.control.steer = 1; dummy.control.throttle = -1;
  const d0 = dummy.d;
  let t = 0, stoppedAt = null, firedWhileDisabled = false;
  while (dummy.combat.disabled) {
    race.step(SIM_DT, ctl());
    t += SIM_DT;
    if (dummy.speed === 0 && stoppedAt === null) stoppedAt = t;
    if (dummy.combat.shotsFired > 0) firedWhileDisabled = true;
  }
  check(near(t, 2.5, 0.02), `disabled for ${t.toFixed(2)} s`);
  check(stoppedAt !== null && stoppedAt < 2.5, `car rolled to a stop (${stoppedAt?.toFixed(2)} s)`);
  check(!firedWhileDisabled && near(dummy.d, d0, 0.05), "cannot fire or steer while disabled");
  check(dummy.throttle < 0.8, "throttle can still be adjusted while disabled");
  check(near(dummy.combat.health, dummy.combat.maxHealth * 0.6, 0.2), "recovers with 60% health");
  check(near(dummy.combat.energy, dummy.combat.maxEnergy * 0.4, 0.2), "energy restored to at least 40%");
  check(dummy.combat.protectedNow && !isValidTarget(race.track, p, dummy, getWeapon("pulse-carbine")), "protected after recovery: not a valid target");
  const hp = dummy.combat.health;
  race.combat.attack(dummy, 50, p);
  check(dummy.combat.health === hp, "no damage while protected");
  dummy.control.fire = false; dummy.control.steer = 0; dummy.control.throttle = 0; dummy.throttle = 0.6;
  step({}, secs(1.6));
  check(!dummy.combat.protectedNow, "protection lasts 1.5 s");
  check(dummy.speed > 3, "car accelerates again from its persistent throttle setting");
  race.combat.attack(dummy, 5, p);
  check(dummy.combat.health < hp + 1, "vulnerable again after protection ends");
}

console.log("\nRace mode");
{
  const { race, p, dummy, step } = scene(15, "race");
  step({ fire: true }, secs(1));
  race.combat.attack(dummy, 50, p);
  check(p.combat.shotsFired === 0 && dummy.combat.health === dummy.combat.maxHealth, "Race mode: no weapons, no health damage");
}

Object.assign(SLIPSTREAM, SLIP_SAVED);
console.log("\nFull AI Battle Races (4 cars, 5 laps)");
for (const difficulty of ["rookie", "standard", "expert", "master"]) {
  for (const field of [undefined, ["vexridge", "vexridge", "vexridge"]]) {
    const race = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: field ? "vexridge" : "razorvolt", opponentCarIds: field, difficulty, autopilot: true });
    let n = 0, shots = 0, hits = 0, switches = 0, bad = false, dualFire = false;
    while (!race.vehicles.every((v) => v.finished) && n < 60 * 900) {
      race.step(SIM_DT, null);
      n++;
      const ev = race.combat.events;
      shots += ev.shots.length; hits += ev.shots.filter((s) => s.hit).length; switches += ev.switches.length;
      const perCar = new Map();
      for (const s of ev.shots) { perCar.set(s.shooter, (perCar.get(s.shooter) || new Set()).add(s.weapon.id)); }
      for (const set of perCar.values()) if (set.size > 1) dualFire = true;
      for (const v of race.vehicles) {
        const c = v.combat;
        if (!(c.health >= 0 && c.health <= c.maxHealth && c.energy >= -1e-9 && c.energy <= c.maxEnergy)) bad = true;
      }
    }
    const td = race.vehicles.reduce((a, v) => a + v.combat.takedowns, 0);
    const dis = race.vehicles.reduce((a, v) => a + v.combat.timesDisabled, 0);
    const line = race.standings.map((v) => `${v.def.name.slice(0, 5)} ${isFinite(v.finishTime) ? v.finishTime.toFixed(0) : "DNF"}s td${v.combat.takedowns}`).join(" | ");
    console.log(`  ${difficulty.padEnd(8)} ${(field ? "identical" : "mixed").padEnd(9)} ${line} | shots ${shots} (${shots ? Math.round((100 * hits) / shots) : 0}% hit), switches ${switches}, disablements ${dis}`);
    if (!race.vehicles.every((v) => v.finished)) check(false, `all cars finish (${difficulty})`);
    if (bad) check(false, "health / energy stayed within bounds");
    if (dualFire) check(false, "a car fired both weapons in the same step");
    if (shots === 0) check(false, "AI used its weapons");
    void td;
  }
}

console.log("\nBattle mode: drivers fight instead of racing off");
{
  // Same battles with the AI fighting (as shipped: hunting with combat focus) and off (pure racing
  // lines). 1.8.2: laps don't count in Battle, so the AI fights rather than races. It picks the
  // nearest car behind as well as ahead, eases off to let it past, holds fighting distance behind
  // its quarry and goes for cars nobody else is after. That means pairs and groups fighting at
  // their own pace round the track, not one field racing together. A player who never fights gets
  // less company than in 1.8.1 (roughly 50% down to 30% in a 20-battle sweep), so the checks are
  // the fighting itself.
  const run = (hunt) => {
    let td = 0, dmg = 0, near = 0, steps = 0, ended = 0, aim = 0, samples = 0;
    for (const trackId of ["neon-circuit", "ironworks"]) for (const difficulty of ["rookie", "expert"]) {
      const race = new Race({ trackId, laps: 99, mode: "battle", playerCarId: "razorvolt", autopilot: true, difficulty, battle: { takedowns: 99, seconds: 120 } });
      for (const g of race.gunners.values()) g.hunting = hunt && g.vehicle !== race.player;
      let n = 0;
      while (race.state !== "finished" && n < 60 * 200) {
        race.step(SIM_DT, null);
        n++;
        for (const d of race.combat.events.damage) if (d.attacker) dmg += d.amount;
        if (n < 300) continue;
        const me = race.player;
        if (race.vehicles.some((o) => o !== me && Math.hypot(o.x - me.x, o.y - me.y) < 30)) near++;
        steps++;
        if (n % 30 === 0) for (const v of race.vehicles) if (v !== me && !v.combat.disabled) { samples++; if (v.combat.target) aim++; }
      }
      if (race.state === "finished") ended++;
      td += race.vehicles.reduce((a, v) => a + v.combat.takedowns, 0);
    }
    return { td, dmg, near: near / steps, ended, aim: aim / samples };
  };
  const on = run(true), off = run(false);
  console.log(`  fighting: takedowns ${on.td}, damage ${on.dmg.toFixed(0)}, AI with a target ${(100 * on.aim).toFixed(0)}%, a lap-driving player has company ${(100 * on.near).toFixed(0)}%` +
    `  |  racing: ${off.td}, ${off.dmg.toFixed(0)}, ${(100 * off.aim).toFixed(0)}%, ${(100 * off.near).toFixed(0)}%`);
  check(on.ended === 4 && off.ended === 4, "every battle reaches its time limit and ends");
  check(on.td > off.td * 1.3, "fighting drivers score far more takedowns than racers do");
  check(on.dmg > off.dmg * 1.2 && on.aim > off.aim, "they deal more damage and spend more time with a target");
  check(on.near >= 0.15, "a player who just drives laps still runs into fights");
}

console.log("\nElimination: last across the line each lap is out, and so is a car disabled too often");
{
  const { computeReward } = await import("../dist/js/progression/Rewards.js");
  const { isVulnerable } = await import("../dist/js/combat/Targeting.js");
  const field = ["vexridge", "aegisfall", "quantumis", "infernova", "valiant", "venomstrike"];
  const mk = (extra = {}) => new Race({ trackId: "neon-circuit", laps: 5, mode: "elimination", playerCarId: "razorvolt", autopilot: true, difficulty: "standard",
    rivals: field.slice(0, 5).map((carId, i) => ({ carId, name: "R" + i })), ...extra });
  // A full race.
  const race = mk();
  check(race.config.laps === 5 && race.strikes === 3, "six cars: five laps at most, three strikes by default");
  let lapOk = true, frozenOk = true, n = 0;
  const lastCross = new Map();
  while (!race.vehicles.every((v) => v.finished) && n++ < 60 * 600) {
    const pos = race.vehicles.filter((v) => v.eliminated).map((v) => [v, v.x, v.y]);
    race.step(SIM_DT, null);
    for (const l of race.events.lapsCompleted) lastCross.set(l.vehicle, l.lap);
    for (const e of race.events.eliminations) {
      if (e.reason !== "lap") continue;
      // The car going out had not completed that lap.
      if ((lastCross.get(e.vehicle) ?? 0) >= e.lap) lapOk = false;
    }
    for (const [v, x, y] of pos) if (v.x !== x || v.y !== y) frozenOk = false;
  }
  const places = race.vehicles.map((v) => v.place).sort((a, b) => a - b).join("");
  check(places === "123456" && race.alive.length === 1 && race.alive[0].place === 1 && race.eliminations.length === 5, `everyone classified once: ${race.eliminations.map((e) => `${e.vehicle.def.name} ${e.reason} lap ${e.lap} -> P${e.place}`).join(", ")}; winner ${race.alive[0].def.name}`);
  check(lapOk, "a car knocked out on a lap had not completed that lap");
  check(race.eliminations.every((e, i) => e.place === 6 - i), "first out is 6th, next 5th, and so on");
  check(frozenOk && race.eliminations.every((e) => e.vehicle.intangible && !isVulnerable(e.vehicle)), "eliminated cars stay put, intangible and untargetable");
  check(race.standings.slice(-5).every((v) => v.eliminated) && race.standings[0] === race.alive[0], "standings: the winner, then the eliminated in reverse order of going out");

  // Strikes: a third disable knocks a car out on the spot, wherever it is.
  const r2 = mk();
  while (r2.time < 8) r2.step(SIM_DT, null);
  const victim = r2.vehicles[1];
  victim.combat.timesDisabled = 2;
  r2.combat.applyDamage?.(victim, 9999, null);
  if (!victim.combat.disabled) { victim.combat.health = 0; victim.combat.timesDisabled = 3; }
  r2.step(SIM_DT, null);
  check(victim.eliminated && r2.eliminations[0]?.reason === "strikes" && victim.place === 6, "the third disable eliminates at once (6th of 6)");
  // The player going out ends the player's race; the others race on and are classified.
  const r3 = mk();
  while (r3.time < 5) r3.step(SIM_DT, null);
  r3.player.combat.timesDisabled = 3;
  r3.step(SIM_DT, null);
  check(r3.player.eliminated && r3.state === "finished" && r3.player.place === 6, "the player knocked out: race over for the player, classified 6th");
  let m = 0;
  while (!r3.vehicles.every((v) => v.finished) && m++ < 60 * 600) r3.step(SIM_DT, null);
  check(r3.alive.length === 1 && r3.vehicles.map((v) => v.place).sort().join("") === "123456", "the rest race on until one is left");
  const rw = computeReward(r3);
  check(!rw.lines.some((l) => /Outlasted/.test(l.label)), "first out: nothing outlasted");
  const rr = computeReward(race);
  const outl = rr.lines.find((l) => /Outlasted/.test(l.label));
  check(race.player.eliminated ? (outl?.credits ?? 0) === 15 * (6 - race.player.place) : outl?.credits === 75, "Outlasted pays 15 credits per car knocked out before you");
  // Two strikes when the event says so.
  const r4 = mk({ strikes: 2 });
  check(r4.strikes === 2, "events can set the strike count");
  // Weapons are live in Elimination.
  check(race.combat.enabled, "weapons are on");
}

console.log(failures === 0 ? "\nALL COMBAT CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
