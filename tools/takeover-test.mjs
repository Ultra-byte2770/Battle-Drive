// Headless tests for v1.8: the Nuke and its Decimator, the Nuke Phantom (Radiant trait), the
// X-52 supertruck (Pulse Ram, Shredder, Smasher, Boomer), supertrucks immune to the tractor
// beam and grappling hook, the two new rivals, the two unlocks, and the Takeover mode.
//
//   npm run build && node tools/takeover-test.mjs
import { Race } from "../dist/js/race/Race.js";
import { SIM_DT } from "../dist/js/core/units.js";
import { SLIPSTREAM } from "../dist/js/vehicle/VehiclePhysics.js";
SLIPSTREAM.topSpeed = 0;
SLIPSTREAM.accel = 0;
import { getWeapon } from "../dist/js/data/weapons.js";
import { isCompatible } from "../dist/js/data/equipment.js";
import { CARS, getCar } from "../dist/js/data/cars.js";
import { RIVALS } from "../dist/js/data/rivals.js";
import { Progress, sanitizeSave, X52_TAKEDOWNS } from "../dist/js/progression/Save.js";
import { CAR_PRICES, PRICES } from "../dist/js/progression/Economy.js";
import { RADIANT_DAMAGE } from "../dist/js/combat/CombatSystem.js";
import { freePlayConfig, TAKEOVER, TEAM_MODES } from "../dist/js/race/Setups.js";
import { stockUpgrades } from "../dist/js/progression/Economy.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, thrust: 0, select: -1, ...o });
const secs = (s) => Math.round(s / SIM_DT);
const L = (w0, w1, eq = null) => ({ weapons: [w0, w1], equipment: eq });
const GEN = L("pulse-carbine", "precision-rifle");
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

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

/** Fire one shot from the selected slot once it is ready and locked. */
function shoot(a, maxSecs = 3) {
  const c = a.p.combat;
  for (let i = 0; i < secs(maxSecs); i++) {
    const before = c.shotsFired;
    a.step({ fire: true }, 1);
    if (c.shotsFired > before) return true;
  }
  return false;
}

console.log("\nThe Nuke and the Decimator");
{
  const nuke = getCar("nuke");
  check(nuke.manufacturer === "vantage" && !nuke.special && CAR_PRICES.nuke > 0, `a Vantage Industries car for sale (${CAR_PRICES.nuke} cr)`);
  const dec = getWeapon("decimator");
  check(dec.manufacturer === "vantage" && dec.category === "short" && PRICES.decimator > 0, `the Decimator: a short-range Vantage weapon, sold separately (${PRICES.decimator} cr)`);
  check(isCompatible(dec, "vantage") && !isCompatible(dec, "redline") && isCompatible(dec, "relic"), "fits Vantage cars and Relic cars only");
  check(Object.values(nuke.stats).every((n) => Number.isInteger(n)), "whole-number stats");

  const a = scene("nuke", L("decimator", "flamethrower"), [[9, 0]], { dummyCars: ["aegisfall"] });
  a.d.combat.maxHealth = a.d.combat.health = 5000;
  const hits = [];
  for (let n = 0; n < 7; n++) {
    const h0 = a.d.combat.health;
    if (!shoot(a)) break;
    hits.push(Math.round(h0 - a.d.combat.health));
  }
  console.log(`       damage per hit in a row: ${hits.join(", ")}`);
  check(hits.length === 7 && hits[1] > hits[0] && hits[2] > hits[1] && hits[3] > hits[2], "each hit in a row does more than the last");
  check(hits[6] === hits[5] && hits[5] === dec.damage + dec.stack.perHit * dec.stack.max, `the streak tops out at +${dec.stack.perHit * dec.stack.max}`);
  a.step({}, secs(dec.stack.window + 0.2));
  const h0 = a.d.combat.health;
  shoot(a);
  check(Math.round(h0 - a.d.combat.health) === dec.damage, `a pause of ${dec.stack.window} s resets it`);
  // Hitting a different car starts the streak again.
  const b = scene("nuke", L("decimator", "flamethrower"), [[9, 0]], { dummyCars: ["aegisfall"] });
  b.d.combat.maxHealth = b.d.combat.health = 5000;
  shoot(b); shoot(b); shoot(b);
  b.p.combat.stackTarget = b.p; // as if the last hit had landed on some other car
  const g0 = b.d.combat.health;
  shoot(b);
  check(Math.round(g0 - b.d.combat.health) === dec.damage, "switching to another car starts the streak again");
}

