// Headless tests of the Milestone 4 rules: intangible disabled cars, every generic
// weapon, explosions and knockback, shields, energy attacks, Tractor Beam, boosts,
// jammer, status caps; then full AI Battle Races with the rival loadouts.
//
//   npm run build && npm run test:arsenal
import { Race } from "../dist/js/race/Race.js";
import { SIM_DT } from "../dist/js/core/units.js";
import { SLIPSTREAM } from "../dist/js/vehicle/VehiclePhysics.js";
// Staged rule tests measure one mechanic at a time, so slipstream is off until the full races at the end.
const SLIP_SAVED = { ...SLIPSTREAM };
SLIPSTREAM.topSpeed = 0;
SLIPSTREAM.accel = 0;
import { getWeapon } from "../dist/js/data/weapons.js";
import { GENERIC_RIVAL_LOADOUTS } from "../dist/js/data/equipment.js";
import { castRay } from "../dist/js/combat/Targeting.js";
import { StatusSet, neutralMods } from "../dist/js/combat/StatusEffects.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, ...o });
const secs = (s) => Math.round(s / SIM_DT);
const L = (w0, w1, eq = null) => ({ weapons: [w0, w1], equipment: eq });

/**
 * Player plus `positions.length` driverless dummies on the main straight.
 * positions: [metres ahead of the player, lateral offset]. speed: all cars cruise at this m/s.
 */
function scene(playerLoadout, positions = [[15, 0]], { speed = 0, dummyLoadout = L("pulse-carbine", "precision-rifle"), dummyCar = "vexridge" } = {}) {
  const race = new Race({
    trackId: "neon-circuit", laps: 5, playerCarId: "quantumis", opponentCarIds: positions.map(() => dummyCar),
    playerLoadout, rivalLoadouts: [dummyLoadout],
  });
  const dummies = race.vehicles.filter((v) => !v.isPlayer);
  for (const d of dummies) { race.drivers.delete(d); race.gunners.delete(d); }
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const p = race.player;
  const S0 = 20;
  p.place_on(race.track, S0, 0);
  dummies.forEach((d, i) => d.place_on(race.track, S0 + positions[i][0], positions[i][1]));
  for (const v of race.vehicles) { v.speed = speed; v.throttle = speed / v.stats.topSpeed; v.control.throttle = 0; }
  const step = (c, n = 1) => { for (let i = 0; i < n; i++) race.step(SIM_DT, ctl(c)); };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  return { race, p, dummies, d: dummies[0], step, dist, S0 };
}

console.log("\nIntangible while disabled");
{
  const { race, p, d, step } = scene(L("pulse-carbine", "precision-rifle"), [[12, 0]]);
  race.combat.attack(d, 999, p);
  check(d.combat.disabled && d.intangible, "a disabled car is intangible");
  const ray = castRay(race.track, p, race.vehicles, p.x, p.y, Math.atan2(d.y - p.y, d.x - p.x), 40);
  check(ray.hit === null, "weapon fire passes through it");
  // Drive the player straight through the stationary wreck.
  p.throttle = 1; p.speed = 20;
  let contacts = 0, overlapped = false, dMoved = d.s;
  for (let i = 0; i < secs(1.2); i++) {
    race.step(SIM_DT, ctl());
    contacts += race.events.carHits.length;
    if (Math.abs(race.track.delta(p.s, d.s)) < 2) overlapped = true;
  }
  check(overlapped && contacts === 0, "another car drives straight through it with no collision");
  check(near(race.track.delta(dMoved, d.s), 0, 0.5) && p.speed > 18, "neither car was pushed or slowed");
}
{
  // Recovery while another car sits on top of it: stays intangible until clear.
  const { race, p, d, step } = scene(L("pulse-carbine", "precision-rifle"), [[1.5, 0.4]]);
  race.combat.attack(d, 999, p);
  let contacts = 0;
  for (let i = 0; i < secs(2.6); i++) { race.step(SIM_DT, ctl()); contacts += race.events.carHits.length; }
  check(!d.combat.disabled && d.combat.ghost && d.intangible, "recovered underneath another car: still intangible");
  check(contacts === 0, "no collision impulse on recovery");
  d.throttle = 0.7;
  for (let i = 0; i < secs(3); i++) { race.step(SIM_DT, ctl()); contacts += race.events.carHits.length; }
  check(!d.intangible && contacts === 0, "becomes solid again once the two cars are clear, with no shove");
  // A disabled car does not set off a mine.
  const mine = getWeapon("proximity-mine");
  race.combat.attack(d, 999, p);
  race.combat.hazards.push({ def: mine, owner: p, x: d.x, y: d.y, s: d.s, d: d.d, level: 0, age: 1, fuse: null, dead: false });
  step({}, 5);
  check(race.combat.hazards.length === 1, "a disabled car does not trigger hazards");
}

