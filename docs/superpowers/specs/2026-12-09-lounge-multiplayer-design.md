# Lounge multiplayer: visiting friends' islands

Status: approved by Rifky on 2026-12-09 (PERS-31). Approach: a data registry with generic effects.

## Decisions

- Friends visit each other's islands. There is no shared public world.
- Login is required. Identity is the existing journal-api Better Auth username account.
- An island is open only to guests the owner adds by username. There are no tokens or codes in links. Removing a guest disconnects them.
- Guests may visit while the owner is offline. Visitors load the owner's last uploaded island snapshot.
- An island holds at most 6 people including the owner.
- Text chat lives in a separate panel opened by a button under Pengaturan. Chat is kept in room memory only (the last 50 messages) and is never stored.
- New interactables and actions are added through `shared/lounge-rules.json`. The server knows only the generic effects below, so an action that uses an existing effect needs no server or protocol change.

## Registry: `shared/lounge-rules.json`

Both the browser and the room server read this one file.

- `interactables.<type>`: `category` (`living` or `passive`), `label`, `objects` (scene object names that have this type), optional `slots` (occupancy capacity), optional `state` (field to default value), and `actions` (action ids).
- `actions.<id>`: `label`, `icon`, `effect`, and per-effect fields:
  - `local`: browser-only, such as Journal. It is never sent to the server. `self: true` means the action appears only on your own avatar.
  - `presence`: sets `field` on the actor's own player state. The value must be a key of `values`. Example: pose.
  - `emote`: a transient broadcast. Nothing is kept.
  - `occupy`: claims one of the target's `slots`. A player holds at most one slot. It is released by `release`, by another occupy, or by leaving. `releaseLabel` names the menu item shown while you hold it.
  - `state`: sets a declared target `field` (with `type` boolean, enum `values`, or number `min`/`max`). `who` is `owner` or `guest` (guest means anyone in the room). `persist: true` keeps it in room storage.
- A target id is `<type>:<objectUuid>`. Object uuids come from the shared island snapshot, so every client sees the same ids. The server checks that the type exists and allows the action. It cannot see the scene, so it caps distinct targets at `limits.objects`.

## HTTP (journal-api, all `/v1` rules apply: session, exact Origin on mutations, private/no-store)

| Method | Path | Behaviour |
|---|---|---|
| GET | `/v1/lounge/guests` | Owner's guest list `{items:[{username, addedAt}]}` |
| POST | `/v1/lounge/guests` | `{username}` of an existing account, not yourself. At most 5 guests. Idempotent |
| DELETE | `/v1/lounge/guests/:username` | Removes the guest and disconnects them from the owner's room |
| GET | `/v1/lounge/visits` | Islands you may visit: `{items:[{owner, updatedAt or null}]}` |
| PUT | `/v1/lounge/island` | Owner uploads a gzip-compressed island config. At most 1 MiB compressed and 6 MiB inflated. It must parse as JSON with `format: "chill6.lounge"`. Stored in private R2 |
| GET | `/v1/lounge/islands/:owner` | The gzip snapshot, for the owner or their guests only. 404 when none exists |
| GET | `/v1/lounge/islands/:owner/room` | WebSocket upgrade. Requires exact `Origin`, a session, and owner-or-guest access |

Browsers validate a downloaded island with the same `validateConfig` used for imported files. The server never trusts or renders scene content.

## Room (`IslandRoom` Durable Object, one per owner, hibernating WebSockets)

The Worker authenticates and authorizes, then forwards the upgrade with the actor's id, username and role. The room accepts at most `limits.players` sockets. A second socket for the same user replaces the first. Messages are JSON, at most 4 KiB each.

Client → room:
- `{t:"hello", look:{gender, outfit, skin, hat}}`: the first message. Colours are `#rrggbb`.
- `{t:"presence", p:[x,y,z], yaw, moving}`: at most `presencePerSecond` per second. Values are finite numbers within ±100.
- `{t:"act", action, target?, value?}`: applied by effect, as above.
- `{t:"release"}`: frees the player's occupied slot.
- `{t:"chat", text}`: trimmed, 1 to `chatLength` characters, at most 1 per second.

Room → client:
- `welcome {you, owner, players:[{id, username, role, look, presence, state, occupying}], objects:{target:{occupants, state}}, chat:[…]}`
- `join {player}`, `leave {id}`, `presence {id, p, yaw, moving}`, `player {id, state}`
- `emote {id, action, target}`, `objects {target, occupants, state}`
- `chat {id, username, text, at}`
- `denied {action, target, reason}` with reason `full`, `forbidden` or `invalid`
- `bye {reason}` (for example `removed`, `replaced` or `full`), followed by a close

Invalid messages are dropped. Repeated abuse closes the socket.

## Browser

- `interactables.js` reads the registry, tags scene objects with their type and target id, renders the action menu and dots from data, and dispatches to plugins in `actions/` (`journal`, `pose`, `ride`).
- `net.js` handles the connection, reconnect with backoff, and send rates. `players.js` handles remote avatars: clones with their own materials, name labels and interpolation. Remote avatars are never written to snapshots.
- `friends.js` is the Teman tab in Pengaturan. `chat.js` is the separate chat panel. While visiting, your own island stays untouched, and your appearance comes from your own settings.

## Verification

- Worker: vitest on real workerd covers the guest list authorization in SQL, snapshot access, upgrade checks (Origin, session, guest), the cap, every effect, rate and size limits, removal disconnects, and chat not persisting.
- Browser: unit tests for the registry and the plugins, plus a full local stack (workerd and Vite) with two to five browser contexts.
- Production deploy only on Rifky's request.