console.log("\nThe Nuke Phantom: Radiant");
{
  const ph = getCar("nuke-phantom");
  check(ph.special === "relic" && ph.manufacturer === "relic" && ph.trait?.id === "radiant" && !CAR_PRICES[ph.id], "a Relic car (not for sale) with the Radiant trait");
  const s0 = scene("nuke-phantom", L("decimator", "oil-slick", "phase-shield"), [[0.5, 0.3]]);
  s0.step({}, 1);
  check(s0.lost(s0.d) < RADIANT_DAMAGE / 2, "solid and not phased: no burn (just a bump)");
  const a = scene("nuke-phantom", L("decimator", "oil-slick", "phase-shield"), [[0.5, 0.3]]);
  a.p.combat.status.add("phase", 2);
  a.step({}, 1);
  check(Math.round(a.lost(a.d)) === RADIANT_DAMAGE, `phased, any car it passes through takes ${RADIANT_DAMAGE}`);
  a.step({}, secs(0.5));
  check(Math.round(a.lost(a.d)) === RADIANT_DAMAGE, "once per car per second, not every frame");
  // Decoys burn whatever touches them.
  const b = scene("nuke-phantom", L("decimator", "oil-slick", "echo-cloak"), [[30, 0]]);
  b.step({ equipment: true }, 1);
  b.step({}, 2);
  const decoy = b.race.combat.decoys[0];
  check(!!decoy && decoy.decoyOf === b.p, "the Echo Cloak leaves a decoy");
  if (decoy) {
    b.d.place_on(b.race.track, decoy.s + 0.3, decoy.d);
    b.d.heading = decoy.heading;
    b.step({}, 1);
    // (The cloaked car itself is still on the same spot here, so it may burn the car as well.)
    check(Math.round(b.lost(b.d)) >= RADIANT_DAMAGE && b.race.combat.events.radiant.length >= 1, `a car touching the decoy takes ${RADIANT_DAMAGE}`);
  }
  // Ordinary cars do not burn anything.
  const c = scene("rev-9", L("decimator", "oil-slick", "phase-shield"), [[0.5, 0.3]]);
  c.p.combat.status.add("phase", 2);
  c.step({}, 2);
  check(c.lost(c.d) === 0, "other cars' phasing is harmless");
}

console.log("\nNew rivals");
{
  const iso = RIVALS.find((r) => r.name === "Isotope"), wr = RIVALS.find((r) => r.name === "Wraith");
  check(iso?.car === "nuke" && iso.loadout.weapons.join() === "decimator,flamethrower" && iso.loadout.equipment === "energy-disruptor", "Isotope drives the Nuke: Decimator, Flamethrower, Energy Disruptor");
  check(wr?.car === "nuke-phantom" && wr.loadout.weapons.join() === "decimator,oil-slick" && wr.loadout.equipment === "echo-cloak", "Wraith drives the Nuke Phantom: Decimator, Oil Slick, Echo Cloak");
  check(new Set(RIVALS.map((r) => r.car)).size === RIVALS.length, "still no two named rivals in the same car");
}

