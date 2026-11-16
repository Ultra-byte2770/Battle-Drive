# Battle Drive — Milestone 4 (Universal Combat)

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
npm test               # headless: racing regression, combat rules, arsenal rules (120+ checks, 32 races)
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
| Esc | Pause (also pauses automatically when the tab loses focus) |

The right-click context menu is suppressed over the game.

## New in Milestone 4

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

- `npm run test:arsenal`: 82 rule checks covering intangibility, each new weapon, blast
  falloff and knockback, every shield rule, the Disruptor, the Tractor Beam example from
  the design document, boosts, the jammer and the status caps, then eight full AI Battle
  Races in which every weapon and equipment item the rivals carry was used.
- `npm run test:combat` (Milestone 3 rules) and `npm run test:sim` (racing) still pass.
- Headless Chrome on the standalone file: loadout picker, Space equipment, beam held while
  firing, weapon switch, rocket launch, effects, results; no console errors.

## Known limitations

- Tested by simulation and scripted browser runs, not by hand. Handling feel and combat
  balance are untuned. In AI races the Scattergun + Tractor Beam rival scores the most
  takedowns, and the Rocket Launcher and Timed Charge are used rarely.
- Barriers block shots and rockets, so long-range weapons mostly work on straights.
- Overdrive was not carried by any rival in the automated races, so its AI use is covered
  only by the rule test, not by a race.
- AI personalities are still not selectable. Rival loadouts are fixed per grid slot.
- No self-damage from your own explosions.
- In the "same car" field all four cars share one colour.
- The player always starts at the back. No audio, saving, rebinding UI, touch or gamepad.
- Only Neon Circuit. Manufacturer-exclusive items are Milestone 5.

## Project layout

```
src/
  core/      units, math, fixed-step GameLoop, Game state machine
  data/      cars.ts, tracks.ts, weapons.ts, equipment.ts (data-driven definitions)
  track/     Track.ts                      (spline, track<->world, checkpoints, elevation)
  vehicle/   Vehicle.ts, VehiclePhysics.ts
  physics/   Collision.ts                  (OBB vehicle contacts)
  ai/        RacingAI.ts, CombatAI.ts
  race/      Race.ts                       (DOM-free simulation: grid, laps, standings)
  combat/    CombatState, Targeting, CombatSystem, StatusEffects, Entities
  input/     Input.ts                      (action bindings)
  render/    Camera, Renderer, TrackRenderer, Assets
  ui/        Hud.ts, Menu.ts
public/      index.html, styles.css, assets/cars/*.png, assets/ui/*
tools/       build.mjs, serve.mjs, sim-test.mjs, combat-test.mjs, arsenal-test.mjs
dist/        prebuilt output + battle-drive-standalone.html
```

## Next: Milestone 5 — Manufacturer Technology

Manufacturer-exclusive items with compatibility by manufacturer: Flamethrower, Grappling
Hook, EMP Pulse, Barrier Grid, Gravity Well, Holo Decoy, Phase Shield, Spike Strip, Oil
Slick and the rest of the Redline, Bastion, Vantage and Parallax ranges.
