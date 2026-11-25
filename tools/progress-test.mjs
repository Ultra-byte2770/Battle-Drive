// Headless tests of Milestone 6: economy, ownership, upgrades (and their effect in the
// simulation), presets, rewards, save / export / import.
//
//   npm run build && npm run test:progress
import { Progress, newSave, sanitizeSave, SAVE_KEY, PRESETS_PER_CAR } from "../dist/js/progression/Save.js";
import { ALL_ITEMS, PRICES, CAR_UPGRADES, CAR_UPGRADE_PRICES, itemUpgradePrice, getItem, upgradedStats, stockUpgrades, weaponAtLevel, equipmentAtLevel, STARTING_CREDITS, MAX_LEVEL } from "../dist/js/progression/Economy.js";
import { computeReward } from "../dist/js/progression/Rewards.js";
import { Race } from "../dist/js/race/Race.js";
import { Vehicle } from "../dist/js/vehicle/Vehicle.js";
import { CARS, getCar, STARTER_CAR_IDS } from "../dist/js/data/cars.js";
import { CAR_PRICES } from "../dist/js/progression/Economy.js";
import { getWeapon } from "../dist/js/data/weapons.js";
import { getEquipment } from "../dist/js/data/equipment.js";
import { SIM_DT } from "../dist/js/core/units.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), map: m }; };
const rich = (store = memory()) => { const p = new Progress(store); p.data.credits = 100000; return p; };

console.log("\nNew game");
{
  const p = new Progress(memory());
  check(p.data.credits === STARTING_CREDITS && CARS.every((c) => p.car(c.id)), `starts with ${STARTING_CREDITS} credits; every vehicle has a save slot`);
  check(p.owns("pulse-carbine") && p.owns("precision-rifle") && p.owns("tractor-beam") && p.data.owned.length === 3, "starter items: Pulse Carbine, Precision Rifle, Tractor Beam");
  check(CARS.every((c) => p.car(c.id).presets.length === PRESETS_PER_CAR), "five presets per car");
  check(ALL_ITEMS.every((i) => (typeof PRICES[i.id] === "number") === (i.manufacturer !== "relic" && i.manufacturer !== "supertruck")), "every item has a price, except Relic items and supertruck systems (never sold)");
  check(p.buy("null-lance") !== null && !p.owns("null-lance"), "a Relic item cannot be bought");
}

console.log("\nShop and ownership");
{
  const p = new Progress(memory());
  const c0 = p.data.credits;
  check(p.buy("railgun") !== null && !p.owns("railgun") && p.data.credits === c0, "cannot buy what you cannot afford");
  check(p.buy("scattergun") === null && p.owns("scattergun") && p.data.credits === c0 - PRICES.scattergun, "buying deducts the price and grants the item");
  const c1 = p.data.credits;
  check(p.buy("scattergun") !== null && p.data.credits === c1 && p.data.owned.filter((i) => i === "scattergun").length === 1, "an owned item cannot be bought again (no duplicate copies)");
  // One purchase serves every compatible car.
  check(p.install("razorvolt", 0, 0, "scattergun") === null && p.install("aegisfall", 0, 0, "scattergun") === null && p.install("quantumis", 2, 1, "scattergun") === null, "one copy installs on any number of cars and presets");
  check(p.data.credits === c1, "installing is free");
}

console.log("\nCompatibility in the garage");
{
  const p = rich();
  p.buy("flamethrower"); p.buy("phase-shield");
  check(p.install("vexridge", 0, 0, "flamethrower") === null, "Vantage weapon installs on the Vantage car");
  check(p.install("razorvolt", 0, 0, "flamethrower") !== null, "and is refused on a Redline car");
  check(p.install("quantumis", 0, 2, "phase-shield") === null && p.install("aegisfall", 0, 2, "phase-shield") !== null, "Parallax equipment only on the Parallax car");
  check(p.install("razorvolt", 0, 0, "railgun") !== null, "an item that is not owned cannot be installed");
  check(p.install("razorvolt", 0, 2, "pulse-carbine") !== null && p.install("razorvolt", 0, 0, "tractor-beam") !== null, "weapons go in weapon slots, equipment in the equipment slot");
  const before = [...p.activePreset("razorvolt").weapons];
  check(p.install("razorvolt", 0, 0, before[1]) === null && p.activePreset("razorvolt").weapons[0] === before[1] && p.activePreset("razorvolt").weapons[1] === before[0], "installing the other slot's weapon swaps the two (never two of the same)");
  check(p.install("razorvolt", 0, 2, null) === null && p.activePreset("razorvolt").equipment === null, "the equipment slot can be emptied");
}

