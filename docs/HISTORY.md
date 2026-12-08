# Development history

An archive of the chat in which Battle Drive was built, from 15 November 2026 onward. Times are
US Eastern.

**Where to find what**
- **The original design prompt:** [`ORIGINAL-PROMPT.md`](ORIGINAL-PROMPT.md).
- **What each version changed:** [`../CHANGELOG.md`](../CHANGELOG.md).
- **Every delivered version:** a git commit titled with its version number, dated when it was
  delivered. The commits are listed under "Version commits" below. To get one, use
  `git checkout <commit>`.
- **Every file uploaded to the chat:** [`uploads/`](uploads/) (index in
  [`uploads/README.md`](uploads/README.md)).
- **Screenshots shown in the chat:** [`screenshots/`](screenshots/).
- **Playable single-file builds:** [`../releases/`](../releases/). Open one in a browser; no
  install needed.

## What is and isn't preserved

- **Preserved:**
  - Every version up to 1.8.2, except 1.8.0.
  - All uploads and the screenshots.
  - The user's requests from v1.5.0 on, word for word, below.
- **Missing:**
  - **v1.8.0 as a separate snapshot.** Its package was replaced by 1.8.1 the same evening. The
    `v1.8.1` commit contains all of 1.8.0's changes, and the CHANGELOG describes 1.8.0 on its
    own.
  - **The user's exact wording for requests before v1.5.0.** Those turns were condensed when
    the chat ran out of context. What was asked and delivered is recorded in the CHANGELOG entry
    for each of those versions, and the original brief is in `ORIGINAL-PROMPT.md`.
  - **Scratch scripts.** Balance sweeps and screenshot scripts were never part of the game and
    are not included. Their findings are in the CHANGELOG.

## Timeline

| Version | Delivered | Summary |
|---|---|---|
| 0.1.0 – 0.7.0 | 15–16 Nov | Milestones 1–7 from the original prompt: driving, racing, combat, manufacturer technology, garage and progression, full content |
| 1.0.0 | 16 Nov | Milestone 8: optimization and release |
| 1.0.1 – 1.0.2 | 16–18 Nov | Play-testing fixes; Battle mode hunting |
| 1.1.0 | 18 Nov | Visual update: tracks and attacks |
| 1.2.0 | 20 Nov | Four new cars for sale |
| 1.3.0 | 20 Nov | Elimination mode |
| 1.4.0 – 1.4.3 | 21 Nov | Street Race, police, ???, the Extreme Wheelie, the soundtrack; rivals in different cars |
| 1.5.0 – 1.5.1 | 24 Nov | Relics (Rev-9, Boson), Relic items, Special Events, choosing opponents; Rev-9 tuning |
| 1.6.0 – 1.6.1 | 24 Nov | Freewheel supertruck, the Rho, Ember Veil, new main menu; trailer fix |
| 1.7.0 | 25 Nov | Teams, and the Team Series |
| 1.8.0 – 1.8.1 | 25 Nov | Nuke, Decimator, Nuke Phantom, X-52, Takeover mode, Contracts; Takeover AI |
| 1.8.2 | 25 Nov | The AI fights rather than races in Battle and Takeover |
| — | 5 Dec | This archive created |
| 1.9.0 | 7 Dec | The game's own soundtrack, generated as you play; the Secret tracks become the unlockable alternative |
| — | 7 Dec | A summary of the project in Google Docs |
| — | 8 Dec | Your prompts and the original brief added to the summary doc |
| — | 8 Dec | The design brief moved to its own section before "Your prompts" in the summary doc |

## Version commits

