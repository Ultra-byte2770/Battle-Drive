# Battle Drive — Milestone 1 (Working Driving Prototype)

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

- `npm run test:sim`: all four AI cars complete 5 laps in every configuration, never
  leave the road, never produce NaN, never remain overlapped.
- Headless Chrome run of both the served build and the standalone file: menu, start,
  W/S persistence, A/D movement, both cameras, zoom, pause freezing the simulation,
  results screen; no console errors.
- A driver who holds full throttle and never steers finishes about 2 s/lap slower than
  the same car driven properly, so braking for corners pays off.

## Known limitations

- I tested by simulation and scripted browser runs, not by hand with a keyboard, so
  handling *feel* (throttle rate, slide severity, camera smoothing) is untuned by a human.
- AI is "basic" as Milestone 1 specifies: one skill level, no difficulty or personality
  settings, and it does not defend position. With cars this different in pace the AI
  field tends to spread out rather than fight.
- Health and energy stats are displayed in the garage cards but have no gameplay effect
  yet; collisions report impact strength but deal no damage.
- No audio, no saving, no rebinding UI (bindings are a data table, ready for one).
- Elevation/overpass, line-of-sight obstacles, traction and external-impulse channels
  exist in the data model and physics but nothing uses them yet.
- Only Neon Circuit. Desktop keyboard only; no touch or gamepad.
- Sprites were downscaled to 512 px tall for the game; the originals are untouched in
  your uploads.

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

## Next: Milestone 2 — Racing Foundation

Smarter overtaking and defending, AI difficulty levels, collision-avoidance
refinement, a fuller results screen with lap tables, and handling tuning from
your play-test feedback.
