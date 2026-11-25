// Headless tests of the Milestone 5 manufacturer technology: compatibility rules and
// every exclusive item, then full AI Battle Races with manufacturer loadouts.
//
//   npm run build && npm run test:tech
import { Race } from "../dist/js/race/Race.js";
import { Vehicle } from "../dist/js/vehicle/Vehicle.js";
import { SIM_DT } from "../dist/js/core/units.js";
import { SLIPSTREAM } from "../dist/js/vehicle/VehiclePhysics.js";
// Staged rule tests measure one mechanic at a time, so slipstream is off until the full races at the end.
const SLIP_SAVED = { ...SLIPSTREAM };
SLIPSTREAM.topSpeed = 0;
SLIPSTREAM.accel = 0;
import { getWeapon, WEAPONS } from "../dist/js/data/weapons.js";
import { EQUIPMENT, isCompatible, MANUFACTURER_LOADOUTS } from "../dist/js/data/equipment.js";
import { CARS, getCar } from "../dist/js/data/cars.js";
import { castRay, isValidTarget } from "../dist/js/combat/Targeting.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, ...o });
const secs = (s) => Math.round(s / SIM_DT);
const L = (w0, w1, eq = null) => ({ weapons: [w0, w1], equipment: eq });
const GEN = L("pulse-carbine", "precision-rifle");

/** Player (any car) plus driverless dummies on the main straight. positions: [metres ahead, lateral]. */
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
    // Forget whatever was targeted on the starting grid.
    v.combat.target = null; v.combat.lock = 0;
    if (v.combat.equip) { v.combat.equip.target = null; v.combat.equip.lock = 0; }
  }
  const step = (c, n = 1) => { for (let i = 0; i < n; i++) race.step(SIM_DT, ctl(c)); };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const lost = (d) => d.combat.maxHealth - d.combat.health;
  return { race, p, dummies, d: dummies[0], step, dist, lost, S0 };
}
const press = (a, d) => { d.control.equipment = true; a.step({}, 1); d.control.equipment = false; };

console.log("\nManufacturer compatibility");
{
  const excl = [...WEAPONS, ...EQUIPMENT].filter((i) => i.manufacturer && i.manufacturer !== "relic" && i.manufacturer !== "supertruck");
  const byMake = {};
  for (const i of excl) (byMake[i.manufacturer] ||= []).push(i.name);
  for (const [m, names] of Object.entries(byMake)) console.log(`       ${m}: ${names.join(", ")}`);
  // 15 + the Decimator (Vantage, 1.8.0).
  check(excl.length === 16 && Object.keys(byMake).length === 4, `${excl.length} exclusive items across 4 manufacturers`);
  const flame = getWeapon("flamethrower");
  check(isCompatible(flame, "vantage") && !isCompatible(flame, "redline"), "exclusive items fit only their own manufacturer's cars");
  check(CARS.every((c) => isCompatible(getWeapon("pulse-carbine"), c.manufacturer)), "generic items fit every car");
  let threw = false;
  try { new Vehicle(0, getCar("razorvolt"), "x", false, L("flamethrower", "pulse-carbine")); } catch { threw = true; }
  check(threw, "installing a Vantage weapon on a Redline car is refused");
  threw = false;
  try { new Vehicle(0, getCar("aegisfall"), "x", false, L("pulse-carbine", "precision-rifle", "phase-shield")); } catch { threw = true; }
  check(threw, "installing Parallax equipment on a Bastion car is refused");
  // Compatibility is by manufacturer, not by model: a second car definition from the same maker accepts the item.
  const sibling = { ...getCar("vexridge"), id: "vex-two", name: "Second Vantage model" };
  let ok = true;
  try { new Vehicle(0, sibling, "x", false, L("flamethrower", "spike-strip", "grappling-hook")); } catch { ok = false; }
  check(ok, "a different model from the same manufacturer accepts that manufacturer's items");
  let all = true;
  for (const c of CARS) for (const lo of MANUFACTURER_LOADOUTS[c.manufacturer]) { try { new Vehicle(0, c, "x", false, lo); } catch { all = false; } }
  check(all, "every rival loadout is legal for its car");
}