console.log("\nThe X-52");
{
  const x = getCar("x-52");
  check(x.special === "relic" && x.manufacturer === "relic" && !!x.supertruck && !CAR_PRICES["x-52"], "a Relic supertruck (not for sale)");
  check(x.fixedLoadout.weapons.join() === "pulse-ram,shredder,smasher,boomer" && !x.fixedLoadout.equipment, "Pulse Ram on the cab; Shredder, Smasher, Boomer on the trailer; no equipment");
  const a = scene("x-52", GEN, [[60, 0]]);
  const c = a.p.combat;
  check(c.slots.length === 4 && !c.equip, "four weapon slots, no equipment slot");
  a.step({ select: 3 }, 1);
  a.step({}, secs(0.3));
  check(c.active === 3, "key 4 selects the Boomer");
  const sh = getWeapon("shredder"), sm = getWeapon("smasher"), bo = getWeapon("boomer");
  check(sh.kind === "hitscan" && sh.rays > 1 && sh.category === "medium" && sh.mount === "trailer", "Shredder: a medium-range shotgun on the trailer");
  check(sm.kind === "projectile" && sm.scramble?.chance === 0.5 && bo.kind === "mine" && bo.scramble?.chance === 0.5, "Smasher (rockets) and Boomer (mine): 50% chance to scramble");
  check(bo.damage > getWeapon("proximity-mine").damage, `the Boomer is a powerful mine (${bo.damage} vs ${getWeapon("proximity-mine").damage})`);
}

console.log("\nPulse Ram: into the wall, triple damage");
{
  const a = scene("x-52", GEN, [[8.5, 1.2]], { dummyCars: ["aegisfall"] });
  a.step({ select: 0 }, 1);
  a.step({}, secs(0.3));
  a.step({ fire: true }, 1);
  const ram = getWeapon("pulse-ram");
  check(Math.round(a.lost(a.d)) === ram.damage, `the car in front takes ${ram.damage}`);
  check(a.d.pushLat > 10 && a.d.combat.thrownTimer > 0, `and is launched sideways (${a.d.pushLat.toFixed(1)} m/s)`);
  let wall = null;
  for (let i = 0; i < secs(2) && !wall; i++) { a.step({}, 1); wall = a.race.events.wallHits.find((h) => h.vehicle === a.d) ?? null; }
  check(!!wall, "it hits the wall");
  check(a.d.combat.lastAttacker === a.p, "the wall hit is credited to the X-52");
  const b = scene("x-52", GEN, [[-9, 0]]);
  b.step({ select: 0 }, 1);
  b.step({}, secs(0.3));
  b.step({ fire: true }, 1);
  check(b.lost(b.d) === 0, "nothing behind the cab is hit");
}

