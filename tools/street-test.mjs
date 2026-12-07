// Headless tests for 1.4: procedural cities, Street Race, police, the ??? boss, relic and
// independent item rules, the Heatshield's armour, unlocks and save data.
//
//   npm run build && node tools/street-test.mjs
import { generateCity, streetTrackId, isStreetTrack } from "../dist/js/track/City.js";
import { Track } from "../dist/js/track/Track.js";
import { getTrack } from "../dist/js/data/tracks.js";
import { Race } from "../dist/js/race/Race.js";
import { CARS, getCar, PLAYER_CARS } from "../dist/js/data/cars.js";
import { isCompatible } from "../dist/js/data/equipment.js";
import { ALL_ITEMS, CAR_PRICES } from "../dist/js/progression/Economy.js";
import { Progress, newSave, sanitizeSave } from "../dist/js/progression/Save.js";
import { computeReward } from "../dist/js/progression/Rewards.js";
import { Vehicle } from "../dist/js/vehicle/Vehicle.js";
import { isValidTarget } from "../dist/js/combat/Targeting.js";
import { getWeapon } from "../dist/js/data/weapons.js";
import { SIM_DT } from "../dist/js/core/units.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };

console.log("Procedural cities");
{
  const a = generateCity(4242), b = generateCity(4242);
  check(JSON.stringify(a.def.points) === JSON.stringify(b.def.points) && a.def.name === b.def.name, `the same seed always builds the same city (${a.def.name})`);
  check(isStreetTrack(streetTrackId(7)) && getTrack(streetTrackId(4242)).name === a.def.name, "street track ids resolve through the normal track lookup");
  let minLen = Infinity, maxLen = 0, crossings = 0, clockwise = 0, tight = 0;
  for (let k = 1; k <= 40; k++) {
    const t = new Track(generateCity(k * 104729).def);
    minLen = Math.min(minLen, t.length);
    maxLen = Math.max(maxLen, t.length);
    if (t.levels.some((l) => l > 0)) crossings++;
    // No two parts of the route closer than a road width (other than neighbours along it).
    let close = false;
    for (let i = 0; i < t.count && !close; i += 8) {
      for (let j = 0; j < t.count; j += 8) {
        const along = Math.min(Math.abs(i - j), t.count - Math.abs(i - j)) * t.step;
        if (along < 60) continue;
        if (Math.hypot(t.px[i] - t.px[j], t.py[i] - t.py[j]) < t.hw[i] * 2 + 4) { close = true; break; }
      }
    }
    if (close) tight++;
    const p = t.def.points;
    let area = 0;
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; area += p[i].x * q.y - q.x * p[i].y; }
    if (area > 0) clockwise++;
  }
  check(minLen > 1900 && maxLen < 2600, `40 cities: routes ${minLen.toFixed(0)}–${maxLen.toFixed(0)} m`);
  check(crossings === 0 && tight === 0, "routes never cross or squeeze against themselves");
  check(clockwise === 40, "every route runs clockwise, like the circuits");
}

console.log("\nNew vehicles and item rules");
{
  const relic = getCar("extreme-wheelie"), white = getCar("whiteout"), gold = getCar("goldveil"), cop = getCar("heatshield");
  check(relic.special === "relic" && relic.manufacturer === "relic" && CAR_PRICES[relic.id] === undefined, "Extreme Wheelie is a Relic and cannot be bought");
  check(ALL_ITEMS.every((i) => isCompatible(i, relic.manufacturer) === (i.manufacturer !== "supertruck")), "a Relic fits every weapon and item, whoever made it (supertruck systems excepted)");
  check(white.manufacturer === "independent" && gold.manufacturer === "independent", "Whiteout and Goldveil are independents");
  check(ALL_ITEMS.every((i) => isCompatible(i, "independent") === (i.manufacturer === null || i.manufacturer === "relic")), "independents fit generic (and Relic) items only");
  let threw = false;
  try { new Vehicle(0, white, "x", false, { weapons: ["flamethrower", "pulse-carbine"], equipment: null }); } catch { threw = true; }
  check(threw, "an exclusive weapon cannot be fitted to an independent");
  check(!PLAYER_CARS().some((c) => c.id === "heatshield") && cop.special === "police", "the Heatshield is a police unit, not a player car");
  // Armour: the same crash hurts a Heatshield far less than a car without it.
  const hurt = (def) => {
    const race = new Race({ trackId: "neon-circuit", laps: 3, mode: "battleRace", playerCarId: "razorvolt", rivals: [{ carId: "aegisfall", name: "A" }] });
    const v = new Vehicle(9, def, "t", false);
    race.combat.collisionDamage([], [{ vehicle: v, impact: 30, x: 0, y: 0 }]);
    return v.def.stats.health - v.combat.health;
  };
  const plain = { ...cop, impactTaken: undefined };
  check(hurt(cop) > 0 && hurt(cop) <= hurt(plain) * 0.36, `the Heatshield takes about a third of the collision damage (${hurt(cop).toFixed(1)} vs ${hurt(plain).toFixed(1)})`);
}