console.log("\nRedline: Razor Darts");
{
  const a = scene("razorvolt", L("razor-darts", "pulse-carbine"), [[12, 0]]);
  a.step({ fire: true }, secs(0.15));
  check(a.p.combat.shotsFired === 0, "0.2 s lock");
  a.step({ fire: true }, secs(0.15));
  check(a.lost(a.d) === 21 && near(a.p.combat.maxEnergy - a.p.combat.energy, 15, 0.5), "3 x 7 damage for 15 energy");
  // Accuracy improves with speed: compare how many darts land at long range, slow vs fast.
  const hitsAt = (speed) => {
    let total = 0;
    for (let k = 0; k < 12; k++) {
      const s = scene("razorvolt", L("razor-darts", "pulse-carbine"), [[33, 0]], { speed });
      // Different random spread each trial: fire a few throwaway volleys first is not possible, so vary the lateral offset slightly.
      s.d.place_on(s.race.track, s.d.s, (k - 6) * 0.05);
      s.step({ fire: true }, secs(0.4));
      total += s.lost(s.d) / 7;
    }
    return total / 12;
  };
  const slow = hitsAt(0), fast = hitsAt(27);
  check(fast > slow, `more darts land at high speed (${fast.toFixed(2)} of 3 at 160 km/h vs ${slow.toFixed(2)} at a standstill, target 33 m away)`);
}

console.log("\nRedline: Vector Field");
{
  const shove = (speed) => {
    const a = scene("razorvolt", L("vector-field", "pulse-carbine"), [[4, 3], [-5, -3], [12, 0]], { speed });
    a.step({ fire: true }, 1);
    return a;
  };
  const a = shove(0);
  check(a.lost(a.dummies[0]) === 10 && a.lost(a.dummies[1]) === 10 && a.lost(a.dummies[2]) === 0, "10 damage to cars within 8 m, none beyond");
  check(a.dummies[0].extLat > 0 && a.dummies[1].extLat < 0, "cars are pushed sideways, away from the user");
  const b = shove(26);
  check(Math.abs(b.dummies[0].extLat) > Math.abs(a.dummies[0].extLat) * 1.5, `displacement grows with the user's speed (${Math.abs(a.dummies[0].extLat).toFixed(1)} m/s at rest, ${Math.abs(b.dummies[0].extLat).toFixed(1)} m/s at 156 km/h)`);
}

console.log("\nRedline: Boost Core");
{
  const a = scene("razorvolt", L("pulse-carbine", "precision-rifle", "boost-core"), [[90, 0]]);
  a.p.throttle = 1; a.p.speed = a.p.stats.topSpeed;
  a.step({ equipment: true }, 1);
  check(near(a.p.mods.topSpeed, 1.35, 1e-9) && near(a.p.mods.accel, 1.25, 1e-9), "+35% top speed and +25% acceleration");
  check(near(a.p.combat.maxEnergy - a.p.combat.energy, 25, 0.3) && a.p.combat.equip.cooldown > 7.9, "25 energy, 8 s cooldown");
  a.step({}, secs(2.4));
  const on = a.p.combat.status.has("boostSpeed");
  a.step({}, secs(0.2));
  check(on && !a.p.combat.status.has("boostSpeed"), "lasts 2.5 s");
}

console.log("\nBastion: EMP Pulse");
{
  const a = scene("aegisfall", L("emp-pulse", "pulse-carbine"), [[6, 2], [14, 0]], { dummyLoadout: L("pulse-carbine", "precision-rifle", "standard-barrier") });
  press(a, a.dummies[0]);
  a.dummies[0].combat.energy = 60;
  a.step({}, secs(0.3));
  const e0 = a.dummies[0].combat.energy;
  a.step({ fire: true }, 1);
  const d = a.dummies[0];
  check(d.combat.shield === 0, "destroys the conventional shield on an affected target");
  check(near(a.lost(d), 8, 0.01) && near(e0 - d.combat.energy, 18, 0.2), "8 health damage and 18 energy damage");
  check(d.combat.status.has("jam") && near(d.combat.status.remaining("jam"), 1.25, 0.03), "1.25 s jam");
  check(a.lost(a.dummies[1]) === 0 && !a.dummies[1].combat.status.has("jam"), "nine-metre radius: a car 14 m away is unaffected");
  check(near(a.p.combat.maxEnergy - a.p.combat.energy, 28, 0.3), "28 energy");
}

