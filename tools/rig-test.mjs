// Headless tests for v1.6: stronger Gravity Well and Displacement Pulse, the Rho (Demolition
// trait, Ember Veil, unlock rule) and the Freewheel supertruck (three Neutron weapons on the
// cab, the Grav-Tow on the trailer, built-in loadout, purchase and save rules).
//
//   npm run build && node tools/rig-test.mjs
import { Race } from "../dist/js/race/Race.js";
import { Vehicle } from "../dist/js/vehicle/Vehicle.js";
import { SIM_DT } from "../dist/js/core/units.js";
import { SLIPSTREAM } from "../dist/js/vehicle/VehiclePhysics.js";
SLIPSTREAM.topSpeed = 0;
SLIPSTREAM.accel = 0;
import { getWeapon } from "../dist/js/data/weapons.js";
import { getEquipment, isCompatible, carLoadouts } from "../dist/js/data/equipment.js";
import { CARS, getCar, PLAYER_CARS } from "../dist/js/data/cars.js";
import { Progress, sanitizeSave } from "../dist/js/progression/Save.js";
import { CAR_PRICES, ALL_ITEMS } from "../dist/js/progression/Economy.js";
import { DEMOLITION, EMBER_VEIL, TOW_THROW } from "../dist/js/combat/CombatSystem.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, thrust: 0, select: -1, ...o });
const secs = (s) => Math.round(s / SIM_DT);
const L = (w0, w1, eq = null) => ({ weapons: [w0, w1], equipment: eq });
const GEN = L("pulse-carbine", "precision-rifle");

/** A race with the AI switched off; dummies placed at [s offset, d] from the player. */
function scene(playerCar, playerLoadout, positions = [[15, 0]], { speed = 0, dummyCars = null, dummyLoadout = GEN, track = "velocity-run" } = {}) {
  const race = new Race({ trackId: track, laps: 5, playerCarId: playerCar, opponentCarIds: positions.map((_, i) => dummyCars?.[i] ?? "vexridge"), playerLoadout, rivalLoadouts: [dummyLoadout], mode: "battleRace" });
  const dummies = race.vehicles.filter((v) => !v.isPlayer);
  for (const d of dummies) { race.drivers.delete(d); race.gunners.delete(d); }
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const p = race.player, S0 = 200;
  p.place_on(race.track, S0, 0);
  dummies.forEach((d, i) => d.place_on(race.track, S0 + positions[i][0], positions[i][1]));
  for (const v of race.vehicles) {
    v.speed = speed; v.throttle = speed / v.stats.topSpeed; v.control.throttle = 0;
    v.combat.target = null; v.combat.lock = 0; v.combat.protectTimer = 0; v.combat.ghost = false;
  }
  const step = (c, n = 1) => { for (let i = 0; i < n; i++) race.step(SIM_DT, ctl(c)); };
  const lost = (d) => d.combat.maxHealth - d.combat.health;
  return { race, p, dummies, d: dummies[0], step, lost };
}

console.log("\nGravity Well and Displacement Pulse: much stronger");
{
  const a = scene("quantumis", L("displacement-pulse", "pulse-carbine"), [[0, 3.6]]);
  a.d.place_on(a.race.track, a.p.s + 1, 3.2);
  const d0 = a.d.d;
  a.step({ fire: true }, 1);
  a.step({}, secs(1.5));
  check(a.d.d - d0 > 3 || a.race.events.wallHits.length > 0 || Math.abs(a.d.d) >= a.d.lateralLimit(a.race.track) - 0.05, `Displacement Pulse throws a car well across the road (${(a.d.d - d0).toFixed(1)} m, to the barrier)`);
  const b = scene("quantumis", L("displacement-pulse", "pulse-carbine"), [[1, 1]]);
  b.d.place_on(b.race.track, b.p.s + 1, 1.2);
  const e0 = b.d.d;
  b.step({ fire: true }, 1);
  b.step({}, secs(1.5));
  check(b.d.d - e0 > 4.5, `from mid-road it moves the car ${(b.d.d - e0).toFixed(1)} m (was about 2 m)`);
  check(getWeapon("gravity-well").field.pull >= 25 && getWeapon("displacement-pulse").shove >= 15, "pull 11 → 30, shove 7.5 → 17");
  // Gravity Well: a car driving past a field is dragged into it.
  const g = scene("quantumis", L("gravity-well", "pulse-carbine"), [[30, -4.5]], { speed: 0 });
  const f = { owner: g.p, x: 0, y: 0, radius: 11, pull: getWeapon("gravity-well").field.pull, life: 4, max: 4, level: 0 };
  g.d.place_on(g.race.track, g.p.s + 30, -4.5);
  const fieldAt = { s: g.p.s + 30, d: 3 };
  const tmp = new Vehicle(99, getCar("vexridge"), "x", false, GEN);
  tmp.place_on(g.race.track, fieldAt.s, fieldAt.d);
  f.x = tmp.x; f.y = tmp.y;
  g.race.combat.fields.push(f);
  const gd0 = g.d.d;
  g.step({}, secs(1.5));
  check(g.d.d - gd0 > 2.5, `Gravity Well drags a car ${(g.d.d - gd0).toFixed(1)} m towards its centre in 1.5 s`);
}