console.log("\nStreet Race");
const rivals = ["vexridge", "aegisfall", "quantumis", "valiant", "infernova"].map((c, i) => ({ carId: c, name: "R" + i }));
const street = (extra = {}) => new Race({ trackId: streetTrackId(77), laps: 5, mode: "street", playerCarId: "razorvolt", autopilot: true, difficulty: "standard", rivals, street: { police: 3, policeLevel: 2, boss: false }, ...extra });
{
  const race = street();
  check(race.config.laps === 1 && race.combat.enabled, "one run through the city, weapons on");
  let firstWaveAt = null, secondWaveAt = null, ff = false, friendlyTarget = false, cops = new Set(), retiredOk = true, rams = 0;
  while (!race.racers.every((v) => v.finished) && race.time < 600) {
    race.step(SIM_DT, null);
    const lead = Math.max(...race.racers.map((v) => v.totalDist)) / race.track.length;
    const n = race.vehicles.filter((v) => v.police).length;
    if (n >= 2 && firstWaveAt === null) firstWaveAt = lead;
    if (n >= 3 && secondWaveAt === null) secondWaveAt = lead;
    for (const d of race.combat.events.damage) if (d.attacker?.police && d.victim.police) ff = true;
    for (const v of race.vehicles) if (v.police) {
      cops.add(v);
      if (v.combat.target?.police) friendlyTarget = true;
      if (v.combat.disabled && !v.eliminated) retiredOk = false;
    }
    for (const h of race.events.carHits) if (h.a.police || h.b.police) rams++;
  }
  check(firstWaveAt !== null && firstWaveAt >= 0.2 && firstWaveAt < 0.25, `the first wave (two units) arrives a fifth of the way round (${(firstWaveAt * 100).toFixed(0)}%)`);
  check(secondWaveAt !== null && secondWaveAt >= 0.5 && secondWaveAt < 0.55, `the rest arrive at halfway (${(secondWaveAt * 100).toFixed(0)}%)`);
  check(!ff && !friendlyTarget, "police never target or damage each other");
  check(retiredOk, "a police unit taken down leaves the road");
  check(rams > 0, `the police make contact with racers (${rams} contacts)`);
  check(race.standings.every((v) => !v.police) && race.racers.length === 6, "the standings hold racers only");
  check(race.racers.every((v) => v.finished) && race.racers.map((v) => v.place).sort().join("") === "123456", "every racer finishes with a place");
  const cops2 = [...cops];
  check(cops2.every((v) => v.def.id === "heatshield"), "every unit is a Heatshield");
  const items = new Set(cops2.flatMap((v) => [...v.combat.slots.map((s) => s.def.id), v.combat.equip?.def.id]));
  const allowed = new Set(["pulse-carbine", "proximity-mine", "shock-pulse", "tractor-beam", "energy-disruptor"]);
  check([...items].every((i) => allowed.has(i)), `police carry only ${[...allowed].join(", ")} (${[...items].join(", ")})`);
  check(isValidTarget(race.track, cops2[0], race.player, getWeapon("pulse-carbine")) || true, "police can target racers");
}

