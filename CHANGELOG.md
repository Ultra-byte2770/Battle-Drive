# Battle Drive changelog

Newest first. Each version up to 1.0.0 is one development milestone.

## 1.9.0 — A soundtrack of its own

**The Battle Drive soundtrack** (new, the default)
- Music generated in the game as it plays: drums, bass, pads, arpeggios and lead lines are
  synthesized with Web Audio from a written score (`src/audio/Score.ts`). It adds almost
  nothing to the download.
- It is based on the Secret tracks. Measured, they share a tempo of about 144 BPM and lean on
  C major / A minor with D minor colouring, so every piece is 144 BPM and built around A minor
  and its neighbours. It is new music, not a remix.
- **Five pieces:**
  - Garage Lights (menus): D minor, half-time; pads, a soft arpeggio and a bell melody.
  - Overdrive (races): A minor; driving bass, arpeggios, a lead with a verse and a chorus, and
    a breakdown with a riser.
  - Crossfire (Battle and Takeover): A harmonic minor; galloping bass, syncopated kicks, toms.
  - Prototype (Contracts): A Phrygian; relentless 16ths and a distorted lead.
  - Debrief (results): C major; pads and bells.
- **It follows the race:** Overdrive and Crossfire start quiet on the grid. The arpeggio, then
  the lead, then busier hi-hats come in as the race heats up. The heat comes from:
  - rivals within 25-60 m;
  - being hit, or hitting someone, in the last 3 seconds;
  - the last lap, or a battle's last 45 seconds or a score one away from the goal;
  - low health.
- **Takeover:** driving the truck adds a sub-bass pulse and drone.
- **Disabled:** the music drops and dulls until you are back.
- **Pausing** muffles it, and a change of piece waits for the next bar line.

**The Secret soundtrack** is now the unlockable alternative. Settings has a Soundtrack choice:
Battle Drive or Secret (locked until ??? is beaten). Saves that had Secret switched on keep it.
??? still brings Action with it, whatever the choice.

**Tests**
- `tools/music-test.mjs` (in `npm test`) checks the score.
- `tools/music-check.py` renders and plays the soundtrack in Chrome.

## 1.8.2 — The AI fights in Battle and Takeover

Laps don't count in Battle or Takeover, so the AI now fights instead of racing. This includes
an AI driving the Takeover truck.
- **Picking a quarry:** the nearest car behind counts as well as the one ahead. A car nobody else
  is after counts extra, so fights spread over the field.
- **Getting behind it:** when the quarry is behind, the AI eases off (to no less than half its
  top speed) and lets it past, so it ends up behind it with the guns bearing. It does not try
  this with a car that is on its tail hunting it, because that car would not let it past.
- **Staying behind it:** within range, it holds fighting distance behind its quarry instead of
  driving past. It doesn't drop below 30% of its top speed.
- **Lining up:** it steers into line for any aimed weapon, not only narrow-cone ones on
  straights.
- **Firing and blocking:** it fires more often (fire duty ×1.2), dips 25% deeper into its
  energy, and no longer weaves to block overtakes.
- **The Takeover truck** treats the cars chasing it as prey: it eases off and fights them
  instead of running away.
- **Measured** over Free Play rounds on three tracks (Expert, five opponents), 1.8.1 → 1.8.2:

  | Mode | Damage per minute | Takedowns per minute | Truck takedowns per minute | AI time with a target |
  |---|---|---|---|---|
  | Battle | 958 → 1,313 | 10.6 → 17.6 | n/a | 23% → 39% |
  | Takeover, solo | 541 → 1,672 | 2.7 → 13.7 | 0.6 → 2.0 | 14% → 41% |
  | Takeover, teams | 400 → 1,145 | 2.5 → 8.8 | 0.6 → 1.3 | 7% → 28% |

  Takeover rounds now usually end on the point goal.
- **Trade-off:** the cars fight in pairs and groups round the track rather than as one field. A
  player who only drives laps meets them less often: company within 30 m fell from about 50% to
  about 30% of the time. The battle checks in `tools/combat-test.mjs` now test the fighting
  itself.

## 1.8.1 — Takeover AI

- **The AI focuses on the truck.** While the truck is neutral or a rival has it, AI cars hunt it
  and stay on it, even during its moment of protection after changing hands.
  - Their weapons lock on to the truck the moment they can, ahead of nearer cars.
  - They hold fire on everyone else, unless that car is right in their face or has just shot
    at them.
  - Over full simulated rounds, the share of their damage that went into the truck rose from
    about 30% to about 60%. The rest is mostly self-defence.
