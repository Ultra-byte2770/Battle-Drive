// Save compatibility: a save written by an earlier version must load into the current one
// with nothing lost and every newer field filled with a sensible default; the current
// format must round-trip exactly; and a loaded old save must be playable straight away.
//
//   npm run build && npm run test:compat
import fs from "node:fs";
import { Progress, sanitizeSave, SAVE_KEY, newSave } from "../dist/js/progression/Save.js";
import { Race } from "../dist/js/race/Race.js";
import { eventConfig, freePlayConfig } from "../dist/js/race/Setups.js";
import { EVENTS } from "../dist/js/data/campaign.js";
import { SIM_DT } from "../dist/js/core/units.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const memory = (init) => { const m = new Map(init ? [[SAVE_KEY, init]] : []); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };

console.log("\nMilestone 6 save (before campaign, records, lessons and options existed)");
const old = fs.readFileSync(new URL("./fixtures/save-m6.json", import.meta.url), "utf8");
const pr = new Progress(memory(old));
const d = pr.data;
check(d.credits === 1340 && d.owned.length === 6 && d.itemLevels["pulse-carbine"] === 3, "credits, owned items and item levels kept");
check(d.cars.razorvolt.upgrades.topSpeed === 3 && d.cars.vexridge.upgrades.handling === 2, "vehicle upgrades kept");
check(d.cars.razorvolt.presets[0].name === "Close range" && d.cars.razorvolt.presets[0].weapons[0] === "scattergun", "named presets kept");
check(d.cars.vexridge.presets[0].weapons[0] === "flamethrower" && d.cars.vexridge.presets.length === 5, "short preset lists filled up to five, existing entries kept");
check(d.cars.quantumis.presets.length === 5, "an empty preset list gets five defaults");
check(d.selectedCar === "vexridge" && d.stats.races === 12 && d.stats.wins === 4, "selected car and statistics kept");
check(d.settings.laps === 3 && d.settings.field === "mirror" && d.settings.track === "neon-circuit" && d.settings.opponents === 3 && d.settings.personality === "tactical", "old race settings kept; newer ones (track, opponents, personality) defaulted");
check(Object.keys(d.campaign).length === 0 && Object.keys(d.records).length === 0 && d.lessons.length === 0, "campaign, records and lessons start empty");
check(d.options.volume === 0.7 && d.options.camera === "follow" && d.options.minimap === true && d.options.effects === "full" && d.options.showFps === false && Object.keys(d.options.bindings).length === 0, "options get their defaults");
check(pr.divisionUnlocked("rookie") && !pr.divisionUnlocked("combat"), "campaign starts at the Rookie division");
// Playable straight away: an event and a free-play race with the old preset.
let raced = true;
try {
  const r1 = new Race(eventConfig(EVENTS[0], "vexridge", pr.loadoutFor("vexridge"), pr.car("vexridge").upgrades));
  for (let i = 0; i < 600; i++) r1.step(SIM_DT, null);
  const r2 = new Race(freePlayConfig({ ...d.settings, carId: "razorvolt", trackId: d.settings.track }, pr.loadoutFor("razorvolt"), pr.car("razorvolt").upgrades));
  for (let i = 0; i < 600; i++) r2.step(SIM_DT, null);
  raced = r1.player.combat.slots[0].def.id === "flamethrower" && r2.player.combat.slots[0].def.id === "scattergun" && r2.player.combat.slots[1].def.damage > 4;
} catch (e) { raced = false; console.log("   ", e.message); }
check(raced, "the old presets and upgraded items race immediately (Vexridge Flamethrower in an event, upgraded Carbine in Free Play)");
pr.persist();
const again = new Progress(memory(JSON.stringify(pr.data)));
check(JSON.stringify(again.data) === JSON.stringify(pr.data), "after one save in the new format it reloads unchanged");

console.log("\nCurrent format");
const cur = new Progress(memory());
cur.data.credits = 99999;
cur.buy("railgun"); cur.upgradeItem("railgun"); cur.upgradeCar("quantumis", "armor"); cur.install("quantumis", 1, 0, "railgun"); cur.renamePreset("quantumis", 1, "Rail");
cur.recordEvent("r1", { finished: true, place: 1, bestLap: 30.5 }); cur.recordLap("switchback", 26.4, "razorvolt"); cur.completeLesson("tractor");
cur.data.options.bindings.fire = ["KeyL"]; cur.data.options.showFps = true; cur.data.settings.track = "ironworks";
const text = cur.exportText();
check(JSON.stringify(sanitizeSave(JSON.parse(text))) === JSON.stringify(cur.data), "every field round-trips exactly through export and import");
check(JSON.stringify(newSave()) === JSON.stringify(sanitizeSave(JSON.parse(JSON.stringify(newSave())))), "a new game round-trips exactly");

console.log("\nDamaged and foreign data");
check(new Progress(memory("{not json")).data.credits === 500, "unreadable stored data starts a new game instead of crashing");
check(new Progress(memory('{"version":1}')).data.credits === 500, "a save missing required fields is not trusted");
const p2 = new Progress(memory());
check(p2.importText('{"version": 2, "credits": 5, "owned": []}') !== null && p2.data.credits === 500, "a save from a newer version is refused and progress left untouched");
check(p2.importText(JSON.stringify({ hello: "world" })) !== null, "unrelated JSON is refused");
{
  const bad = JSON.parse(old);
  Object.assign(bad.settings, { track: "moon-base", laps: 400, mode: "demolition", opponents: 40, personality: "evil" });
  const s = sanitizeSave(bad).settings;
  check(s.track === "neon-circuit" && s.laps === 5 && s.mode === "battleRace" && s.opponents === 3 && s.personality === "tactical" && s.difficulty === "expert", "race settings the menus cannot offer fall back to defaults; valid ones are kept");
}

console.log(failures === 0 ? "\nALL COMPATIBILITY CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