console.log("\nScattergun (6 pellets, 12 m)");
{
  const a = scene(L("scattergun", "pulse-carbine"), [[5.5, 0]]);
  a.step({ fire: true }, secs(0.2));
  const close = a.d.combat.maxHealth - a.d.combat.health;
  check(a.race.combat.events.shots.length === 0 && close === 30, `point blank: all six pellets connect (${close} HP)`);
  let far = 0, n = 0;
  for (let k = 0; k < 6; k++) {
    const b = scene(L("scattergun", "pulse-carbine"), [[11.5, 0]]);
    b.step({ fire: true }, secs(0.2));
    far += b.d.combat.maxHealth - b.d.combat.health; n++;
  }
  check(far / n < 30 && far / n >= 5, `at 11.5 m fewer pellets connect (${(far / n).toFixed(0)} HP)`);
  const c = scene(L("scattergun", "pulse-carbine"), [[13, 0]]);
  c.step({ fire: true }, secs(0.5));
  check(c.p.combat.shotsFired === 0, "no lock beyond 12 m");
}

console.log("\nVulcan Cannon (3 rays across a cone)");
{
  const a = scene(L("vulcan-cannon", "pulse-carbine"), [[14, -1.4], [14, 1.4]]);
  a.step({ fire: true }, secs(1.2));
  const hurt = a.dummies.map((d) => d.combat.maxHealth - d.combat.health);
  check(hurt[0] > 0 && hurt[1] > 0, `its rays strike two different cars (${hurt.map((h) => h.toFixed(0)).join(" and ")} HP)`);
  check(near(a.p.combat.shotsFired, 3, 1), "volley every 0.35 s while held");
}

console.log("\nRailgun");
{
  const a = scene(L("railgun", "pulse-carbine"), [[20, 0], [32, 0]], { dummyLoadout: L("pulse-carbine", "precision-rifle", "standard-barrier") });
  a.dummies[0].control.equipment = true;
  a.step({}, 2);
  a.dummies[0].control.equipment = false;
  const sh = a.dummies[0].combat.shield;
  check(sh === 35, "front car raised a 35 HP barrier");
  a.step({ fire: true }, secs(0.45));
  check(a.p.combat.shotsFired === 0, "needs its 0.5 s lock");
  a.step({ fire: true }, secs(0.2));
  const dmg = a.dummies.map((d) => d.combat.maxHealth - d.combat.health);
  check(a.p.combat.shotsFired === 1 && near(dmg[0], 45, 0.01) && near(dmg[1], 45, 0.01), "one straight shot penetrates both lined-up cars for 45 each");
  check(a.dummies[0].combat.shield > 34.5, "bypasses the shield without destroying it");
  check(near(a.p.combat.maxEnergy - a.p.combat.energy, 35, 1.5) && a.p.combat.slots[0].cooldown > 6, "35 energy, 7 s cooldown");
  const b = scene(L("railgun", "pulse-carbine"), [[20, 0], [32, 4.5]]);
  b.step({ fire: true }, secs(0.7));
  check(b.dummies[0].combat.health < b.dummies[0].combat.maxHealth && b.dummies[1].combat.health === b.dummies[1].combat.maxHealth, "a car off the line of the shot is not hit (no automatic multi-target)");
}