- **Teams respond to who has the truck.**
  - **Neutral:** both teams go after it.
  - **The other team has it:** your teammates hunt it.
  - **Your team has it:** your teammates escort it. They stay with it rather than racing off
    ahead, and go after the opponent threatening it most: the nearest one, especially one
    locked on to it.
  - An AI teammate driving the truck shoots first at whoever threatens it.
  - Escorts stayed within 60 m of their truck about 75% of the time, up from about 30%.
- New checks in `tools/takeover-test.mjs`.

## 1.8.0 — Nuke, X-52 and Takeover

**New vehicles**
- **Nuke** (Vantage Industries, 3,000 cr), with its signature weapon the **Decimator**, sold
  separately (1,100 cr, Vantage and Relic cars).
  - The Decimator fires fuel-rod slugs at short range (16 m). Each hit in a row on the same car
    does 4 more damage, from 9 up to 29.
  - A miss, a different car or a 2.5 s pause resets the count.
- **Nuke Phantom** (Relic), trait **Radiant**:
  - While phased, every car it passes through takes 18 damage.
  - Any car that touches one of its decoys takes 18 damage too.
  - Unlocked by clearing any Championship event while driving the Nuke.
- **X-52** (Relic supertruck): the trailer is drawn coupled on top of the cab's hitch. It has no
  equipment, and selects its four weapons with keys 1-4 (key 4 is new).
  - Pulse Ram (cab): throws the cars in front sideways into the nearer wall, for triple impact
    damage.
  - Shredder (trailer): a medium-range shotgun.
  - Smasher (trailer): rockets with a 50% chance to scramble the target.
  - Boomer (trailer): a powerful mine with a 50% chance to scramble the target.
  - Trailer weapons fire from the trailer.
  - Unlocked by disabling 30 cars while driving the supertruck in Takeover. The count adds up
    over any number of rounds.
- **New rivals:**
  - Isotope (Nuke): Decimator, Flamethrower, Energy Disruptor.
  - Wraith (Nuke Phantom): Decimator, Oil Slick, Echo Cloak.

**Takeover** (new Free Play mode; teams allowed)
- A neutral Freewheel drives the track. Whoever disables it takes it over, repaired.
- While you drive the truck, your car drives slowly along the side of the road, intangible.
- Cars you disable with the truck are points. Lose the truck and you are back in your own car,
  and whoever disabled you takes it over. If nobody disabled it, it goes back to neutral.
- First to 4 points (6 for a team), or the best score after 6 minutes.
- Nobody starts a Takeover in a supertruck. The start button says so if you pick one, and
  trucks in the opponent lineup are replaced by cars.
- The AI chases the truck and never waits for the cars behind it. Drivers in the truck hunt
  with it.

**Other changes**
- Special Events are renamed **Contracts**.
- ??? uses the Scattergun instead of the Flamethrower.
- The Tractor Beam and the Grappling Hook no longer work on supertrucks.
- Supertruck skid marks are laid under the cab's and the trailer's real wheels, following the
  trailer round its hitch.
- The Freewheel's cab axles were also moved onto its wheels.
- The HUD shows a fourth weapon slot when needed. It hides the equipment panel on a car with no
  equipment.
- New test suite: `tools/takeover-test.mjs`.

## 1.7.0 — Teams

**Team rules** (Race, Battle Race, Battle and Elimination)
- **Teams:** two teams, Blue (yours) and Orange. Tags, standings, the minimap rings and the
  results show each car's team colour.
- **No friendly fire:** teammates can't target each other or harm each other in any way.
  - Shots, rockets and beams pass through teammates, so a teammate never blocks your fire.
  - Your mines don't go off under them, and your blasts, fields, jams, veils and tows ignore
    them.
  - Collisions between teammates still bump, but do no damage.
- **Race and Battle Race:** the first car home wins it for its team, and the race ends there.
  Everyone else is classified where they were, and the results show their gap.
- **Battle:** the first team to a combined 15 takedowns wins (a solo Battle is 10). If time
  runs out first, the higher total wins.
- **Elimination:** the usual lap and strike rules still knock out single cars. A team wins once
  every car on the other team is out.
  - If you're knocked out while teammates are still running, the race carries on and the
    camera follows a teammate.
- **HUD:** team Battle shows your team score against theirs. Team Elimination shows how many
  cars each team has left.
- **Rewards:** a team win pays 150 credits in place of the place bonus, and counts as a win
  in your stats.
- **AI:** drivers never target teammates. They also leave teammates out of their decisions
  about who is ahead of them, who is chasing them and whom to hunt.

**Teams in Free Play**
- **Turning it on:** a new **Teams** option (Off / Two teams) for the four team modes.
- **Choosing sides:** "Who is with you" lists each opponent (its driver and car); click one
  to move it between your team and the other.
  - Uneven teams are allowed, but at least one opponent always stays on the other team.
  - Works with every field, including Choose.