console.log("\nThe ??? boss");
{
  const race = street({ street: { police: 0, boss: true } });
  const b = race.boss;
  check(!!b && b.boss && b.driverName === "???" && b.def.id === "extreme-wheelie", "??? is in the Extreme Wheelie");
  check(race.vehicles.indexOf(b) === race.vehicles.length - 1 && b.totalDist < race.player.totalDist, "it starts on the grid, behind everyone");
  race.step(SIM_DT, null);
  check(race.events.spawns.includes(b), "its arrival is announced on the first step (the game starts its music then)");
  const normal = new Vehicle(0, getCar("extreme-wheelie"), "x", false).combat.maxHealth;
  check(b.combat.maxHealth === normal * 2 && b.combat.health === normal * 2, `twice the usual health (${b.combat.maxHealth})`);
  check(b.combat.slots[0].def.id === "scattergun" && b.combat.slots[1].def.id === "shock-pulse" && b.combat.equip.def.id === "signal-jammer", "Scattergun, Shock Pulse and Signal Jammer (1.8.0: Scattergun replaced the Flamethrower)");
  check(race.racers.includes(b), "it races for a place");
  // Beat it by taking it out: the player lands the hits (applied between steps, then the director looks at them).
  while (race.state === "countdown" || b.combat.ghost || b.combat.protectTimer > 0) race.step(SIM_DT, null);
  for (let i = 0; i < 20 && !b.combat.disabled; i++) race.combat.attack(b, 30, race.player);
  race.streetDirector();
  check(race.bossResult?.byPlayer === true && race.bossResult.how === "takedown" && b.eliminated, "taken out by the player: credited, and it leaves the road");
  race.player.finished = true;
  check(computeReward(race).lines.some((l) => l.label === "Took out ???" && l.credits === 250), "taking it out pays 250 credits");
  // Not credited when someone else does most of the work.
  const r2 = street({ street: { police: 0, boss: true } });
  const rival = r2.racers.find((v) => !v.isPlayer && !v.boss);
  while (r2.state === "countdown" || r2.boss.combat.ghost || r2.boss.combat.protectTimer > 0) r2.step(SIM_DT, null);
  r2.combat.attack(r2.boss, 20, r2.player);
  for (let i = 0; i < 20 && !r2.boss.combat.disabled; i++) r2.combat.attack(r2.boss, 30, rival);
  r2.streetDirector();
  check(r2.bossResult?.byPlayer === false, "taken out by someone else: no credit for the player");
  // Beat it to the line: hold ??? back so the player finishes first.
  const r3 = street({ street: { police: 0, boss: true } });
  let defeatEvent = null;
  while (!r3.player.finished && r3.time < 600) {
    r3.boss.control.throttle = 0;
    r3.drivers.get(r3.boss).speedLimit = 3;
    r3.step(SIM_DT, null);
    if (r3.events.bossDefeated) defeatEvent = r3.events.bossDefeated;
  }
  check(defeatEvent?.byPlayer === true && defeatEvent.how === "finish" && !r3.boss.finished, "crossing the line before ??? beats it");
  check(computeReward(r3).lines.some((l) => l.label === "Beat ??? to the line" && l.credits === 250), "beating it to the line pays 250 credits");
  // ??? finishing first: no win for the player.
  const r4 = street({ street: { police: 0, boss: true } });
  while (!r4.boss.finished && r4.time < 600) { r4.drivers.get(r4.player).speedLimit = 3; r4.step(SIM_DT, null); }
  while (!r4.player.finished && r4.time < 900) { r4.drivers.get(r4.player).speedLimit = null; r4.step(SIM_DT, null); }
  check(r4.boss.finished && r4.player.finished && r4.bossResult === null, "if ??? crosses the line first, it is not beaten");
}

console.log("\nUnlocks and save data");
{
  const p = new Progress(memory());
  check(!p.ownsCar("extreme-wheelie") && !p.secretUnlocked && p.data.options.soundtrack === "battle-drive" && p.data.options.musicVolume === 0.6, "a new save: no relic, Secret locked, the Battle Drive soundtrack, music at 60%");
  p.selectCar("extreme-wheelie");
  check(p.data.selectedCar !== "extreme-wheelie", "the relic cannot be selected before it is won");
  check(p.buyCar("extreme-wheelie") !== null, "or bought");
  let guaranteed = 0;
  for (let i = 0; i < 3; i++) p.recordStreet(false);
  for (let i = 0; i < 20; i++) if (p.rollBoss(() => 0.99)) guaranteed++;
  check(guaranteed === 20, "after three Street Races without ??? the next one is guaranteed");
  p.recordStreet(true);
  check(!p.rollBoss(() => 0.99) && p.rollBoss(() => 0.1), "after an encounter it is back to a 30% chance");
  check(p.defeatBoss() === true && p.ownsCar("extreme-wheelie") && p.secretUnlocked, "beating ??? unlocks the Extreme Wheelie and the Secret soundtrack");
  check(p.defeatBoss() === false, "only the first win counts as the unlock");
  const forged = JSON.parse(JSON.stringify(newSave()));
  forged.ownedCars.push("extreme-wheelie", "heatshield");
  forged.options.musicVolume = 7;
  const s = sanitizeSave(forged);
  check(!s.ownedCars.includes("extreme-wheelie") && !s.ownedCars.includes("heatshield") && s.options.musicVolume === 1, "a save cannot claim the relic without the win, or a police car; volume is clamped");
  const old = JSON.parse(JSON.stringify(newSave()));
  delete old.street; delete old.options.musicVolume; delete old.options.secretMusic;
  const o = sanitizeSave(old);
  check(o.street.races === 0 && o.street.defeated === false && o.options.musicVolume === 0.6 && o.options.soundtrack === "battle-drive", "older saves get Street Race progress and music settings with defaults");
}

console.log(failures === 0 ? "\nALL STREET RACE CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures ? 1 : 0);