console.log("\nBastion: Sensor Mine");
{
  const a = scene("aegisfall", L("sensor-mine", "pulse-carbine"), [[-12, 0]]);
  a.step({ fire: true }, 2);
  a.d.throttle = 0.5;
  let boom = false;
  for (let i = 0; i < secs(4) && !boom; i++) { a.step({}); boom = a.race.combat.events.pulses.some((p) => p.kind === "explosion"); }
  check(boom && a.lost(a.d) > 14 && a.lost(a.d) <= 22, `detonates on a real car (${a.lost(a.d).toFixed(1)} HP)`);
  check(a.d.combat.status.has("slow") && near(a.d.mods.topSpeed, 0.7, 0.001), "and slows it (top speed -30%)");
  // Decoy discrimination: an ordinary mine is fooled, a Sensor Mine is not.
  for (const [mine, fooled] of [["proximity-mine", true], ["sensor-mine", false]]) {
    const b = scene("aegisfall", L(mine, "pulse-carbine"), [[-30, 0]], { dummyCar: "quantumis", dummyLoadout: L("pulse-carbine", "precision-rifle", "holo-decoy") });
    b.step({ fire: true }, 2);
    b.step({}, secs(0.6));
    // The chaser throws a hologram that drives over the mine while the real car stays put.
    b.d.speed = 14; press(b, b.d); b.d.speed = 0; b.d.throttle = 0;
    let went = false;
    for (let i = 0; i < secs(3); i++) { b.step({}); if (b.race.combat.events.pulses.some((p) => p.kind === "explosion")) went = true; }
    check(went === fooled, fooled ? "a Proximity Mine is set off by a Holo Decoy" : "a Sensor Mine ignores the Holo Decoy");
  }
}

console.log("\nBastion: Barrier Grid");
{
  const a = scene("razorvolt", GEN, [[15, 0]], { dummyCar: "aegisfall", dummyLoadout: L("pulse-carbine", "precision-rifle", "barrier-grid") });
  press(a, a.d);
  check(a.d.combat.shield === 50 && near(a.d.combat.maxEnergy - a.d.combat.energy, 25, 0.3), "50 shield HP for 25 energy");
  a.step({}, secs(4.9));
  const up = a.d.combat.shield > 0;
  a.step({}, secs(0.2));
  check(up && a.d.combat.shield === 0 && a.d.combat.equip.cooldown > 4.5, "five-second duration, ten-second cooldown");
  const kb = (eq) => {
    const s = scene("razorvolt", GEN, [[15, 0]], { dummyCar: "aegisfall", dummyLoadout: L("pulse-carbine", "precision-rifle", eq) });
    if (eq) press(s, s.d);
    s.race.combat.explode(s.d.x + s.d.ty * 3, s.d.y - s.d.tx * 3, getWeapon("rocket-launcher"), null, 0);
    return Math.abs(s.d.extLat);
  };
  const none = kb(null), std = kb("standard-barrier"), grid = kb("barrier-grid");
  check(grid < std && std < none, `increased knockback resistance (no shield ${none.toFixed(2)}, Standard Barrier ${std.toFixed(2)}, Barrier Grid ${grid.toFixed(2)} m/s)`);
  const b = scene("razorvolt", L("railgun", "pulse-carbine", "energy-disruptor"), [[20, 0]], { dummyCar: "aegisfall", dummyLoadout: L("pulse-carbine", "precision-rifle", "barrier-grid") });
  press(b, b.d);
  b.step({ fire: true }, secs(0.7));
  check(b.lost(b.d) === 45 && b.d.combat.shield > 49, "still penetrated by the Railgun");
  b.step({ equipment: true }, 1);
  check(b.d.combat.shield === 0, "still destroyed by an energy attack");
}