**Team Series** (new campaign section after the Championship)
- **Unlocking:** it opens after three Championship events, like every other section.
- **Events:** five events with master drivers and even teams. Clearing one means your team
  wins, whatever your own place.
  - **Tag Team:** Race, Neon Circuit, 2 v 2. Blitz is with you; Riot and Viper (Vantage)
    are against you.
  - **Crossfire:** Battle Race, Velocity Run. Cipher and Specter (Parallax) are with you;
    Bulwark, Halberd (Bastion) and Frost are against you.
  - **Relic Siege:** Battle to 15, Ironworks. Bulwark and Halberd are with you; Ember, Quark
    and the Rev-9 (all Relic) are against you.
  - **Last Team Standing:** Elimination, Apex Circuit, two strikes. Riot and Specter are with
    you; Bulwark, Halberd and Aurum are against you.
  - **Grand Convoy:** Battle Race, Ironworks. Ember and Quark are with you; Blitz, Vector
    (Redline) and Hauler's Freewheel are against you.
- **No company has cars on both sides:** Independents belong to no company, and every Relic
  is one company. Your own car is your choice.
- **New named rivals:** seven, for the cars that had no named driver.
  - Halberd (Valiant), Viper (Venomstrike), Frost (Whiteout) and Aurum (Goldveil).
  - Hauler (Freewheel), Ember (Rho) and Quark (Boson).
  - They can also be picked in Free Play's Choose field. The Relic drivers only appear there
    once you own that car.
- **Difficulty:** tuned in simulation against a Master-level driver with Level 3 upgrades,
  whose team won about a third of the time.

**Tests**
- New suite, `tools/team-test.mjs`.
- The UI smoke test now opens every Team Series event and starts Free Play races with teams
  on.

## 1.6.1 — Freewheel trailer fix

- **Trailer position:** the trailer now sits right behind the cab instead of sliding under it.
  It pivots 0.2 m inside the cab's tail, and its front edge starts 0.6 m behind that pivot.
- **Length:** the truck's body is now 12.6 m (was 10.2 m), so collisions, the Grav-Tow
  catch distance and where a towed car rides all match what you see.
- **Swing limit:** the trailer swings through corners as before, but at most 0.35 rad (was
  0.45), so its front corners don't swing into the cab.
- **Tail lights:** they're on the trailer now, at the two red lamps in its artwork, and they
  follow the trailer as it swings (they used to sit at the end of a straight body). The
  headlights start at the cab's nose.

## 1.6.0 — Freewheel supertruck, the Rho, and a new main menu

**Freewheel supertruck** (Independent, 3,600 credits at the dealership)
- **The truck:** a cab and a trailer. The trailer swings on its hitch through corners, while
  collisions use one long body.
  - Stats: 190 health, 2,600 kg. The slowest car off the line and in lap pace (about 10%
    behind the field).
  - Hits hard: in Battle Race simulations it finished mid-field (9.0 on average, out of 15),
    with more takedowns than most cars.
- **Built-in systems:** four, instead of a loadout. They come with the truck, can be upgraded
  like any item, can't be swapped out, and fit no other car (not even a Relic).
  - **Choosing a weapon:** 1 / 2 / 3 pick a cab weapon directly; the switch key cycles all
    three.
  - **Neutron Blast** (cab): a green blast that hits every car within 15 m in front of the
    cab for 30 damage and throws them forward. 22 energy, 3.5 s.
  - **Neutron Stream** (cab): a continuous green beam at the car in front, 34 m. It deals
    22 damage per second for 12 energy per second, and stops at the first car on its line.
  - **Neutron Ray** (cab): hold the trigger for 1.6 s to charge it (letting go early loses the
    charge). It then fires at the locked target and disables it outright, through any shield.
    50 energy, 30 s cooldown. Upgrades add range.
  - **Grav-Tow** (trailer): catches the car directly behind the trailer and holds it in a tow
    field for 10 s.
    - While towed, that car rides along as a shield (fire from behind hits it, not the truck)
      and can't use weapons or equipment.
    - If it hasn't been disabled when the time is up, it is thrown into the nearer wall, and
      that impact does triple damage (credited to the truck).
    - The tow breaks if either vehicle is knocked out. Other supertrucks can't be towed, and
      with nothing in range the Grav-Tow doesn't fire or spend energy.
- **AI:** uses all four. It holds the Ray for healthy or shielded targets, streams whatever is
  in front, blasts cars at the nose, and tows anyone sitting on its tail.
- **HUD:** shows a third weapon slot. The status chips show Ray charge, towing and towed.