console.log("\nRho: Demolition trait");
{
  const rho = getCar("rho");
  check(rho.special === "relic" && rho.trait?.id === "demolition", "Rho is a Relic with the Demolition trait");
  check(rho.ownLoadout.weapons.join() === "proximity-mine,rocket-launcher" && rho.ownLoadout.equipment === "ember-veil", "its own build: Proximity Mine, Rocket Launcher, Ember Veil");
  check(carLoadouts(rho)[0] === rho.ownLoadout, "AI drivers of the Rho use that build");
  const mine = getWeapon("proximity-mine");
  for (const [owner, expect] of [["rho", mine.damage * DEMOLITION.mineDamage], ["vexridge", mine.damage]]) {
    const a = scene(owner, L("proximity-mine", "rocket-launcher", "ember-veil"), [[40, 0]]);
    a.race.combat.explode(a.d.x, a.d.y, mine, a.p, 0);
    check(Math.abs(a.lost(a.d) - expect) < 0.5, `${getCar(owner).name}'s mine at point blank: ${a.lost(a.d).toFixed(1)} damage (expected ${expect.toFixed(1)})`);
  }
  const rocket = getWeapon("rocket-launcher");
  for (const [victim, expect] of [["rho", rocket.damage * DEMOLITION.blastTaken], ["vexridge", rocket.damage]]) {
    const a = scene("razorvolt", GEN, [[40, 0]], { dummyCars: [victim], dummyLoadout: L("proximity-mine", "rocket-launcher") });
    a.race.combat.explode(a.d.x, a.d.y, rocket, a.p, 0);
    check(Math.abs(a.lost(a.d) - expect) < 0.5, `a rocket hitting a ${getCar(victim).name}: ${a.lost(a.d).toFixed(1)} damage (expected ${expect.toFixed(1)})`);
  }
  const a = scene("rho", L("proximity-mine", "rocket-launcher"), [[40, 0]]);
  a.race.combat.attack(a.d, 20, a.p);
  check(Math.abs(a.lost(a.d) - 20) < 1e-6, "ordinary damage is unchanged");
}

console.log("\nEmber Veil");
{
  const veil = getEquipment("ember-veil");
  check(veil.manufacturer === "relic" && veil.energy >= 40, `a Relic item with a high energy cost (${veil.energy})`);
  const a = scene("rho", L("proximity-mine", "rocket-launcher", "ember-veil"), [[6, 1], [30, 0]], { speed: 20 });
  const [near, far] = a.dummies;
  const e0 = a.p.combat.energy;
  a.step({ equipment: true }, 1);
  check(Math.abs(e0 - a.p.combat.energy - veil.energy) < 1, `costs ${veil.energy} energy on the Rho`);
  a.step({}, secs(2));
  check(a.lost(near) > EMBER_VEIL.dps * 1.5 && a.lost(far) === 0, `burns the car alongside (${a.lost(near).toFixed(0)} HP in 2 s), not the one 30 m away`);
  check(near.combat.status.has("slow") && near.combat.status.has("jam") && near.combat.target === null, "the nearby car is slowed and jammed");
  check(!far.combat.status.has("jam"), "the far car is not");
  a.step({}, secs(3));
  check(!a.p.combat.status.has("veil"), `it lasts ${veil.duration} s`);
  const b = new Vehicle(0, getCar("razorvolt"), "x", false, L("pulse-carbine", "precision-rifle", "ember-veil"));
  check(b.combat.equip.def.energy === veil.energy * 2, "double energy on a non-Relic car");
}

