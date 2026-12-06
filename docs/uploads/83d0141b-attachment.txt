# BATTLE DRIVE — COMPLETE GAME DEVELOPMENT PROMPT

You are an experienced game developer specializing in HTML5, TypeScript, Canvas 2D, game physics, AI, and combat systems.

I want you to develop **Battle Drive**, a complete browser-based, top-down 2D autonomous combat racing game inspired by Anki Drive and Anki Overdrive.

I have provided the artwork for the four starting vehicles, including individual top-down sprites and a concept sheet. These are the official designs. Use the provided assets rather than generating substitutes.

**Your task is to implement the game, not simply describe how it could be implemented.**

Build the actual playable game, using modular code and working systems. Begin with a fully functional racing foundation, then implement the combat mechanics, equipment, garage, upgrades, and additional content.

Prioritize functionality, correct gameplay behavior, and visual fidelity. Do not replace important systems with superficial simulations or placeholder mechanics.

If the complete game cannot fit into one response, develop it in functional milestones, preserving the existing code and architecture between milestones. Deliver working files for each completed milestone.

---

# 1. CORE GAME CONCEPT

Battle Drive is a top-down 2D racing game in which vehicles automatically follow a predefined racing circuit.

The player does not manually steer through corners.

Instead, the player controls:

- Persistent throttle.
- Lateral positioning across the roadway.
- One selected weapon from two equipped weapon slots.
- One independently activated equipment item.
- Camera controls.

The game combines racing with combat. Players can attack opponents to temporarily disable them, manipulate their positions, deploy hazards, and use specialized equipment to create favorable engagements.

The standard game mode is **Battle Race**.

Default settings:

- Four vehicles total.
- One player.
- Three AI opponents.
- Five laps.
- Weapons and equipment enabled.
- First vehicle to complete the laps wins.

All vehicles follow the same physics and combat rules, regardless of whether they are controlled by the player or AI.

The game should feel responsive, tactical, and visually readable.

---

# 2. TECHNICAL REQUIREMENTS

Use:

- TypeScript for game logic.
- HTML5 Canvas 2D for racing graphics.
- HTML/CSS for menus and interface.
- Vite or a comparable lightweight build system.
- Data-driven definitions for cars, weapons, equipment, and tracks.
- Browser storage for saved progress.
- A fixed simulation timestep, preferably 60 Hz.

Separate rendering from physics.

Do not make movement, cooldowns, weapon damage, or AI behavior dependent on rendering frame rate.

Organize the project into reusable systems:

- Game loop and state management.
- Input management.
- Track geometry.
- Vehicle physics.
- Collision detection.
- Racing AI.
- Combat AI.
- Weapon targeting.
- Hitscan attacks.
- Physical projectiles.
- Deployable hazards.
- Damage and shields.
- Equipment.
- Garage and inventory.
- Upgrades.
- Save management.
- Camera and rendering.
- HUD and menus.

Avoid creating one enormous, difficult-to-maintain script.

The game should work entirely in a browser without requiring an online server.

Provide a downloadable, runnable project and clear instructions for launching it.

---

# 3. OFFICIAL VEHICLE ASSETS

I am providing the top-down sprites for these cars:

**Razorvolt:** Red and white, sharp angular design.

**Aegisfall:** Blue and silver, heavily armored appearance.

**Vexridge:** Lime green and black, aggressive aerodynamic design.

**Quantumis:** Purple and cyan, with distinctive illuminated experimental technology.

I am also providing a concept sheet showing all four vehicles.

Use the exact provided designs.

Important rendering requirements:

- Preserve recognizable vehicle proportions and colors.
- Remove black sprite backgrounds where necessary to create transparency.
- Do not cut off spoilers, front splitters, or bodywork.
- All four sprite images currently have their front ends pointing toward the bottom.
- Correct their orientation when rendering them along the track.
- Scale the cars consistently using their game-world dimensions.
- Use appropriate oriented hitboxes.
- Do not let decorative protrusions create unreasonable collisions.
- Render weapons and equipment effects separately from the vehicle sprites.

The concept sheet should guide the visual appearance of the garage and vehicle-selection cards.

All four vehicles are unlocked from the beginning.

---

# 4. VEHICLE STATISTICS

Use the following Level 1 baseline statistics:

| Attribute | Razorvolt | Aegisfall | Vexridge | Quantumis |
|---|---:|---:|---:|---:|
| Top speed (game km/h) | 170 | 140 | 158 | 155 |
| Acceleration | 42 | 27 | 37 | 33 |
| Braking | 65 | 58 | 70 | 64 |
| Lateral handling | 3.8 | 2.8 | 4.7 | 4.2 |
| Stability | 65 | 100 | 70 | 75 |
| Mass | 0.85 | 1.30 | 0.95 | 1.00 |
| Health | 85 | 140 | 100 | 90 |
| Energy | 100 | 100 | 100 | 115 |

Vehicle identities:

- Razorvolt emphasizes speed and acceleration but is fragile.
- Aegisfall emphasizes durability and stability but is slower.
- Vexridge emphasizes handling and maneuverability.
- Quantumis has balanced performance and greater energy capacity.

Preserve these differences throughout the game.

Establish a consistent conversion between displayed speeds and game-world movement units. Apply the conversion consistently to cars, tracks, projectiles, weapon ranges, and AI prediction.

---

# 5. AUTOMATIC DRIVING

Each track is a continuous closed circuit.

Represent a vehicle using:

- Track progress.
- Lateral offset.
- Forward velocity.
- Lateral velocity.
- Throttle setting.
- Traction.
- Stability.
- External impulses.

Use a smooth closed track centerline.

A vehicle's world position should be derived from its distance along the centerline and its lateral displacement.

Cars automatically rotate to match the road's direction.

The player never needs to manually steer through curves.

## Controls

W: Increase throttle.

S: Decrease throttle.

A: Move left relative to the vehicle's direction.

D: Move right relative to the vehicle's direction.

Left mouse button: Fire the selected weapon.

Right mouse button: Switch equipped weapons.

Space: Activate equipment.

F: Cycle eligible targets.

C: Switch between full-track and following camera.

Mouse wheel: Zoom.

Home: Reset zoom.

Esc: Pause.

Make controls rebindable eventually.

Prevent the browser context menu from appearing when right-clicking inside the game.

## Persistent throttle

Throttle does not reset when W or S is released.

For example, setting throttle to 75% and releasing W maintains that setting.

Vehicle speed changes gradually based on acceleration, braking, current speed, and external effects.

The HUD must show both throttle and actual speed.

## Lateral steering

A and D create sideways movement relative to the vehicle.

Releasing lateral steering should allow the car's sideways velocity to settle naturally.

Traction affects lateral acceleration and damping.

Cars must remain within track boundaries.

---

# 6. VEHICLE COLLISIONS

Implement actual collision behavior.

Cars must interact with:

- Other vehicles.
- Track boundaries.
- Solid barriers.
- Physical hazards where applicable.

Use oriented vehicle collision bodies.

Collision forces should account for:

- Relative velocity.
- Mass.
- Stability.
- Impact direction.

Strong collisions can cause health damage.

Cars should lose speed or be displaced appropriately.

Prevent persistent overlap, clipping, or vehicles becoming permanently stuck.

Do not allow cars to leave the circuit.

External forces from explosions, Tractor Beams, Grappling Hooks, and Gravity Wells must integrate with the driving system instead of teleporting vehicles arbitrarily.

---

# 7. CAMERAS

Implement two camera modes.

## Full-track camera

Displays the entire track.

All vehicles should remain visible, with readable target indicators and appropriately simplified hazard markers.

## Following camera

Smoothly follows the player vehicle.

Include some forward lookahead to help players anticipate turns and approaching opponents.

Support adjustable zoom.

Camera mode must not affect physics, targeting, or AI.

Use the same world simulation for both.

---

# 8. VEHICLE HEALTH AND ENERGY

Health and energy are separate resources.

## Health

Health decreases from weapons and damaging collisions.

Passive regeneration:

- +2 HP per second.
- Begins five seconds after taking actual health damage.
- Regenerates up to maximum health.
- Damage absorbed entirely by a shield does not reset this timer.

## Energy

Energy powers weapons and equipment.

Passive regeneration:

- +2 energy per second during combat.
- +9 energy per second after three seconds without attacking, using energy-consuming equipment, or receiving attacks.
- Attacks absorbed by shields still reset the out-of-combat energy timer.
- No passive regeneration while disabled.

Running out of energy prevents weapon and equipment activation but never disables a vehicle.

## Disablement

At zero health:

1. Disable the car for 2.5 seconds.
2. Prevent movement, weapon firing, and equipment activation.
3. Restore health to 60% of its maximum when recovering.
4. Restore energy to at least 40% of maximum.
5. Give 1.5 seconds of protection from damage and control effects.
6. Resume acceleration according to the persistent throttle setting.