console.log("\nVantage: Flamethrower");
{
  const a = scene("vexridge", L("flamethrower", "pulse-carbine"), [[7, 2.5], [6, -3], [8, 8], [13, 0], [-6, 0]]);
  const e0 = a.p.combat.energy;
  a.step({ fire: true }, secs(1));
  const lost = a.dummies.map((d) => a.lost(d));
  check(near(lost[0], 20, 0.5) && near(lost[1], 20, 0.5), `every enemy inside the cone burns at 20 HP/s with no lock (${lost[0].toFixed(1)} and ${lost[1].toFixed(1)} HP in 1 s)`);
  check(lost[2] === 0, "a car outside the 75-degree cone is untouched");
  check(lost[3] === 0, "a car beyond 10 m is untouched");
  check(lost[4] === 0, "a car behind is untouched");
  check(near(e0 - a.p.combat.energy, 15 - 2, 0.5), "15 energy per second");
  check(a.p.combat.target === null, "no individual target lock");
}

console.log("\nVantage: Snare Lance");
{
  const a = scene("vexridge", L("snare-lance", "pulse-carbine"), [[25, 0]]);
  a.step({ fire: true }, secs(0.3));
  check(a.race.combat.projectiles.length === 1 && a.lost(a.d) === 0, "fires a physical projectile");
  while (a.race.combat.projectiles.length) a.step({});
  check(a.lost(a.d) === 16, "16 damage on a direct hit");
  check(near(a.d.mods.accel, 0.6, 0.001) && near(a.d.mods.handling, 0.6, 0.001), "reduces acceleration and lateral handling (-40%)");
  a.step({}, secs(3.1));
  check(a.d.mods.accel === 1 && a.d.mods.handling === 1, "wears off after 3 s");
  const b = scene("vexridge", L("snare-lance", "pulse-carbine"), [[30, 0]]);
  b.step({ fire: true }, secs(0.3));
  b.d.place_on(b.race.track, b.d.s, 6.5);
  while (b.race.combat.projectiles.length) b.step({});
  check(b.lost(b.d) === 0 && !b.d.combat.status.has("snare"), "it can miss: no effect without a direct hit");
}

console.log("\nVantage: Spike Strip and Oil Slick");
{
  const a = scene("vexridge", L("spike-strip", "pulse-carbine"), [[-12, 1.5], [-12, 6.5]], { speed: 0 });
  a.step({ fire: true }, 2);
  a.p.place_on(a.race.track, a.S0 + 120, 0); // get the parked player out of the chasers' way
  const h = a.race.combat.hazards[0];
  const hw = a.race.track.halfWidthAt(h.s);
  check(h.def.size * 2 < hw * 2 * 0.5, `covers ${(h.def.size * 2).toFixed(1)} m of a ${(hw * 2).toFixed(1)} m road: not a full-width wall`);
  for (const d of a.dummies) d.throttle = 0.55;
  a.step({}, secs(3));
  check(a.lost(a.dummies[0]) === 12 && a.dummies[0].combat.status.has("snare"), "a car that crosses it takes 12 damage and handles worse");
  check(a.lost(a.dummies[1]) === 0, "a car that drives around it is unharmed");
  a.dummies[1].place_on(a.race.track, h.s + 60, 6.5);
  a.dummies[0].place_on(a.race.track, h.s - 8, h.d);
  a.dummies[0].combat.status.clear();
  a.step({}, secs(2));
  check(a.lost(a.dummies[0]) < 13, "each car is only caught once by the same strip");
}
{
  const a = scene("vexridge", L("oil-slick", "pulse-carbine"), [[-12, 0]], { speed: 0 });
  a.step({ fire: true }, 2);
  a.p.place_on(a.race.track, a.S0 + 120, 0);
  a.d.throttle = 0.5;
  let slipped = false, minTraction = 1;
  for (let i = 0; i < secs(3); i++) { a.step({}); if (a.d.combat.status.has("tractionLoss")) slipped = true; minTraction = Math.min(minTraction, a.d.traction); }
  check(slipped && near(minTraction, 0.45, 0.001), "driving over oil cuts traction by 55%");
  check(a.lost(a.d) === 0, "no damage");
  a.step({}, secs(1.5));
  check(a.d.traction === 1, "grip returns shortly after leaving the patch");
  // Lateral control really is harder on oil.
  const steer = (oil) => {
    const s = scene("vexridge", GEN, [[60, 0]], { speed: 18 });
    if (oil) s.p.combat.status.add("tractionLoss", 5, 0.55);
    s.step({}, 2);
    s.step({ steer: 1 }, secs(0.25));
    return s.p.latVel;
  };
  check(steer(true) < steer(false) * 0.6, "lateral movement responds far more slowly on oil");
}