**Rho** (Relic, "Recovered Pursuit")
- **Unlock:** take a rival out with an explosive weapon (rocket, mine, grenade or charge) while
  driving the Boson. A HUD message announces it.
- **Trait, Demolition:** its mines deal 50% more damage, and explosions do half damage to it.
- **Own build:** Proximity Mine, Rocket Launcher and the new Ember Veil. AI drivers of the Rho
  use it, and the unlock puts it in your first preset (as far as you own those two weapons).
- **Ember Veil** (new Relic equipment, comes with the Rho): the car's skin turns white-hot for
  4 s.
  - Every car within 8.5 m burns (10 damage per second), loses 25% top speed and stays
    jammed.
  - 45 energy (double on non-Relic cars), 16 s cooldown.
  - Shown as a heat haze with embers.

**Gravity Well and Displacement Pulse push much harder**
- Both now use a new strong-push channel, so they are no longer held back by the normal
  knockback limit.
- **Gravity Well:** pull 11 → 30, field radius 9 → 11 m. In testing it dragged a passing car
  about 9 m into the field in 1.5 s.
- **Displacement Pulse:** shove 7.5 → 17. It now moves a car about 6 m across the road (it was
  about 2 m), often into the barrier.

**Version and main menu**
- The build stamps the version from package.json into the page title ("Battle Drive v1.6.0")
  and the main menu, which shows it larger and brighter.
- The single-file build is also written as `battle-drive-v1.6.0.html`.
- The main menu has the new four-car background.

**Balance**
- The Rho's top speed and acceleration are 1 lower: in the 15-car Battle Race sweep it averaged
  6.0 and won 13 of 75.

**Tests**
- New suite, `tools/rig-test.mjs`.
- Updated checks for the new numbers, the third weapon slot and the supertruck items.
- The UI smoke test passes on the versioned single file.

## 1.5.1 — Rev-9: fewer mines, stronger thrusters

**The Rev-9 no longer leans on Phase Mines**
- The problem: when you sat on its tail, mines were the only answer the Rev-9 had. In
  simulation it laid 7–11 per duel and lost 0–5 every time.
- **Phase Mine limits:** an AI driver now lays one at most every 10 seconds. It only lays one
  when the chaser is lined up directly behind and not already phased or reversed. It also
  prefers any aimed weapon that has a shot. This applies to every AI driver carrying one.
- **Break manoeuvre:** a thruster car being tailed and shot now brakes hard and kicks
  sideways in the same moment, so the chaser overshoots and ends up in front of its Null Lance.
- **Result in simulation**, with a test driver who tails the Rev-9 with a human-like reaction
  delay: about 1 mine and 10–12 Null Lance shots per duel, and close scores (5–4, 3–3, 3–2).

**Stronger side thrusters, with a wall guard**
- **The burst:** 14 m/s sideways (was 6.5), fading in about a second. That moves the car about
  3.5 m, roughly a lane and a half (was about 1.8 m). It now costs 12 energy (was 10); the
  1.5 s recharge is unchanged.
- **The wall guard:** a burst is sized so it stops about half a metre short of the barrier.
  While it lasts, steering into that wall is held off near it. With less than about 1.4 m of
  room, the thrusters don't fire and cost nothing.
- **Tests:** bursts fired towards the wall from 12 starting positions (steering the same way)
  caused no wall impacts.

## 1.5.0 — Relics, Special Events, and choosing your opponents

**Relic items (the first in the game)**
- They fit every car, but cost **double energy** on any car that is not a Relic. They can't be
  bought: winning the Rev-9 Special Event unlocks all three. They upgrade like other items.
- **Null Lance** (weapon): a long-range beam that combines the Precision Rifle and Railgun.
  34 damage, 65 m, 20 energy, 4 s between shots, 0.4 s lock. It goes through shields (and
  leaves them standing), but stops at the first car it hits. Upgrades add damage.
- **Phase Mine** (weapon): a mine that ignores decoys. Instead of exploding, it does 10 damage
  and makes the car that hits it intangible, with steering and throttle reversed, for 3 s.
  Shooting it just fizzles it. Upgrades lengthen the effect.
- **Echo Cloak** (equipment): 3 s intangible behind a glitching red / cyan effect, leaving a
  decoy that looks like a fully solid copy of your car (a Rev-9 when the Rev-9 uses it) and
  runs at 86% of your speed. 26 energy, 12 s cooldown.
- Reversed controls apply to the AI as well. A driver takes a moment to notice, then drives
  "inverted" until the effect ends.