The player may adjust throttle while disabled.

Steering during disablement has no immediate or queued effect.

---

# 9. LOADOUT SYSTEM

Each vehicle has exactly:

- Weapon Slot 1.
- Weapon Slot 2.
- Equipment Slot.

No additional hardware or ramming slots.

Both weapon slots accept compatible weapons.

The equipment slot accepts tractor systems, boosts, shields, or scramblers.

Do not implement ramming weapons for now.

## Weapon switching

Only one weapon can be active at a time.

The player fires it with the left mouse button.

Right-click swaps between the two weapons.

Switching takes exactly **0.2 seconds**.

When switching:

- The previous weapon stops firing.
- Its target lock is cleared.
- Neither weapon can fire during the transition.
- The newly selected weapon must acquire its target again.
- Weapon cooldowns continue while inactive.
- Switching does not reset weapon cooldowns.

The two weapons cannot fire simultaneously.

## Equipment independence

Space activates equipment independently from the selected weapon.

Equipment is not interrupted by weapon switching.

A player can maintain a Tractor Beam connection while switching weapons, reacquiring a target, and firing.

Weapons and equipment share energy.

---

# 10. AUTOMATIC TARGETING

Weapons automatically acquire opponents within valid targeting geometry.

Targeting cones and radii are invisible.

Use visual target markers instead.

Suggested markers:

- Yellow brackets: Acquiring target.
- Red brackets: Locked target.
- Blue/cyan indicator: Equipment target.
- No marker: No valid target.

Only the currently selected weapon maintains an active offensive target lock.

Equipment can maintain a separate lock.

If weapon and equipment target the same car, combine the markers to avoid clutter.

Target validity depends on:

- Range.
- Firing cone.
- Line of sight.
- Elevation.
- Target vulnerability.
- Team restrictions.
- Weapon-specific conditions.

Individual weapons only target multiple opponents when their mechanics logically support it.

Examples include radial AOE, a full-cone flamethrower, multiple independent Vulcan rays, or Railgun penetration.

Automatic acquisition does not mean guaranteed hits.

Hitscan weapons still use valid firing geometry and collision detection.

Physical projectiles must travel through the game world and can miss.

---

# 11. GENERIC WEAPON CATEGORIES

Generic third-party weapons should be reliable, straightforward, and reasonably priced.

They must remain useful even alongside specialized manufacturer-exclusive items.

Weapon categories:

1. Short Range.
2. Medium Range.
3. Long Range.
4. Deployable.
5. AOE.
6. Special / Projectile.
7. Special / Explosive.

Use these proposed Level 1 statistics:

| Weapon | Damage | Range | Energy | Interval / Cooldown |
|---|---:|---:|---:|---:|
| Scattergun | 6 × 5 HP | 12 m | 10 | 1.2s |
| Pulse Carbine | 4 HP/shot | 30 m | 2/shot | 0.2s |
| Vulcan Cannon | 3 × 4 HP | 25 m | 8/volley | 0.35s |
| Precision Rifle | 25 HP | 60 m | 12 | 2.5s |
| Proximity Mine | 25 HP max | 3 m trigger | 12 | 5s |
| Timed Charge | 30 HP max | 5 m blast | 15 | 5s |
| Shock Pulse | 15 HP/target | 9 m radius | 18 | 4s |
| Rocket Launcher | 35 HP max | 45 m | 22 | 5s |
| Railgun | 45 HP/hit | 60 m | 35 | 7s |

These are initial balance values and may require tuning.

## Weapon-specific behavior

### Scattergun

Fires six independent hitscan pellets in a spread.

High damage at close range, decreasing naturally as fewer pellets connect.

### Pulse Carbine

The most basic weapon in the game.

Medium range, accurate, inexpensive, and reliable.

Fires continuously while held, subject to energy and firing interval.

### Vulcan Cannon

Fires three hitscan rays per volley across a broad cone.

Its rays can strike different vehicles if their trajectories intersect different targets.

High damage output but high energy consumption.

### Precision Rifle

Long-range hitscan weapon.

25 damage per shot.

Narrow targeting cone.

Proposed lock-on time: 0.35 seconds.

Rewards careful positioning.

### Proximity Mine

Deploy a visible mine behind the vehicle.

Arms after approximately 0.5 seconds.

Detonates when a valid opponent enters the trigger radius.

Can be avoided or destroyed.

### Timed Charge

Press to deploy.

Hold the fire button to maintain the charge.

Release to detonate.