| Version | Commit | Delivered |
|---|---|---|
| v0.1.0 | `568ac91` | 2026-11-15 17:03 |
| v0.2.0 | `364818c` | 2026-11-15 17:33 |
| v0.3.0 | `f2dc25d` | 2026-11-15 17:45 |
| v0.4.0 | `036f965` | 2026-11-15 22:43 |
| v0.5.0 | `e806884` | 2026-11-15 23:33 |
| v0.6.0 | `e96bed1` | 2026-11-16 12:43 |
| v0.7.0 | `2021a84` | 2026-11-16 17:51 |
| v1.0.0 | `9367df9` | 2026-11-16 19:03 |
| v1.0.1 | `335cd93` | 2026-11-16 19:30 |
| v1.0.2 | `b3c3960` | 2026-11-18 16:29 |
| v1.1.0 | `d1834f9` | 2026-11-18 19:31 |
| v1.2.0 | `0633128` | 2026-11-20 20:19 |
| v1.3.0 | `91e0e92` | 2026-11-20 20:35 |
| v1.4.0 | `78e4a8f` | 2026-11-21 17:30 |
| v1.4.1 | `555329a` | 2026-11-21 17:34 |
| v1.4.2 | `40e9377` | 2026-11-21 18:25 |
| v1.4.3 | `01a1b4f` | 2026-11-21 18:31 |
| v1.5.0 | `a77a0bb` | 2026-11-24 16:51 |
| v1.5.1 | `0a507d0` | 2026-11-24 17:23 |
| v1.6.0 | `7aa1fd4` | 2026-11-24 23:09 |
| v1.6.1 | `4cbf3bb` | 2026-11-24 23:36 |
| v1.7.0 | `daa4b6c` | 2026-11-25 00:36 |
| v1.8.1 | `ad28e06` | 2026-11-25 17:48 |
| v1.8.2 | `160f96a` | 2026-11-25 19:55 |
| v1.9.0 | `7196120` | 2026-12-07 15:15 |

Git tags could not be pushed from the chat's workspace, which can push branches but not tags.
To tag these commits yourself, run `tools/tag-versions.sh` from a clone, then `git push --tags`.

## Requests, word for word (v1.5.0 on)

### v1.5.0 — Relics, Special Events, choosing opponents (24 Nov)

> Add the Rev-9 and Boson in as Relics. Make the Null Lance a weapon that works like a
> combination of the precision rifle and railgun. The Null Lance can fire through shields, but
> not through multiple vehicles. The Phase Mine ignores decoys, and turns any car that hits it
> intangible while also reversing their movement controls. The Echo Cloak turns the car
> intangible with a glitchy visual effect around it, leaving behind a slightly slower decoy that
> looks like a fully tangible Rev-9. These will Be the first Relic weapons and equipment in the
> game. they are useable by any vehicle, but use twice as much energy on non-relic cars. The
> Boson will be a Relic vehicle that is unlocked by completing every part of the tutorial. Give
> each Relic car a special trait. The Extreme Wheelie does double damage to police, the Rev-9 has
> side thrusters that use energy, giving it better horizontal movement whenever they are
> activated, it will be a sudden burst of horizontal speed, not a consistent boost. The Boson
> uses less energy with generic weapons. Also make it to how the stats aren't as reliant on
> decimals. Make a new category for special events. So far, the only one will be a one-on-one
> battle against a new prototype, the Rev-9. Beating this event is how the player unlocks the
> Rev-9. Also make it to how the player can better choose who they race against in free play.

### v1.5.1 — Rev-9 tuning (24 Nov)

> A problem that I encountered when racing against the Rev-9 is that It relied heavily on the
> mines. I also think that the side thrusters should be stronger, while also having a mechanic
> in place that keeps the car from slamming into the walls to compensate for the increased
> strength.

### Question (24 Nov)

> are there any other milestones?

The answer: all eight milestones in the original prompt were finished at 1.0.0, so there were
no planned milestones left. The reply then listed the gaps known at that point.

### v1.6.0 — Freewheel, Rho, Ember Veil (24 Nov)