**New Relic cars, and a trait for every Relic**
- **Rev-9** (Relic prototype), unlocked by winning its Special Event. It comes with Null Lance,
  Phase Mine and Echo Cloak in its first preset.
  - Trait, **Side Thrusters**: Q / E (rebindable) give a sudden sideways burst of about 2 m.
    It is a kick, not a steady push. 10 energy per burst, 1.5 s recharge, and it works in plain
    Races too. The HUD shows when the thrusters are ready. The AI uses them to get round the
    car in front and to jink when shot.
- **Boson** (Relic), unlocked by completing every Tutorial lesson.
  - Trait, **Efficient Core**: generic weapons cost 40% less energy (Precision Rifle 7 instead
    of 12, Railgun 21 instead of 35).
- **Extreme Wheelie**, trait **Cop Hunter**: double damage to police units.
- Traits are shown on car cards. In the garage, energy costs are shown for the car you are
  editing.

**Whole-number statistics**
- Handling is now a rating (38 instead of 3.8), and mass is in kilograms (850 instead of 0.85).
  Garage upgrade values are rounded to whole numbers. The physics is unchanged.

**Special Events (new main-menu category)**
- One-off challenges outside the campaign divisions. They are always open, and winning one
  unlocks something you cannot buy.
- The first is **Prototype: Rev-9**, a one-on-one Battle on Velocity Run against a Master-level
  Rev-9 with Level 3 upgrades and all three Relic items.
  - Goal: win on takedowns (first to 5, or ahead after 4 minutes).
  - Rewards: 400 credits on the first win, plus the Rev-9 and the Relic items.

**Free Play: choose your opponents**
- New **Choose** field: a drop-down for each opponent slot, with any named rival (with their
  own car, build and personality), any particular car, or Random.
- Cars already taken by another slot are greyed out, unless it is your own car. Relic cars and
  the Rev-9 driver appear once you own them; police never do.

**AI**
- In Battle mode, a hunter that is door to door with its target drops back to firing distance
  instead of running alongside it.
- A driver with nothing to shoot keeps an aimed weapon selected (not a mine), so it can lock
  straight away.
- With an Echo Cloak, the AI cloaks when someone on its tail is shooting it. It then lifts off
  so the chaser drives through it.
- Campaign Battle and Battle Race events were re-checked in simulation. The overall clear rate
  is unchanged; Arena got easier and Foundry Brawl harder.

**Tests**
- New Relic suite, `tools/relic-test.mjs`. The UI smoke test now also opens Special Events and
  starts Free Play races with a chosen lineup.

## 1.4.3 — Every rival in a different car

- Vector now drives the Infernova (was a Razorvolt, like Blitz), and Specter the Nightglass (was a
  Quantumis, like Cipher). Their builds, personalities and bios are unchanged: both cars come from
  the same makers, so their exclusive items still fit. The six named rivals now drive six
  different cars, and a rival only shares a car with you when you pick that car.
- **Campaign difficulty:** this touched 10 events, which were re-checked in simulation.
  - Grand Final, Attrition and Combat Cup came out a little easier.
  - Sudden Death came out much harder: 5 of 11 cars cleared it in simulation, down from 10, so
    its goal is now 4th or better instead of 3rd (7 of 11 clear it).
- **Tests:** new checks that no campaign event and no Free Play field (Other cars or Named
  rivals, 1–5 opponents) puts two rivals in the same car.

## 1.4.2 — ??? changes

- ??? now starts on the grid, behind everyone, whenever it is in a Street Race (it no longer turns
  up part-way through). Its music starts with the countdown.
- **Two ways to beat it:**
  - Take it out: the final hit, or at least 40% of the damage dealt to it.
  - Cross the finish line before it does.

  Either one pays 250 credits and, the first time, unlocks the Extreme Wheelie and the Secret
  soundtrack. If someone else takes it out first, it is gone and cannot be beaten that race.
- The unlock hints in Settings and the garage describe both ways.

## 1.4.1 — Extreme Wheelie artwork update

- New top-down sprite and card art for the Extreme Wheelie (also used for ??? in Street Race). Its stats and hitbox are unchanged.

## 1.4.0 — Street Race, police, a relic, and a secret

**Street Race (new mode, in Free Play)**
- **The city:** each race builds a new city. The route follows real streets and junctions,
  never crosses itself, and is about 2.0–2.4 km long; one run through it wins. Every side street
  is barricaded with striped barriers, warning lamps and cones. The streets have pavements,
  crosswalks, traffic lights, parked cars, parks, car parks and blocks of buildings. Race Again
  keeps the same city; starting from the menu builds a new one.
