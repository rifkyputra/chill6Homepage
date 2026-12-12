# Lounge house photobooth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Click the cabin door to enter a shared house, take a character photo of whoever stands on the booth mark or a private camera photo, and click Keluar to return to the cabin path.

**Architecture:** The island door reuses the existing `occupy` effect, so the room server gains no new effect. A house-place flag, not the walker seat, remembers who is inside, and walking in the room does not send `release`. The room is a second scene that is never parented to the island and never serialized. Photobooth actions are `local`.

**Tech Stack:** Three.js 0.160, browser plugins in `apps/web/src/lounge/actions/`, `shared/lounge-rules.json`, journal-api vitest for the Durable Object, bun test for the lounge.

**Spec:** `docs/superpowers/specs/2026-12-12-lounge-house-photobooth-design.md`

## Global Constraints

- Door menu label is `Masuk`. Inner door label is `Keluar`. Unreachable door notice is `Pintu belum bisa dijangkau.` Full house notice is `Rumah sedang penuh.`
- `enter` is effect `occupy` with `rules.limits.players` slots (5). A player still holds at most one slot.
- Walking inside the room does not send `release`. Pose and dance do not clear the door slot.
- People outside do not draw an avatar that holds the door slot. Presence values stay within ±100.
- Character photo includes only avatars standing on the mark. Empty mark notice is `Berdiri di tanda dulu.`
- Camera photo is the taker's camera only. It is never passed to the room `send`. Denied camera notice is `Kamera tidak diizinkan.` Foto karakter still works.
- Downloads are `photobooth-karakter.png` and `photobooth-kamera.png`.
- Journal save creates a draft titled `Photobooth`, `timezone` `Asia/Jakarta`, one image block with caption `""`, and does not call publish. Logged out, there is no save control.
- The room group is not part of the island scene. A saved door mesh with material `door` and no name is still clickable. A hidden cabin is not.
- No production deploy unless Rifky asks. Do not push.

## File structure

- `shared/lounge-rules.json` — `door` and `booth` types and their actions.
- `apps/web/src/lounge/house-place.js` — inside flag and the door id it occupies.
- `apps/web/src/lounge/actions/enter.js` — Masuk / Keluar plugin.
- `apps/web/src/lounge/house.js` — room scene, mark test, stand points, island visibility.
- `apps/web/src/lounge/actions/photo-character.js` and `photo-camera.js` — local shutter actions.
- `apps/web/src/lounge/photobooth-save.js` — draft entry from a still.
- `apps/web/src/lounge/scene.js`, `players.js`, `walking.js`, `lounge.html`, `lounge.assets.json` — wiring only.
- `apps/web/DESIGN.md` — one lounge bullet for the door and the room.

## Review Focus

- Walking to the mark must leave you inside. A person who steps toward the booth expects to stay in the house.
- An old saved cabin whose door mesh has no object name must still open. They expect Masuk without "Gunakan layout terbaru".
- A person outside must not see the indoor avatar standing in the garden.
- Foto kamera must not reach the island socket. The other person expects never to see that picture.
- Five people can hold the door together. A one-slot door would turn the second person away.

---

### Task 1: Door occupancy

**Files:**
- Modify: `shared/lounge-rules.json`
- Modify: `apps/web/lounge.html` (symbols `i-door`)
- Create: `apps/web/src/lounge/house-place.js`
- Create: `apps/web/src/lounge/actions/enter.js`
- Modify: `apps/web/src/lounge/actions/index.js`
- Test: `apps/web/src/lounge/house.test.js`
- Test: `workers/journal-api/tests/lounge.test.ts`

**Interfaces:**
- Consumes: `rules.limits.players`, `AvatarWalker.goTo`, plugin hooks used by `multiplayer.js` (`occupying`, `denied`, `remote`).
- Produces:
  - `createHousePlace(): { inside(): boolean, enter(doorId: string): void, leave(): void, occupying(): { id: string } | null }`
  - `housePlace`, the one `createHousePlace()` the plugin and the page share.
  - default export `enter` plugin: `label(ctx, target)`, `available(ctx, target)`, `unavailable()`, `run(ctx, target)`, `occupying(ctx)`, `denied(ctx)`, `remote(ctx, puppet, target)`
  - `ctx.approach(target)` returns a `THREE.Vector3` or `null`. The plugin does not search for the point itself.
  - `puppet.indoors` is `true` only while `remote` is called with a target whose `object.name` is `cabin-door`.

- [ ] **Step 1: Write the failing tests**

`house.test.js`:

```js
const place = createHousePlace();
place.enter('door:cabin');
expect(place.inside()).toBe(true);
expect(place.occupying().id).toBe('door:cabin');
place.leave();
expect(place.inside()).toBe(false);
expect(place.occupying()).toBe(null);
```