> The gravity well needs much more pull and the displacement pulse needs much more push. The
> version number should also be shown on the html file. Add the Rho as a new Relic vehicle. It
> does extra damage with mines, and takes less damage from explosives. It uses the proximity
> mine, rocket launcher, and a new relic equipment, the Ember Veil. Ember Veil heats up the
> exterior of the car, slowing down, damaging, and jamming of all nearby vehicles at a high
> energy cost. Add the Freewheel as a supertruck. It has a cab and trailer. The Freewheel has
> four weapons, three for the cab, and one for the trailer. The cab weapons are the Neutron
> Blast, Neutron Stream, and Neutron Ray. The neutron blast is a short range weapon that blasts
> any vehicle in front of the Freewheel. The neutron stream is a medium range weapon that fires
> a continuous beam of green energy. The neutron ray is a weapon that requires being charged
> before firing, and does enough damage to instantly disable any vehicle, even when shielded,
> but also has a long cooldown. The trailer weapon is the grav-tow, which traps a vehicle that
> is directly behind Freewheel, allowing the supertruck to use them as a shield for ten seconds.
> While stuck, the vehicle is unable to use its weapon or equipment, and will be thrown at the
> wall, taking triple the normal amount of impact damage, once the ten seconds are up, if they
> haven't been disabled. Other supertrucks cannot be towed. The Freewheel can be bought. Rho can
> be unlocked by defeating an enemy with an explosive weapon while using the Boson. I also
> included a new background for the main menu.

### v1.6.1 — Trailer fix (24 Nov)

> Make sure that the Freewheel's trailer is right behind it, not overlapping with the cab, and
> that the real lights line up with the position of the trailer.

("Real lights" was read as the rear lights.)

### v1.7.0 — Teams (25 Nov)

> implement teams

Answer to the follow-up question about where teams should appear:

> add it to Free play and the Campaign. Make the team section of the campaign its own five
> events.

Clarification:

> I'm interrupting to give some clarification. Teammates cannot harm each other. In the
> campaign, teams will be even. In Free play the teams will be decided by the player. Teams are
> only in race, battle race, battle, and elimination. Teams win a battle by reaching the point
> goal first, which will be higher than a battle without teams. Teams win a race by having one of
> their racers reach the lap goal first. Teams win elimination by taking out the other team
> first. The team part of the campaign will come after the championship, and have master
> drivers. In the team part of the campaign, try to avoid having cars from the same companies on
> opposite teams. Create new named rivals if necessary. Remember that Independent cars don't
> belong to any company, and that the Relic cars all belong to the same company.

### v1.8.0 — Nuke, X-52, Takeover (25 Nov, with 7 images)

> Add the X-52 as a Relic supertruck, and the Nuke Phantom as a Relic car. The Nuke will be a
> Vantage Inustries car. The X-52 has one front weapon, and three trailer weapons. The one cab
> weapon is the Pulse Ram, which is a short range weapon that launches any vehicle hit by it
> sideways, making them hit the wall and take triple impact damage. The three trailer weapons
> are the Shredder, Smasher, and Boomer. The Shredder is a medium range shotgun. The Smasher is a
> rocket launcher that has a 50% chance to scramble the target, reversing their movement
> controls. The Boomer is a powerful mine that has a 50% chance to scramble the target. The Nuke
> has a signature weapon, which has to be purchased separately, the Decimator. The Decimator
> fires slugs made from fuel rods that do more damage with each subsequent hit. It is a short
> range weapon made by Vantage Industries. The Nuke Phantom also uses the Decimator. When
> phased, any car that it passes through takes damage. Any car that comes into contact with a
> decoy created by it will also take damage. The Rival that drives the Nuke uses the Decimator,
> flamethrower, and energy disruptor. The Rival the drives the Nuke Phantom uses the Decimator,
> oil slick, and echo cloak. Add a new mode called Takeover, where a neutral supertruck drives on
> the track. The goal is to do enough damage to disable to supertruck. The racer who disables it
> will than take control of it, having their original car slowly drive on the side of the track
> while intangible. They will then have to disable other racers using the supertruck to get a
> point goal. When disabled, the racer controlling the truck will regain control of their car,
> and the racer who disabled them will gain control of the supertruck. Teams can be used in this
> gamemode. Only put Takeover into Freeplay. Racers cannot choose to start Takover using a
> supertruck. The X-52 is unlocked by disabling 30 cars as a supertruck in Takeover [not having
> to be done in a single round]. The Nuke Phantom is unlocked by beating any championship event
> as the Nuke. Make sure that the skid marks of the supertrucks line up with the sprites. Make
> the trailer of the X-52 appear as if it is connected to the back of the cab. Make ??? use the
> scattergun instead of the flamethrower. Rename the special events to contracts. the tractor
> beam and grappling hook dont work on supertrucks.

