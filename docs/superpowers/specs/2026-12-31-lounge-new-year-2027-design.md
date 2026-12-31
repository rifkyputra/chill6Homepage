# Lounge: 2027 New Year party map

Status: requested by Rifky on 2026-12-31 ("create 2027 new year party map in chill6. teleport from a new boat").
Rifky approved the release the same day.

## Goal

A second map in the live Lounge (`worlds/lounge/`, worldkit): a New Year party island that players reach by
teleporting from a new boat on the main island.

## Design

- **One world, one GLB.** worldkit installs a single scene app (`SCENE_HYP`), so the party island is part of
  `island.glb`, about 230 m south-east of the main island and outside its boundary ring. Players share chat and presence.
- **Main island unchanged**, except a path and dock south of the plaza. Vegetation that would stand on that path is
  skipped after its random draw, so everything else keeps its place.
- **Boat.** The same boat is moored at both docks and bobs on the water. Its action ("Naik ke Pesta 2027" /
  "Pulang ke Lounge") fades the screen and teleports the local player to the other dock.
- **Party island** (`blender/party_build.py`), revised the same day after Rifky asked for "lebih private dan romantis": a
  small candle-lit garden with a rose gate, a dance pavilion, three tables for two behind hedges, two benches facing the
  sea, a countdown sign and glowing 2027 letters. It replaces the first version (stage, disco floor, food stall).
- **More ornaments**, added after Rifky found the garden too plain: a tunnel of light arches, an open dome with a
  chandelier, a swan pond, a campfire with a log for two and a picnic blanket, heart topiary, balloons, a heart of candles
  and petals, lotus candles on the sea, a ring of string lights, roses on the boat and docks, and fireflies.
- **Private.** The boat only takes guests who open `chill6.space/lounge/?undangan=<code>`. The server checks the code
  against `INVITE_HASH` in the scene script and brings anyone who gets there without it back to the main dock. The code
  itself is not in the repo. `INVITE_HASH = null` opens the island to everyone. Chat and the player list are still shared
  by the whole Lounge: worldkit has one chat per world.
- **Look.** It is always night for a player on the party island. The main island keeps following WIB time.
- **Countdown.** The server publishes its clock offset in `app.state.epoch`; clients add worldkit's network time, so all
  players count down together whatever their device clock says. Target: 2027-01-01 00:00 WIB.
- **Fireworks** are drawn from the shared clock, so every client sees the same show with no network traffic: slow golden
  willows, a heart, and sky lanterns. They are visible from the main island at night. The finale runs for ten minutes.
- **Music** is an original slow arrangement of "Auld Lang Syne" (public domain) for piano, music box and strings,
  synthesised by `audio/build_audio.py`. It plays only for players on the island.
- **Dansa berdua:** two places on a slowly turning pivot, using the same server-owned occupancy as the seats.
- `?nye=<seconds>` sets the local countdown for testing, like the existing `?jam=`.

## Budgets

Visual triangles for the whole GLB at most 190k (main island 73k; raised from 130k for the ornaments). GLB at most 6 MB. Audio at most 1.5 MB.

## Acceptance

1. A player walks from the plaza to the boat, teleports to the party island, and comes back with the other boat.
2. Two guests on the party island see each other and the same countdown, and can dance and sit together.
   A player without the invitation cannot get there or stay there.
3. At zero the board changes to the greeting and the finale starts.
4. Seats, swing, mirror, journal door and WIB day/night on the main island still work.
5. A player cannot walk past either island's boundary. (The main island's ring used to leak: its collision faces pointed
   outwards and collision is one-sided. Rifky approved fixing it in this release.)

## Rollback

Restore the previous `lounge.hyp` on the host and restart the service. No data migration.
