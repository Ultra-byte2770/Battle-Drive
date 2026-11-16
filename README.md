# Battle Drive — Milestone 7 (Complete Game Content)

Top-down 2D autonomous combat racing. Cars follow the circuit by themselves; you
control a persistent throttle and your lateral position on the road.

## Play it

**No install:** open `dist/battle-drive-standalone.html` in a browser (double-click).
Everything — code, CSS, the four car sprites — is inlined in that one file.

**From the project (needs Node 18+):**

```
npm run serve          # serves the prebuilt dist/ at http://localhost:5173/
```

**Rebuild after editing source:**

```
npm install            # only installs TypeScript
npm run build          # tsc -> dist/js, then tools/build.mjs copies assets and writes the standalone file
npm run serve
npm test               # headless: six suites (racing, combat, arsenal, manufacturer tech, progression, content)
```

The build is `tsc` plus two small zero-dependency Node scripts (`tools/build.mjs`,
`tools/serve.mjs`). There is no Vite config: the sandbox this was built in had no
package registry access, so I used a build I could actually run and test. The
sources are plain ES modules and will drop into Vite unchanged if you prefer it.

## Controls

| Key | Action |
|---|---|
| W / S (or ↑ / ↓) | Raise / lower throttle. The setting persists when released. |
| A / D (or ← / →) | Move left / right across the road, relative to the car. |
| Left mouse (or J) | Fire the selected weapon (hold) |
| Right mouse (or K) | Switch weapon slot (0.2 s) |
| Space | Equipment (hold for the Tractor Beam, press for the others) |
| F | Cycle to the next eligible target |
| C | Toggle following camera / full-track camera |
| Mouse wheel | Zoom (each camera keeps its own zoom) |
| Home | Reset zoom |
| Esc | Pause (also pauses automatically when the tab loses focus); back out of menus |

Every control can be rebound in Settings.

The right-click context menu is suppressed over the game.

## New in Milestone 7

The game now opens on a **main menu**: Campaign, Free Play, Garage, Tutorial, Settings.

**Tracks.** All five circuits, each a closed spline with variable width, kerbs, barriers,
checkpoints and a start grid:

| Track | Length | Character |
|---|---:|---|
| Neon Circuit | 650 m | Balanced starter |
| Velocity Run | 900 m | Long straights, fast sweepers |
| Switchback | 580 m | Three stacked hairpins, close combat |
| Ironworks | 750 m | Figure-eight with a bridge |
| Apex Circuit | 850 m | Straight, chicane, sweeper and hairpin |

**Overpass.** On Ironworks the loader finds where the layout crosses itself and raises the
first pass onto a bridge (elevation metadata). Cars on different levels never collide, never
target or hit each other, and line of sight on the lower road runs straight under the deck.
The bridge is drawn above the lower road, with traffic on it drawn above the deck.

**Modes.** Battle Race; Race (no weapons or damage); Battle (first to 10 takedowns or the best
score after 5 minutes; scored by takedowns, then fewest times disabled, then damage dealt);
Time Trial (solo, best-lap records saved per track).

**Free Play.** Track, mode, laps (1-10), AI difficulty, 1-5 opponents, field (the other cars,
copies of your car, or the named rivals), personality (or mixed), rival tech level.

**AI personalities.** Defensive, Tactical, Aggressive, Reckless. Separate from difficulty:
personality changes inclination (corner risk, willingness to squeeze into gaps, how much energy
is kept in reserve, whether to cover the line, when to raise a shield); difficulty changes
judgement. Neither changes a car's statistics.

**Named rivals.** Blitz (Razorvolt, aggressive, Scattergun + Tractor Beam), Bulwark (Aegisfall,
defensive, Barrier Grid and EMP), Cipher (Quantumis, tactical, Railgun and Holo Decoy), Riot
(Vexridge, reckless, Flamethrower and Grappling Hook), Specter (Quantumis, defensive, Gravity Well
and Phase Shield), Vector (Razorvolt, tactical, Razor Darts and Boost Core).

**Campaign.** Four divisions (Rookie, Combat, Advanced, Championship) of four events each,
mixing all four modes and all five tracks. Clearing three events opens the next division.
Rivals get stronger hardware as you progress (upgrade tier 1 to 5). First clears pay 100-200
credits once; replays pay ordinary race rewards. Results show whether you cleared the event,
and Next takes you to the next event to clear.