Decisions made where the request left room:
- **Prices:** the Nuke is 3,000 credits and the Decimator 1,100.
- **Decimator:** +4 damage per hit in a row on the same car, up to +20. A miss, a different car
  or a 2.5 s pause resets it.
- **Rivals:** Isotope drives the Nuke and Wraith drives the Nuke Phantom.
- **Takeover:**
  - The neutral truck is the Freewheel.
  - First to 4 points wins (6 for a team), with a 6-minute limit.
- **X-52:** it has no trait. Its card art says "Independent", but in the game it is a Relic, as
  asked.

### v1.8.1 — Takeover AI (25 Nov)

> Make it to how the ai in Takeover focuses on the truck, and make it to how when teams are
> involved they will respond based on who has control of it.

### v1.8.2 — Combat over racing (25 Nov)

> In modes where laps dont matter, like battle and takeover, the ai should be more focused on
> combat. than racing. This also goes for whoever is controlling the truck in takeover since
> whether their team can win depends on them disabling cars.

### Archive (5 Dec)

> Put all information in this chat into a github repository. Make sure to keep updating it. I
> intend to use it as an archive.

### v1.9.0 — A soundtrack of its own (7 Dec)

> would it be possible to make a soundtrack based on the secret tracks

The answer: yes. The two Secret tracks were measured (not listened to): about 144 BPM, centred
on C major / A minor, with Prelude darker and softer and Action much brighter. Two ways were
offered: music generated live in the game, which can follow the race, or fixed tracks rendered
to audio files. Either way it would sound synthesized and be new music, not remixes.

> music generated in game. I want the game to have a soundtrack. The secret tracks will be an
> unlockable alternative

Decisions made where the request left room:
- **Five pieces:** Garage Lights (menus), Overdrive (races), Crossfire (Battle and Takeover),
  Prototype (Contracts) and Debrief (results).
- **The boss theme stays:** ??? still brings the Secret track Action with it, as it has since
  1.4.0.
- **What it follows:**
  - Rivals nearby, recent hits and the stakes raise the intensity.
  - The Takeover truck adds a low layer.
  - Being disabled dulls the music.
- **Previews:** rendered MP3s of each piece are in
  [`soundtrack-previews/`](soundtrack-previews/). The in-game music varies with the race; the
  Overdrive and Crossfire previews ramp their intensity to show it.

### Development summary (7 Dec)

> create a google doc with a complete summary of the work ive done on the game

This produced the Google Doc
[Battle Drive: Development Summary](https://docs.google.com/document/d/1QlBS837Zjpr08u6vplpDz36XoCHzmdEiKuPIzeDs2O8/edit).
It covers what you contributed, a timeline of every version, the game as of 1.9.0, how it was
checked, open items, and where everything is in this repository.

> add my prompts to thhe doc too

The doc gained a "Your prompts" section (every prompt from v1.5.0 on, word for word) and an
appendix with the full original design brief, including its five tables.

With an export of the doc attached
([`uploads/00900e3f-Battle_Drive__Development_Summary`](uploads/00900e3f-Battle_Drive__Development_Summary)):

> add this to the start of "your prompts"

Asked what to add, since the attachment was the doc itself:

> make a section that starts before "Your prompts" and after "where everything is"

Decision that filled the gap: the new section is the design brief, your first prompt. It moved
out of the appendix into "Your design brief", between "Where everything is" and "Your prompts",
with its tables and formatting; the appendix was removed so the brief appears once, and the
introduction to "Your prompts" now points up to it. These two prompts were also added to the
end of "Your prompts".

## Standing rules from the chat

- The AI obeys the same rules as the player.
- Weapons and systems shown on car cards are ignored unless the user defines them.
- No two named rivals drive the same car.
- Independent cars belong to no company. All Relic cars belong to the same company.
- Every change is added to this archive (see [`../CLAUDE.md`](../CLAUDE.md)).