console.log("\nVehicle upgrades");
{
  const p = rich();
  const c0 = p.data.credits;
  for (let i = 0; i < 4; i++) p.upgradeCar("razorvolt", "topSpeed");
  check(p.car("razorvolt").upgrades.topSpeed === 5 && c0 - p.data.credits === 150 + 300 + 500 + 750, "Level 1 to 5 costs 150 + 300 + 500 + 750 credits");
  check(p.upgradeCar("razorvolt", "topSpeed") !== null && p.car("razorvolt").upgrades.topSpeed === 5, "cannot exceed Level 5");
  check(p.car("aegisfall").upgrades.topSpeed === 1 && p.car("vexridge").upgrades.topSpeed === 1, "vehicle upgrades are independent per vehicle");
  const base = getCar("razorvolt").stats;
  const all5 = { topSpeed: 5, acceleration: 5, braking: 5, handling: 5, stability: 5, armor: 5 };
  const s = upgradedStats(base, all5);
  check(near(s.topSpeed, base.topSpeed * 1.12) && near(s.acceleration, base.acceleration * 1.2) && near(s.braking, base.braking * 1.16) && near(s.handling, base.handling * 1.16) && near(s.stability, base.stability * 1.2) && near(s.health, base.health * 1.2),
    "Level 5 gains: top speed +12%, acceleration +20%, braking +16%, handling +16%, stability +20%, armor +20%");
  check(s.mass === base.mass && s.energy === base.energy, "mass and energy capacity stay fixed");
  const s3 = upgradedStats(base, { ...stockUpgrades(), topSpeed: 3 });
  check(near(s3.topSpeed, base.topSpeed * 1.06), "levels are additive on the Level 1 base (Level 3 = +6% top speed)");
  check(CAR_UPGRADES.length === 6 && CAR_UPGRADE_PRICES.length === MAX_LEVEL - 1, "six categories, five levels");
  // They really change the car in the simulation.
  const stock = new Vehicle(0, getCar("razorvolt"), "a", false), tuned = new Vehicle(1, getCar("razorvolt"), "b", false, undefined, all5);
  check(near(tuned.stats.topSpeed, stock.stats.topSpeed * 1.12) && near(tuned.stats.accel, stock.stats.accel * 1.2) && near(tuned.combat.maxHealth, stock.combat.maxHealth * 1.2), "the simulated car gets the upgraded statistics");
  const lap = (upgrades) => {
    const race = new Race({ trackId: "neon-circuit", laps: 2, mode: "race", playerCarId: "razorvolt", opponentCarIds: [], autopilot: true, playerUpgrades: upgrades });
    while (!race.player.finished) race.step(SIM_DT, null);
    return race.player.bestLapTime;
  };
  const a = lap(undefined), b = lap(all5);
  check(b < a - 1, `a fully upgraded Razorvolt laps faster (${b.toFixed(2)} s vs ${a.toFixed(2)} s stock)`);
}