**Tutorial.** Seven optional, replayable lessons, each a real race with the real rules; steps
tick off when you have actually done them: (1) automatic driving and persistent throttle,
(2) lateral steering, (3) automatic targeting and firing, (4) weapon switching, (5) Tractor Beam
and energy, (6) health, shields and recovery, (7) a three-lap practice Battle Race against three
Rookie drivers. Lessons 3-6 lend the generic items they teach. Tutorials pay no credits.

**Settings.** Master and engine volume, starting camera, minimap, camera shake, and rebinding
for every control (keyboard or mouse; a key moved to one action is taken off any other).

**Audio.** Synthesised with Web Audio (no sound files, so the single-file build stays
self-contained): engines that rise through gears for your car and the two nearest rivals, a
distinct sound per weapon family, explosions, shields, equipment, impacts, countdown, laps,
takedowns, lesson steps and interface clicks. Sounds are panned and quietened with distance.

**Presentation.** Minimap in the following camera, view-only camera shake on hard hits and
nearby explosions, Battle and Time Trial HUD readouts, the lesson panel, and a compacted race
preparation screen that fits on one screen from 1280x720 up.

## From Milestone 6

The game now opens on **Race Preparation** (pick a car, a preset and the race settings) with a
**Garage** behind it. Progress is saved automatically in the browser.

- **Credits and rewards**: completing a race 100; first / second / third +150 / +100 / +50;
  +25 per takedown; +20 fastest lap; +30 for never being disabled (Battle Race only). The
  reward is paid once, when you cross the line, and shown on the results screen.
- **Starting point**: 500 credits, all four vehicles, and Pulse Carbine, Precision Rifle and
  Tractor Beam owned.
- **Shop**: every weapon and equipment item with its price. A purchase is permanent and covers
  every compatible car: no duplicate copies, no installation fee, no ammunition, no maintenance.
- **Loadouts**: three slots (two weapons, one equipment). The list shows what is owned, what
  must be bought, and what only fits another manufacturer. Installing is free.
- **Vehicle upgrades**: six categories per vehicle, Level 1 to 5, independent for each
  vehicle. Level 5 gives top speed +12%, acceleration +20%, braking +16%, handling +16%,
  stability +20%, armor +20%, additive on the Level 1 base. Prices 150 / 300 / 500 / 750.
- **Item upgrades**: one linear Level 1-5 path per item, applied wherever it is installed.
  The garage shows the current value, the next value, the exact change and the price.
- **Presets**: five per car, each storing two weapons and one equipment item; rename,
  duplicate into another slot, pick one in the garage or on the race preparation screen.
- **Rival tech** setting: Stock (rivals at Level 1) or Matched (rivals get your vehicle's
  upgrade levels and your loadout's average item level).
- **Save data**: automatic local save, export to a file and text, import from either, reset.
  Imported saves are validated and repaired (unknown items dropped, levels clamped, illegal
  presets reset) rather than trusted.

Prices, the starter kit, what each item's upgrade improves (weapons: damage +20% at Level 5;
shields: durability +32%; beams and hooks: pull +24%; timed effects: duration +32%) and the
upgrade prices for items are my proposals, all in `src/progression/Economy.ts`.

## From Milestone 5

**Compatibility.** Exclusive items fit any car built by their manufacturer (the check is on
the manufacturer, not the model); generic items fit every car. The loadout picker only
offers what fits the selected car and swaps out anything that stops fitting when you
change car. Installing an incompatible item is refused by the simulation itself.

| Manufacturer | Weapons | Equipment |
|---|---|---|
| Redline Dynamics (Razorvolt) | Razor Darts, Vector Field | Boost Core |
| Bastion Systems (Aegisfall) | EMP Pulse, Sensor Mine | Barrier Grid |
| Vantage Industries (Vexridge) | Flamethrower, Snare Lance, Spike Strip, Oil Slick | Grappling Hook |
| Parallax Labs (Quantumis) | Gravity Well, Displacement Pulse | Holo Decoy, Phase Shield |