console.log("\nVantage: Grappling Hook");
{
  const mk = (gap = 18, opts = {}) => scene("vexridge", L("flamethrower", "pulse-carbine", "grappling-hook"), [[gap, 0]], { speed: 18, dummyLoadout: L("pulse-carbine", "precision-rifle", "standard-barrier"), ...opts });
  const a = mk();
  a.step({}, secs(0.3));
  a.step({ equipment: true }, 2);
  check(a.p.combat.equip.hook !== null && !a.p.combat.equip.engaged, "fires a physical hook that has to travel");
  let t = 2;
  while (!a.p.combat.equip.engaged && t < 120) { a.step({ equipment: true }); t++; }
  check(a.p.combat.equip.engaged && t * SIM_DT > 0.15, `hook attaches after ${(t * SIM_DT).toFixed(2)} s`);
  const d0 = a.dist(a.p, a.d);
  a.step({ equipment: true }, secs(1.2));
  const hookClosed = d0 - a.dist(a.p, a.d);
  // Same situation with the generic Tractor Beam.
  const b = scene("vexridge", L("flamethrower", "pulse-carbine", "tractor-beam"), [[d0, 0]], { speed: 18 });
  b.step({}, secs(0.3));
  const b0 = b.dist(b.p, b.d);
  b.step({ equipment: true }, secs(1.2));
  const beamClosed = b0 - b.dist(b.p, b.d);
  check(hookClosed > beamClosed * 1.25, `reels harder than a Tractor Beam (${hookClosed.toFixed(1)} m vs ${beamClosed.toFixed(1)} m in 1.2 s)`);
  // Reel into Flamethrower range and burn.
  let burned = false;
  for (let i = 0; i < secs(5) && !burned; i++) { a.step({ equipment: true, fire: true }); burned = a.lost(a.d) > 0; }
  check(burned && a.dist(a.p, a.d) < 12.5, `reeled the opponent into Flamethrower range (${a.dist(a.p, a.d).toFixed(1)} m) while firing`);
  // Shield raised during a connection breaks it.
  press(a, a.d);
  a.step({ equipment: true }, 2);
  check(!a.p.combat.equip.engaged, "the target raising a shield breaks the connection");
  // Shielded target: hook is completely blocked.
  const c = mk();
  press(c, c.d);
  c.step({}, secs(0.3));
  for (let i = 0; i < secs(1.5); i++) c.step({ equipment: true });
  check(!c.p.combat.equip.engaged && c.p.combat.equip.hook === null && c.p.combat.equip.cooldown > 0, "cannot attach to a shielded target");
  const far = mk(31.5);
  far.step({ equipment: true }, secs(0.6));
  check(far.p.combat.equip.hook === null && !far.p.combat.equip.engaged, "30 m range");
  check(near(a.p.combat.equip.def.energyPerSecond, 12, 0) && a.p.combat.equip.def.energyPerSecond > 8, "more energy-hungry than the beam (8 + 12/s against 5 + 8/s)");
}

