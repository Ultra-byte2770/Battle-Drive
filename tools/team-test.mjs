// Headless tests for v1.7: teams. No friendly fire, the three ways a team wins, Free Play
// team choices, and the Team Series in the campaign.
//
//   npm run build && node tools/team-test.mjs
import { Race } from "../dist/js/race/Race.js";
import { SIM_DT } from "../dist/js/core/units.js";
import { SLIPSTREAM } from "../dist/js/vehicle/VehiclePhysics.js";
SLIPSTREAM.topSpeed = 0;
SLIPSTREAM.accel = 0;
import { getWeapon } from "../dist/js/data/weapons.js";
import { getCar } from "../dist/js/data/cars.js";
import { DIVISIONS, eventsIn, clearsEvent } from "../dist/js/data/campaign.js";
import { getRival, RIVALS, SPECIAL_RIVALS } from "../dist/js/data/rivals.js";
import { freePlayConfig, eventConfig, teamAssignment, TEAM_BATTLE, TEAM_MODES } from "../dist/js/race/Setups.js";
import { isValidTarget, castRay } from "../dist/js/combat/Targeting.js";
import { Progress } from "../dist/js/progression/Save.js";
import { computeReward, REWARDS } from "../dist/js/progression/Rewards.js";
import { stockUpgrades } from "../dist/js/progression/Economy.js";

let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const ctl = (o = {}) => ({ throttle: 0, steer: 0, fire: false, swap: false, cycleTarget: false, equipment: false, thrust: 0, select: -1, ...o });
const secs = (s) => Math.round(s / SIM_DT);
const GEN = { weapons: ["pulse-carbine", "precision-rifle"], equipment: null };

/** A team race with the AI switched off. teams[i] is rival i's team; positions are [s offset, d] from the player. */
function scene(mode, teams, positions, { loadout = GEN, rivalLoadout = GEN } = {}) {
  const rivals = teams.map((team, i) => ({ carId: "vexridge", name: `R${i}`, loadout: rivalLoadout, team }));
  const race = new Race({ trackId: "velocity-run", laps: 3, playerCarId: "vexridge", mode, playerLoadout: loadout, rivals, teams: true });
  const others = race.vehicles.filter((v) => !v.isPlayer);
  for (const d of others) { race.drivers.delete(d); race.gunners.delete(d); }
  while (race.state === "countdown") race.step(SIM_DT, ctl());
  const p = race.player;
  p.place_on(race.track, 200, 0);
  others.forEach((d, i) => d.place_on(race.track, 200 + positions[i][0], positions[i][1]));
  for (const v of race.vehicles) { v.speed = 0; v.throttle = 0; v.combat.protectTimer = 0; v.combat.ghost = false; }
  return { race, p, others, step: (c, n = 1) => { for (let i = 0; i < n; i++) race.step(SIM_DT, ctl(c)); }, lost: (v) => v.combat.maxHealth - v.combat.health };
}

console.log("\nNo friendly fire");
{
  const a = scene("battleRace", [0, 1], [[20, 0], [40, 0]]);
  const [mate, foe] = a.others;
  check(a.p.team === 0 && mate.team === 0 && foe.team === 1, "the player is Blue (0); rivals take the team they were given");
  check(a.p.isTeammate(mate) && !a.p.isTeammate(foe) && !a.p.isTeammate(a.p), "isTeammate tells them apart");
  check(!isValidTarget(a.race.track, a.p, mate, getWeapon("precision-rifle")) && isValidTarget(a.race.track, a.p, foe, getWeapon("precision-rifle")), "a teammate cannot be targeted; the rival behind it can");
  // Aim straight through the teammate's centre at the rival lined up behind it.
  foe.place_on(a.race.track, mate.s + 8, mate.d);
  const aim = Math.atan2(mate.y - a.p.y, mate.x - a.p.x);
  const ray = castRay(a.race.track, a.p, a.race.vehicles, a.p.x, a.p.y, aim, 60);
  check(ray.hit === foe, "shots pass through a teammate to the rival beyond");
  check(a.race.combat.attack(mate, 30, a.p) === 0 && a.lost(mate) === 0, "a direct hit on a teammate does nothing");
  a.race.combat.collisionDamage([{ a: a.p, b: mate, x: 0, y: 0, impact: 15 }], []);
  check(a.lost(mate) === 0 && a.lost(a.p) === 0, "teammates bump but a collision does not hurt either");
  a.race.combat.explode(mate.x, mate.y, getWeapon("rocket-launcher"), a.p, 0);
  check(a.lost(mate) === 0, "your explosions do not hurt teammates");
  a.race.combat.jam(mate, 3, a.p);
  check(!mate.combat.status.has("jam"), "nor do jams");
  check(a.race.combat.attack(foe, 10, a.p) > 0, "rivals are hurt as usual");
}
{
  const a = scene("battleRace", [0], [[-14, 0]], { loadout: { weapons: ["proximity-mine", "pulse-carbine"], equipment: null } });
  a.step({ fire: true }, 1);
  a.step({}, secs(0.7));
  const mine = a.race.combat.hazards[0];
  a.others[0].place_on(a.race.track, mine.s, mine.d);
  a.race.combat["updateHazards"](0);
  check(!mine.dead && a.lost(a.others[0]) === 0, "your mines do not go off under a teammate");
}