console.log("\nSmasher and Boomer: scramble");
{
  let scrambled = 0, hit = 0;
  for (let n = 0; n < 24; n++) {
    const a = scene("x-52", GEN, [[0, 0]], { dummyCars: ["aegisfall"] });
    a.race.combat.rng = (() => { let s = n * 7919 + 13; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    a.race.combat.explode(a.d.x, a.d.y, getWeapon("smasher"), a.p, a.d.level);
    if (a.lost(a.d) > 0) hit++;
    if (a.d.combat.status.has("reversed")) scrambled++;
  }
  check(hit === 24 && scrambled > 4 && scrambled < 20, `a Smasher blast scrambles about half the time (${scrambled} / ${hit})`);
}

console.log("\nTrailer mounts fire from the trailer");
{
  const a = scene("x-52", GEN, [[25, 0]]);
  const mz = a.race.combat.muzzle(a.p, getWeapon("shredder"));
  const nose = a.race.combat.muzzle(a.p, getWeapon("pulse-ram"));
  const back = (m) => (m.x - a.p.x) * Math.cos(a.p.heading) + (m.y - a.p.y) * Math.sin(a.p.heading);
  check(back(mz) < 0 && back(nose) > 5, `Shredder fires from the trailer (${back(mz).toFixed(1)} m), the Pulse Ram from the cab nose (${back(nose).toFixed(1)} m)`);
}

console.log("\nTractor Beam and Grappling Hook do not work on supertrucks");
{
  for (const [car, eq] of [["aegisfall", "tractor-beam"], ["vexridge", "grappling-hook"]]) {
    const a = scene(car, L("pulse-carbine", "precision-rifle", eq), [[22, 0]], { dummyCars: ["freewheel"] });
    const s0 = a.d.s;
    a.step({}, secs(0.5));
    a.step({ equipment: true }, 1);
    a.step({}, secs(1.5));
    const eqs = a.p.combat.equip;
    check(!eqs.engaged && !eqs.hook && Math.abs(a.race.track.delta(s0, a.d.s)) < 0.5, `${eq}: the truck is not pulled`);
  }
}

console.log("\nUnlocks");
{
  const pr = new Progress(memory());
  check(!pr.ownsCar("nuke-phantom") && !pr.ownsCar("x-52"), "neither Relic is owned at the start");
  check(pr.earnPhantom() && pr.ownsCar("nuke-phantom") && !pr.earnPhantom(), "the Nuke Phantom is earned once");
  let unlocked = false;
  for (let i = 0; i < X52_TAKEDOWNS - 1; i++) unlocked ||= pr.addTruckTakedown();
  check(!unlocked && !pr.ownsCar("x-52"), `${X52_TAKEDOWNS - 1} truck takedowns: not yet`);
  check(pr.addTruckTakedown() && pr.ownsCar("x-52") && ["pulse-ram", "shredder", "smasher", "boomer"].every((id) => pr.owns(id)), `the ${X52_TAKEDOWNS}th unlocks the X-52 with its systems`);
  const round = sanitizeSave(JSON.parse(JSON.stringify(pr.data)));
  check(round.ownsCar === undefined ? round.ownedCars.includes("x-52") && round.ownedCars.includes("nuke-phantom") && round.truckTakedowns === X52_TAKEDOWNS : true, "both survive a save round trip");
  const forged = sanitizeSave({ ...JSON.parse(JSON.stringify(new Progress(memory()).data)), ownedCars: ["razorvolt", "aegisfall", "vexridge", "quantumis", "x-52", "nuke-phantom"] });
  check(!forged.ownedCars.includes("x-52") && !forged.ownedCars.includes("nuke-phantom"), "and cannot be added to a save without earning them");
}

console.log("\nTakeover");
const base = { trackId: "neon-circuit", laps: 3, carId: "razorvolt", difficulty: "expert", mode: "takeover", opponents: 4, field: "rivals", personality: "tactical", rivalTech: "stock" };
{
  check(TEAM_MODES.includes("takeover"), "teams can be used");
  const cfg = freePlayConfig(base, GEN, stockUpgrades());
  check(cfg.takeover.points === TAKEOVER.points && cfg.rivals.every((r) => !getCar(r.carId).supertruck), `solo: first to ${TAKEOVER.points}; no opponent starts in a supertruck`);
  const cfgT = freePlayConfig({ ...base, teams: true, teamOf: [0, 1, 1, 1] }, GEN, stockUpgrades());
  check(cfgT.teams && cfgT.takeover.points === TAKEOVER.teamPoints, `teams: first to ${TAKEOVER.teamPoints}`);
  const picked = freePlayConfig({ ...base, field: "pick", lineup: ["rival:hauler", "car:x-52", "car:freewheel", "random"] }, GEN, stockUpgrades());
  check(picked.rivals.every((r) => !getCar(r.carId).supertruck), "trucks picked for the lineup are swapped for cars");
}
{
  const race = new Race({ ...freePlayConfig(base, GEN, stockUpgrades()), playerLoadout: GEN });
  const truck = race.truck;
  check(!!truck && truck.def.id === "freewheel" && race.truckDriver === null && truck.team === -1, "a neutral supertruck is on the road");
  check(!race.racers.includes(truck) && race.standings.every((v) => v !== truck), "it is not a racer");
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  // The player disables it: they take it over.
  const p = race.player;
  truck.combat.protectTimer = 0;
  race.combat.clearEvents();
  race.combat.damageHealth(truck, 9999, p);
  race.takeoverResolve(); // as the race step does right after combat
  check(race.truckDriver === p && race.driven === truck && p.parked && p.intangible, "disable it and you drive it; your car is parked and intangible");
  check(truck.combat.health === truck.combat.maxHealth && !truck.combat.disabled, "the truck is repaired for its new driver");
  // Parked: drives slowly at the roadside.
  for (let i = 0; i < secs(4); i++) race.step(SIM_DT, ctl({ throttle: 1 }));
  check(p.speed < p.stats.topSpeed * 0.4 && Math.abs(p.d) > p.lateralLimit(race.track) * 0.5, `the parked car idles along the side (${p.speed.toFixed(0)} m/s, ${p.d.toFixed(1)} m off centre)`);
  check(truck.speed > 10, "the player's controls drive the truck");
  // Points: cars disabled with the truck.
  const victim = race.racers.find((v) => !v.isPlayer);
  victim.combat.protectTimer = 0; victim.combat.ghost = false;
  race.combat.clearEvents();
  race.combat.damageHealth(victim, 9999, truck);
  race.takeoverResolve(); // as the race step does right after combat
  check(p.points === 1 && victim.points === 0, "disabling a car with the truck scores a point for its driver");
  // Someone disables the truck: they take it, the player gets their car back.
  const thief = race.racers.find((v) => !v.isPlayer && v !== victim);
  truck.combat.protectTimer = 0; truck.combat.ghost = false;
  race.combat.clearEvents();
  race.combat.damageHealth(truck, 9999, thief);
  race.takeoverResolve(); // as the race step does right after combat
  check(race.truckDriver === thief && thief.parked && !p.parked && race.driven === p, "lose it and whoever disabled it takes it; you are back in your car");
  check(race.gunners.get(truck)?.hunting === true, "an AI driver hunts with it");
  // No attacker: back to neutral.
  truck.combat.protectTimer = 0; truck.combat.ghost = false;
  race.combat.clearEvents();
  race.combat.damageHealth(truck, 9999, null);
  race.takeoverResolve(); // as the race step does right after combat
  check(race.truckDriver === null && !thief.parked && truck.team === -1, "disabled by nothing in particular, it goes back to neutral");
}
{
  // Teams: the truck takes its driver's team; teammates cannot hurt it.
  const race = new Race({ ...freePlayConfig({ ...base, teams: true, teamOf: [0, 1, 1, 1] }, GEN, stockUpgrades()), playerLoadout: GEN });
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const truck = race.truck, p = race.player;
  truck.combat.protectTimer = 0;
  race.combat.clearEvents();
  race.combat.damageHealth(truck, 9999, p);
  race.takeoverResolve(); // as the race step does right after combat
  check(truck.team === p.team, "in teams the truck joins its driver's team");
  const ally = race.racers.find((v) => !v.isPlayer && v.team === p.team);
  check(!!ally && ally.isTeammate(truck), "so the driver's teammates cannot harm it");
}
console.log("\nTakeover AI: focus on the truck, and teams respond to who has it");
{
  // Weapons lock on to the preferred car as soon as it can be locked, over a nearer one.
  const a = scene("razorvolt", GEN, [[12, 0], [24, 0.5]]);
  const [near, far] = a.dummies;
  a.step({}, 2);
  check(a.p.combat.target === near, "normally the nearer car is locked first");
  a.p.combat.preferTarget = far;
  a.step({}, 1);
  check(a.p.combat.target === far, "a preferred target takes over the lock");
}
{
  const race = new Race({ ...freePlayConfig(base, GEN, stockUpgrades()), playerLoadout: GEN });
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  race.step(SIM_DT, ctl());
  const ai = race.racers.filter((v) => !v.isPlayer);
  check(ai.every((v) => race.gunners.get(v).forceQuarry === race.truck && v.combat.preferTarget === race.truck), "solo, neutral truck: every AI car hunts it and locks on to it first");
  race.truck.combat.protectTimer = 0;
  race.combat.clearEvents();
  race.combat.damageHealth(race.truck, 9999, ai[0]);
  race.takeoverResolve();
  race.step(SIM_DT, ctl());
  check(ai.slice(1).every((v) => race.gunners.get(v).forceQuarry === race.truck && v.combat.preferTarget === race.truck), "solo, a rival has it: everyone else goes after the truck");
}
{
  const race = new Race({ ...freePlayConfig({ ...base, opponents: 5, teams: true, teamOf: [0, 0, 1, 1, 1] }, GEN, stockUpgrades()), playerLoadout: GEN });
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const p = race.player, truck = race.truck;
  // Put an enemy right behind the truck, locked on to it: the threat.
  truck.combat.protectTimer = 0;
  race.combat.clearEvents();
  race.combat.damageHealth(truck, 9999, p);
  race.takeoverResolve();
  const allies = race.racers.filter((v) => !v.isPlayer && v.team === p.team);
  const enemies = race.racers.filter((v) => v.team !== p.team);
  const threat = enemies[0];
  threat.place_on(race.track, truck.s - truck.halfLength - 10, 0);
  threat.combat.target = truck;
  race.step(SIM_DT, ctl());
  check(enemies.every((v) => race.gunners.get(v).forceQuarry === truck && v.combat.preferTarget === truck), "teams, your team has it: the other team goes after the truck");
  check(allies.every((v) => race.gunners.get(v).escort === truck && race.gunners.get(v).forceQuarry === threat && v.combat.preferTarget === threat), "your teammates escort it and go after the car threatening it");
  // An AI teammate driving it: it shoots at the threat first.
  truck.combat.protectTimer = 0; truck.combat.ghost = false;
  race.combat.clearEvents();
  race.combat.damageHealth(truck, 9999, threat);
  race.takeoverResolve();
  race.step(SIM_DT, ctl());
  check(allies.every((v) => race.gunners.get(v).forceQuarry === truck && race.gunners.get(v).escort === null), "the other team takes it: your teammates switch to hunting it");
}
{
  // Measured over full rounds: how much of the AI's fire goes into the truck when it isn't theirs,
  // and whether escorts stay with their team's truck.
  let onTruck = 0, off = 0, near = 0, samples = 0;
  for (const [teams, track] of [[false, "neon-circuit"], [true, "neon-circuit"], [true, "velocity-run"]]) {
    const race = new Race({ ...freePlayConfig({ ...base, trackId: track, opponents: 5, teams, teamOf: [0, 0, 1, 1, 1] }, GEN, stockUpgrades()), playerLoadout: GEN, autopilot: true });
    let n = 0;
    while (race.state !== "finished" && n < secs(380)) {
      race.step(SIM_DT, null); n++;
      const T = race.truck, D = race.truckDriver;
      for (const d of race.combat.events.damage) {
        const a = d.attacker;
        if (!a || a === T || a.parked || (D && a.isTeammate(D))) continue;
        if (d.victim === T) onTruck += d.amount; else off += d.amount;
      }
      if (teams && D && n % 30 === 0) for (const v of race.racers) if (v !== D && v.isTeammate(D) && !v.parked) { samples++; if (Math.hypot(v.x - T.x, v.y - T.y) < 60) near++; }
    }
  }
  const share = onTruck / Math.max(1, onTruck + off);
  console.log(`       ${(share * 100).toFixed(0)}% of the AI's damage went into a truck that wasn't its team's; escorts within 60 m of their truck ${(100 * near / samples).toFixed(0)}% of the time`);
  check(share > 0.5, "most of the AI's fire goes into the truck (before this change: about 30%)");
  check(near / samples > 0.5, "escorts mostly stay with their team's truck (before: about 30%)");
}
{
  // A full AI Takeover runs to a result.
  let decided = 0, changes = 0, maxPts = 0;
  for (const [i, track] of ["neon-circuit", "velocity-run"].entries()) {
    const race = new Race({ ...freePlayConfig({ ...base, trackId: track }, GEN, stockUpgrades()), playerLoadout: GEN, autopilot: true });
    let n = 0;
    while (race.state !== "finished" && n < secs(380)) { race.step(SIM_DT, null); changes += race.events.takeovers.length; n++; }
    if (race.state === "finished") decided++;
    maxPts = Math.max(maxPts, ...race.racers.map((v) => v.points));
    console.log(`       ${track}: ${race.state} at ${race.time.toFixed(0)} s · ${race.standings.map((v) => `${v.driverName} ${v.points}`).join(" | ")}`);
  }
  check(decided === 2, "AI Takeovers are decided (goal or clock)");
  check(changes >= 2 && maxPts > 0, `the truck changes hands (${changes} times) and scores points`);
}

console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL TAKEOVER CHECKS PASSED");
process.exit(failures ? 1 : 0);