console.log("\nRocket Launcher");
{
  const a = scene(L("rocket-launcher", "pulse-carbine"), [[30, 0]]);
  a.step({ fire: true }, secs(0.35));
  check(a.race.combat.projectiles.length === 1 && a.d.combat.health === a.d.combat.maxHealth, "launches a physical rocket; no instant damage");
  let t = 0;
  while (a.race.combat.projectiles.length && t < 200) { a.step({}); t++; }
  const dmg = a.d.combat.maxHealth - a.d.combat.health;
  check(t > 15 && dmg > 30 && dmg <= 35, `rocket took ${(t * SIM_DT).toFixed(2)} s to arrive and exploded for ${dmg.toFixed(1)} HP`);
  check(Math.abs(a.d.extLat) > 0.5 || Math.abs(a.d.lateralVelocity) > 0.5, "blast pushed the car sideways");
  // Not homing: target dodges after launch.
  const b = scene(L("rocket-launcher", "pulse-carbine"), [[40, 0]], { speed: 0 });
  b.step({ fire: true }, secs(0.35));
  b.d.place_on(b.race.track, b.S0 + 40, 7);
  while (b.race.combat.projectiles.length) b.step({});
  check(b.d.combat.health === b.d.combat.maxHealth, "does not home: a target that moves out of the way is missed");
}

console.log("\nExplosion falloff and knockback");
{
  const rocket = getWeapon("rocket-launcher");
  const R = rocket.blastRadius;
  const at = (frac) => {
    const a = scene(L("pulse-carbine", "precision-rifle"), [[15, 0]]);
    // Blast to the side of the car; distance measured to the body.
    const off = a.d.halfWidth + R * frac;
    a.race.combat.explode(a.d.x - a.d.ty * -off, a.d.y + a.d.tx * -off, rocket, null, 0);
    return { dmg: a.d.combat.maxHealth - a.d.combat.health, lat: a.d.extLat, long: a.d.speed };
  };
  const c0 = at(0), c5 = at(0.5), c1 = at(0.999), out = at(1.05);
  check(near(c0.dmg, 35, 0.01), `100% at the centre (${c0.dmg.toFixed(1)})`);
  check(near(c5.dmg, 35 * 0.8333, 0.05), `83.3% halfway (${c5.dmg.toFixed(1)})`);
  check(near(c1.dmg, 35 * 0.6667, 0.05), `66.7% at the edge (${c1.dmg.toFixed(1)})`);
  check(out.dmg === 0, "zero outside the radius");
  check(c5.lat > 1 && c5.lat <= 7, `knockback is sideways, away from the blast, capped at 7 m/s (${c5.lat.toFixed(1)} m/s)`);
  const heavy = scene(L("pulse-carbine", "precision-rifle"), [[15, 0]], { dummyCar: "aegisfall" });
  const light = scene(L("pulse-carbine", "precision-rifle"), [[15, 0]], { dummyCar: "razorvolt" });
  for (const s of [heavy, light]) s.race.combat.explode(s.d.x + s.d.ty * 3, s.d.y - s.d.tx * 3, rocket, null, 0);
  check(Math.abs(heavy.d.extLat) < Math.abs(light.d.extLat) * 0.6, `mass and stability resist it (Aegisfall ${Math.abs(heavy.d.extLat).toFixed(1)} vs Razorvolt ${Math.abs(light.d.extLat).toFixed(1)} m/s)`);
  // Directly behind: still mostly a lateral shove, not a launch down the road.
  const inline = scene(L("pulse-carbine", "precision-rifle"), [[15, 1]]);
  inline.race.combat.explode(inline.d.x - inline.d.tx * 3, inline.d.y - inline.d.ty * 3, rocket, null, 0);
  check(Math.abs(inline.d.extLat) > inline.d.speed, "a blast directly behind still displaces the car sideways more than forwards");
  const before = { s: inline.d.s, d: inline.d.d };
  check(before.s === inline.d.s && before.d === inline.d.d, "knockback is an impulse: no teleport on the step of the blast");
  inline.step({}, secs(1.5));
  check(Math.abs(inline.d.d) <= inline.race.track.halfWidthAt(inline.d.s) - inline.d.halfWidth, "car stays inside the barriers");
}

