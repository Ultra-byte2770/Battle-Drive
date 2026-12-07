# Battle Drive

> **Archive.** This repository also preserves the game's whole development. Each delivered
> version is a commit titled with its version number (`v0.1.0` … `v1.8.2`). [`docs/HISTORY.md`](docs/HISTORY.md) records
> the requests behind each version, and [`docs/ORIGINAL-PROMPT.md`](docs/ORIGINAL-PROMPT.md) is
> the original design brief. Every uploaded file is in [`docs/uploads/`](docs/uploads/), the
> screenshots are in [`docs/screenshots/`](docs/screenshots/), and playable single-file builds
> are in [`releases/`](releases/).

Top-down 2D autonomous combat racing for the browser. Cars follow the circuit by themselves;
you control a persistent throttle, your lane, two weapons and one piece of equipment.
Version 1.9.0. History of every milestone: `CHANGELOG.md`.

## Play it

**No install:** open `dist/battle-drive-standalone.html` in a desktop browser. Code, styles,
artwork and synthesised audio are all in that one file; it needs no server and no network.

**From the project (Node 18 or newer):**

```
npm run serve          # serves the prebuilt dist/ at http://localhost:5173/
npm install            # only installs TypeScript, needed to rebuild
npm run build          # tsc -> dist/js, then tools/build.mjs copies assets and writes the single file
npm test               # seven headless suites, about 15 seconds
python tools/ui-smoke.py file:///…/dist/battle-drive-standalone.html   # optional: click through the single file (needs Playwright)
```

The build is `tsc` plus two small zero-dependency Node scripts (`tools/build.mjs`,
`tools/serve.mjs`) rather than Vite, because the environment it was built in had no package
registry access. The sources are plain ES modules and move to Vite unchanged.

## Controls