`enter` plugin, using the shared `housePlace` and a fake walker whose `goTo` runs its callback and whose `hold` dismounts a seat:

```js
housePlace.enter('door:cabin');
walker.hold('KeyW', true);
walker.pose = 'wave';
expect(plugin.occupying(ctx).id).toBe('door:cabin');
plugin.run(ctx, { id: 'door:room', object: { name: 'room-door' } });
expect(plugin.occupying(ctx)).toBe(null);
expect(plugin.label(ctx, { object: { name: 'room-door' } })).toBe('Keluar');
expect(plugin.label(ctx, { object: { name: 'cabin-door' } })).toBe(null);
```

Unreachable door: `ctx.approach` returns `null`, `goTo` is not called, and `ctx.notice` received `Pintu belum bisa dijangkau.` `denied` notices `Rumah sedang penuh.` Registry: `rules.interactables.door.slots` is `rules.limits.players`, `rules.actions.enter.effect` is `occupy`, `rules.actions.enter.label` is `Masuk`, `rules.actions.enter.releaseLabel` is `Keluar`, `rules.interactables.door.objects` is `['cabin-door']`. A sixth socket is not part of this test: the island already refuses a sixth player, and five occupants on `door:cabin` prove the door is not a one-person seat.

`lounge.test.ts`: five joined players each `act` `enter` on `door:cabin`. The objects message for that target lists all five ids. `resolve` is not asserted by name; the fifth occupant proves the slot count.

- [ ] **Step 2: Run the new tests and confirm they fail**

Run from `apps/web`: `bun test src/lounge/house.test.js`

Run from `workers/journal-api`: `npx vitest run tests/lounge.test.ts -t enter`

Expected: FAIL because `createHousePlace` and `enter` are missing, and the room denies an unknown action.

- [ ] **Step 3: Add the registry, the place flag, and the plugin**

`createHousePlace` stores one door id. `enter(doorId)` sets it. `leave()` clears it. `occupying()` returns `{ id }` or `null`. Export one `housePlace` and use it from the plugin. Nothing in `AvatarWalker`, including `pose`, clears it.

`enter.run` on `cabin-door` calls `ctx.approach(target)`. Null notices `Pintu belum bisa dijangkau.` A point is passed to `walker.goTo`, and the arrival callback calls `housePlace.enter(target.id)`. `enter.run` on `room-door` calls `housePlace.leave()` and does not pass a target to the room. `label` returns `Keluar` only for `room-door`. `denied` notices `Rumah sedang penuh.` `remote` sets `puppet.indoors` from the cabin door target.

Add `door` to the registry with icon `door`, and `<symbol id="i-door">` in `lounge.html` in the same stroke style as `i-bench`. Export the plugin from `actions/index.js`.

- [ ] **Step 4: Re-run both commands**

Expected: PASS. Also `bun test src/lounge/interactables.test.js` PASS, because every action has a plugin.

- [ ] **Step 5: Commit**

```bash
git add shared/lounge-rules.json apps/web/lounge.html apps/web/src/lounge/house-place.js apps/web/src/lounge/actions/enter.js apps/web/src/lounge/actions/index.js apps/web/src/lounge/house.test.js workers/journal-api/tests/lounge.test.ts
git commit -m "feat: occupy the cabin door without leaving on a step"
```

### Task 2: Saved and hidden doors

**Files:**
- Modify: `apps/web/src/lounge/interactables.js`
- Modify: `apps/web/src/lounge/lounge.assets.json`
- Modify: `apps/web/src/lounge/lounge.config.json` (generated)
- Modify: `apps/web/src/lounge/scene.js` (`effectiveVisible` delegates to `shown`)
- Test: `apps/web/src/lounge/interactables.test.js`

**Interfaces:**
- Consumes: cabin mesh material name `door`.
- Produces: `shown(object): boolean`. `tag(scene)` names an unnamed cabin descendant with material `door` to `cabin-door` before collecting targets.

- [ ] **Step 1: Write the failing tests**

A group named `cabin` with `visible = false` and a child mesh: `shown(child)` is `false`. The same child with the cabin visible: `shown` is `true`.

A cabin mesh whose material `.name` is `door` and whose own name is `''`: after `tag`, its name is `cabin-door` and its target id starts with `door:`.

- [ ] **Step 2: Run `bun test src/lounge/interactables.test.js` from `apps/web`**

Expected: FAIL on the new assertions.

- [ ] **Step 3: Name the door and skip hidden ancestors**