console.log("\nParallax: Gravity Well");
{
  const a = scene("quantumis", L("gravity-well", "pulse-carbine"), [[22, 0], [26, 5], [60, 0]], { speed: 0 });
  a.step({ fire: true }, secs(0.35));
  check(a.race.combat.projectiles.length === 1, "fires a projectile");
  while (a.race.combat.projectiles.length) a.step({});
  const f = a.race.combat.fields[0];
  check(!!f && f.radius === 11, "which opens a persistent field where it lands (11 m since 1.6)");
  const d0 = a.dummies.map((d) => Math.hypot(d.x - f.x, d.y - f.y));
  const pd = Math.hypot(a.p.x - f.x, a.p.y - f.y);
  a.step({}, secs(1.5));
  const d1 = a.dummies.map((d) => Math.hypot(d.x - f.x, d.y - f.y));
  check(d1[1] < d0[1] - 0.8, `a nearby opponent is pulled toward the centre (${d0[1].toFixed(1)} m -> ${d1[1].toFixed(1)} m)`);
  check(near(d1[2], d0[2], 0.01), "a car outside the field is not");
  const fp = a.race.track.project(f.x, f.y);
  a.p.place_on(a.race.track, fp.s - 1, fp.d > 0 ? fp.d - 5 : fp.d + 5);
  for (const d of a.dummies) d.place_on(a.race.track, d.s + 80, d.d);
  const px = Math.hypot(a.p.x - f.x, a.p.y - f.y);
  a.step({}, secs(0.5));
  check(near(Math.hypot(a.p.x - f.x, a.p.y - f.y), px, 0.05), "the owner is not affected");
  a.step({}, secs(2.5));
  check(a.race.combat.fields.length === 0, "the field lasts 4 s");
  check(a.dummies.every((d) => Math.abs(d.d) <= a.race.track.halfWidthAt(d.s) - d.halfWidth && a.lost(d) === 0), "cars stay on the road; the well itself does no damage");
  void pd;
}

console.log("\nParallax: Holo Decoy");
{
  const a = scene("quantumis", L("pulse-carbine", "precision-rifle", "holo-decoy"), [[-14, 0]], { speed: 12 });
  a.step({}, secs(0.4));
  check(a.d.combat.locked && a.d.combat.target === a.p, "chaser has a lock on the real car");
  a.step({ equipment: true }, 1);
  const decoy = a.race.combat.decoys[0];
  check(!!decoy && a.d.combat.target !== a.p && !a.d.combat.locked, "the hologram breaks the lock");
  a.step({ steer: 1 }, secs(0.5));
  check(a.d.combat.target === decoy, "ordinary automatic targeting reacquires the hologram");
  a.d.control.fire = true;
  const hp = a.p.combat.health, en = a.d.combat.energy;
  a.step({ steer: 1 }, secs(1));
  check(a.d.combat.shotsFired > 2 && a.p.combat.health === hp && a.d.combat.energy < en, "shots at the hologram are wasted");
  check(a.race.combat.attack(decoy, 50, a.d) === 0 && decoy.combat.health === decoy.combat.maxHealth, "the hologram cannot be damaged");
  let contacts = 0;
  a.d.control.fire = false; a.d.throttle = 1;
  for (let i = 0; i < secs(2); i++) { a.race.step(SIM_DT, ctl()); contacts += a.race.events.carHits.filter((h) => h.a.isDecoy || h.b.isDecoy).length; }
  check(contacts === 0 && !a.race.standings.includes(decoy), "it never collides and is not part of the race");
  a.step({}, secs(2));
  check(a.race.combat.decoys.length === 0, "it disappears after 5 s");
  a.step({}, secs(0.5));
  check(a.d.combat.target !== decoy, "locks on it are dropped when it goes");
}