Maximum proposed lifetime: 10 seconds.

### Shock Pulse

Radial AOE attack.

Damages all eligible enemies within its radius.

Does not require individual target locks.

### Rocket Launcher

Fires a visible physical rocket.

The rocket travels through the world and explodes on impact or after reaching maximum range.

It is not automatically homing.

### Railgun

Fires one extremely fast straight penetrating shot.

Properties:

- 45 base damage.
- 60-meter range.
- 0.5-second lock time.
- Seven-second cooldown.
- Can penetrate multiple aligned vehicles.
- Ignores conventional damage-absorbing shields.
- Does not destroy shields when bypassing them.
- Cannot ignore solid obstacles or damage intangible vehicles.

Do not turn the Railgun into an automatic multi-target weapon.

The projectile's straight trajectory determines which vehicles are hit.

An initial optional balance rule is full damage to the first three cars, then 20% less damage per additional penetration.

---

# 12. SHIELDS

Conventional shields have their own durability.

Incoming ordinary damage is applied to shield durability at 90% of the attack's normal value.

For example:

- 10 damage removes 9 shield HP.
- 30 damage removes 27 shield HP.

While sufficient shield durability remains, vehicle health is protected.

If a shield breaks, unabsorbed damage carries over to health.

Special interactions:

- Energy-targeting attacks instantly destroy conventional shields.
- Railguns bypass conventional shields.
- Tractor Beam pulling effectiveness is reduced by 50% against shielded targets.
- Grappling Hooks cannot attach to shielded targets.
- Shield activation during an existing Grappling Hook connection breaks the connection.
- Conventional shields do not grant intangibility.

Shields should generally protect against ordinary projectile damage, explosions, and impact damage.

---

# 13. EXPLOSIONS AND KNOCKBACK

Explosions damage targets based on distance from the blast center.

Damage is:

- 100% at the center.
- Approximately 83.3% halfway to the edge.
- Approximately 66.7% at the outer edge.
- Zero outside the radius.

Use linear falloff within the radius.

Knockback should primarily emphasize lateral displacement.

However, the explosion's physical position still determines its general force direction.

Mass and stability influence resistance.

Knockback should not teleport cars or force them through barriers.

---

# 14. GENERIC EQUIPMENT

Implement these generic equipment categories:

- Tractor Beams.
- Boosts.
- Shields.
- Scramblers.

Initial proposed items:

| Item | Energy | Cooldown | Effect |
|---|---:|---:|---|
| Tractor Beam | 5 + 8/s | 5s | Pull one target |
| Overdrive | 20 | 7s | +20% top speed for 3s |
| Active Suspension | 15 | 6s | +35% lateral performance for 4s |
| Dynamic Gearing | 15 | 6s | +30% acceleration for 4s |
| Standard Barrier | 20 | 9s | 35 shield HP for up to 4s |
| Signal Jammer | 20 | 7s | 1.5s disruption within 10 m |
| Energy Disruptor | 18 | 5s | Drain 25 energy and destroy conventional shields |

## Tractor Beam — critical design requirement

The Tractor Beam's primary purpose is **pulling opponents into effective weapon range**.

It should work particularly well with short- and medium-range weapons.

The beam:

- Targets one opponent.
- Has an initial range of 18 meters.
- Requires holding Space.
- Draws the target closer to the user's car.
- Can also help align the target laterally.
- Uses actual physical forces.
- Is resisted by mass and stability.
- Has half pulling strength against conventional shields.
- Breaks if the target becomes invalid, leaves range, or the user releases Space.

The beam should reduce pulling strength near a safe separation distance rather than automatically causing unavoidable collisions.

The player can fire a weapon while maintaining the beam.

Example:

The player equips Scattergun and Tractor Beam.

An opponent is 16 meters ahead, outside Scattergun range.

The player activates the Tractor Beam, draws the opponent inside 12 meters, and fires the Scattergun.

This combination is a fundamental part of the intended combat system.

---

# 15. MANUFACTURER-EXCLUSIVE EQUIPMENT

Manufacturer-exclusive technology must have unique mechanics that match its company's identity.

These proposed manufacturer names may be changed later:

Redline Dynamics — Razorvolt.

Bastion Systems — Aegisfall.

Vantage Industries — Vexridge.

Parallax Labs — Quantumis.

A manufacturer-exclusive item can be installed on **any vehicle produced by that manufacturer**, not just one particular model.

Generic equipment works across all manufacturers.

## Redline Dynamics

Theme: Speed, acceleration, kinetic attacks.