`shown` walks parents and returns false when any `visible` is false. `tag` assigns `cabin-door` only to an unnamed mesh with material name `door` under a parent named `cabin`. `scene.js` uses `shown` for `effectiveVisible`. In `lounge.assets.json`, set that door mesh's `name` to `cabin-door`, then run `bun run build:lounge` from `apps/web`.

- [ ] **Step 4: Re-run the test**

Expected: PASS, and the generated scene contains an object named `cabin-door`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lounge/interactables.js apps/web/src/lounge/interactables.test.js apps/web/src/lounge/scene.js apps/web/src/lounge/lounge.assets.json apps/web/src/lounge/lounge.config.json apps/web/public/lounge-elevation-map.svg
git commit -m "feat: recognize saved cabin doors and hide a closed cabin"
```

### Task 3: The room and who is visible

**Files:**
- Create: `apps/web/src/lounge/house.js`
- Modify: `apps/web/src/lounge/walking.js`
- Modify: `apps/web/src/lounge/players.js`
- Test: `apps/web/src/lounge/house.test.js`

**Interfaces:**
- Consumes: `puppet.indoors` from Task 1. Walker surfaces from `walking.js`.
- Produces:
  - `buildRoom(): THREE.Scene` whose group is named `house` and contains `room-door`, `booth`, and `booth-mark`.
  - `onMark(position: THREE.Vector3, mark: THREE.Object3D): boolean` — true when `position.x` and `position.z` lie in the mark's world box.
  - `standNear(object, heightAt): THREE.Vector3 | null` — a finite ground point within 0.9 of the object, or `null`.
  - `showOnIsland(puppet, viewerInside: boolean): boolean` — false when `puppet.indoors` is true and the viewer is outside.

- [ ] **Step 1: Write the failing tests**

`buildRoom()` has `house`, `room-door`, `booth`, and `booth-mark`. Its world box stays inside ±100 on every axis. `onMark` is true for the mark's center and false for a point 5 units outside it. `standNear` returns `null` when `heightAt` is never finite. `showOnIsland({ indoors: true }, false)` is `false`. `showOnIsland({ indoors: true }, true)` is `true`. `showOnIsland({ indoors: false }, false)` is `true`.

- [ ] **Step 2: Run `bun test src/lounge/house.test.js` from `apps/web`**

Expected: FAIL on the missing exports.

- [ ] **Step 3: Build the room and teach the walker its floor**

The floor and the mark use material name `path`. `walking.js` treats a mesh parented under `house` with material `path` as a surface, and a mesh parented under `house` with material `wall` as an obstacle. The room is its own `THREE.Scene`, not added to the island. Its light and haze come from `config.themes.time` for the island's current Senja or Malam setting. `players.js` sets `puppet.object.visible` from `showOnIsland` and, when the viewer is inside, parents an indoor puppet under `house` and applies presence there. Name labels stay on the puppets and are not copied into a photo.

- [ ] **Step 4: Re-run the test**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lounge/house.js apps/web/src/lounge/house.test.js apps/web/src/lounge/walking.js apps/web/src/lounge/players.js
git commit -m "feat: add the shared house and hide people who are inside"
```

### Task 4: Photobooth shutters

**Files:**
- Modify: `shared/lounge-rules.json`
- Modify: `apps/web/lounge.html` (symbol `i-camera`)
- Create: `apps/web/src/lounge/actions/photo-character.js`
- Create: `apps/web/src/lounge/actions/photo-camera.js`
- Modify: `apps/web/src/lounge/actions/index.js`
- Test: `apps/web/src/lounge/house.test.js`

**Interfaces:**
- Consumes: `onMark` from Task 3.
- Produces:
  - `framed(people: { position: THREE.Vector3 }[], mark: THREE.Object3D)`
  - `photo-character` and `photo-camera` plugins, effect `local`, labels `Foto karakter` and `Foto kamera`.
  - `takeCamera({ getUserMedia, download, send }): Promise<'ok' | 'denied'>` stops the stream's tracks after one frame.

- [ ] **Step 1: Write the failing tests**

`framed` keeps the person on the mark and drops the person 5 units away. The character plugin with nobody on the mark notices `Berdiri di tanda dulu.` and does not call `download`. `takeCamera` with a rejecting `getUserMedia` returns `denied`, notices `Kamera tidak diizinkan.`, and does not call `download` or `send`. A resolving mock calls `download` with `photobooth-kamera.png`, stops every track, and does not call `send`. Both actions have effect `local`, labels `Foto karakter` and `Foto kamera`, and `self` is not `true`.

- [ ] **Step 2: Run `bun test src/lounge/house.test.js` from `apps/web`**

Expected: FAIL on the missing shutters.

- [ ] **Step 3: Add the two local actions**