console.log("\nRace and Battle Race: the first car home wins it for its team");
for (const mode of ["race", "battleRace"]) {
  const a = scene(mode, [0, 1, 1], [[30, 0], [10, 3], [-10, -3]]);
  const [mate] = a.others;
  mate.lap = 3;
  mate.place_on(a.race.track, a.race.track.length - 2, 0);
  mate.totalDist = a.race.track.length * 3 - 2;
  mate.nextCheckpoint = 0;
  mate.speed = 30;
  for (let i = 0; i < secs(1) && a.race.state !== "finished"; i++) a.step({});
  check(a.race.state === "finished" && a.race.teamResult?.winner === 0 && a.race.teamResult.how === "finish", `${mode}: a teammate crossing first wins it for Blue and ends the race`);
  check(a.race.vehicles.every((v) => v.finished) && new Set(a.race.vehicles.map((v) => v.place)).size === a.race.vehicles.length, "everyone is classified");
}

console.log("\nBattle: the first team to the (higher) team goal");
{
  const a = scene("battle", [0, 1, 1], [[30, 0], [60, 0], [90, 0]]);
  check(a.race.battleTarget.takedowns === 10, "(scene uses the race default; Free Play and events set a team goal)");
  const cfg = freePlayConfig({ carId: "razorvolt", trackId: "neon-circuit", mode: "battle", laps: 3, difficulty: "standard", opponents: 3, field: "mixed", personality: "tactical", rivalTech: "stock", teams: true, teamOf: [0, 1, 1] }, GEN, stockUpgrades());
  check(cfg.battle.takedowns === TEAM_BATTLE.takedowns && TEAM_BATTLE.takedowns > 10, `a team Battle goes to ${TEAM_BATTLE.takedowns} takedowns (solo: 10)`);
  const [mate, f1, f2] = a.others;
  mate.combat.takedowns = 4;
  a.p.combat.takedowns = 5;
  f1.combat.takedowns = 8;
  a.step({}, 2);
  check(a.race.state === "racing", "9 for Blue, 8 for Orange: still going (no single car reached 10)");
  a.p.combat.takedowns = 6;
  a.step({}, 2);
  check(a.race.state === "finished" && a.race.teamResult?.winner === 0 && a.race.teamResult.how === "points", "Blue's combined 10 wins it, though no car got 10 on its own");
}

console.log("\nElimination: knock out the whole other team");
{
  const a = scene("elimination", [0, 1, 1], [[30, 0], [60, 0], [90, 0]]);
  const [mate, f1, f2] = a.others;
  a.race["eliminate"](a.p, "strikes", 1);
  check(a.race.state === "racing", "the player is out, but a teammate is still running: the race goes on");
  check(a.race.focus === mate, "and the camera rides with that teammate");
  a.race["eliminate"](f1, "strikes", 1);
  check(a.race.state === "racing", "one rival left: still going");
  a.race["eliminate"](f2, "strikes", 1);
  check(a.race.state === "finished" && a.race.teamResult?.winner === 0 && a.race.teamResult.how === "wipeout", "the last Orange car out: Blue wins");
  check(computeReward(a.race).lines.some((l) => l.credits === REWARDS.teamWin), "a team win pays the team bonus");
}