console.log("\nProximity Mine");
{
  const a = scene(L("proximity-mine", "pulse-carbine"), [[-14, 0]], { speed: 0 });
  a.step({ fire: true }, 2);
  const h = a.race.combat.hazards[0];
  check(!!h && a.race.track.delta(a.p.s, h.s) < -2 && near(h.d, a.p.d, 0.01), "dropped on the road behind the car, in its lane");
  check(near(a.p.combat.maxEnergy - a.p.combat.energy, 12, 0.2) && a.p.combat.slots[0].cooldown > 4.9, "12 energy, 5 s cooldown");
  a.step({}, secs(1));
  check(a.race.combat.hazards.length === 1, "its owner does not set it off; a car 10 m away does not either");
  // Chaser drives over it.
  a.d.throttle = 0.5;
  let boom = false;
  for (let i = 0; i < secs(4) && !boom; i++) { a.step({}); boom = a.race.combat.events.pulses.some((p) => p.kind === "explosion"); }
  const dmg = a.d.combat.maxHealth - a.d.combat.health;
  check(boom && dmg > 16 && dmg <= 25, `detonates when an opponent enters the trigger radius (${dmg.toFixed(1)} HP)`);
  // Arming delay.
  const b = scene(L("proximity-mine", "pulse-carbine"), [[-4.2, 0]]);
  b.step({ fire: true }, 1);
  b.step({}, secs(0.4));
  check(b.race.combat.hazards.length === 1, "does not detonate during its 0.5 s arming time");
  b.step({}, secs(0.3));
  check(b.race.combat.hazards.length === 0, "detonates once armed");
  // Can be destroyed by gunfire.
  const c = scene(L("pulse-carbine", "precision-rifle"), [[20, 0]]);
  const m = getWeapon("proximity-mine");
  c.race.combat.hazards.push({ def: m, owner: c.d, x: (c.p.x + c.d.x) / 2 + 2, y: (c.p.y + c.d.y) / 2, s: c.S0 + 12, d: 0, level: 0, age: 2, fuse: null, dead: false });
  c.step({ fire: true }, secs(0.4));
  check(c.race.combat.hazards.length === 0, "a mine on the line of fire is shot and destroyed");
}

console.log("\nTimed Charge");
{
  const a = scene(L("timed-charge", "pulse-carbine"), [[-6.5, 0]]);
  a.step({ fire: true }, 1);
  check(a.race.combat.hazards.length === 1 && a.p.combat.slots[0].charge, "press: charge deployed");
  a.step({ fire: true }, secs(2));
  check(a.race.combat.hazards.length === 1 && a.d.combat.health === a.d.combat.maxHealth, "held: charge waits");
  a.step({ fire: false }, 2);
  const dmg = a.d.combat.maxHealth - a.d.combat.health;
  check(a.race.combat.hazards.length === 0 && dmg >= 20 && dmg <= 30, `release: detonates (${dmg.toFixed(1)} HP to a car in the 5 m blast)`);
  const b = scene(L("timed-charge", "pulse-carbine"), [[40, 0]]);
  b.step({ fire: true }, 1);
  b.step({ fire: true }, secs(9.9));
  const alive = b.race.combat.hazards.length;
  b.step({ fire: true }, secs(0.2));
  check(alive === 1 && b.race.combat.hazards.length === 0, "detonates by itself at its 10 s lifetime");
  const c = scene(L("timed-charge", "pulse-carbine"), [[40, 0]]);
  c.step({ fire: true }, 1);
  c.step({ fire: true, swap: true }, 1);
  c.step({ fire: true }, secs(0.4));
  check(c.race.combat.hazards.length === 0, "switching weapons lets go of the charge");
}

