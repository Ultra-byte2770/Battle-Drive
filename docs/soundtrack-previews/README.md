# Soundtrack previews (v1.9.0)

Offline renders of the Battle Drive soundtrack, made by the game's own synthesizer
(`Soundtrack.render`). In the game the race pieces follow what is happening, so these are one
possible performance of each.

| File | Piece | Notes |
|---|---|---|
| `battle-drive-soundtrack-1-garage-lights.mp3` | Garage Lights | Menus |
| `battle-drive-soundtrack-2-overdrive-adaptive-demo.mp3` | Overdrive | Races. Intensity ramps: grid (0 s) → calm (7 s) → arpeggio (27 s) → lead and busy hats (50 s) |
| `battle-drive-soundtrack-3-crossfire-takeover-demo.mp3` | Crossfire | Battle and Takeover. Intensity ramps at 15 s and 35 s |
| `battle-drive-soundtrack-4-prototype.mp3` | Prototype | Contracts |
| `battle-drive-soundtrack-5-debrief.mp3` | Debrief | Results screen |

To make your own renders, run `python3 tools/music-check.py <game url> --save DIR`.