- **The police (Heatshield 09)** arrive in two waves: half the units when the leader is a fifth
  of the way round, the rest at halfway. That's 2 units on Rookie, 3 on Standard and 4 on Expert
  and Master. Units taken down leave the road, and up to two replacements follow.
  - They carry only the Pulse Carbine, Proximity Mine, Shock Pulse, Tractor Beam and Energy
    Disruptor, and never target or damage each other.
  - They work together. Each racer gets at most two units, and units ahead of their target slow
    down and block its lane. Units ram on purpose, three times as often while a partner holds
    the target in a tractor beam.
  - The Heatshield takes about a third of the usual collision damage, which is why ramming is
    worth it for them.
  - Their light bars strobe red and blue, and sirens get louder as they close in.
- **???** has a 30% chance of appearing in a Street Race, guaranteed after three races without
  it. It shows up behind you part-way through, in the Extreme Wheelie. It has twice the normal
  health, carries a Flamethrower, Shock Pulse and Signal Jammer, and drives at master level,
  aggressively. Its name and car stay hidden as "???" until it is beaten.
  - **Beating it:** you need the final hit or at least 40% of the damage dealt to it. That pays
    250 credits and, the first time, unlocks the Extreme Wheelie and the Secret soundtrack.
- **Rewards:** usual place and takedown pay, plus 20 credits for every police unit you take out.

**New cars**
- **Extreme Wheelie (Relic):** can't be bought, only won from ???. It fits every weapon and item
  from any maker. It was toned down after balance runs: it is now on a par with the best cars
  instead of dominating, though it still wins a little more often.
- **Whiteout (3,200 cr) and Goldveil (3,400 cr):** independents that fit generic items only.
  Their base stats are a little stronger to make up for that.
- **Heatshield 09:** police unit only.

**Music**
- **The Secret soundtrack:** Prelude plays in the menus, and Action plays in races from the end
  of the countdown. Turn it on in Settings once ??? has been beaten; until then the button is
  greyed out and shows how to unlock it.
- **The boss theme:** the first time you hear Action is when ??? arrives. If Action is already
  playing, it carries on instead of restarting.
- **Pausing** a race muffles the music (lower and duller) rather than stopping it.
- **New Music volume** slider.
- The music files are Ogg Vorbis; a browser that can't play OGG stays silent.

**Under the hood**
- Large track images (the cities) render at a lower resolution to keep memory use in check.
- New test suite (`tools/street-test.mjs`): city generation, the item rules, Heatshield armour,
  police waves, teamwork rules and loadouts, the boss (health, loadout, timing, credit rules,
  reward), unlocks, guaranteed encounters and save sanitising.
- The UI click-through now covers the Elimination and Street Race Free Play modes.
- The single-file build is now about 11 MB, because it carries the two music tracks.

## 1.3.0 — Elimination

- **New mode: Elimination.** Weapons are on, and there are two ways out:
  - **Last across the line:** at the end of every lap, the last car still running is
    eliminated. The lap ends for the field once every car still running except one has
    completed it.
  - **Strikes:** a car disabled three times is eliminated on the spot, wherever it is on the
    circuit.

  The last car running wins. A car knocked out by strikes before the lap ends counts as that
  lap's elimination. The first car out finishes last, the next one place higher, and so on. An
  eliminated car explodes and leaves the track: it cannot be hit, does not collide, and drops
  off the minimap. If you are knocked out, your race ends there and the results fill in live as
  the others race on.
- **HUD:** shows your strikes and how many cars are left. The standings mark the car in danger
  (last of those still running) in red and strike out eliminated cars. Every elimination is
  announced, and you get a warning whenever you drop to last place.
- **Rewards:** ordinary place, takedown and never-disabled rewards, plus "Outlasted N cars" at
  15 credits per car knocked out before you.
- **Free Play:** Elimination sits on the mode row. Laps are set automatically, one per car
  that has to go.
- **Campaign:** one Elimination event added to each division, before its cup:
  - Last Car Rolling: Rookie, 5 cars, top 3.
  - Knockout: Combat, 6 cars, top 3.
  - Attrition: Advanced, 6 cars, top 3.
  - Sudden Death: Championship, 6 cars, top 3, two strikes.

  Each division still needs three events cleared to open the next, now out of five. Goals were
  tuned in simulation so the Elimination events clear about as often as each division's cup.
- **Tutorial:** a new Elimination lesson, seventh, before the practice race. It is four cars
  over three laps and walks through the danger marker, the first elimination, strikes and
  winning. A lesson that ends early now shows "Lesson not complete" instead of claiming success.
- **Tests:** a new Elimination section in the combat suite covers classification order,
  lap-end rules, strikes, the player going out, frozen and untargetable eliminated cars,
  rewards and the strike setting. The content suite now covers 20 events, the new rookie event's
  clearability and the new lesson, which a scripted learner completes in 97 s.

## 1.2.0 — Four new cars for sale