- **Razor Darts**: 3 x 7, 35 m, 15 energy, 1.8 s, 0.2 s lock; spread shrinks to a fifth at top speed.
- **Vector Field**: 10 damage within 8 m plus a sideways shove that grows with your speed.
- **Boost Core**: +35% top speed and +25% acceleration for 2.5 s; 25 energy, 8 s.
- **EMP Pulse**: 8 HP, 18 energy, 1.25 s jam within 9 m for 28 energy; destroys shields first.
- **Sensor Mine**: damages and slows (top speed -30%); ignores Holo Decoys, which do set off ordinary mines.
- **Barrier Grid**: 50 shield HP for 5 s; lets only 40% of knockback through (Standard Barrier 80%).
- **Flamethrower**: 20 HP/s to every valid enemy in a 75 degree, 10 m cone for 15 energy/s; no lock.
- **Snare Lance**: physical projectile; 12 damage and -40% acceleration and handling for 3 s on a direct hit.
- **Spike Strip**: 5.2 m wide (under a third of the road); 12 damage and poor handling, once per car.
- **Oil Slick**: no damage; traction -55% while on it and briefly after.
- **Grappling Hook**: a physical hook that must reach the target; pulls 60% harder than the
  Tractor Beam, 22 m, 8 + 12/s energy; blocked by shields, and thrown off if the target raises one.
- **Gravity Well**: projectile that opens a 9 m field for 4 s, dragging opponents toward its centre.
- **Holo Decoy**: a hologram of your car that breaks existing locks and attracts new ones for
  5 s; it has no body, cannot be damaged and is not in the race.
- **Phase Shield**: intangible for 1.5 s: attacks, blasts and cars pass through, hazards do
  not trigger, barriers still hold; you cannot fire or lock while phased; afterwards the car
  stays intangible until clear of other cars.
- **Displacement Pulse**: 4 damage and a strong sideways shove within 9 m.

Stats the design document left open (Vector Field, Sensor Mine, Snare Lance, Spike Strip,
Oil Slick, Gravity Well, Holo Decoy, Phase Shield cost, Displacement Pulse) are my proposals,
all in `src/data/weapons.ts` and `src/data/equipment.ts`.

**AI.** Rivals now carry builds around their own manufacturer's technology. They burn only
while someone is in the cone, drop strips and oil on chasers, do not throw a hook at a
shielded car, pulse EMP at shields, phase or throw a decoy when under fire, and see through
a decoy after a delay that depends on difficulty (rookies never do).

## From Milestone 4

- **Disabled cars are intangible** (your request). While disabled a car does not collide
  with other cars, weapon fire passes through it, and it does not trigger mines. It still
  rolls to a stop on the road inside the barriers. After recovery it stays intangible until
  it is clear of every other car, so nobody is shoved apart when it turns solid again.
- **Loadout picker** on the vehicle screen: two weapons and one equipment item, everything
  available (the garage and shop arrive in Milestone 6). AI rivals carry themed loadouts.
- **Seven more generic weapons**, nine in total:
  Scattergun (6 pellets, fewer connect with distance), Vulcan Cannon (3 rays across a cone,
  can strike different cars), Proximity Mine (drops behind, arms in 0.5 s, can be shot),
  Timed Charge (press to drop, hold, release to detonate, 10 s maximum), Shock Pulse
  (everyone within 9 m, no lock), Rocket Launcher (physical unguided rocket with lead
  aiming, explodes on impact or at range), Railgun (0.5 s lock, penetrates every car on its
  line and bypasses shields without breaking them, stopped by barriers).
- **Explosions**: 100% at the centre, 83.3% halfway, 66.7% at the edge, zero outside.
  Knockback is an impulse, mostly sideways, away from the blast, resisted by mass and
  stability, capped at 7 m/s. Blasts set off other hazards.
- **Shields**: separate durability; ordinary damage costs 90% of its value in shield HP;
  health is untouched while the shield holds; the unabsorbed part carries over when it
  breaks; absorbed hits do not reset health regeneration but do reset the energy timer.
- **Seven equipment items**: Tractor Beam, Overdrive, Active Suspension, Dynamic Gearing,
  Standard Barrier, Signal Jammer, Energy Disruptor (drains 25 energy and destroys shields).
- **Tractor Beam** as specified: own target lock, 18 m, hold Space, a real force resisted
  by the target's mass, stability and engine, half strength against shields, eases off near
  a safe separation, breaks on release / out of range / invalid target, and stays connected
  through a weapon switch so you can pull a car into Scattergun range and fire.
- **Status effects**: one reusable system with the specified caps (speed -45%, lateral
  agility -50%, traction -60%); same-category effects use the strongest, never stack.
- **Combat AI** knows what each item is for: drops mines and charges on a chaser, pulses
  when cars are close, pulls with the beam until its shortest weapon is in reach, saves
  expensive shots, avoids wasting ordinary fire on shields and prefers the Railgun or
  Disruptor against them, raises its barrier only when under fire and hurt, and can ask
  the racing controller to line up a narrow-cone weapon on a straight.