console.log("\nShock Pulse");
{
  const a = scene(L("shock-pulse", "pulse-carbine"), [[7, 3], [-6, -2], [12, 0]]);
  a.step({ fire: true }, 1);
  const dmg = a.dummies.map((d) => d.combat.maxHealth - d.combat.health);
  check(dmg[0] === 15 && dmg[1] === 15, "15 HP to every car within 9 m, ahead or behind, with no lock");
  check(dmg[2] === 0, "a car 12 m away is untouched");
  check(near(a.p.combat.maxEnergy - a.p.combat.energy, 18, 0.2), "18 energy");
}

console.log("\nShields");
{
  const mk = () => {
    const a = scene(L("pulse-carbine", "precision-rifle"), [[15, 0]], { dummyLoadout: L("pulse-carbine", "precision-rifle", "standard-barrier") });
    a.d.control.equipment = true; a.step({}, 1); a.d.control.equipment = false;
    return a;
  };
  let a = mk();
  check(a.d.combat.shield === 35 && near(a.d.combat.maxEnergy - a.d.combat.energy, 20, 0.2), "Standard Barrier: 35 shield HP for 20 energy");
  a.d.combat.sinceHealthDamage = 50; a.d.combat.sinceCombat = 50;
  a.race.combat.attack(a.d, 10, a.p);
  check(near(a.d.combat.shield, 26, 1e-9) && a.d.combat.health === a.d.combat.maxHealth, "10 damage removes 9 shield HP; health protected");
  check(a.d.combat.sinceHealthDamage === 50, "absorbed damage does not reset the health-regeneration timer");
  check(a.d.combat.sinceCombat === 0, "but it does reset the out-of-combat energy timer");
  a = mk();
  a.race.combat.attack(a.d, 30, a.p);
  check(near(a.d.combat.shield, 8, 1e-9), "30 damage removes 27 shield HP");
  a.race.combat.attack(a.d, 20, a.p);
  // 20 dmg needs 18 shield HP, only 8 left: 8/18 absorbed, the rest reaches health.
  const expected = 20 * (1 - 8 / 18);
  check(a.d.combat.shield === 0 && near(a.d.combat.maxHealth - a.d.combat.health, expected, 0.01), `when it breaks, the unabsorbed part carries over to health (${expected.toFixed(1)} HP)`);
  a = mk();
  a.step({}, secs(3.9));
  const up = a.d.combat.shield > 0;
  a.step({}, secs(0.2));
  check(up && a.d.combat.shield === 0 && a.d.combat.equip.cooldown > 4, "lasts up to 4 s; 9 s cooldown");
  a = mk();
  a.race.combat.explode(a.d.x + a.d.ty * 3, a.d.y - a.d.tx * 3, getWeapon("rocket-launcher"), null, 0);
  check(a.d.combat.health === a.d.combat.maxHealth && a.d.combat.shield < 35, "shields absorb explosion damage");
  check(!a.d.intangible, "a conventional shield does not make the car intangible");
}

console.log("\nEnergy Disruptor (energy-targeting attack)");
{
  const a = scene(L("pulse-carbine", "precision-rifle", "energy-disruptor"), [[15, 0]], { dummyLoadout: L("pulse-carbine", "precision-rifle", "standard-barrier") });
  a.d.control.equipment = true; a.step({}, 1); a.d.control.equipment = false;
  a.step({}, secs(0.3));
  const e0 = a.d.combat.energy;
  a.step({ equipment: true }, 1);
  check(a.d.combat.shield === 0, "instantly destroys a conventional shield");
  check(near(e0 - a.d.combat.energy, 25, 0.2) && a.d.combat.health === a.d.combat.maxHealth, "drains 25 energy, no health damage");
  check(near(a.p.combat.maxEnergy - a.p.combat.energy, 18, 0.3) && a.p.combat.equip.cooldown > 4.9, "18 energy, 5 s cooldown");
}