console.log("\nRho unlock: an explosive takedown in the Boson");
{
  const a = scene("boson", L("rocket-launcher", "pulse-carbine"), [[40, 0]]);
  a.d.combat.health = 5;
  a.race.combat.clearEvents();
  a.race.combat.explode(a.d.x, a.d.y, getWeapon("rocket-launcher"), a.p, 0);
  const t = a.race.combat.events.takedowns[0];
  check(!!t && t.explosive && t.attacker === a.p, "the takedown event says the final blow was an explosion");
  const b = scene("boson", L("rocket-launcher", "pulse-carbine"), [[40, 0]]);
  b.d.combat.health = 5;
  b.race.combat.clearEvents();
  b.race.combat.attack(b.d, 10, b.p);
  check(b.race.combat.events.takedowns[0]?.explosive === false, "an ordinary hit is not explosive");
  const pr = new Progress(null);
  pr.data.owned.push("proximity-mine", "rocket-launcher");
  check(!pr.ownsCar("rho") && !pr.owns("ember-veil"), "locked at the start");
  check(pr.earnRho() === true && pr.ownsCar("rho") && pr.owns("ember-veil"), "earning it unlocks the Rho and the Ember Veil");
  const p0 = pr.data.cars.rho.presets[0];
  check(p0.weapons.join() === "proximity-mine,rocket-launcher" && p0.equipment === "ember-veil", "with its build in preset 1 (when the player owns those weapons)");
  check(pr.earnRho() === false, "only once");
  const back = sanitizeSave(JSON.parse(pr.exportText()));
  check(back.rhoEarned && back.ownedCars.includes("rho") && back.owned.includes("ember-veil"), "kept through export / import");
  const forged = JSON.parse(new Progress(null).exportText());
  forged.ownedCars.push("rho");
  forged.owned.push("ember-veil");
  const fs = sanitizeSave(forged);
  check(!fs.ownedCars.includes("rho") && !fs.owned.includes("ember-veil"), "a save that lists them without earning them loses them");
}

console.log("\nFreewheel: a supertruck with built-in systems");
const truckDef = getCar("freewheel");
{
  check(!!truckDef.supertruck && truckDef.manufacturer === "independent" && CAR_PRICES.freewheel > 0, `an Independent supertruck for sale (${CAR_PRICES.freewheel} cr)`);
  check(PLAYER_CARS().includes(truckDef), "shown among the player's cars");
  const v = new Vehicle(0, truckDef, "x", false, GEN);
  check(v.combat.slots.map((s) => s.def.id).join() === "neutron-blast,neutron-stream,neutron-ray" && v.combat.equip.def.id === "grav-tow", "three cab weapons and the Grav-Tow, whatever loadout is passed");
  const items = ["neutron-blast", "neutron-stream", "neutron-ray", "grav-tow"];
  check(CARS.every((c) => items.every((id) => !isCompatible(ALL_ITEMS.find((i) => i.id === id), c.manufacturer))), "its systems fit no other car, not even a Relic");
  const pr = new Progress(null);
  pr.data.credits = 10000;
  check(pr.buyCar("freewheel") === null && items.every((id) => pr.owns(id)), "buying it brings its systems (upgradeable like any item)");
  check(pr.upgradeItem("neutron-stream") === null && pr.itemLevel("neutron-stream") === 2, "they can be upgraded");
  const lo = pr.loadoutFor("freewheel");
  check(lo.levels["neutron-stream"] === 2, "the upgrade level goes with it into a race");
  const back = sanitizeSave(JSON.parse(pr.exportText()));
  check(items.every((id) => back.owned.includes(id)), "kept through export / import");
  const forged = JSON.parse(new Progress(null).exportText());
  forged.owned.push(...items);
  check(!items.some((id) => sanitizeSave(forged).owned.includes(id)), "without the truck, the systems are dropped");
}

console.log("\nFreewheel: weapon selection");
{
  const a = scene("freewheel", GEN, [[60, 0]]);
  const c = a.p.combat;
  a.step({ select: 2 }, 1);
  a.step({}, secs(0.3));
  check(c.active === 2, "1 / 2 / 3 select a cab weapon directly (3 → Neutron Ray)");
  a.step({ swap: true }, 1);
  a.step({}, secs(0.3));
  check(c.active === 0, "the switch key cycles through all three (3 → 1)");
}