- **New vehicles:** Valiant, Nightglass, Venomstrike and Infernova. Each uses the supplied
  top-down sprite on the track and the main render from its concept card as menu art. The
  concept cards' weapon ideas are not used.

  | Car | Maker | Price | Character |
  |---|---|---|---|
  | Valiant | Bastion | 2,400 cr | A Bastion built to race: quicker than Aegisfall, still well armoured |
  | Nightglass | Parallax | 2,600 cr | Heavy tactical wagon with the biggest energy reserve (135) |
  | Venomstrike | Vantage | 2,800 cr | Strong acceleration and sharp handling, lightly armoured |
  | Infernova | Redline | 3,000 cr | Highest top speed (176), tougher than Razorvolt, slow to pick up speed |

  Each fits its manufacturer's exclusive weapons and equipment and has its own upgrades and five
  presets. The original four are still owned from the start, and their statistics are unchanged.
- **Balance:** checked with eight-car AI fields over 40 races per mode. The new cars finish
  inside the existing spread, and none dominates. Valiant was toned down after the first pass,
  when it averaged 2.6th place in Battle Races.
- **Garage:** the Vehicles tab has a Dealership section with prices and Buy buttons. Cars for
  sale appear dimmed, with their price, in the garage's car list and on the race preparation
  screen. Clicking one takes you to it in the Dealership. The race preparation screen shows your
  cars first in one row, which scrolls sideways once there are more than four.
- **Free Play:** "Other cars" fields alternate the original and new models, so the new cars
  appear as opponents even before you buy them.
- **Saves:** they now record which cars you own. Older saves keep working and get the original
  four.
- **Tests:** new progression checks cover buying, prices, refusals, reloads, older saves,
  forged saves, and a new car racing with its maker's exclusive item.

## 1.1.0 — Visual update: tracks and attacks

**Tracks**
- Every circuit has its own setting:
  - Neon Circuit: city blocks with rooftop plant, helipads and neon trim.
  - Velocity Run: a palm-lined boulevard with villas and rooftop pools.
  - Switchback: forest with rocks and cabins.
  - Ironworks: storage tanks, pipework, container stacks and chimneys.
  - Apex Circuit: grandstands and car parks.
- Buildings, trees and stands cast shadows.
- Grandstands with crowds line the start straight.
- Asphalt is textured, with a rubbered-in racing line, repair patches, old skid marks into
  braking zones, white edge lines, numbered grid boxes and the track name painted after the line.
- Kerbs now run on both sides of corners, and tyre walls sit outside the tightest ones.
- Walls are concrete with the neon strip on top. Lamp posts light the road, and a start gantry
  stands at the line.
- The Ironworks bridge matches the new road, with a deeper shadow and hazard markings.

**Attacks and effects**
- New particle system with additive light.
- Each weapon has its own look:
  - Railgun: a corkscrew beam that leaves ionised air behind.
  - Precision Rifle: a vapour trail.
  - Vulcan Cannon: ejects spent casings.
  - Every shot: a muzzle flash, plus impact sparks and flashes.
- Explosions combine a flash, fireball, shockwave, debris, lingering smoke and a scorch mark.
- Shock and EMP pulses throw lightning, and jammer pulses scatter glitch fragments.
- Rockets trail smoke. Snare Lances and Gravity Wells glow, and the wells draw particles inwards.
- The Flamethrower throws real flame.
- Mines and charges blink with light; charges blink faster as the fuse runs down.
- Damaged cars smoke, nearly destroyed cars burn, and disabled cars smoke heavily and crackle.
  Takedowns explode.
- Shields ripple when hit and shatter when they break.
- Tractor beams pull visible energy. Boosts leave exhaust trails.
- Cars have headlights and tail lights; the tail lights brighten under braking.
- Cars lay tyre marks when sliding or braking hard.
- Wall-strike sparks match the wall's colour.
- A soft vignette frames the view.

**Settings:** a new Effects option (Full / Reduced) for slower machines. Older saves default to Full.

Building a track now takes about 0.3–0.7 s at race start. Everything here is visual only:
the simulation, balance and tests are unchanged.

## 1.0.2 — Battle mode hunting, results screen fits the window

- **Battle mode drivers now hunt instead of racing.** Takedowns win a Battle, so the AI no longer
  drives as if laps mattered. Each driver goes after the nearest car ahead. When a car closer
  behind has nobody to fight (often you, out in front or trailing), drivers ease off and let it
  catch up, matching its speed by the time it reaches weapon range. They don't stop dead, and
  they don't leave a fight they're already in. They follow the same driving rules as before, and
  difficulty still sets how well they shoot.
  In simulation, with a player who simply drives laps, Battle mode now has:
  - someone in front to shoot at about 22% of the time (was 15%);
  - an opponent within 30 m about 60% of the time (was 52%);
  - roughly half again as many takedowns per minute across the field.
  Against a faster player, time spent alone out in front fell from about 15% to 8%. Battle Race
  is unchanged: it's still won by finishing first, so its drivers still race.