console.log("\nItem upgrades");
{
  const p = rich();
  p.buy("standard-barrier");
  const c0 = p.data.credits;
  check(p.upgradeItem("pulse-carbine") === null && p.itemLevel("pulse-carbine") === 2 && c0 - p.data.credits === itemUpgradePrice(getItem("pulse-carbine"), 1), "upgrading an item costs its listed price and raises its level");
  check(p.upgradeItem("railgun") !== null, "cannot upgrade an item that is not owned");
  for (let i = 0; i < 6; i++) p.upgradeItem("pulse-carbine");
  check(p.itemLevel("pulse-carbine") === 5, "one linear path, capped at Level 5");
  check(near(weaponAtLevel(getWeapon("pulse-carbine"), 5).damage, 4 * 1.2) && weaponAtLevel(getWeapon("pulse-carbine"), 1) === getWeapon("pulse-carbine"), "Level 5 weapon: +20% damage; Level 1 is unchanged");
  check(near(equipmentAtLevel(getEquipment("standard-barrier"), 5).shieldHp, 35 * 1.32) && near(equipmentAtLevel(getEquipment("tractor-beam"), 5).pull, 13 * 1.24), "Level 5 Standard Barrier +32% durability, Tractor Beam +24% pull");
  // The level belongs to the item: it shows up on every car that carries it.
  const la = p.loadoutFor("razorvolt"), lb = p.loadoutFor("aegisfall");
  check(la.levels["pulse-carbine"] === 5 && lb.levels["pulse-carbine"] === 5, "the upgrade applies to every installation of the item");
  const v = new Vehicle(0, getCar("aegisfall"), "x", false, lb);
  check(near(v.combat.slots[0].def.damage, 4.8), "and reaches the weapon the car actually fires");
  // In a race: upgraded Carbine does 4.8 per hit.
  const race = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: "aegisfall", opponentCarIds: ["vexridge"], playerLoadout: lb, rivalLoadouts: [{ weapons: ["pulse-carbine", "precision-rifle"], equipment: null }] });
  const d = race.vehicles[0];
  race.drivers.delete(d); race.gunners.delete(d);
  const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, ...o });
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  race.player.place_on(race.track, 20, 0); d.place_on(race.track, 32, 0);
  for (const x of race.vehicles) { x.speed = 0; x.throttle = 0; x.combat.target = null; }
  for (let i = 0; i < 20; i++) race.step(SIM_DT, ctl({ fire: true }));
  check(near(d.combat.maxHealth - d.combat.health, 4.8 * race.player.combat.shotsHit, 1e-6) && race.player.combat.shotsHit >= 1, "a hit in the race deals the upgraded damage");
  const rival = new Race({ trackId: "neon-circuit", laps: 5, playerCarId: "razorvolt", rivalItemLevel: 3, rivalUpgrades: { ...stockUpgrades(), topSpeed: 4 } });
  const r0 = rival.vehicles[0];
  check(r0.combat.slots[0].def.damage > getWeapon(r0.combat.slots[0].def.id).damage * 1.09 - 1e-9 && r0.stats.topSpeed > new Vehicle(9, r0.def, "s", false).stats.topSpeed * 1.08, "\"matched\" rivals receive the same kind of upgrades through the same rules");
}

console.log("\nPresets");
{
  const p = rich();
  p.buy("scattergun"); p.buy("overdrive");
  p.selectPreset("razorvolt", 2);
  p.install("razorvolt", 2, 0, "scattergun"); p.install("razorvolt", 2, 2, "overdrive");
  p.renamePreset("razorvolt", 2, "  Close range  ");
  const pr = p.car("razorvolt").presets[2];
  check(pr.name === "Close range" && pr.weapons[0] === "scattergun" && pr.equipment === "overdrive", "a preset stores two weapons and one equipment item, and can be renamed");
  check(p.car("razorvolt").presets[0].weapons[0] === "pulse-carbine", "other presets are untouched");
  check(p.duplicatePreset("razorvolt", 2, 4) === null && p.car("razorvolt").presets[4].weapons[0] === "scattergun" && p.car("razorvolt").presets[4].name === "Close range copy", "duplicate copies a preset into another slot");
  p.car("razorvolt").presets[4].weapons[0] = "pulse-carbine";
  check(p.car("razorvolt").presets[2].weapons[0] === "scattergun", "the copy is independent of the original");
  const lo = p.loadoutFor("razorvolt");
  check(lo.weapons[0] === "scattergun" && lo.equipment === "overdrive", "the selected preset is what the car takes to the race");
  check(p.car("aegisfall").activePreset === 0, "presets are per car");
  p.renamePreset("razorvolt", 2, "   ");
  check(p.car("razorvolt").presets[2].name === "Close range", "an empty name is ignored");
}