console.log("\nParallax: Phase Shield");
{
  const a = scene("quantumis", L("pulse-carbine", "precision-rifle", "phase-shield"), [[10, 0]], { speed: 0 });
  a.d.place_on(a.race.track, a.S0 - 10, 0);
  a.step({}, secs(0.3));
  check(a.d.combat.locked, "chaser has a lock");
  a.step({ equipment: true }, 1);
  check(a.p.intangible && a.p.combat.status.has("phase"), "vehicle becomes intangible");
  check(!isValidTarget(a.race.track, a.d, a.p, getWeapon("pulse-carbine")), "cannot be targeted");
  const hp = a.p.combat.health;
  a.race.combat.attack(a.p, 30, a.d);
  a.race.combat.explode(a.p.x, a.p.y, getWeapon("rocket-launcher"), a.d, 0);
  const rail = castRay(a.race.track, a.d, a.race.vehicles, a.d.x, a.d.y, Math.atan2(a.p.y - a.d.y, a.p.x - a.d.x), 40);
  check(a.p.combat.health === hp && rail.hit === null && a.p.extLat === 0, "ordinary attacks, blasts and rays pass through");
  // Cannot fire while phased.
  const target = scene("quantumis", L("pulse-carbine", "precision-rifle", "phase-shield"), [[12, 0]]);
  target.step({}, secs(0.3));
  target.step({ equipment: true, fire: true }, 1);
  const s0 = target.p.combat.shotsFired;
  target.step({ fire: true }, secs(1));
  check(target.p.combat.shotsFired === s0 && target.p.combat.target === null, "it cannot fire weapons or hold a lock while phased");
  // Passes through cars and does not trigger hazards; still bound by barriers.
  const b = scene("quantumis", L("pulse-carbine", "precision-rifle", "phase-shield"), [[9, 0]], { speed: 0 });
  b.race.combat.hazards.push({ def: getWeapon("proximity-mine"), owner: b.d, x: b.p.x + b.p.tx * 5, y: b.p.y + b.p.ty * 5, s: b.p.s + 5, d: 0, level: 0, age: 2, fuse: null, dead: false, hit: new Set() });
  b.p.throttle = 1; b.p.speed = 22;
  b.step({ equipment: true }, 1);
  let contacts = 0, passed = false, steerOut = 0;
  for (let i = 0; i < secs(1.3); i++) {
    b.step({ steer: 1 });
    contacts += b.race.events.carHits.length;
    if (b.race.track.delta(b.d.s, b.p.s) > 3) passed = true;
    steerOut = Math.max(steerOut, Math.abs(b.p.d));
  }
  check(passed && contacts === 0, "passes straight through another car");
  check(b.race.combat.hazards.length === 1, "does not trigger a mine");
  check(steerOut <= b.race.track.halfWidthAt(b.p.s) - b.p.halfWidth + 1e-6, "still cannot pass through the track barriers");
  // Ends at 1.5 s; overlapping cars separate safely.
  const c = scene("quantumis", L("pulse-carbine", "precision-rifle", "phase-shield"), [[30, 0]], { speed: 0 });
  c.step({ equipment: true }, 1);
  c.d.place_on(c.race.track, c.p.s + 1.2, 0.3); // another car ends up on top of the phased one
  c.step({}, secs(1.45));
  const on = c.p.combat.status.has("phase");
  let hits = 0;
  for (let i = 0; i < secs(0.3); i++) { c.step({}); hits += c.race.events.carHits.length; }
  check(on && !c.p.combat.status.has("phase"), "effect lasts 1.5 s");
  check(c.p.intangible && hits === 0, "ending inside another car: stays intangible, no violent separation");
  c.p.throttle = 0.6;
  for (let i = 0; i < secs(3); i++) { c.step({}); hits += c.race.events.carHits.length; }
  check(!c.p.intangible && hits === 0, "solid again once clear");
}

console.log("\nParallax: Displacement Pulse");
{
  const a = scene("quantumis", L("displacement-pulse", "pulse-carbine"), [[5, 2.5], [-4, -2.5], [13, 0]]);
  a.step({ fire: true }, 1);
  check(a.lost(a.dummies[0]) === 4 && a.lost(a.dummies[1]) === 4, "low damage (4 HP)");
  check(a.dummies[0].pushLat > 10 && a.dummies[1].pushLat < -10, `shoves opponents hard sideways (${a.dummies[0].pushLat.toFixed(1)} and ${a.dummies[1].pushLat.toFixed(1)} m/s)`);
  check(a.lost(a.dummies[2]) === 0 && a.dummies[2].extLat === 0, "nine-metre radius");
  const d0 = a.dummies[0].d;
  a.step({}, secs(1));
  check(a.dummies[0].d - d0 > 1, `the car really moves across the road (${(a.dummies[0].d - d0).toFixed(1)} m)`);
}