`photo-character.run` downloads `photobooth-karakter.png` only when `framed` is non-empty. `takeCamera` calls `getUserMedia({ video: true })`, draws one video frame, stops each track, and downloads. Neither plugin calls `ctx.room.send`. Add symbol `i-camera`. Booth type `objects` is `['booth']`.

- [ ] **Step 4: Re-run the test and `bun test src/lounge/interactables.test.js`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/lounge-rules.json apps/web/lounge.html apps/web/src/lounge/actions/photo-character.js apps/web/src/lounge/actions/photo-camera.js apps/web/src/lounge/actions/index.js apps/web/src/lounge/house.test.js
git commit -m "feat: photograph the booth mark and the local camera"
```

### Task 5: Save a draft to the journal

**Files:**
- Create: `apps/web/src/lounge/photobooth-save.js`
- Test: `apps/web/src/lounge/photobooth-save.test.js`

**Interfaces:**
- Consumes: `journalRequest` shape `(path, { method, body, revision })`. `compress` from `apps/web/src/lib/compress.ts`.
- Produces: `jakartaDate(now: Date): string` and `savePhotobooth(request, blob, bookId, now): Promise<void>`.

- [ ] **Step 1: Write the failing test**

```js
expect(jakartaDate(new Date('2026-12-12T17:00:00.000Z'))).toBe('2026-12-13');
```

A fake `request` records calls. `savePhotobooth` posts `/v1/journals/${bookId}/entries` with title `Photobooth`, timezone `Asia/Jakarta`, that date, and `schemaVersion: 1`. It then reserves `/v1/entries/${id}/media`, puts the compressed blob to `/v1/media/${asset}/content`, and puts the entry with `If-Match` and one image block `{ type: 'image', assetId, caption: '' }`, `style: { paper: 'plain', font: 'sans' }`. No path ends in `/publish`. When `request` throws status 401 on `/v1/me`, `savePhotobooth` makes no entry call.

- [ ] **Step 2: Run `bun test src/lounge/photobooth-save.test.js` from `apps/web`**

Expected: FAIL because the module is missing.

- [ ] **Step 3: Implement the two functions**

`jakartaDate` formats `now` with `Asia/Jakarta`. `savePhotobooth` checks `/v1/me` first. The first entry body uses `blocks: []`. The replace body is the image block. It uses `compress` before upload and does not publish.

- [ ] **Step 4: Re-run the test**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lounge/photobooth-save.js apps/web/src/lounge/photobooth-save.test.js
git commit -m "feat: save a photobooth still as a journal draft"
```

### Task 6: Wire the lounge page

**Files:**
- Modify: `apps/web/src/lounge/scene.js`
- Modify: `apps/web/src/lounge/multiplayer.js` (host walker and avatar follow the active place)
- Modify: `apps/web/DESIGN.md`
- Test: `apps/web/src/lounge/house.test.js`

**Interfaces:**
- Consumes: `buildRoom`, `standNear`, `onMark`, `showOnIsland`, `createHousePlace`, `savePhotobooth`, the three plugins.
- Produces: `activeRig(place, island, room)` returns the island rig when `place` is `island` and the room rig when `place` is `room`. `ctx.place()` returns that place. While the place is `room`, key input goes to the room walker only.

- [ ] **Step 1: Write the failing test**

```js
expect(activeRig('room', island, room)).toBe(room);
expect(activeRig('island', island, room)).toBe(island);
```

- [ ] **Step 2: Run `bun test src/lounge/house.test.js` from `apps/web`**

Expected: FAIL because `activeRig` is missing.

- [ ] **Step 3: Switch rigs and connect the shutters**

`scene.js` keeps the island walker and a walker for `buildRoom()`. `activeRig` selects the one `multiplayer.step` reads, so presence while inside is the room avatar. The view cuts. There is no door animation. `ctx.approach` is `standNear`. After `enter.run`, `housePlace.inside()` shows the room and spawns at `standNear` of `room-door`, and that point is not `onMark`. Keluar shows the island and spawns at the cabin-door stand. The booth menu runs the photo plugins. The character still is the room camera framed on the mark, with the avatars `framed` returns and without name labels. Save is shown only after `/v1/me` succeeds, lists books with `canCreateEntry`, and calls `savePhotobooth`. Add a DESIGN.md sentence: the cabin door is Masuk, the house is a separate scene, and the booth mark is the character photo.

- [ ] **Step 4: Re-run `bun test src/lounge/house.test.js` and `bun test src/lounge/interactables.test.js` from `apps/web`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lounge/scene.js apps/web/src/lounge/multiplayer.js apps/web/src/lounge/house.js apps/web/src/lounge/house.test.js apps/web/DESIGN.md
git commit -m "feat: enter the house from the cabin door and leave again"
```