console.log("\nRace rewards");
{
  const finish = (cfg, tweak) => {
    const race = new Race({ trackId: "neon-circuit", laps: 2, playerCarId: "razorvolt", autopilot: true, ...cfg });
    while (!race.player.finished && race.time < 600) race.step(SIM_DT, null);
    if (tweak) tweak(race);
    return { race, reward: computeReward(race) };
  };
  const line = (r, label) => r.lines.find((l) => l.label.toLowerCase().includes(label))?.credits ?? 0;
  const solo = finish({ mode: "race", opponentCarIds: [] });
  check(line(solo.reward, "completed") === 100 && line(solo.reward, "first") === 0, "completing a race pays 100; no placing bonus with nobody to beat");
  const won = finish({ mode: "race", opponentCarIds: ["aegisfall"] }, (race) => { race.player.place = 1; });
  check(line(won.reward, "first") === 150, "first place against a field +150");
  check(line(solo.reward, "never disabled") === 0 && line(solo.reward, "takedown") === 0, "no combat bonuses in plain Race mode");
  const b = finish({}, (race) => { race.player.place = 2; race.player.combat.takedowns = 3; race.player.combat.timesDisabled = 0; race.fastestLap = { vehicle: race.player, time: 1, lap: 1 }; });
  check(line(b.reward, "second") === 100 && line(b.reward, "takedown") === 75 && line(b.reward, "fastest") === 20 && line(b.reward, "never disabled") === 30, "second +100, takedowns +25 each, fastest lap +20, never disabled +30");
  check(b.reward.total === 100 + 100 + 75 + 20 + 30, `total adds up (${b.reward.total})`);
  const c = finish({}, (race) => { race.player.place = 3; race.player.combat.takedowns = 0; race.player.combat.timesDisabled = 2; race.fastestLap = { vehicle: race.vehicles[0], time: 1, lap: 1 }; });
  check(c.reward.total === 150 && line(c.reward, "third") === 50, "third +50; no bonus for being disabled or without the fastest lap");
  const d = finish({}, (race) => { race.player.place = 4; race.player.combat.takedowns = 0; race.player.combat.timesDisabled = 1; race.fastestLap = null; });
  check(d.reward.total === 100, "fourth place still earns the completion reward");
  const unfinished = new Race({ trackId: "neon-circuit", laps: 2, playerCarId: "razorvolt" });
  check(computeReward(unfinished).total === 0, "an unfinished race pays nothing");
  check(unfinished.rewarded === false, "each race carries a paid-once flag");
}

console.log("\nSaving, export and import");
{
  const store = memory();
  const p = new Progress(store);
  p.buy("scattergun"); p.upgradeCar("vexridge", "handling"); p.selectCar("vexridge"); p.renamePreset("vexridge", 0, "Mine");
  check(store.map.has(SAVE_KEY), "progress is written to browser storage");
  const q = new Progress(store);
  check(q.owns("scattergun") && q.car("vexridge").upgrades.handling === 2 && q.data.selectedCar === "vexridge" && q.data.credits === p.data.credits && q.car("vexridge").presets[0].name === "Mine", "and restored on the next launch");
  const text = p.exportText();
  const other = new Progress(memory());
  check(other.importText(text) === null && JSON.stringify(other.data) === JSON.stringify(p.data), "export then import reproduces the save exactly");
  check(other.importText("not json") !== null && other.importText('{"hello":1}') !== null && other.owns("scattergun"), "invalid text is rejected and leaves progress untouched");
  // Tampered / damaged saves are repaired rather than trusted.
  const bad = JSON.parse(text);
  bad.owned.push("death-ray"); bad.itemLevels["pulse-carbine"] = 99; bad.cars.razorvolt.upgrades.topSpeed = 42; bad.credits = -50;
  bad.cars.razorvolt.presets[0] = { name: "x", weapons: ["flamethrower", "flamethrower"], equipment: "phase-shield" };
  delete bad.cars.aegisfall;
  const fixed = sanitizeSave(bad);
  check(!fixed.owned.includes("death-ray") && fixed.itemLevels["pulse-carbine"] === 5 && fixed.cars.razorvolt.upgrades.topSpeed === 5 && fixed.credits === 0, "unknown items dropped, levels clamped to 5, negative credits floored");
  check(fixed.cars.razorvolt.presets[0].weapons[0] === "pulse-carbine" && fixed.cars.aegisfall.presets.length === 5, "illegal presets reset, missing cars restored");
  const future = { ...JSON.parse(text), version: 99 };
  check(other.importText(JSON.stringify(future)) !== null, "a save from a newer version is refused");
  const corrupt = memory(); corrupt.setItem(SAVE_KEY, "{broken");
  const fresh = new Progress(corrupt);
  check(fresh.data.credits === STARTING_CREDITS, "a corrupt stored save falls back to a new game instead of crashing");
  const none = new Progress(null);
  none.buy("scattergun");
  check(none.owns("scattergun"), "works without storage (progress kept in memory only)");
  p.reset();
  check(JSON.stringify(p.data) === JSON.stringify(newSave()), "reset returns to a new game");
}