### Razor Darts

Three precise hitscan shots.

Proposed stats:

- 3 × 7 damage.
- 35-meter range.
- 15 energy.
- 1.8-second cooldown.
- 0.2-second lock.

Special property: Improved accuracy and stability while traveling at high speed.

### Vector Field

Radial kinetic shockwave.

Deals approximately 10 damage and creates strong lateral knockback.

Its displacement strength increases with vehicle speed.

### Boost Core

- +35% maximum speed.
- +25% acceleration.
- 2.5-second duration.
- 25 energy.
- Eight-second cooldown.

Emphasizes aggressive high-speed racing.

## Bastion Systems

Theme: Defense, electronic warfare, stability.

### EMP Pulse

Radial attack dealing both health and energy damage.

Proposed effects:

- 8 health damage.
- 18 energy damage.
- 1.25-second jam.
- Nine-meter radius.
- 28 energy cost.

Because it targets energy, it immediately destroys conventional shields on affected targets.

### Sensor Mine

Visible proximity mine with better target identification.

Can distinguish genuine cars from some holographic decoys.

Deals damage and temporarily slows targets.

### Barrier Grid

Stronger conventional shield.

Proposed:

- 50 shield HP.
- Five-second maximum duration.
- 25 energy.
- Ten-second cooldown.
- Increased knockback resistance.

Still vulnerable to energy attacks and Railgun shield penetration.

## Vantage Industries

Theme: Interception, close combat, track hazards.

### Flamethrower

A short-range weapon that covers its entire firing cone.

- Ten-meter range.
- 75-degree cone.
- Approximately 20 HP per second.
- 15 energy per second.
- No individual lock requirement.

Every valid enemy inside the flame cone takes damage.

### Snare Lance

Physical projectile that deals damage and reduces acceleration and lateral handling.

### Spike Strip

Visible roadway deployment.

Damages opponents crossing it and temporarily reduces handling.

### Oil Slick

Visible slippery roadway patch.

Reduces traction and makes lateral movement harder to control.

### Grappling Hook

Specialized Tractor Beam alternative.

- Physical visible hook projectile.
- Stronger pulling force, approximately +60%.
- Proposed range: 22 meters.
- More energy-intensive than the generic beam.
- Completely blocked by conventional shields.

Its purpose is aggressively reeling opponents into close-range weapon engagement.

## Parallax Labs

Theme: Experimental physics and deception.

### Gravity Well

Fires a projectile that creates a persistent gravitational field.

Pulls nearby eligible opponents toward the center.

### Holo Decoy

Creates a holographic car that can deceive ordinary automatic targeting systems.

It has no real physical collision and cannot race or attack.

### Phase Shield

Makes the vehicle intangible for approximately 1.5 seconds.

While phased:

- Ordinary attacks pass through.
- It can pass through other cars.
- It cannot fire weapons.
- It cannot use offensive targeting equipment.
- It cannot trigger ordinary physical hazards.
- It still follows the circuit and cannot pass through solid track boundaries.

When the effect ends, overlapping vehicles must be separated safely.

### Displacement Pulse

Creates a radial effect that shifts opponents sideways.

Has low damage but powerful positional utility.

Additional previously discussed concepts such as Aero Blades and Jam Pulse may be implemented later.

---

# 16. STATUS EFFECTS

Support these effects through a reusable status-effect system:

- Slow.
- Snare.
- Jam.
- Traction loss.
- Tractor Beam pull.
- Grappling Hook tether.
- Gravity pull.
- Knockback.
- Intangibility.
- Recovery protection.

Avoid infinitely stacking identical movement penalties.

Proposed limits:

- Maximum combined speed reduction: 45%.
- Maximum lateral agility reduction: 50%.
- Maximum traction reduction: 60%.
- Maximum temporary external lateral velocity: 7 m/s.

Strongest same-category penalties should apply rather than multiply without limits.

Different external physical forces may combine subject to reasonable caps.

---

# 17. AI REQUIREMENTS

AI is a major feature of Battle Drive.

Implement three cooperating systems:

1. Racing controller.
2. Combat controller.
3. Tactical decision controller.

AI must use the same rules as the player.

No hidden damage bonuses, extra energy, faster weapon switching, or impossible vehicle movement.

## Racing AI

AI should:

- Follow the circuit.
- Plan throttle based on upcoming curvature.
- Avoid barriers.
- Select lanes intelligently.
- Overtake slower cars.
- Account for nearby vehicles.
- Avoid hazards when appropriate.
- Recognize the importance of maintaining racing position.

