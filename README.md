# Battle Drive — Milestone 2 (Racing Foundation)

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
npm run test:sim       # headless: 4 full 5-lap races, checks finishing, road limits, overlaps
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
| C | Toggle following camera / full-track camera |
| Mouse wheel | Zoom (each camera keeps its own zoom) |
| Home | Reset zoom |
| Esc | Pause (also pauses automatically when the tab loses focus) |

Left/right mouse, Space and F are bound as actions in `src/input/Input.ts` but do
nothing yet (weapons/equipment are Milestone 3+). The right-click context menu is
already suppressed over the game.

## New in Milestone 2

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

- `npm run test:sim` runs 16 full five-lap races (4 difficulties x 4 fields) with every car
  AI-driven: all cars finish, none leave the road or grind along barriers, none stay
  overlapped. Best Razorvolt lap: Rookie 31.65 s, Standard 29.98 s, Expert 29.37 s, Master 29.20 s.
  Overtakes per race range from 4 (mixed cars) to 20 (identical cars); car-to-car contacts 1-6.
- The same test drives a solo car flat-out with no braking: 161.9 s for five laps against
  152.5 s for the Standard AI in the same car, so braking for corners pays.
- Headless Chrome run of the standalone file: menu options, start lights, HUD gaps, banners,
  results and lap table; no console errors.

## Known limitations

- Tested by simulation and scripted browser runs, not by hand with a keyboard, so handling
  *feel* (throttle rate, slide severity, camera smoothing) has not been tuned by a human.
- The classic outside-apex-outside racing line gives no advantage in this driving model
  (cars follow the road's curvature wherever they sit on it), so the AI uses the lane that
  simulation sweeps showed to be fastest: a moderate cut toward the apex.
- In the "same car" field all four cars share one colour; tell them apart by name tags.
- The player always starts at the back of the grid. No grid-order option yet.
- After you finish, slower AI cars keep racing and fill into the results live; there is no
  time-out classification.
- AI personalities (Defensive / Tactical / Aggressive / Reckless) are not exposed yet; each
  rival has a fixed driving style (lane preference, aggression).
- Health and energy are shown on the cards but have no gameplay effect; collisions report
  impact strength but deal no damage. No audio, saving, rebinding UI, touch or gamepad.
- Only Neon Circuit.

## Project layout

```
src/
  core/      units, math, fixed-step GameLoop, Game state machine
  data/      cars.ts, tracks.ts            (data-driven definitions)
  track/     Track.ts                      (spline, track<->world, checkpoints, elevation)
  vehicle/   Vehicle.ts, VehiclePhysics.ts
  physics/   Collision.ts                  (OBB vehicle contacts)
  ai/        RacingAI.ts
  race/      Race.ts                       (DOM-free simulation: grid, laps, standings)
  input/     Input.ts                      (action bindings)
  render/    Camera, Renderer, TrackRenderer, Assets
  ui/        Hud.ts, Menu.ts
public/      index.html, styles.css, assets/cars/*.png, assets/ui/*
tools/       build.mjs, serve.mjs, sim-test.mjs
dist/        prebuilt output + battle-drive-standalone.html
```

## Next: Milestone 3 — Combat Foundation

Health, energy and regeneration, disablement and recovery, two weapon slots with the
0.2-second switch, automatic targeting with markers, Pulse Carbine and Precision Rifle,
and a first combat AI.
