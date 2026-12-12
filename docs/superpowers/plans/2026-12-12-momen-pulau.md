# Momen pulau Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save a photo and/or one sentence on your island for 72 hours, let invited guests read it while they have a living moment of their own, and ring their phones from a queue after the save has already succeeded.

**Architecture:** Moments, their private photos, push subscriptions, and the queue consumer live in `journal-api`. The save commits to D1 first, then `publishMomentPush` sends one queue message with no sentence and no photo. A consumer loads guests and subscriptions and calls Web Push. Lounge shows this in a sheet, not as a 3D object. The island cap becomes 6 people including the owner, and the guest list caps at 5.

**Tech Stack:** journal-api on Hono, D1, private R2 bucket `MEDIA`, Cloudflare Queues, vitest + Miniflare workerd, Lounge sheet in `apps/web/src/lounge`, bun test, VitePWA service worker.

**Spec:** `docs/superpowers/specs/2026-12-12-momen-pulau-design.md`

## Global Constraints

- Island room: 6 sockets including the owner. The 7th gets `bye` reason `full`. Guest rows: at most 5. `GUEST_LIMIT` text stays `Tamu paling banyak 5 orang.`
- One living moment per `Asia/Jakarta` calendar date. Life is 72 hours from `created_at`: `259200000` ms. Replace does not change `created_at` or `expires_at`. Delete frees that date.
- A moment needs a trimmed sentence, a ready photo, or both. Sentence max 140 Unicode code points. Photo is JPEG, PNG, or WebP, at most `10485760` bytes, checked with `inspectImage` from `src/media/images.ts`.
- Viewing another owner's moment requires a current guest row and at least one unexpired moment of your own. Otherwise `403` `MOMENT_WINDOW`. Owner always reads their own. Missing island access stays `404`.
- Notification body is `` `${username} naruh momen` `` or `` `${username} ganti momen` ``. Title `chill6`. URL `https://chill6.space/lounge`. The queue message, the push payload, and logs contain neither the sentence nor the photo.
- An unchanged save does not publish. Delete does not publish. A failed publish does not roll back the save and is logged as `MOMENT_PUSH_FAILED` plus `requestId` only.
- Rings go to the 5 newest guests (`added_at DESC, username ASC`) when a list was already over 5. Do not delete those extra rows.
- Same `(momentId, updatedAt, guestId)` does not push twice. One user keeps at most 5 subscriptions; the 6th drops the oldest.
- Permission is requested only from the sheet button `Nyalakan bunyi`, never on first visit.
- Do not edit `docs/superpowers/specs/2026-12-12-lounge-house-photobooth-design.md` or `docs/superpowers/plans/2026-12-12-lounge-house-photobooth.md`. Before Task 1, `git status` in `chill6Homepage` must not show those plans' code files as dirty (`shared/lounge-rules.json`, `workers/journal-api/tests/lounge.test.ts`, `apps/web/src/lounge/scene.js`, `players.js`, `walking.js`, `lounge.html`). If they are dirty, stop and tell Rifky. If `interactables.door` already exists when Task 1 runs, set only its `slots` to 6. Do not add door or booth keys.
- No production deploy unless Rifky asks. Do not push.

## File structure

- `shared/lounge-rules.json` — `limits.players` becomes 6.
- `workers/journal-api/src/lounge/service.ts` — `MAX_GUESTS` becomes 5.
- `workers/journal-api/migrations/0009_moments.sql` — moment, moment media, subscription, and delivery tables.
- `workers/journal-api/src/moments/day.ts` — Jakarta date.
- `workers/journal-api/src/moments/types.ts` — the row and the queue message.
- `workers/journal-api/src/moments/service.ts` — create, replace, delete, list, island read.
- `workers/journal-api/src/moments/media.ts` — reserve, upload, authorized read.
- `workers/journal-api/src/moments/publish.ts` — enqueue after commit.
- `workers/journal-api/src/moments/deliver.ts` — consumer body.
- `workers/journal-api/src/moments/routes.ts` — HTTP.
- `workers/journal-api/src/env.ts`, `src/index.ts`, `cloudflare.config.ts` — bindings, routes, schedule, queue handler.
- `workers/journal-api/tests/helpers/runtime.ts` — `PUSH_SINK` observation.
- `apps/web/src/lounge/moments.js` — sheet state machine.
- `apps/web/src/lounge/push-sw.js` — `push` and `notificationclick` handlers loaded by VitePWA `importScripts`.
- Docs: the two cap numbers in `docs/superpowers/specs/2026-12-09-lounge-multiplayer-design.md` and the guest-limit line in `workers/journal-api/README.md`.

