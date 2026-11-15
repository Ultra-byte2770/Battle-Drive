# Battle Drive — Milestone 3 (Combat Foundation)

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
npm test               # headless: racing regression (16 races) + combat rule tests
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
| F | Cycle to the next eligible target |
| C | Toggle following camera / full-track camera |
| Mouse wheel | Zoom (each camera keeps its own zoom) |
| Home | Reset zoom |
| Esc | Pause (also pauses automatically when the tab loses focus) |

Space (equipment) is bound but inactive until Milestone 4. The right-click context menu is
suppressed over the game.

## New in Milestone 3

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

Every car currently carries the same loadout (Carbine in slot 1, Rifle in slot 2); the
garage arrives in Milestone 6.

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

- `npm run test:combat`: 40 rule checks on a controlled two-car scene (countdown lockout,
  lock before fire, range and cone per weapon, barrier line of sight, Carbine rate and
  cost, Rifle damage and cooldown, exact 0.2 s switch, re-lock after switching, cooldowns
  while unselected, both regeneration rules, energy exhaustion, disablement, recovery
  values, protection, Race mode), then eight full AI Battle Races.
- `npm run test:sim`: the Milestone 2 racing regression (16 races in Race mode) still passes.
- Headless Chrome on the standalone file: left mouse fires, right mouse switches, F cycles,
  HUD states, disabled state, results; no console errors.

## Known limitations

- Tested by simulation and scripted browser runs, not by hand. Handling feel and combat
  balance have not been tuned by a human. In AI-only Battle Races there are 6 to 16
  disablements per five-lap race, rising with difficulty; that may be too many or too few.
- The firing cone points forward, so the race leader can only be shot at, not shoot back.
  That is how the specified targeting works; mines and other rear-facing tools arrive in Milestone 4.
- AI hit rate is about 99% because it mostly fires at close range, where the Carbine's
  spread cannot miss a car. Misses happen at long Carbine range and when another car is in the way.
- The combat AI does not yet steer to line up shots, and there is no tactical controller
  or personality setting.
- All cars share one loadout. No shields, equipment, projectiles or deployables yet.
- In the "same car" field all four cars share one colour.
- The player always starts at the back. No audio, saving, rebinding UI, touch or gamepad.
- Only Neon Circuit.

## Project layout

```
src/
  core/      units, math, fixed-step GameLoop, Game state machine
  data/      cars.ts, tracks.ts, weapons.ts (data-driven definitions)
  track/     Track.ts                      (spline, track<->world, checkpoints, elevation)
  vehicle/   Vehicle.ts, VehiclePhysics.ts
  physics/   Collision.ts                  (OBB vehicle contacts)
  ai/        RacingAI.ts, CombatAI.ts
  race/      Race.ts                       (DOM-free simulation: grid, laps, standings)
  combat/    CombatState, Targeting, CombatSystem  (health, energy, weapons, hitscan)
  input/     Input.ts                      (action bindings)
  render/    Camera, Renderer, TrackRenderer, Assets
  ui/        Hud.ts, Menu.ts
public/      index.html, styles.css, assets/cars/*.png, assets/ui/*
tools/       build.mjs, serve.mjs, sim-test.mjs, combat-test.mjs
dist/        prebuilt output + battle-drive-standalone.html
```

## Next: Milestone 4 — Universal Combat

The remaining generic weapons (Scattergun, Vulcan Cannon, mines, Timed Charge, Shock
Pulse, Rocket Launcher, Railgun), explosions and knockback, shields, energy-targeting
attacks, the Tractor Beam, boosts and scramblers.