- **HUD and effects**: shield bar, status chips, live equipment slot, cyan equipment
  target marker (combined with the weapon marker on the same car), visible mines, charges,
  rockets, blast rings, shield fields, beams and boost trails.

## From Milestone 3

- **Game modes**: Battle Race (default, weapons and damage on) and Race (no weapons, no
  health damage, collisions still physical).
- **Health and energy** as separate resources, per the design document:
  health +2/s starting 5 s after real damage; energy +2/s in combat and +9/s after 3 s
  without attacking or being attacked; running out of energy never disables a car.
- **Disablement**: at zero health the car loses drive for 2.5 s and rolls to a stop, cannot
  fire or steer (throttle can still be adjusted), then recovers with 60% health, at least
  40% energy and 1.5 s of protection, and accelerates back to its throttle setting.
- **Two weapon slots, one selected.** Switching takes exactly 0.2 s (12 simulation steps),
  clears the target lock, blocks both weapons during the transition, and the new weapon
  must lock again. Cooldowns keep running on the unselected weapon and are not reset.
- **Automatic targeting**: range, firing cone, line of sight, elevation and vulnerability.
  Barriers are solid, so a car round a corner cannot be targeted or shot through the infield.
  Markers: yellow brackets while acquiring, red when locked. F cycles targets.
- **Pulse Carbine** (4 HP, 30 m, 2 energy, 0.2 s, hold to fire) and **Precision Rifle**
  (25 HP, 60 m, 12 energy, 2.5 s, 0.35 s lock, narrow cone). Both are hitscan rays that
  strike the first car body along the line, with per-weapon aim spread.
- **Collision damage**: hard car-to-car and barrier impacts cost health.
- **Combat AI**: uses the same control inputs as the player. It picks the weapon that will
  do more in the next two seconds, pays the switch and re-lock like anyone else, holds an
  energy reserve unless it can finish a target, and difficulty sets its trigger delay.
  Rookies do not switch weapons.
- **HUD**: health, energy and regeneration status (lower left); weapon 1, weapon 2 and the
  empty equipment slot with selection, cooldown, lock state and low-energy warnings (lower
  right); health pips under every car; takedown banners and feed.
- **Results**: takedowns and times disabled per driver.

## From Milestone 2

- **AI difficulty: Rookie / Standard / Expert / Master** (menu selector). Difficulty changes
  only decision quality: how much of the grip limit the driver uses, how late it brakes,
  how often it looks at traffic (reaction time), how well it predicts closing cars, how good
  its cornering lane is, and how often it misjudges a corner. Car statistics are untouched.
- **Overtaking**: the AI predicts when it will reach a slower car, picks a side by available
  room, prefers the inside of the next corner (better drivers more so), refuses a gap a third
  car already occupies, and lifts to follow when there is no way through.
- **Defending**: Standard and above make one covering move toward an attacker's side.
- **Collision avoidance**: side-by-side spacing runs every step; traffic planning runs at
  the driver's reaction rate.
- **Rivals option**: race the other three cars, or three copies of your own car for equal
  machinery (much closer racing).
- **Start lights** with the 3-second countdown; cars are held until GO, throttle can be pre-set.
- **Live standings** with time gaps to the leader (measured at timing marks every 10 m) and lapped-car display.
- **Banners**: lap time, personal best, fastest lap, final lap, positions gained and lost.
- **Results screen**: finishing gaps, best laps, and a lap-by-lap table for all four drivers.

## What is implemented

- **Neon Circuit**: 650 m closed spline circuit with variable road width, kerbs,
  neon barriers, start/finish line, grid boxes, 8 checkpoints, scenery.
- **All four supplied sprites** (Razorvolt, Aegisfall, Vexridge, Quantumis), trimmed,
  background noise removed, rendered rotated from their nose-down source orientation.
  The concept sheet supplies the 3/4 art on the selection cards.
- **Track-following physics** in track space (progress `s`, lateral offset `d`),
  world position derived from the centreline. Fixed 60 Hz timestep, interpolated rendering.
- **Persistent throttle**, speed-dependent acceleration, braking.
- **Lateral steering** with settle-on-release, scaled by handling and traction.
- **Cornering grip**: carry more speed than the tyres can hold and the car slides
  toward the outside barrier, scrubbing speed. This is what makes throttle control matter.