## Review Focus

- Deleting today's moment and saving again the same Jakarta day must start a new 72-hour life and ring `naruh`, not `ganti`. A person who deleted a typo expects a fresh moment.
- A guest with only expired moments must get `MOMENT_WINDOW` and no photo bytes. They expect the picture to stay hidden until they post.
- Saving the same sentence and the same photo must not enqueue. A double tap must not ring the phone twice.
- A queue retry of the same moment, `updated_at`, and guest must not ring twice, and the body must not contain the sentence. A person expects one ring, with no private text on the lock screen.
- A list that already has 6 guests still rings only the 5 most recently added. The sixth friend expects silence until someone is removed and they are among the five.

---

### Task 1: Six people on the island

**Files:**
- Modify: `shared/lounge-rules.json`
- Modify: `workers/journal-api/src/lounge/service.ts`
- Modify: `workers/journal-api/tests/lounge.test.ts`
- Test: `workers/journal-api/tests/lounge.test.ts`

**Interfaces:**
- Consumes: `rules.limits.players`, `MAX_GUESTS`.
- Produces: `limits.players === 6`, `MAX_GUESTS === 5`.

- [ ] **Step 1: Write the failing tests**

Rename `sixth_player_is_turned_away_full` to `seventh_player_is_turned_away_full`. Keep the body driven by `rules.limits.players`, and assert the turned-away message is `{ t: "bye", reason: "full" }`. Add `sixth_guest_is_rejected`: five `POST /v1/lounge/guests` return 201, the sixth returns 409 `GUEST_LIMIT` and message `Tamu paling banyak 5 orang.`

- [ ] **Step 2: Run the tests**

From `workers/journal-api`: `npx vitest run tests/lounge.test.ts -t "seventh_player_is_turned_away_full|sixth_guest_is_rejected"`

Expected: FAIL. The room still accepts only 5 sockets, or the sixth guest is still stored.

- [ ] **Step 3: Set the two caps**

`limits.players` is `6`. `MAX_GUESTS` is `5`. If `interactables.door` exists, its `slots` is `6` and nothing else in that object changes.

- [ ] **Step 4: Re-run the Step 2 command**

Expected: PASS.

- [ ] **Step 5: Commit**

`feat(lounge): cap the island at 6 people including the owner`

---

### Task 2: Save, replace, delete, and list moments

**Files:**
- Create: `workers/journal-api/migrations/0009_moments.sql`
- Create: `workers/journal-api/src/moments/day.ts`
- Create: `workers/journal-api/src/moments/types.ts`
- Create: `workers/journal-api/src/moments/service.ts`
- Create: `workers/journal-api/src/moments/routes.ts`
- Modify: `workers/journal-api/src/index.ts`
- Test: `workers/journal-api/tests/moments.test.ts`

**Interfaces:**
- Consumes: `RequestContext`, `requireActor`, `AppError`.
- Produces:

```ts
export function jakartaDate(ms: number): string
export const MOMENT_LIFE_MS = 259200000
export interface MomentView {
  id: string
  createdAt: number
  expiresAt: number
  text: string | null
  mediaId: string | null
}
export async function saveToday(
  ctx: RequestContext,
  input: { text: string | null; mediaId: string | null },
): Promise<{ moment: MomentView; created: boolean }>
export async function deleteMoment(ctx: RequestContext, id: string): Promise<void>
export async function listOwn(ctx: RequestContext): Promise<MomentView[]>
```

`PUT /v1/moments/today` with `{text?: string, mediaId?: uuid}` returns 201 on create and 200 on replace. A non-null `mediaId` returns 409 `MEDIA_NOT_READY` until Task 3. `GET /v1/moments` returns `{items: MomentView[]}` oldest first. `DELETE /v1/moments/:id` returns 204. This task does not publish to the queue.

- [ ] **Step 1: Write the failing test**

`tests/moments.test.ts`, using `runtime()` and `rt.user` like `tests/lounge.test.ts`. Fixed clock is not available on `runtime()`, so assert differences, not wall times. Cover:

- `jakartaDate(Date.UTC(2026, 11, 12, 16, 59))` is `"2026-12-12"`.
- `jakartaDate(Date.UTC(2026, 11, 12, 17, 30))` is `"2026-12-13"`.
- Missing text returns 400. `" ".repeat(140)` returns 400. A 140-code-point string of `a` returns 201, trimmed. 141 `a` returns 400.
- Create returns `expiresAt - createdAt === 259200000`.
- Second PUT the same Jakarta date returns 200, same `id` and `createdAt`, new `updated` content, same `expiresAt`.
- DELETE returns 204 and does not ring (no sink in this task). A following PUT the same date returns 201, a new `id`, and `expiresAt - createdAt === 259200000`.
- `GET /v1/moments` hides a row whose `expires_at` was moved into the past with SQL, and orders the rest oldest first.

Table `moments`: `id`, `owner_id`, `text`, `media_id` null, `created_at`, `updated_at`, `expires_at`, check text null or length 1–140 after trim. No unique constraint on the date, so delete-then-create can insert a second row. The service treats "today" as the unexpired row whose `jakartaDate(created_at)` equals `jakartaDate(ctx.now)`.

- [ ] **Step 2: Run `npx vitest run tests/moments.test.ts` from `workers/journal-api`**

Expected: FAIL, route or `jakartaDate` missing.

- [ ] **Step 3: Implement the migration, `jakartaDate`, `saveToday`, `deleteMoment`, `listOwn`, and the three routes**

Mount `momentRoutes` in `src/index.ts` next to `loungeRoutes`. `jakartaDate` uses `Asia/Jakarta`.

- [ ] **Step 4: Re-run the Step 2 command**

Expected: PASS.

- [ ] **Step 5: Commit**

`feat(journal-api): save a moment for 72 hours`

---

### Task 3: Moment photos

**Files:**
- Modify: `workers/journal-api/migrations/0009_moments.sql`
- Create: `workers/journal-api/src/moments/media.ts`
- Modify: `workers/journal-api/src/moments/service.ts`
- Modify: `workers/journal-api/src/moments/routes.ts`
- Modify: `workers/journal-api/tests/moments.test.ts`

**Interfaces:**
- Consumes: `inspectImage`, `MAX_IMAGE_BYTES`, `MomentView`.
- Produces: `saveToday(ctx, { text: string | null, mediaId: string | null })`. `POST /v1/moments/media` returns 201 `{id, expiresAt}`. `PUT /v1/moments/media/:id/content` returns the ready asset. `GET` and `HEAD /v1/moments/media/:id/content` stream bytes to the owner.

- [ ] **Step 1: Extend `tests/moments.test.ts`**

Both `text` and `mediaId` missing is 400. A ready photo alone is 201 and `mediaId` is set. A non-image body is 400. An 11 MiB body is 413. Another user gets 404 on the bytes. Object key is `moments/${ownerId}/${mediaId}` in `MEDIA`. Replace may swap `mediaId` and must not change `expiresAt`.

- [ ] **Step 2: Run `npx vitest run tests/moments.test.ts`**

Expected: FAIL on the new photo cases.

- [ ] **Step 3: Add `moment_media` and the three media routes**

Columns mirror the checks in `media_assets` (`uploading` / `ready`, mime, byte size, expiry) but reference `moments` ownership, not `entries`. Use `inspectImage`. Do not write journal `media_assets`.

- [ ] **Step 4: Re-run the Step 2 command**

Expected: PASS.

- [ ] **Step 5: Commit**

`feat(journal-api): attach a private photo to a moment`

---

### Task 4: Who may read an island's moments

**Files:**
- Modify: `workers/journal-api/src/moments/service.ts`
- Modify: `workers/journal-api/src/moments/routes.ts`
- Modify: `workers/journal-api/src/moments/media.ts`
- Modify: `workers/journal-api/tests/moments.test.ts`

**Interfaces:**
- Consumes: `isGuest` from `src/lounge/store.ts`, `listOwn`.
- Produces:

```ts
export async function listIsland(ctx: RequestContext, ownerUsername: string): Promise<MomentView[]>
export async function momentGuests(db: D1Database, ownerId: string): Promise<{ id: string, username: string }[]>
```

`GET /v1/lounge/islands/:owner/moments` returns `{items:[{id, createdAt, expiresAt, text, mediaId}]}`. `momentGuests` returns at most 5, `added_at DESC, username ASC`.

- [ ] **Step 1: Extend the test**

A guest with no moment gets 403 `MOMENT_WINDOW` on the list and on the photo. After the guest creates their own moment, both succeed. When that guest's `expires_at` is moved to the past, both fail again with `MOMENT_WINDOW`. A non-guest gets 404. Insert a 6th guest with SQL. `momentGuests` returns the 5 newest usernames and not the oldest. Removing a guest makes their next read 404.