console.log("\nNeutron Blast: everything in front, nothing behind");
{
  const a = scene("freewheel", GEN, [[9, 0], [10, 2.5], [-9, 0], [30, 0]]);
  const [front, frontSide, behind, far] = a.dummies;
  a.step({ select: 0 }, 1);
  a.step({}, secs(0.3));
  const def = getWeapon("neutron-blast");
  a.step({ fire: true }, 1);
  check(Math.abs(a.lost(front) - def.damage) < 0.5 && Math.abs(a.lost(frontSide) - def.damage) < 0.5, `both cars in front take ${def.damage}`);
  check(a.lost(behind) === 0 && a.lost(far) === 0, "the car behind and the one out of range are untouched");
  const s0 = front.s;
  a.step({}, secs(0.5));
  check(a.race.track.delta(s0, front.s) > 0.5 || front.speed > 3, "and they are thrown forward");
}

console.log("\nNeutron Stream: continuous, first car only");
{
  const a = scene("freewheel", GEN, [[14, 0], [22, 0]]);
  const [first, second] = a.dummies;
  a.step({ select: 1 }, 1);
  a.step({}, secs(0.3));
  const def = getWeapon("neutron-stream");
  const e0 = a.p.combat.energy;
  a.step({ fire: true }, secs(1));
  check(Math.abs(a.lost(first) - def.damage) < 2, `${a.lost(first).toFixed(1)} damage in one second (${def.damage}/s)`);
  check(a.lost(second) === 0, "the car behind it is shielded by the first");
  check(Math.abs(e0 - a.p.combat.energy - def.energy) < 3, `about ${def.energy} energy per second`);
  check(!!a.p.combat.stream, "the beam is live while the trigger is held");
  a.step({}, 1);
  check(a.p.combat.stream === null, "and stops when it is released");
}

console.log("\nNeutron Ray: charge, then disable anything");
{
  const a = scene("freewheel", GEN, [[30, 0]], { dummyCars: ["aegisfall"] });
  const t = a.d;
  t.combat.shield = t.combat.shieldMax = 200;
  t.combat.shieldTimer = 30;
  a.step({ select: 2 }, 1);
  a.step({}, secs(0.3));
  const def = getWeapon("neutron-ray");
  a.step({ fire: true }, secs(def.chargeTime - 0.3));
  check(!t.combat.disabled && a.p.combat.rayCharge > 0, "nothing happens while it charges");
  a.step({ fire: false }, 1);
  check(a.p.combat.rayCharge === 0, "letting go early loses the charge");
  a.step({ fire: true }, secs(def.chargeTime + 0.1));
  check(t.combat.disabled, `fully charged, it disables a shielded ${t.def.name} outright`);
  check(t.combat.shield === 200 || t.combat.shield === 0, "straight through the shield");
  const slot = a.p.combat.slots[2];
  check(slot.cooldown > def.interval - 1, `then a ${def.interval} s cooldown`);
}