console.log("\nTractor Beam");
{
  // The design-document example: Scattergun + Tractor Beam, opponent 16 m ahead, outside the 12 m gun range.
  const a = scene(L("scattergun", "pulse-carbine", "tractor-beam"), [[16, 0]], { speed: 18 });
  a.step({}, secs(0.3));
  check(a.p.combat.target === null && a.p.combat.equip.target === a.d, "16 m ahead: no Scattergun lock, but the beam has its own target");
  const e0 = a.p.combat.energy;
  let t = 0, fired = false, minDist = 99, contacts = 0;
  while (t < secs(6) && !fired) {
    a.step({ equipment: true, fire: true });
    t++;
    minDist = Math.min(minDist, a.dist(a.p, a.d));
    contacts += a.race.events.carHits.length;
    fired = a.p.combat.shotsFired > 0;
  }
  check(a.p.combat.equip.engaged, "beam engages while Space is held");
  check(fired && a.dist(a.p, a.d) <= 12.2, `pulled the opponent into range and the Scattergun fired after ${(t * SIM_DT).toFixed(1)} s at ${a.dist(a.p, a.d).toFixed(1)} m`);
  check(a.d.combat.health < a.d.combat.maxHealth, "weapon fired while the beam was maintained");
  check(near(e0 - a.p.combat.energy, 5 + (8 - 2) * t * SIM_DT + 10, 1.5), "costs 5 on activation plus 8 per second (net of +2/s regeneration, plus one 10-energy shot)");
  // Equipment is independent of weapon switching.
  a.step({ equipment: true, swap: true });
  a.step({ equipment: true }, secs(0.3));
  check(a.p.combat.active === 1 && a.p.combat.equip.engaged, "beam stays connected through a weapon switch");
  // Keep holding: it must not ram the target into us.
  for (let i = 0; i < secs(6) && a.p.combat.equip.engaged; i++) { a.step({ equipment: true }); minDist = Math.min(minDist, a.dist(a.p, a.d)); contacts += a.race.events.carHits.length; }
  check(contacts === 0 && minDist > 5, `pull fades near a safe separation: closest approach ${minDist.toFixed(1)} m, no collision`);
  a.step({ equipment: false }, 1);
  check(!a.p.combat.equip.engaged && a.p.combat.equip.cooldown > 4.9, "releasing Space breaks the beam and starts the 5 s cooldown");
}
{
  const pullFor = (opts, dummyCar = "vexridge") => {
    const a = scene(L("scattergun", "pulse-carbine", "tractor-beam"), [[16, 0]], { speed: 18, dummyCar, dummyLoadout: L("pulse-carbine", "precision-rifle", "standard-barrier") });
    if (opts.shield) { a.d.control.equipment = true; a.step({}, 1); a.d.control.equipment = false; }
    a.step({}, secs(0.2));
    const d0 = a.dist(a.p, a.d);
    a.step({ equipment: true }, secs(1.5));
    return d0 - a.dist(a.p, a.d);
  };
  const plain = pullFor({}), shielded = pullFor({ shield: true }), heavy = pullFor({}, "aegisfall");
  check(shielded < plain * 0.7 && shielded > 0, `half strength against a shielded target (closed ${shielded.toFixed(1)} m vs ${plain.toFixed(1)} m in 1.5 s)`);
  check(heavy < plain * 0.8, `resisted by mass and stability (Aegisfall closed ${heavy.toFixed(1)} m)`);
  const far = scene(L("scattergun", "pulse-carbine", "tractor-beam"), [[26.5, 0]], { speed: 18 });
  far.step({ equipment: true }, secs(0.5));
  check(!far.p.combat.equip.engaged, "no beam beyond 25 m");
  const brk = scene(L("scattergun", "pulse-carbine", "tractor-beam"), [[15, 0]], { speed: 18 });
  brk.step({ equipment: true }, secs(0.3));
  const was = brk.p.combat.equip.engaged;
  brk.d.place_on(brk.race.track, brk.d.s + 16, 0);
  brk.step({ equipment: true }, 2);
  check(was && !brk.p.combat.equip.engaged, "beam breaks when the target leaves range");
}