- [ ] **Step 2: Run `npx vitest run tests/moments.test.ts`**

Expected: FAIL, island route missing.

- [ ] **Step 3: Implement `listIsland`, `momentGuests`, and the guest check on media bytes**

- [ ] **Step 4: Re-run the Step 2 command**

Expected: PASS.

- [ ] **Step 5: Commit**

`feat(journal-api): show moments only to invited guests with a living moment`

---

### Task 5: Publish after the save

**Files:**
- Create: `workers/journal-api/src/moments/publish.ts`
- Modify: `workers/journal-api/src/moments/types.ts`
- Modify: `workers/journal-api/src/moments/routes.ts`
- Modify: `workers/journal-api/src/env.ts`
- Modify: `workers/journal-api/cloudflare.config.ts`
- Modify: `workers/journal-api/tests/helpers/runtime.ts`
- Modify: `workers/journal-api/tests/moments.test.ts`

**Interfaces:**
- Consumes: `MomentView`, `saveToday`.
- Produces:

```ts
export interface MomentPushMessage {
  v: 1
  momentId: string
  ownerId: string
  kind: "created" | "replaced"
  updatedAt: number
}
export async function publishMomentPush(env: Env, message: MomentPushMessage): Promise<void>
```

`Env` gains `MOMENT_PUSH: Queue<MomentPushMessage>` and optional `PUSH_SINK?: "1"`. Production config binds the queue `moment-push` and does not set `PUSH_SINK`. The test runtime sets `PUSH_SINK` to `"1"`, creates `moment_push_sink(body TEXT NOT NULL)` itself, and does not bind a queue. `publishMomentPush` inserts `JSON.stringify(message)` into that table only when `PUSH_SINK==="1"`, then `await env.MOMENT_PUSH.send(message)` when the binding exists. A throw is caught by the route.

- [ ] **Step 1: Extend the test**

Create publishes `{v:1, kind:"created"}` and the stored JSON has no `text` key. Replace with a new sentence publishes `kind:"replaced"` and the same `momentId`. Replace with the same sentence and no new photo publishes nothing. Delete publishes nothing. Delete-then-create publishes `created` and a new `momentId`. Point `publishMomentPush` at a queue whose `send` throws: the PUT still returns 201 and `GET /v1/moments` returns the row.

- [ ] **Step 2: Run `npx vitest run tests/moments.test.ts`**

Expected: FAIL, nothing is published.

- [ ] **Step 3: Call `publishMomentPush` only after the moment transaction commits**

Unchanged content skips it. Delete skips it. Catch a publish error, log `MOMENT_PUSH_FAILED` and `requestId`, and still return the save.

- [ ] **Step 4: Re-run the Step 2 command**

Expected: PASS.

- [ ] **Step 5: Commit**

`feat(journal-api): enqueue a moment ring after the save`

---

### Task 6: Deliver the ring

**Files:**
- Create: `workers/journal-api/src/moments/deliver.ts`
- Modify: `workers/journal-api/migrations/0009_moments.sql`
- Modify: `workers/journal-api/src/moments/routes.ts`
- Modify: `workers/journal-api/src/index.ts`
- Modify: `workers/journal-api/src/env.ts`
- Modify: `workers/journal-api/cloudflare.config.ts`
- Test: `workers/journal-api/tests/moment-push.test.ts`

**Interfaces:**
- Consumes: `MomentPushMessage`, `momentGuests`.
- Produces:

```ts
export interface PushRequest {
  endpoint: string
  p256dh: string
  auth: string
  payload: { title: "chill6"; body: string; url: "https://chill6.space/lounge" }
}
export async function deliverMomentPush(
  env: Env,
  message: MomentPushMessage,
  push: { send(request: PushRequest): Promise<void> },
  now: number,
): Promise<void>
```