console.log("\nGrav-Tow");
{
  const def = getEquipment("grav-tow");
  const a = scene("freewheel", GEN, [[-8, 0.3], [-40, 0]], { speed: 25, dummyCars: ["vexridge", "razorvolt"] });
  const [victim, shooter] = a.dummies;
  victim.place_on(a.race.track, a.p.s - (a.p.halfLength + victim.halfLength + 1.5), 0.3);
  a.step({ equipment: true }, 1);
  check(a.p.combat.towing === victim && victim.combat.towedBy === a.p, "catches the car directly behind the trailer");
  victim.control.fire = true;
  victim.control.equipment = true;
  a.step({ throttle: 0.3 }, secs(1));
  check(victim.combat.shotsFired === 0, "the towed car cannot fire");
  const gap = a.race.track.delta(victim.s, a.p.s) - a.p.halfLength - victim.halfLength;
  check(gap > 0 && gap < 1.5 && Math.abs(victim.d - a.p.d) < 0.3, `it rides right behind the trailer (${gap.toFixed(2)} m)`);
  // A shot from behind hits the towed car, not the truck.
  shooter.place_on(a.race.track, victim.s - 15, a.p.d);
  const h0 = a.p.combat.health, v0 = victim.combat.health;
  a.race.combat["fireHitscan"](shooter, getWeapon("precision-rifle"), a.p);
  check(a.p.combat.health === h0 && victim.combat.health < v0, "fire from behind hits the towed car: a shield for the truck");
  a.race.events.wallHits.length = 0;
  let wallHit = null;
  for (let i = 0; i < secs(def.duration + 3); i++) {
    a.step({ throttle: 0.3 }, 1);
    const w = a.race.events.wallHits.find((h) => h.vehicle === victim);
    if (w && !wallHit) wallHit = { impact: w.impact, hp: victim.combat.health };
    if (i === secs(def.duration - 2)) check(victim.combat.towedBy === a.p, "still held near the end of the ten seconds");
  }
  check(!victim.combat.towedBy, `released after ${def.duration} s`);
  check(!!wallHit && wallHit.impact > 8, `then thrown into the wall (impact ${wallHit?.impact.toFixed(1)} m/s)`);
}
{
  // Triple impact damage from the throw, compared with the same wall hit without it.
  const a = scene("freewheel", GEN, [[-40, 0]]);
  const v = a.d;
  const hit = { vehicle: v, x: v.x, y: v.y, impact: 12 };
  const h0 = v.combat.health;
  a.race.combat.collisionDamage([], [hit]);
  const plain = h0 - v.combat.health;
  v.combat.health = h0;
  v.combat.thrownTimer = 1;
  a.race.combat.collisionDamage([], [hit]);
  const thrown = h0 - v.combat.health;
  check(plain > 0 && Math.abs(thrown - plain * TOW_THROW.damage) < 0.01, `a thrown car takes triple wall damage (${thrown.toFixed(1)} vs ${plain.toFixed(1)})`);
}
{
  const a = scene("freewheel", GEN, [[-8, 0.3]], { speed: 20, dummyCars: ["freewheel"] });
  a.d.place_on(a.race.track, a.p.s - (a.p.halfLength + a.d.halfLength + 1.5), 0.3);
  a.step({ equipment: true }, 1);
  check(!a.p.combat.towing, "another supertruck cannot be towed");
  const b = scene("freewheel", GEN, [[-8, 4]], { speed: 20 });
  b.d.place_on(b.race.track, b.p.s - (b.p.halfLength + b.d.halfLength + 1.5), 4);
  const e0 = b.p.combat.energy;
  b.step({ equipment: true }, 1);
  check(!b.p.combat.towing && Math.abs(b.p.combat.energy - e0) < 1, "a car off to the side is not caught, and nothing is spent");
  const c = scene("freewheel", GEN, [[-8, 0]], { speed: 20 });
  c.d.place_on(c.race.track, c.p.s - (c.p.halfLength + c.d.halfLength + 1.5), 0);
  c.step({ equipment: true }, 1);
  c.p.combat.health = 1;
  c.race.combat.attack(c.p, 50, null);
  c.step({}, 1);
  check(!c.d.combat.towedBy && c.d.combat.thrownTimer === 0, "if the truck is disabled the car is simply let go");
}

console.log("\nFreewheel in races");
{
  const t0 = Date.now();
  const tally = {};
  for (const mode of ["battleRace", "battle"]) {
    const race = new Race({ trackId: "neon-circuit", laps: 3, playerCarId: "freewheel", opponentCarIds: ["razorvolt", "quantumis", "aegisfall", "vexridge", "freewheel"], mode, difficulty: "expert", autopilot: true, ...(mode === "battle" ? { battle: { takedowns: 8, seconds: 180 } } : {}) });
    let n = 0;
    while (race.state !== "finished" && n < secs(400)) {
      race.step(SIM_DT, null);
      n++;
      const ev = race.combat.events;
      for (const s of ev.shots) if (s.shooter.def.supertruck) tally[s.weapon.id] = (tally[s.weapon.id] || 0) + 1;
      for (const p of ev.pulses) if (p.kind === "blast") tally.blast = (tally.blast || 0) + 1;
      for (const v of race.vehicles) if (v.def.supertruck && v.combat.stream) tally.stream = (tally.stream || 0) + 1;
      for (const w of ev.tows) tally["tow-" + w.what] = (tally["tow-" + w.what] || 0) + 1;
    }
    check(race.state === "finished", `${mode} with two Freewheels runs to the end`);
  }
  console.log(`       truck systems used: ${JSON.stringify(tally)} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  check(tally.blast > 0 && tally.stream > 0 && tally["neutron-ray"] > 0 && tally["tow-grab"] > 0, "the AI uses the Neutron Blast, Stream, Ray and the Grav-Tow");
}

console.log(failures === 0 ? "\nALL RIG CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