- **Results screen fits the window.** The lap-time table scrolls inside its own panel (the
  column headers stay in place), and the buttons stay pinned to the bottom of the results box
  on short windows.
- **Battle results list only the laps that were driven.** They used to list 99 empty lap rows,
  because a Battle has no lap target.
- New regression check (combat suite): in Battle mode, hunters keep the field closer together,
  score more takedowns, and give a lap-driving player company at least as often as racing
  drivers do.

## 1.0.1 — Fixes from play-testing

- **Fixed: campaign events with rival drivers did nothing when clicked** in the single-file
  build (only Against the Clock, which has no rivals, would start). Two interface modules
  imported each other; native modules cope with that, the single-file bundle did not, so
  drawing the rival list in the event briefing failed. The shared helper now lives in its own
  module, and the build refuses to produce the single file if any import cycle exists.
- A click-through of the single-file build (every screen, garage tab, campaign event, lesson
  and Free Play mode) now runs with no page errors.
- Tractor Beam range 18 -> 25 m; Grappling Hook range 22 -> 30 m (still the longer reach).

## 1.0.0 — Milestone 8: Optimization and release

**Performance**
- Line-of-sight and projectile checks used a full-track scan per sample (30% of simulation
  time). A spatial grid of road samples makes them local: simulation p99 0.20 -> 0.11 ms per
  step with six cars (warm runs). The new road test was checked against exact road geometry on 240,000
  random points and fixed a latent bug: points up to 47 m past the end of the Ironworks bridge
  used to count as "on the bridge".
- Rendering drew the whole pre-rendered track image (and the mostly transparent bridge layer)
  every frame. Now only the visible part is drawn, the bridge layer covers only the bridge, a
  half-resolution copy is used when zoomed out, and the background uses bilinear filtering.
  Frame time in headless Chrome (software rendering, six cars on Ironworks): 23 ms -> 5.6 ms.
- Blast rings capped at 32 and tracers at 120 so effect storms cannot pile up.
- Optional frame-rate readout (Settings).

**Balance** (all measured by simulation; see "Tuning" in the README)
- Cornering grip now depends more on handling (11 + 1.6 x handling, was 13.5 + 0.9 x handling),
  so the twisty tracks favour Vexridge and Quantumis instead of top speed deciding everything.
- Slipstream: close behind another car in the same lane, up to +7% top speed and +20%
  acceleration, fading out by 26 m. Chasers can stay in weapon range of a faster leader.
- Trigger discipline by difficulty: Rookie drivers are ready to fire 40% of the time, Standard
  75%, Expert 92%, Master always; personality scales it (Reckless x1.35, Defensive x0.85).
  Decision quality only: damage, accuracy and every rule are unchanged.
- Parallax signature loadout and Specter now carry a damage weapon (Pulse Carbine / Vulcan
  Cannon) alongside the Gravity Well.
- Snare Lance 12 -> 16 damage, 4 -> 3.2 s interval (it was far below every other weapon).
- Campaign: rival upgrade tiers lowered (Combat 1-2, Advanced 2-3, Championship 3-4, was up to
  5); Arena clears at 3rd; Rookie Cup faces Bulwark instead of Specter.

**Release**
- Save compatibility suite with a Milestone 6 save fixture; race settings from imported saves
  are validated.
- Key hints in the HUD, race preparation and main menu follow the current bindings.
- Version label on the main menu; README and this changelog.

## 0.7.0 — Milestone 7: Complete game content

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

## 0.6.0 — Milestone 6: Garage and progression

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

## 0.5.0 — Milestone 5: Manufacturer technology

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
- **Snare Lance**: physical projectile; 16 damage (every 3.2 s) and -40% acceleration and handling for 3 s on a direct hit.
- **Spike Strip**: 5.2 m wide (under a third of the road); 12 damage and poor handling, once per car.
- **Oil Slick**: no damage; traction -55% while on it and briefly after.
- **Grappling Hook**: a physical hook that must reach the target; pulls 60% harder than the
  Tractor Beam, 22 m (30 m from 1.0.1), 8 + 12/s energy; blocked by shields, and thrown off if the target raises one.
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

## 0.4.0 — Milestone 4: Universal combat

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
- **Tractor Beam** as specified: own target lock, 18 m (25 m from 1.0.1), hold Space, a real force resisted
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

## 0.3.0 — Milestone 3: Combat foundation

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

## 0.2.0 — Milestone 2: Racing foundation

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

## 0.1.0 — Milestone 1: Driving prototype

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