`PUT /v1/push/subscriptions` body `{endpoint, p256dh, auth}` upserts by endpoint. A sixth subscription for one user deletes the oldest. `DELETE /v1/push/subscriptions` body `{endpoint}` returns 204. `GET /v1/push/key` returns `{publicKey}` from `VAPID_PUBLIC_KEY`. Secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` are declared in `cloudflare.config.ts` and never logged. `index.ts` exports `queue` that calls `deliverMomentPush`. The hourly `scheduled` handler also deletes expired moment rows and their `moments/` R2 keys.

- [ ] **Step 1: Write `tests/moment-push.test.ts`**

`deliverMomentPush` at `Date.UTC(2026, 11, 12, 18, 30)` (01:30 WIB) still calls `send`. `body` is `dina naruh momen` or `dina ganti momen` and is not the stored sentence `rahasia`. Two calls with the same `updatedAt` send once. A newer `updatedAt` sends again. An expired moment sends nothing. A subscription past the five-cap is the one absent from the sends. `GET /v1/push/key` without a session is 401. Calling the scheduled handler deletes an expired moment row and its `moments/` R2 object, and leaves an unexpired moment in place.

- [ ] **Step 2: Run `npx vitest run tests/moment-push.test.ts`**

Expected: FAIL.

- [ ] **Step 3: Implement subscriptions, `deliverMomentPush`, the queue export, and expired-moment cleanup**

Record a success in `moment_push_deliveries (moment_id, updated_at, guest_id)` before considering a retry done. A failed `send` for one guest does not delete another guest's delivery row.

- [ ] **Step 4: Re-run the Step 2 command, then `npx vitest run tests/moments.test.ts tests/lounge.test.ts`**

Expected: PASS.

- [ ] **Step 5: Commit**

`feat(journal-api): deliver moment rings without the sentence`

---

### Task 7: Lounge sheet

**Files:**
- Create: `apps/web/src/lounge/moments.js`
- Create: `apps/web/src/lounge/moments.test.js`
- Create: `apps/web/src/lounge/push-sw.js`
- Modify: `apps/web/src/lounge/friends.js`
- Modify: `apps/web/lounge.html`
- Modify: `apps/web/vite.config.ts`
- Modify: `apps/web/src/lounge/style.css`

**Interfaces:**
- Consumes: `GET /v1/moments`, `PUT /v1/moments/today`, `GET /v1/lounge/islands/:owner/moments`, `GET /v1/push/key`, `PUT /v1/push/subscriptions`.
- Produces:

```js
export function momentView(state)
```

`state` is `{ windowOpen, own, island, permission }`. `windowOpen` is false when `own` has no unexpired moment. The returned root element shows the composer and the text `Taruh momen dulu` when the window is closed, and does not show island sentences. When open, it shows those sentences. The button `Nyalakan bunyi` is the only control whose click handler is `onEnable`. `friends.js` guest empty copy becomes `Undang sampai 5 teman.`

`push-sw.js` exports nothing. It listens for `push` and shows `event.data.json()` title and body, and `notificationclick` opens `https://chill6.space/lounge`. VitePWA `workbox.importScripts` includes that file. Do not add a 3D object.

- [ ] **Step 1: Write `moments.test.js`**

Closed window: composer present, `Taruh momen dulu` present, island sentence absent, `Nyalakan bunyi` present. Open window: island sentence present. Use `bun:test` and a document element, the same style as `bench.test.js` only where it needs DOM. A small `document.createElement` fake is enough if bun has no DOM: assert on the element tree `momentView` builds.

- [ ] **Step 2: Run `bun test src/lounge/moments.test.js` from `apps/web`**

Expected: FAIL.

- [ ] **Step 3: Implement `momentView`, mount the sheet from `lounge.html`, add the service-worker handlers, and change the Teman empty copy**

Wire save and load in `multiplayer.js` only far enough to call the existing journal `json` helper. Keep the render function pure so the test does not need a session.

- [ ] **Step 4: Re-run the Step 2 command**

Expected: PASS.

- [ ] **Step 5: Commit**

`feat(lounge): add the moment sheet and phone-ring permission`

---

### Task 8: Write the new caps into the Lounge spec

**Files:**
- Modify: `docs/superpowers/specs/2026-12-09-lounge-multiplayer-design.md`
- Modify: `workers/journal-api/README.md`

**Interfaces:**
- Consumes: the caps from Task 1.
- Produces: the Lounge spec says 6 people including the owner, and at most 5 guests. The README guest row says the same 5, not 50.

- [ ] **Step 1: Change those two sentences and the README table row**

Do not edit the photobooth spec or plan.

- [ ] **Step 2: Search**

From `chill6Homepage`: `rg -n "at most 50 guests|At most 5 people per island" docs/superpowers/specs/2026-12-09-lounge-multiplayer-design.md workers/journal-api/README.md`

Expected: no matches.

- [ ] **Step 3: Commit**

`docs: set the lounge cap at 6 people including the owner`