## Combat AI

AI should:

- Select appropriate targets.
- Choose between its two installed weapons.
- Obey weapon switching and new target-lock requirements.
- Manage energy.
- Recognize shields and their counters.
- Fire when a valid opportunity exists.
- Avoid wasting expensive attacks.
- Use deployables strategically.

## Equipment AI

AI must understand how equipment complements its weapons.

For example:

- Scattergun + Tractor Beam: Pull opponents into close range.
- Flamethrower + Grappling Hook: Reel in unshielded opponents.
- Railgun + Active Suspension: Align accurate long-range shots.
- Pulse Carbine + Barrier: Maintain sustained fire defensively.

AI shouldn't activate equipment randomly whenever its cooldown expires.

## Difficulty

Proposed levels:

- Rookie.
- Standard.
- Expert.
- Master.

Difficulty changes decision quality, reaction time, prediction, and tactical planning—not physical statistics.

## Personality

Support:

- Defensive.
- Tactical.
- Aggressive.
- Reckless.

Personality and difficulty are separate.

---

# 18. TRACK DESIGN

Use smooth, closed racing circuits.

Each track requires:

- Centerline.
- Variable road width.
- Barriers.
- Checkpoints.
- Start/finish line.
- Collision geometry.
- Line-of-sight obstruction geometry.
- Elevation metadata where needed.

Proposed tracks:

| Track | Approximate length | Purpose |
|---|---:|---|
| Neon Circuit | 650 m | Balanced starter circuit |
| Velocity Run | 900 m | Long straights and speed |
| Switchback | 580 m | Tight corners and close combat |
| Ironworks | 750 m | Industrial environment and overpasses |
| Apex Circuit | 850 m | Championship combination |

Initially implement Neon Circuit.

These are proposed lengths and layouts, not final artwork.

## Overpasses

Different road elevations should not collide or exchange ordinary weapon hits merely because their top-down screen coordinates overlap.

Use explicit elevation metadata for roads, cars, and relevant projectile interactions.

## Hazards

Deployed mines, charges, spike strips, and oil slicks must be visible and respect actual road geometry.

Do not create unavoidable full-width hazards without a meaningful opportunity for counterplay.

---

# 19. GAME MODES

Implement these modes progressively.

## Battle Race

Default mode.

Five laps, four vehicles, weapons enabled.

First to finish wins.

## Race

Normal racing without weapons or health damage.

Physical traffic and positional collisions remain.

## Battle

Combat-focused event.

Proposed default: first to ten takedowns or highest score after five minutes.

## Time Trial

Solo racing against the clock.

## Elimination

Optional future mode.

## Free Play

Allow customizing:

- Track.
- Game mode.
- Lap count.
- AI difficulty.
- AI opponents.
- Opponent loadouts.
- Relevant gameplay settings.

---

# 20. GARAGE AND INVENTORY

The garage supports all cars and manufacturers.

All four original cars are unlocked at the beginning.

Generic equipment is universally compatible.

Exclusive equipment is restricted by manufacturer identity.

Purchased items are permanently owned.

Important rules:

- No buying duplicate copies for different cars.
- No installation fees.
- No ammunition purchases.
- No maintenance fees.
- Equipment upgrades apply to every compatible installation.
- Vehicle performance upgrades are independent per vehicle.

Garage sections:

- Vehicles.
- Loadouts.
- Shop.
- Upgrades.
- Presets.

Support five saved loadout presets per car initially.

A preset stores two weapons and one equipment item.

Allow presets to be saved, renamed, duplicated, and selected from the race preparation screen.

---

# 21. VEHICLE UPGRADES

Every vehicle has six independent performance upgrade categories:

- Top Speed.
- Acceleration.
- Braking.
- Handling.
- Stability.
- Armor.

Each progresses from Level 1 to Level 5.

Proposed maximum Level 5 gains:

| Category | Maximum improvement |
|---|---:|
| Top Speed | +12% |
| Acceleration | +20% |
| Braking | +16% |
| Handling | +16% |
| Stability | +20% |
| Armor | +20% |

Upgrades use additive percentages relative to Level 1 base values.

Mass and energy capacity remain fixed for now.

Proposed upgrade prices:

- Level 1 to 2: 150 credits.
- Level 2 to 3: 300 credits.
- Level 3 to 4: 500 credits.
- Level 4 to 5: 750 credits.

Equipment also has one linear Level 1–5 upgrade path.