| Key | Action |
|---|---|
| W / S (or arrow keys) | Raise / lower throttle. The setting stays when you let go. |
| A / D (or arrow keys) | Move left / right across the road. |
| Left mouse (or J) | Fire the selected weapon (hold) |
| Right mouse (or K) | Switch weapon (0.2 s) |
| Space | Equipment (hold for Tractor Beam and Grappling Hook) |
| F | Next target |
| 1 / 2 / 3 / 4 | Select a weapon directly (3 and 4 are for the supertrucks' extra weapons) |
| Q / E | Side thruster left / right (Rev-9 only: a sudden sideways burst of about 3.5 m, 12 energy, 1.5 s recharge; a wall guard stops it short of the barriers) |
| C | Following / full-track camera |
| Mouse wheel, Home | Zoom, reset zoom |
| Esc | Pause; back out of menus |

Every control can be rebound in Settings; on-screen key hints follow your bindings.

## What is in the game

- **Eight cars.** The original four (Razorvolt, Aegisfall, Vexridge, Quantumis) have the
  specified Level 1 statistics and are owned from the start. Four more are sold in the garage's
  Dealership: Valiant (Bastion) 2,400 cr, Nightglass (Parallax) 2,600 cr, Venomstrike (Vantage)
  2,800 cr and Infernova (Redline) 3,000 cr. Each fits its manufacturer's exclusive items.
  Two independents, Whiteout 3,200 cr and Goldveil 3,400 cr, fit generic items only.
- **Nuke** (Vantage Industries, 3,000 cr). Its signature weapon, the **Decimator**, is sold
  separately (1,100 cr) and fits Vantage and Relic cars. It fires fuel-rod slugs at short range
  (16 m): 9 damage, plus 4 more for each hit in a row on the same car, up to +20 (29 a hit). A
  miss, a different car or a 2.5 s pause starts the count again.
- **Freewheel supertruck** (Independent, 3,600 cr): a cab and an articulated trailer, 190
  health and 2,600 kg, slow off the line. It has four built-in systems instead of a loadout
  (upgradeable, not swappable):
  - Neutron Blast (cab): 30 damage to every car within 15 m in front, and throws them forward.
  - Neutron Stream (cab): a continuous green beam at the car in front, 22 damage per second for 12 energy per second; it stops at the first car.
  - Neutron Ray (cab): hold to charge (1.6 s), then it fires and disables any car outright, shields or not. 30 s cooldown.
  - Grav-Tow (trailer): traps the car directly behind the trailer for 10 s as a rolling shield. The towed car can't use weapons or equipment, and if it's still running when the time is up it is thrown into the wall for triple impact damage. Supertrucks can't be towed.
- **X-52** (Relic supertruck): its trailer is coupled on top of the cab's hitch. Four built-in
  weapons and no equipment (keys 1-4):
  - Pulse Ram (cab): 14 damage to cars within 11 m in front, and it launches them sideways into the nearer wall for triple impact damage.
  - Shredder (trailer): a medium-range shotgun, 7 pellets × 4 damage at up to 28 m.
  - Smasher (trailer): rockets (38 damage); each car caught in the blast has a 50% chance to be scrambled (steering and throttle reversed for 3 s).
  - Boomer (trailer): a powerful mine (42 damage, 7 m blast) with the same 50% chance to scramble.
- **Six Relics.** They can't be bought, fit every item from any maker, and each car has a trait
  (the X-52 has none):
  - Extreme Wheelie (beat ??? in a Street Race): Cop Hunter, double damage to police.
  - Rev-9 (complete its Contract): Side Thrusters on Q / E.
  - Boson (finish every Tutorial lesson): Efficient Core, generic weapons cost 40% less energy.
  - Rho (take a rival out with an explosive weapon while driving the Boson): Demolition, its
    mines deal 50% more damage and it takes half damage from explosions. It comes with the
    Ember Veil.
  - Nuke Phantom (clear any Championship event while driving the Nuke): Radiant. While it is
    phased (Phase Shield, Echo Cloak), every car it passes through takes 18 damage, and any car
    that touches one of its decoys takes 18 too (once a second per car).
  - X-52 (disable 30 cars while driving the supertruck in Takeover; they add up over any number
    of rounds).
- **Supertrucks are too heavy for the Tractor Beam and the Grappling Hook:** neither can lock
  on to one, and a hook that hits one glances off.
- **Car statistics are whole numbers:** handling is a rating (38 = the old 3.8) and mass is in kg
  (850 = the old 0.85 t). The physics is unchanged.
- **Five tracks:** Neon Circuit 650 m, Velocity Run 900 m, Switchback 580 m, Ironworks 750 m
  (figure-eight with a real overpass), Apex Circuit 850 m.
- **Modes:** Battle Race, Race, Battle (takedowns; the AI hunts rather than races), Elimination (last car across
  the line each lap is out, and so is a car disabled three times; last car running wins), Street Race (one run
  through a procedurally generated city, with police and a possible boss), Time Trial (per-track records), and
  **Takeover** (Free Play only):
  - A neutral supertruck (the Freewheel) drives round the track. Whoever disables it takes it
    over, repaired. Their own car drives slowly along the side of the road, intangible and unable
    to fire.
  - Each car disabled with the truck is a point for its driver. When the truck is disabled, its
    driver gets their own car back and whoever disabled it takes the truck.
  - First to 4 points wins (6 for a team), or the most points after 6 minutes.
  - Nobody can start a Takeover in a supertruck. Teams can be used.
  - In Battle and Takeover the AI fights rather than races, since laps don't count. It takes on
    the nearest car behind or ahead, lets a car behind it pass, and holds fighting distance.
    The truck's driver does the same.
  - The AI goes after the truck and holds fire on other cars unless they attack it. In teams it
    responds to who has the truck. If the other team has it, or nobody does, they hunt it. If
    their own team has it, they escort it and attack whoever threatens it.
- **Campaign:** four divisions of five events (one Elimination in each) with first-clear bonuses, then
  the **Team Series**; fifteen named rivals, each with their own car, loadout and personality.
  Two new rivals race in Free Play: Isotope (Nuke: Decimator, Flamethrower, Energy Disruptor)
  and Wraith (Nuke Phantom: Decimator, Oil Slick, Echo Cloak).
- **Teams** (Race, Battle Race, Battle, Elimination and Takeover): two teams, Blue (yours) and Orange.
  Teammates cannot target or hurt each other: shots, rockets and beams pass through them, and
  their mines, blasts, fields, jams and collisions do no harm.
  - Race and Battle Race: the first car home wins it for its team, and that ends the race.
  - Battle: the first team to a combined 15 takedowns (a solo Battle is first to 10), or the
    higher total when time runs out.
  - Elimination: the usual rules knock out single cars; a team wins once every car on the
    other team is out. If you are knocked out while teammates are still running, the race goes
    on and the camera follows a teammate.
  - The **Team Series** opens after three Championship events. It has five events with even
    teams and master drivers: Tag Team (Race, 2 v 2), Crossfire (Battle Race), Relic Siege
    (Battle), Last Team Standing (Elimination) and Grand Convoy (Battle Race), all 3 v 3 apart
    from Tag Team.
    - No company has cars on both sides. Independent cars belong to no company, and every Relic
      is one company.
    - Seven new rivals drive the cars that had no named driver: Halberd (Valiant), Viper
      (Venomstrike), Frost (Whiteout), Aurum (Goldveil), Hauler (Freewheel), Ember (Rho) and
      Quark (Boson).
    - Clearing an event means your team wins, wherever you finish yourself.
- **Contracts** (renamed from Special Events): one-off challenges outside the divisions, always open. The first is a
  one-on-one Battle against the Rev-9 prototype on Velocity Run (first to 5 takedowns, or the
  better score after 4 minutes). Winning it unlocks the Rev-9 and the three Relic items.
- **Free Play:** track, mode, laps, AI difficulty (Rookie to Master), 1-5 opponents, field,
  personality (Defensive, Tactical, Aggressive, Reckless or mixed), rival tech level. The
  **Choose** field lets you fill each opponent slot yourself: a named rival, a particular car,
  or random. No two opponents share a car unless it is yours. **Teams: Two teams** puts you on
  Blue; click each opponent to choose which side it drives for (at least one stays on Orange).
- **Combat:** 29 weapons and 15 equipment items: 9 generic weapons and 7 generic equipment
  items, 16 manufacturer exclusives with compatibility by manufacturer, the Freewheel's and the
  X-52's built-in systems, and 4 Relic items that fit every car but cost double energy on anything
  that is not a Relic:
  - Null Lance: a long-range beam (34 damage, 65 m) that goes through shields but stops at the first car.
  - Phase Mine: ignores decoys; the car that hits it goes intangible with reversed steering and throttle for 3 s.
  - Echo Cloak: 3 s intangible with a glitch effect, leaving a solid-looking, slightly slower decoy of your car.
  - Ember Veil: 4 s of a white-hot skin; every car within 8.5 m burns (10 damage per second), slows and stays jammed. 45 energy.

  Health, energy and shields are separate; disabled cars are intangible until clear. The
  Gravity Well (30 pull, 11 m field) and the Displacement Pulse (17 shove) push much harder
  than before, through their own strong-push channel.
- **Garage:** shop with permanent ownership, five presets per car, six vehicle upgrade
  categories and item upgrades (Level 1-5), credits from races.
- **Tutorial:** eight optional lessons that check you actually did each step.
- **Soundtrack:** the game's own music, generated as you play (`src/audio/Score.ts` is the
  score; `src/audio/Soundtrack.ts` synthesizes it with Web Audio). It is 144 BPM and built
  around A minor, like the Secret tracks.

  | Piece | Plays in |
  |---|---|
  | Garage Lights | the menus |
  | Overdrive | races |
  | Crossfire | Battle and Takeover |
  | Prototype | Contracts |
  | Debrief | the results screen |

  The race pieces follow the race:
  - Quiet on the grid. The arpeggio, lead and busier drums come in with rivals close by, with
    fighting, and on the last lap or in a battle's closing stages.
  - Driving the Takeover truck adds a heavy low layer.
  - Being disabled dulls the music until you're back.

  The Secret soundtrack (Prelude and Action) is the unlockable alternative, chosen in
  Settings, and ??? still brings Action with it.