console.log("\nVehicles for sale");
{
  const p = new Progress(memory());
  check(STARTER_CAR_IDS.every((id) => p.ownsCar(id)) && p.data.ownedCars.length === 4, "the original four are owned from the start");
  const forSale = CARS.filter((c) => !STARTER_CAR_IDS.includes(c.id) && !c.special);
  check(forSale.length === 8 && forSale.every((c) => CAR_PRICES[c.id] > 0), "eight vehicles for sale (four makers' models, the Nuke, two independents, the Freewheel), each with a price");
  check(CAR_PRICES["extreme-wheelie"] === undefined && CAR_PRICES.heatshield === undefined, "the relic and the police unit are never sold");
  check(STARTER_CAR_IDS.every((id) => CAR_PRICES[id] === undefined), "starter vehicles are not sold");
  p.selectCar("infernova");
  check(p.data.selectedCar !== "infernova", "a car not owned cannot be selected");
  check(p.upgradeCar("infernova", "topSpeed") !== null && p.car("infernova").upgrades.topSpeed === 1, "a car not owned cannot be upgraded");
  check(p.buyCar("infernova") !== null && !p.ownsCar("infernova") && p.data.credits === STARTING_CREDITS, "cannot buy without enough credits; nothing is charged");
  p.data.credits = 10000;
  check(p.buyCar("valiant") === null && p.ownsCar("valiant") && p.data.credits === 10000 - CAR_PRICES.valiant && p.data.selectedCar === "valiant", "buying charges the price and selects the car");
  check(p.buyCar("valiant") !== null && p.data.credits === 10000 - CAR_PRICES.valiant, "a car is never sold twice");
  check(p.buyCar("razorvolt") !== null, "starter cars cannot be bought");
  const store = memory();
  const q = new Progress(store); q.data.credits = 5000; q.buyCar("nightglass");
  const r = new Progress(store);
  check(r.ownsCar("nightglass") && r.data.selectedCar === "nightglass", "ownership survives a reload");
  const old = JSON.parse(JSON.stringify(newSave())); delete old.ownedCars; old.selectedCar = "venomstrike";
  const o = sanitizeSave(old);
  check(o.ownedCars.length === 4 && o.selectedCar === CARS[0].id, "a save from before car sales gets the original four, and an unowned selection falls back");
  const forged = JSON.parse(JSON.stringify(newSave())); forged.ownedCars = ["razorvolt", "no-such-car", 7];
  check(sanitizeSave(forged).ownedCars.length === 4, "unknown car ids are dropped; the starter four are always kept");
  // A bought car races with its manufacturer's exclusive items.
  const v = new Progress(memory()); v.data.credits = 99999; v.buyCar("venomstrike"); v.buy("flamethrower");
  check(v.install("venomstrike", 0, 0, "flamethrower") === null, "a Vantage exclusive fits the new Vantage car");
  const race = new Race({ trackId: "neon-circuit", laps: 1, playerCarId: "venomstrike", playerLoadout: v.loadoutFor("venomstrike") });
  for (let i = 0; i < 600; i++) race.step(SIM_DT, null);
  check(race.player.def.id === "venomstrike" && race.vehicles.length === 4, "a new car can race (default field of three)");
}

console.log(failures === 0 ? "\nALL PROGRESSION CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