console.log("\nFree Play team choices");
{
  const base = { carId: "razorvolt", trackId: "neon-circuit", laps: 3, difficulty: "standard", opponents: 4, field: "mixed", personality: "tactical", rivalTech: "stock", teams: true };
  const cfg = freePlayConfig({ ...base, mode: "battleRace", teamOf: [0, 1, 1, 0] }, GEN, stockUpgrades());
  check(cfg.teams && cfg.rivals.map((r) => r.team).join() === "0,1,1,0", "each opponent goes where the player put it");
  check(teamAssignment({ opponents: 3, teamOf: [0, 0, 0] }).includes(1), "at least one opponent is always on the other team");
  check(teamAssignment({ opponents: 3, teamOf: [0, 1, 0] }).join() === "0,1,0", "uneven teams are allowed when the player chooses them");
  for (const mode of ["street", "timeTrial"]) check(!freePlayConfig({ ...base, mode, teamOf: [0, 1, 1, 0] }, GEN, stockUpgrades()).teams, `no teams in ${mode}`);
  check(TEAM_MODES.join() === "race,battleRace,battle,elimination,takeover", "teams are for Race, Battle Race, Battle, Elimination and Takeover (Free Play)");
  for (const mode of TEAM_MODES) {
    const race = new Race({ ...freePlayConfig({ ...base, mode, opponents: 5, teamOf: [0, 1, 0, 1, 1] }, GEN, stockUpgrades()), autopilot: true, ...(mode === "battle" ? { battle: { takedowns: 15, seconds: 120 } } : {}) });
    let n = 0;
    while (race.state !== "finished" && n < secs(400)) { race.step(SIM_DT, null); n++; }
    check(race.state === "finished" && !!race.teamResult, `a Free Play ${mode} with teams runs to a team result (${race.teamResult?.how}, Team ${race.teamResult?.winner === 0 ? "Blue" : "Orange"})`);
  }
}

console.log("\nTeam Series");
{
  const div = DIVISIONS.find((d) => d.id === "teams");
  const champ = DIVISIONS.findIndex((d) => d.id === "championship");
  check(!!div && DIVISIONS.indexOf(div) === champ + 1, "a Team Series division comes after the Championship");
  const evs = eventsIn("teams");
  check(evs.length === 5 && evs.every((e) => e.teams && e.difficulty === "master"), "five team events, all with master drivers");
  check(new Set(evs.map((e) => e.mode)).size >= 4 && evs.every((e) => TEAM_MODES.includes(e.mode)), `in team modes (${evs.map((e) => e.mode).join(", ")})`);
  const company = (carId) => { const m = getCar(carId).manufacturer; return m === "independent" ? null : m; };
  for (const e of evs) {
    check((e.allies?.length ?? 0) + 1 === e.rivals.length, `${e.name}: even teams (${(e.allies?.length ?? 0) + 1} v ${e.rivals.length})`);
    const mine = new Set((e.allies ?? []).map((id) => company(getRival(id).car)).filter(Boolean));
    const theirs = new Set(e.rivals.map((id) => company(getRival(id).car)).filter(Boolean));
    const both = [...mine].filter((m) => theirs.has(m));
    check(both.length === 0, `${e.name}: no company on both sides${both.length ? " (" + both.join(", ") + ")" : ""}`);
    const cfg = eventConfig(e, "razorvolt", GEN, stockUpgrades());
    check(cfg.teams && cfg.rivals.filter((r) => r.team === 0).length === e.allies.length && cfg.rivals.filter((r) => r.team === 1).length === e.rivals.length, `${e.name}: allies drive for Blue, rivals for Orange`);
  }
  const all = [...RIVALS, ...SPECIAL_RIVALS].map((r) => r.car);
  check(new Set(all).size === all.length, "every named rival drives a different car");
  check(clearsEvent(evs[0], { finished: true, place: 4, bestLap: 30, teamWon: true }) && !clearsEvent(evs[0], { finished: true, place: 1, bestLap: 30, teamWon: false }), "a team event is cleared by the team winning, whatever your own place");
  const pr = new Progress(null);
  check(!pr.divisionUnlocked("teams"), "locked at the start");
  for (const e of eventsIn("championship").slice(0, 3)) pr.data.campaign[e.id] = { cleared: true, bestPlace: 1, bestLap: 0, attempts: 1 };
  check(pr.divisionUnlocked("teams"), "opens after three Championship events, like every division");
}

console.log(failures === 0 ? "\nALL TEAM CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
