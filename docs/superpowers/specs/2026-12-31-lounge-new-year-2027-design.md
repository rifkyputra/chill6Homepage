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
- **Party island** (`blender/party_build.py`): stage with a glowing 2027, dance floor, jagung bakar stall, string
  lights, four benches (same seat logic), palms and lanterns.
- **Look.** It is always night for a player on the party island. The main island keeps following WIB time.
- **Countdown.** The server publishes its clock offset in `app.state.epoch`; clients add worldkit's network time, so all
  players count down together whatever their device clock says. Target: 2027-01-01 00:00 WIB.
- **Fireworks** are drawn from a hash of the time slot, so every client sees the same show with no network traffic. They
  are visible from the main island at night. The finale runs for ten minutes from midnight.
- **Music** is an original house arrangement of "Auld Lang Syne" (public domain), synthesised by `audio/build_audio.py`,
  and plays only for players on the party island.
- **Joget** plays a dance emote until the player moves.
- `?nye=<seconds>` sets the local countdown for testing, like the existing `?jam=`.

## Budgets

Visual triangles for the whole GLB at most 115k (main island 73k). GLB at most 6 MB. Audio at most 1.5 MB.

## Acceptance

1. A player walks from the plaza to the boat, teleports to the party island, and comes back with the other boat.
2. Two players on the party island see each other and the same countdown.
3. At zero the board changes to the greeting and the finale starts.
4. Seats, swing, mirror, journal door and WIB day/night on the main island still work.
5. A player cannot walk past either island's boundary. (The main island's ring used to leak: its collision faces pointed
   outwards and collision is one-sided. Rifky approved fixing it in this release.)

## Rollback

Restore the previous `lounge.hyp` on the host and restart the service. No data migration.