Do not introduce branching upgrades unless requested.

The garage must show current statistics, proposed next-level statistics, price, and exact changes.

---

# 22. CREDITS AND PROGRESSION

Proposed race rewards:

- Complete a race: 100 credits.
- First place: +150.
- Second place: +100.
- Third place: +50.
- Each takedown: +25.
- Fastest lap: +20.
- Finish without disablement: +30.

Proposed first-clear bonuses: 100–200 credits for campaign events.

Allow replaying completed events to earn ordinary credits.

Avoid excessive grinding.

Proposed campaign divisions:

1. Rookie.
2. Combat.
3. Advanced.
4. Championship.

Suggested named rivals:

- Blitz.
- Bulwark.
- Cipher.
- Riot.
- Specter.
- Vector.

Each has a distinct personality, preferred vehicle, and equipment strategy.

These rival names and event structures are provisional and can be refined after the core gameplay is functional.

---

# 23. USER INTERFACE

Create a modern dark racing-game interface consistent with the supplied Battle Drive artwork.

## In-race HUD

Upper left:

- Position.
- Current lap.
- Race timer.

Upper right:

- Actual speed.
- Persistent throttle setting.

Lower left:

- Health.
- Energy.
- Shield durability.
- Status effects.

Lower right:

- Weapon 1.
- Weapon 2.
- Equipment.

Clearly highlight the selected weapon.

Display weapon switching, cooldowns, target acquisition, and insufficient energy.

The HUD must work in both full-track and following-camera modes.

## Garage

Display the actual vehicle artwork.

Provide:

- Car selection.
- Stat comparison.
- Three equipment slots.
- Purchase and upgrade interfaces.
- Manufacturer compatibility information.
- Saved presets.

## Menus

Implement:

- Main menu.
- Campaign.
- Free Play.
- Garage.
- Tutorial.
- Settings.
- Pause menu.
- Race results.

Keep navigation straightforward.

---

# 24. RACE FLOW

Default flow:

Main Menu → Event Selection → Race Preparation → Countdown → Race → Results → Garage or Next Race.

## Countdown

Three seconds.

The player can adjust throttle before the race begins.

Cars cannot move or attack until GO.

## Pausing

Pause the entire simulation.

Freeze:

- Cars.
- AI.
- Projectiles.
- Weapon cooldowns.
- Equipment.
- Status effects.
- Regeneration.
- Race timers.

## Saving

Save garage and campaign progress locally.

Support save export/import.

Eventually support saving and resuming one unfinished race.

Automatically pause when the browser tab loses focus.

Race rewards should be awarded only once when the event is finalized.

---

# 25. TUTORIAL

Create a tutorial that teaches actual mechanics rather than simplified substitutes.

Suggested lessons:

1. Automatic driving and persistent throttle.
2. Lateral steering.
3. Automatic targeting and firing.
4. Weapon switching.
5. Tractor Beam and energy management.
6. Health, shields, and recovery.
7. Practice Battle Race.

The practice race should contain three Rookie AI opponents and last three laps.

Tutorial lessons should be optional and replayable.

All four starting cars remain available.

---

# 26. VISUAL AND AUDIO PRESENTATION

Use the actual vehicle sprites.

The game's visuals should emphasize readable weapon behavior rather than excessive effects.

Examples:

- Pulse Carbine: Brief tracer and muzzle flash.
- Precision Rifle: Sharp hitscan tracer.
- Railgun: Bright penetrating straight-line firing effect.
- Rocket Launcher: Visible moving projectile.
- Flamethrower: Visible continuous flame cone.
- Tractor Beam: Sustained connection between cars.
- Grappling Hook: Hook projectile and physical tether.
- Conventional Shield: Visible protective field.
- Phase Shield: Semi-transparent vehicle.
- Oil Slick: Reflective patch on the roadway.
- Mines and charges: Recognizable small deployed objects.

Effects should not obscure the cars or important hazards.

Add suitable engine sounds, weapon sounds, impacts, shield effects, and interface feedback.

---

# 27. IMPLEMENTATION MILESTONES

Build the game progressively.

## Milestone 1 — Working Driving Prototype

Implement:

- Canvas renderer.
- Neon Circuit.
- All four actual vehicle sprites.
- Track-following physics.
- Persistent throttle.
- Lateral steering.
- Road boundaries.
- Vehicle collisions.
- Three basic racing AI opponents.
- Lap tracking.
- Both camera modes.

Deliver a working downloadable build.

## Milestone 2 — Racing Foundation

Improve:

- AI overtaking.
- Corner-speed planning.
- Collision avoidance.
- Starting grid.
- Countdown.
- Five-lap race completion.
- Race standings.
- Results screen.

## Milestone 3 — Combat Foundation

Implement:

- Health.
- Energy.
- Regeneration.
- Disablement.
- Two weapon slots.
- 0.2-second weapon switching.
- Automatic targeting.
- Target markers.
- Pulse Carbine.
- Precision Rifle.
- Initial combat AI.

## Milestone 4 — Universal Combat

Implement:

- Remaining generic weapons.
- Hitscan spread.
- Railgun penetration.
- Physical rockets.
- Explosions and knockback.
- Deployable hazards.
- Shields.
- Energy-targeting attacks.
- Tractor Beam.
- Boosts.
- Scramblers.

## Milestone 5 — Manufacturer Technology

Implement manufacturer-exclusive items and their special mechanics.

Prioritize:

- Flamethrower.
- Grappling Hook.
- EMP Pulse.
- Barrier Grid.
- Gravity Well.
- Holo Decoy.
- Phase Shield.
- Spike Strip.
- Oil Slick.

## Milestone 6 — Garage and Progression

Implement:

- Vehicle selection.
- Shop.
- Equipment compatibility.
- Permanent inventory.
- Saved presets.
- Equipment upgrades.
- Vehicle upgrades.
- Credits.
- Save data.

## Milestone 7 — Complete Game Content

Implement:

- Additional tracks.
- Game modes.
- Campaign.
- Rival drivers.
- Tutorials.
- Full menus.
- Audio.
- Effects.
- Improved HUD.

## Milestone 8 — Optimization and Release

Test and refine:

- Vehicle handling.
- Combat balance.
- AI intelligence.
- Targeting.
- Physics.
- Save compatibility.
- Performance.
- Visual presentation.

Package a playable version of the game.

---

# 28. IMPORTANT DEVELOPMENT RULES

1. Do not replace the original vehicle sprites with generic cars.

2. Do not implement conventional manual steering. Cars follow the track automatically.

3. Do not require players to hold W to maintain throttle.

4. Do not allow both weapon slots to fire simultaneously.

5. Weapon swapping must take 0.2 seconds and require a new target lock.

6. Equipment is independent of weapon swapping.

7. Do not confuse health, energy, and shield durability.

8. Railguns penetrate conventional shields and multiple lined-up cars.

9. Energy-targeting attacks destroy conventional shields.

10. Tractor Beams are primarily designed to pull enemies into effective weapon range.

11. Grappling Hooks are stronger than standard Tractor Beams but are fully blocked by conventional shields.

12. Explosions use the established damage falloff and emphasize lateral knockback.

13. No friendly fire in future team modes.

14. AI must obey the same movement and combat rules as the player.

15. Generic equipment must remain competitive with manufacturer-exclusive items.

16. Manufacturer items must have recognizable special properties and consistent themes.

17. Manufacturer-exclusive equipment compatibility is based on manufacturer, not individual car model.

18. All four original vehicles are unlocked from the start.

19. Do not add ramming weapons or additional hardware slots.

20. Maintain the existing project and build upon it rather than starting over for every update.

---

# 29. FIRST DELIVERABLE

Start by implementing **Milestone 1**.

I want a functional, downloadable HTML5 game project that uses the supplied sprites and includes:

- A playable Neon Circuit.
- All four selectable vehicles.
- Proper automatic track following.
- Persistent throttle.
- Lateral controls.
- Distinct vehicle performance.
- Road boundaries and collisions.
- Three AI opponents.
- Lap tracking.
- Full-track camera.
- Following camera.
- Basic racing HUD.

Use a visually coherent track, not an empty background with cars moving in circles.

Make the cars actually follow a continuous track and interact with its boundaries.

Ensure the AI can independently complete laps.

Do not substitute scripted movement that only looks like racing.

The first prototype does not need every weapon or garage feature, but its architecture must support their later implementation.

**Deliver the actual project files rather than only describing the code.**

Include:

- Complete source files.
- Asset folders.
- Instructions for launching the game.
- A playable browser build where feasible.
- A summary of what has been implemented.
- Any known limitations.
- The next development milestone.

If provided sprites or other assets are inaccessible in your coding environment, explicitly identify that limitation instead of claiming you used them.

Don't claim that a feature is complete unless it actually works.

The priority is creating a functional Battle Drive game that faithfully implements the specified mechanics and can be expanded into the complete experience.