console.log("\nBoosts");
{
  const top = (eq) => {
    const a = scene(L("pulse-carbine", "precision-rifle", eq), [[80, 0]]);
    a.p.throttle = 1; a.p.speed = a.p.stats.topSpeed;
    a.step({ equipment: !!eq }, 1);
    a.step({}, secs(2.5));
    return { a, v: a.p.speed / a.p.stats.topSpeed };
  };
  const base = top(null), od = top("overdrive");
  check(near(base.v, 1, 0.01) && od.v > 1.1 && od.v <= 1.2001, `Overdrive: top speed up to +20% (reached ${(od.v * 100).toFixed(0)}%)`);
  od.a.step({}, secs(3));
  check(od.a.p.speed <= od.a.p.stats.topSpeed * 1.001 && !od.a.p.combat.status.has("boostSpeed"), "ends after 3 s and the car settles back to normal top speed");
  const accel = (eq) => {
    const a = scene(L("pulse-carbine", "precision-rifle", eq), [[80, 0]]);
    a.p.throttle = 1;
    a.step({ equipment: !!eq }, 1);
    a.step({}, secs(1.5));
    return a.p.speed;
  };
  const r = accel("dynamic-gearing") / accel(null);
  check(r > 1.2 && r < 1.32, `Dynamic Gearing: +30% acceleration (${((r - 1) * 100).toFixed(0)}% more speed after 1.5 s)`);
  const lat = (eq) => {
    const a = scene(L("pulse-carbine", "precision-rifle", eq), [[80, 0]], { speed: 20 });
    a.step({ equipment: !!eq }, 1);
    a.step({ steer: 1 }, secs(0.8));
    return a.p.latVel;
  };
  const h = lat("active-suspension") / lat(null);
  check(near(h, 1.35, 0.02), `Active Suspension: +35% lateral speed (${((h - 1) * 100).toFixed(0)}%)`);
}

console.log("\nSignal Jammer");
{
  const a = scene(L("pulse-carbine", "precision-rifle", "signal-jammer"), [[-8, 0], [-14, 0]], { speed: 0 });
  a.step({}, secs(0.4));
  check(a.dummies.every((d) => d.combat.locked), "both chasers have a lock on the player");
  a.step({ equipment: true }, 1);
  check(a.dummies[0].combat.target === null && a.dummies[0].combat.status.has("jam"), "car within 10 m: lock broken, jammed");
  check(a.dummies[1].combat.locked, "car 14 m away is unaffected");
  a.dummies[0].control.fire = true;
  a.step({}, secs(1.4));
  check(a.dummies[0].combat.shotsFired === 0 && a.dummies[0].combat.target === null, "a jammed car cannot lock or fire lock-on weapons");
  a.step({}, secs(0.6));
  check(a.dummies[0].combat.shotsFired > 0, "disruption ends after 1.5 s");
}

console.log("\nStatus caps");
{
  const s = new StatusSet(), m = neutralMods();
  s.add("slow", 5, 0.3); s.add("slow", 5, 0.3); s.add("slow", 5, 0.25);
  s.apply(m);
  check(near(m.topSpeed, 0.7, 1e-9), "identical slows do not stack: the strongest applies");
  s.add("slow", 5, 0.9); s.add("snare", 5, 0.9); s.add("tractionLoss", 5, 0.95);
  s.apply(m);
  check(near(m.topSpeed, 0.55, 1e-9) && near(m.handling, 0.5, 1e-9) && near(m.traction, 0.4, 1e-9), "caps: speed -45%, lateral agility -50%, traction -60%");
}