Object.assign(SLIPSTREAM, SLIP_SAVED);
console.log("\nFull AI Battle Races with manufacturer loadouts (4 cars, 5 laps)");
const used = new Map();
const bump = (k) => used.set(k, (used.get(k) || 0) + 1);
for (const difficulty of ["rookie", "standard", "expert", "master"]) {
  for (const [label, cfg] of [
    ["mixed", { playerCarId: "razorvolt", playerLoadout: MANUFACTURER_LOADOUTS.redline[0] }],
    ["4x Vexridge", { playerCarId: "vexridge", opponentCarIds: ["vexridge", "vexridge", "vexridge"], playerLoadout: MANUFACTURER_LOADOUTS.vantage[3] }],
    ["4x Quantumis", { playerCarId: "quantumis", opponentCarIds: ["quantumis", "quantumis", "quantumis"], playerLoadout: MANUFACTURER_LOADOUTS.parallax[3] }],
    ["4x Aegisfall", { playerCarId: "aegisfall", opponentCarIds: ["aegisfall", "aegisfall", "aegisfall"], playerLoadout: MANUFACTURER_LOADOUTS.bastion[3] }],
    ["4x Rev-9", { playerCarId: "rev-9", opponentCarIds: ["rev-9", "rev-9", "rev-9"], playerLoadout: MANUFACTURER_LOADOUTS.relic[2] }],
    ["4x Nuke", { playerCarId: "nuke", opponentCarIds: ["nuke", "nuke", "nuke"], playerLoadout: { weapons: ["decimator", "flamethrower"], equipment: "energy-disruptor" } }],
  ]) {
    const race = new Race({ trackId: "neon-circuit", laps: 5, difficulty, autopilot: true, ...cfg });
    let n = 0, bad = false;
    const flameOn = new Map();
    while (!race.vehicles.every((v) => v.finished) && n < 60 * 900) {
      race.step(SIM_DT, null);
      n++;
      const ev = race.combat.events;
      for (const s of ev.shots) bump(s.weapon.name);
      for (const h of ev.deploys) bump(h.def.name);
      for (const p of ev.launches) bump(p.def.name);
      for (const p of ev.pulses) if (p.kind === "emp") bump("EMP Pulse"); else if (p.kind === "vector") bump("Vector Field"); else if (p.kind === "displace") bump("Displacement Pulse");
      for (const e of ev.equipment) bump(e.def.name);
      for (const v of race.vehicles) {
        const c = v.combat;
        if (c.flame > 0 && !flameOn.get(v)) bump("Flamethrower");
        flameOn.set(v, c.flame > 0);
        if (!(c.health >= 0 && c.health <= c.maxHealth && c.energy >= -1e-9 && c.energy <= c.maxEnergy && c.shield >= 0)) bad = true;
        if (![v.s, v.d, v.speed, v.extLat].every(Number.isFinite) || Math.abs(v.extLat) > 7.0001) bad = true;
        if (Math.abs(v.d) > race.track.halfWidthAt(v.s) - v.halfWidth + 1e-6) bad = true;
      }
    }
    const dis = race.vehicles.reduce((a, v) => a + v.combat.timesDisabled, 0);
    const line = race.standings.map((v) => `${v.def.name.slice(0, 5)} ${isFinite(v.finishTime) ? v.finishTime.toFixed(0) : "DNF"}s td${v.combat.takedowns}`).join(" | ");
    console.log(`  ${difficulty.padEnd(8)} ${label.padEnd(12)} ${line} | disablements ${dis}`);
    if (!race.vehicles.every((v) => v.finished)) check(false, `all cars finish (${difficulty}, ${label})`);
    if (bad) check(false, `state stayed valid (${difficulty}, ${label})`);
  }
}
console.log("  uses across all races: " + [...used.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "));
// Supertruck systems and the Ember Veil are covered by tools/rig-test.mjs.
for (const item of [...WEAPONS, ...EQUIPMENT].filter((i) => i.manufacturer && i.manufacturer !== "supertruck" && i.id !== "ember-veil")) {
  if (!used.get(item.name)) check(false, `AI never used ${item.name}`);
}

console.log(failures === 0 ? "\nALL TECH CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