- **Settings:** volumes (master, engine, music), the soundtrack (Battle Drive, or Secret once
  unlocked in Street Race), starting camera, minimap, effects quality, camera shake, frame-rate
  readout, key bindings.
- **Saving:** automatic in the browser, plus export / import.

## Tuning: numbers I chose, and how they were tested

The design document left many values open. All of them live in data files:

| What | Where |
|---|---|
| Exclusive item stats, rival loadouts | `src/data/weapons.ts`, `src/data/equipment.ts`, `src/data/rivals.ts` |
| Prices, upgrade effects and prices, starter kit | `src/progression/Economy.ts` |
| Rewards | `src/progression/Rewards.ts` |
| Campaign events, rival tiers, clear conditions | `src/data/campaign.ts` |
| AI difficulty and personality | `src/ai/RacingAI.ts`, `src/data/rivals.ts` |
| Grip, slipstream, collision and barrier feel | `src/vehicle/Vehicle.ts`, `src/vehicle/VehiclePhysics.ts` |

Measured by simulation with the 1.0.0 settings (Expert AI, 20 races per mode: five tracks,
four grid orders, each car with its manufacturer's signature loadout):

| Car | Battle Race wins | Race wins | Battle wins |
|---|---:|---:|---:|
| Razorvolt | 10 | 12 | 0 |
| Vexridge | 7 | 8 | 0 |
| Quantumis | 3 | 0 | 6 |
| Aegisfall | 0 | 0 | 14 |

Campaign playthroughs (a simulated player racing each open event up to six times and spending
credits on upgrades between races): an Expert-level player in a Vexridge clears all 16 events in
19 races; Standard-level players in a Vexridge, Razorvolt or Quantumis clear 15 of 16 in 24-28
races (about 1.5 hours of racing); a Rookie-level player clears 10. A race pays about 210-280
credits (about 100 per minute); fully upgrading one car takes about 40 races.

## Verified

Thirteen headless suites (`npm test`): racing physics and AI (16 races), combat rules, the generic
arsenal, manufacturer technology, garage and progression, game content (tracks, overpass,
modes, personalities, campaign, every tutorial lesson completed by a scripted learner), and save
compatibility (a Milestone 6 save loads with nothing lost). Each milestone was also run through
headless Chrome, in both the served build and the single file, with no console errors.
The Relic suite (`tools/relic-test.mjs`) covers the Relic items, energy rules, car traits,
whole-number stats, the Contract and Boson unlocks, and the Free Play lineup picker. The
rig suite (`tools/rig-test.mjs`) covers the Freewheel's systems, the Rho and the Ember Veil,
and the stronger Gravity Well and Displacement Pulse. The team suite (`tools/team-test.mjs`)
covers no friendly fire, each mode's team win, the Free Play team choices and the Team Series.
The music suite (`tools/music-test.mjs`) checks the score: every bar is in time, every melody
note is in key, and long notes on the beat fit their chords. `tools/music-check.py` (Playwright)
renders every piece in Chrome. It checks that they are audible and never clip, and that the race
pieces get fuller with intensity and heavier with the truck. It also checks the right piece for
each screen and mode, and the Settings choice. With `--save DIR` it writes the renders as WAV
files.
The takeover suite (`tools/takeover-test.mjs`) covers the Decimator streak, the Radiant trait,
the X-52's weapons (wall throw, scramble chance, trailer mounts), supertrucks resisting the
Tractor Beam and Grappling Hook, both new unlocks, and Takeover (handovers, points, the parked
car, teams, full AI rounds).

## Known limitations

- **Tested by simulation and scripted browser runs, not by hand.** Handling feel, combat
  balance, economy and campaign difficulty are tuned against simulated drivers. Nobody has
  listened to the audio.
- **Aegisfall cannot win lap races** against equal AI (0 of 40 in the tests above), and a player
  who only uses Aegisfall stalls in the Combat division. It dominates Battle mode instead. Fixing
  this needs a change to the specified statistics (for example a higher top speed) or a design
  rule that rewards durability in lap races, so it is left for you to decide.
- Barriers block shots and projectiles, so long-range weapons mostly work on straights.
- The supertrucks' trailers are drawn articulated, but for collisions and line of fire each truck
  is one straight body (12.6 m Freewheel, 12.5 m X-52), so on tight corners the trailer can look
  slightly off its hitbox.
- AI Takeover rounds usually end on the clock rather than the point goal: in simulation the
  truck changed hands about every minute and its drivers scored 1-3 points a round.
- Team races end as soon as they are decided. In Race and Battle Race that's when the first
  car is home; anyone still running is classified where they were at that moment.
- Team Series difficulty was tuned against a Master-level simulated driver with Level 3
  upgrades. Its team won about a third of the time (Tag Team 2 of 4, Crossfire 1 of 4, Relic
  Siege 1 of 4, Last Team Standing 2 of 6, Grand Convoy 1 of 4).
- The Rev-9 duel was tuned against a Master-level simulated driver in a stock car, who won about
  half the time. How hard it is for a person has not been measured.
- Saving and resuming an unfinished race, touch and gamepad input, Aero Blades
  and Jam Pulse are not implemented. The player always starts at the back of the grid.
- Frame times were measured in headless Chrome with software rendering; real hardware with a
  GPU should be faster, but has not been measured.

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
tools/       build.mjs, serve.mjs, and the eleven test suites (*-test.mjs) with save fixtures in tools/fixtures/
dist/        prebuilt output + battle-drive-standalone.html
```

## Unit conversion

`src/core/units.ts`: world units are metres; `1 game km/h = 1/6 m/s` (170 km/h = 28.3 m/s).
Acceleration/braking stats are game km/h per second with the same factor. Weapon ranges
in the design doc are already metres, so they will apply directly.