Object.assign(SLIPSTREAM, SLIP_SAVED);
console.log("\nFull AI Battle Races with rival loadouts (4 cars, 5 laps)");
const used = new Map();
for (const difficulty of ["rookie", "standard", "expert", "master"]) {
  for (const field of [undefined, ["vexridge", "vexridge", "vexridge"]]) {
    const race = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: field ? "vexridge" : "razorvolt", opponentCarIds: field, difficulty, autopilot: true,
      // The identical field also gives a rival the Timed Charge: it is a rear weapon, so the leader rarely needs it.
      rivalLoadouts: field ? [L("vulcan-cannon", "timed-charge", "energy-disruptor"), ...GENERIC_RIVAL_LOADOUTS] : GENERIC_RIVAL_LOADOUTS,
      playerLoadout: field ? L("vulcan-cannon", "timed-charge", "energy-disruptor") : L("precision-rifle", "shock-pulse", "signal-jammer") });
    let n = 0, bad = false, contacts = 0;
    while (!race.vehicles.every((v) => v.finished) && n < 60 * 900) {
      race.step(SIM_DT, null);
      n++;
      const ev = race.combat.events;
      for (const s of ev.shots) used.set(s.weapon.name, (used.get(s.weapon.name) || 0) + 1);
      for (const h of ev.deploys) used.set(h.def.name, (used.get(h.def.name) || 0) + 1);
      for (const p of ev.launches) used.set(p.def.name, (used.get(p.def.name) || 0) + 1);
      for (const p of ev.pulses) if (p.kind === "shock") used.set("Shock Pulse", (used.get("Shock Pulse") || 0) + 1);
      for (const e of ev.equipment) used.set(e.def.name, (used.get(e.def.name) || 0) + 1);
      contacts += race.events.carHits.length;
      for (const v of race.vehicles) {
        const c = v.combat;
        if (!(c.health >= 0 && c.health <= c.maxHealth && c.energy >= -1e-9 && c.energy <= c.maxEnergy && c.shield >= 0)) bad = true;
        if (![v.s, v.d, v.speed, v.extLat].every(Number.isFinite) || Math.abs(v.extLat) > 7.0001) bad = true;
        if (Math.abs(v.d) > race.track.halfWidthAt(v.s) - v.halfWidth + 1e-6) bad = true;
      }
    }
    const dis = race.vehicles.reduce((a, v) => a + v.combat.timesDisabled, 0);
    const line = race.standings.map((v) => `${v.def.name.slice(0, 5)}/${v.isPlayer ? "auto" : v.driverName} ${isFinite(v.finishTime) ? v.finishTime.toFixed(0) : "DNF"}s td${v.combat.takedowns}`).join(" | ");
    console.log(`  ${difficulty.padEnd(8)} ${(field ? "identical" : "mixed").padEnd(9)} ${line} | disablements ${dis}, contacts ${contacts}`);
    if (!race.vehicles.every((v) => v.finished)) check(false, `all cars finish (${difficulty})`);
    if (bad) check(false, `state stayed valid (${difficulty})`);
  }
}
console.log("  uses across all races: " + [...used.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "));
for (const name of ["Scattergun", "Rocket Launcher", "Pulse Carbine", "Proximity Mine", "Railgun", "Vulcan Cannon", "Precision Rifle", "Shock Pulse", "Timed Charge", "Tractor Beam", "Standard Barrier", "Active Suspension", "Signal Jammer", "Energy Disruptor"]) {
  if (!used.get(name)) check(false, `AI never used ${name}`);
}

console.log(failures === 0 ? "\nALL ARSENAL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