- **Barriers**: cars cannot leave the road; impacts cost speed and briefly cut drive.
- **Vehicle-vehicle collisions**: oriented boxes (SAT), smaller than the sprites so
  spoilers and splitters do not snag; impulse response uses mass and stability;
  positional correction prevents lasting overlap.
- **Distinct cars**: all eight Level 1 stats from the design doc are in `src/data/cars.ts`;
  top speed, acceleration, braking, handling, stability and mass affect driving now.
- **Three AI opponents** using the same control interface and physics as the player:
  corner-speed planning from upcoming curvature, racing line, overtaking, following,
  side-by-side spacing.
- **Race flow**: vehicle select, 3-second countdown (throttle adjustable before GO),
  3/5/7 laps, checkpoint-validated lap counting, live standings, results screen.
- **Two cameras**: following (with look-ahead along the road) and full-track, with zoom.
- **HUD**: position, lap, race time, last/best lap (upper left); speed and throttle
  setting (upper right); standings; camera mode.

### Unit conversion

`src/core/units.ts`: world units are metres; `1 game km/h = 1/6 m/s` (170 km/h = 28.3 m/s).
Acceleration/braking stats are game km/h per second with the same factor. Weapon ranges
in the design doc are already metres, so they will apply directly.

## Verified

- `npm run test:content`: each of the five tracks raced by four AI cars; the Ironworks overpass
  (no contact or hits between levels, through a full Master race, plus a staged car-under-bridge
  check); Battle ending on the takedown target and on time; Time Trial and records; Race mode;
  personalities measurably changing behaviour (Reckless drivers fire about 55% more shots
  and keep less energy than Defensive ones in the same cars); six-car Free Play; campaign
  unlocks, first-clear bonus paid once, every event building a legal race, and all four Rookie
  events cleared by a Standard-level driver in a stock car; and all seven lessons completed by a
  scripted learner pressing the keys the lesson asks for.
- The five earlier suites still pass.
- Headless Chrome: main menu, a lesson with real key presses, rebinding a control, a campaign
  event run to a clear and on to the next event, Free Play Battle on Ironworks with the bridge,
  reload keeping bindings and campaign progress, and a Time Trial in the single-file build
  setting a record; no console errors. Race preparation layout checked at seven window sizes.

## Known limitations

- Tested by simulation and scripted browser runs, not by hand. Handling feel, combat balance,
  the economy and campaign difficulty after the Rookie division are untuned.
- Audio was checked only for running without errors; nobody has listened to it.
- In the Advanced and Championship divisions, rival tier upgrades are my guess at a curve;
  whether they are fair needs play-testing with an upgraded car.
- Barriers block shots and projectiles, so long-range weapons mostly work on straights.
- Elimination mode, saving and resuming an unfinished race, touch and gamepad input are not
  implemented. The player always starts at the back of the grid.
- Aero Blades and Jam Pulse are not implemented.

## Project layout

```
src/
  core/      units, math, fixed-step GameLoop, Game state machine
  data/      cars, tracks, weapons, equipment, rivals, campaign (data-driven definitions)
  track/     Track.ts                      (spline, track<->world, checkpoints, elevation)
  vehicle/   Vehicle.ts, VehiclePhysics.ts
  physics/   Collision.ts                  (OBB vehicle contacts)
  ai/        RacingAI.ts, CombatAI.ts
  race/      Race.ts, Setups.ts            (DOM-free simulation; menu choices -> race configs)
  combat/    CombatState, Targeting, CombatSystem, StatusEffects, Entities
  input/     Input.ts                      (action bindings)
  render/    Camera, Renderer, TrackRenderer, Assets
  progression/ Economy.ts, Save.ts, Rewards.ts   (prices, upgrades, save data, race rewards)
  ui/        Hud, Menu, Garage, CarCard, Screens (main menu, campaign, tutorial, settings)
  tutorial/  Lessons.ts                    (lesson steps checked against the live simulation)
  audio/     Audio.ts                      (Web Audio synthesis)
public/      index.html, styles.css, assets/cars/*.png, assets/ui/*
tools/       build.mjs, serve.mjs, sim-test.mjs, combat-test.mjs, arsenal-test.mjs, tech-test.mjs, progress-test.mjs, content-test.mjs
dist/        prebuilt output + battle-drive-standalone.html
```

## Next: Milestone 8 — Optimization and Release

Tuning pass on handling, combat balance, AI and the economy (best done with your play-testing
notes), save compatibility checks across versions, performance profiling with six cars and
heavy effects, visual polish, and a release package.
