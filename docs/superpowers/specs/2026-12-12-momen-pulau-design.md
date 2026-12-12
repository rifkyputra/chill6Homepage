# Momen pulau

Status: approved by Rifky on 2026-12-12. Approach he picked: save the moment first, then ring phones from a queue.

This replaces two numbers in the approved Lounge spec (`2026-12-09-lounge-multiplayer-design.md`): the island holds 6 people including the owner, and the saved guest list holds at most 5 other accounts. Those two files disagree until that spec is updated in the same change.

## Why

chill6 is a small private island, not a feed. Gen-Z friends come back when a phone actually rings and the thing they came for is still there. Rifky weighted that return far above fitting the current code or keeping the build small (weights: comes back 5, fits what exists 1, small to build 1).

## Goals

- A person leaves one moment on their own island: a photo, one sentence, or both.
- The people they invited get a phone notification every time that moment is created or replaced, including in the middle of the night.
- The moment is still there for three days, so a night notification is not wasted by morning.
- The island's cap is the same number as the name: 6 people, including the owner.

## Non-goals

- A daily lock. Posting once opens viewing until that person's own moments have all expired. They do not post again each day just to look.
- Mutual invites. The owner invites; the guest does not have to invite them back.
- Quiet hours, digests, or collapsing several edits into one ring.
- Likes, comments, a public feed, or posting into a Jurnal book.
- Desktop or Tauri notifications. This is Web Push to a phone browser.
- Choosing a special five out of a longer friend list. The guest list is the circle.

## Anti-goals

- The notification, the queue message, or the logs contain the sentence or the photo.
- Moment photos are reachable without a session, or stored in the public ulasan bucket.
- A second long guest list survives behind the 6-person island.

## What Rifky decided

- Content is a photo, a sentence, or both. An empty moment is rejected.
- Each moment expires three days after it is first saved. Replacing the content does not move that expiry, and it still rings phones.
- At most one living moment per Jakarta calendar day. Older unexpired moments stay, so up to three of one person's moments can be visible. Deleting today's moment frees that slot: a new create the same day is allowed. It gets a new `created_at`, a new 72-hour expiry, and it rings as a created moment.
- Viewing someone else's living moments requires the viewer to have at least one unexpired moment of their own. The owner always sees their own.
- Who can see, and whose phone rings: accounts on the owner's guest list. One direction.
- Phones ring at night. There is no quiet window.
- The save succeeds before any phone is contacted. Delivery goes through a queue.
- The island cap is 6 people including the owner, so the product number and the chill6 name match.

## Calls made here

These are not Rifky's words. Change them if they are wrong.

- A "day" is the `Asia/Jakarta` calendar date of `created_at`. A second create on that date is a conflict; the client replaces the current day's moment instead.
- The viewing window stays open while any of the viewer's own moments is unexpired, not only the one they just posted.
- Notification text is the friend's username only: `Dina naruh momen` or `Dina ganti momen`. Tapping it opens Lounge.
- If the viewer's window is closed, Lounge shows the composer, not the friend's photo. After they save, the friend's living moments are visible.
- Replacing means an explicit save whose photo or sentence actually changed. An unchanged save does not enqueue. There is no extra cooldown.
- Deleting your own moment removes it now and does not ring anyone. The Jakarta-day slot is the living row, not a claim that survives the delete.
- Sentence max is 140 Unicode code points, trimmed. Photo rules match Jurnal images: JPEG, PNG, or WebP, at most 10 MiB, signature-checked by the existing image checker.
- One user may store 5 push subscriptions (phones and browsers). A sixth replaces the oldest.
- Queue retries that succeed once must not ring again. Identity is moment id + `updated_at` + guest id.
- If the queue gives up, the moment stays. The missed ring is not replayed later.
- Expired rows and their private objects are removed by the existing hourly schedule, not only hidden on read.
- The moment UI is a sheet in Lounge, not a new object in the 3D scene.
- Guest lists that already have more than 5 people are not deleted. Adds are refused until the list is back to 5. Moments and rings use the 5 most recently added guests. The others can still visit the island until the owner removes them.

## Constraints

- Accounts, sessions, the guest table, and the private `MEDIA` bucket already live on `journal-api`. Moments stay there.
- Mutations keep today's rules: session cookie, exact `Origin` `https://chill6.space`, `Cache-Control: private, no-store`, no moment text in logs.
- iPhone Web Push works only after chill6 is added to the home screen and the person allows notifications. Android Chrome can allow it from the browser. The product does not add SMS, WhatsApp, or Firebase.
- There is no queue in this worker today (`cloudflare.config.ts` binds D1, R2, and `IslandRoom` only).
- Another draft, `2026-12-12-lounge-house-photobooth-design.md`, still says the island cap is 5 and saves a different kind of photo into a Jurnal draft. Do not edit that file or the Lounge scene while both are in progress. Reconciling the two caps is a separate decision.

## Approaches

1. **Save, then a queue consumer rings phones.** Chosen. The request writes the moment and enqueues. The phone step can retry or fail without undoing the save. Cost: a new queue binding and a consumer.
2. **Ring inside the save request.** Rejected. Five push calls would sit on the request Rifky wants to finish first, and a push failure would be tangled with the save.
3. **Notify only while Lounge is open.** Rejected. The phone would not ring when chill6 is closed, which is the whole return loop.

## Island cap

| Limit | Today | After |
|---|---|---|
| Sockets in one island room, owner included | `limits.players` 5. The 6th socket is closed with `full` | 6. The 7th socket is closed with `full` |
| Rows in `lounge_guests` for one owner | `MAX_GUESTS` 50 | 5 |

`shared/lounge-rules.json` is the room number. `MAX_GUESTS` in `workers/journal-api/src/lounge/service.ts` is the invite number. The room test `sixth_player_is_turned_away_full` becomes a seventh-player test: owner plus 5 guests fit, the next guest gets `bye` `full`.

## Moment behaviour

Create, replace, and delete are owner-only.

- Create stores `created_at`, `updated_at`, and `expires_at = created_at + 72 hours`. It needs a sentence, a ready photo, or both.
- Replace on the same Jakarta date updates the sentence and photo and sets `updated_at`. `created_at` and `expires_at` stay.
- Create when today's moment still exists returns 409. The client then replaces.
- Delete removes the row and its private photo. The same Jakarta day can create again afterwards. That create is not a replace: new expiry, and phones ring with `naruh`, not `ganti`.
- A guest removed from the list loses read access and future rings immediately. Notifications already shown on the phone stay there.
- Reads hide rows with `expires_at <= now` even if the hourly cleanup has not run.

Who may read owner O's moment:

- O, always, while it is unexpired.
- A current guest of O, while the moment is unexpired and the guest has an unexpired moment of their own.

Rings do not wait for that window. Every current moment-guest is enqueued on create and on a real replace.

## HTTP

All routes are `/v1` on `journal-api`. JSON errors stay `{error:{code,message,requestId}}`.

| Method | Path | Behaviour |
|---|---|---|
| GET | `/v1/moments` | Your unexpired moments, oldest first |
| PUT | `/v1/moments/today` | Create or replace today's moment. Body `{text?: string, mediaId?: uuid}`. 201 create, 200 replace. 400 when both are missing. 409 when `mediaId` is not your ready moment photo |
| DELETE | `/v1/moments/:id` | Owner deletes one of their moments. 204. No queue message |
| POST | `/v1/moments/media` | Reserve `{id, expiresAt}` for a photo, same empty-body rule as entry media |
| PUT | `/v1/media` is not reused | Moment bytes go to `PUT /v1/moments/media/:id/content`, same size and signature rules as Jurnal images |
| GET, HEAD | `/v1/moments/media/:id/content` | Authorized bytes for the owner, or a guest who may currently read that moment |
| GET | `/v1/lounge/islands/:owner/moments` | That owner's unexpired moments when the caller may read them. 404 when the caller is not the owner or a guest. 403 `MOMENT_WINDOW` when they are a guest whose own window is closed |
| GET | `/v1/push/key` | Public VAPID key for the signed-in user |
| PUT | `/v1/push/subscriptions` | `{endpoint, p256dh, auth}`. Upsert by endpoint. Over the cap, drop the oldest |
| DELETE | `/v1/push/subscriptions` | `{endpoint}` removes that subscription. 204 |

`GET /v1/lounge/islands/:owner/moments` returns `{items:[{id, createdAt, expiresAt, text, mediaId}]}` and never another owner's private ids beyond that moment.

Photos use the existing private `MEDIA` bucket under `moments/{ownerId}/{mediaId}`, not journal `media_assets` and not a public R2 URL.

## Queue

Binding name: `MOMENT_PUSH`, on the same worker. The save handler enqueues one message after the database commit:

`{v:1, momentId, ownerId, kind:"created"|"replaced", updatedAt}`

No sentence, photo, endpoint, or username in the message. The consumer loads the moment and the moment-guests. It skips a missing or expired moment. It sends Web Push to each of that guest's subscriptions.

Payload to the phone is `{title:"chill6", body, url:"https://chill6.space/lounge"}` with `body` the username line above. The push endpoint and its keys are not logged.

A successful send is recorded as `(momentId, updatedAt, guestId)` so a retry does not ring twice. A failed send of one guest does not roll back the others; the queue retries the message, and already-recorded guests are skipped.

VAPID private key, public key, and subject (`mailto:`) are worker secrets. The private key is never returned and never logged.

## Browser

- Lounge gains a moment sheet: today's composer, your unexpired moments, and the moments you are allowed to see on the island you are standing on.
- The service worker handles `push` and `notificationclick`. VitePWA may host that handler; the visible behaviour is the contract, not the plugin option.
- Asking for notification permission happens from a button on that sheet, not on first visit to the site.
- The Teman tab still adds and removes guests. Its copy says 5 friends, because the owner is the sixth person.

## Verification

- Worker tests on workerd: 6 sockets fit and the 7th is `full`; a 6th guest insert returns `GUEST_LIMIT`; create, same-day replace, delete-then-create the same day with a new expiry and a `created` ring, next-day create, expiry, photo signature and size, guest read allowed and refused, window closed returns `MOMENT_WINDOW`, delete itself does not enqueue.
- Queue test calls the consumer with a fake message: guests are pushed, the body has no moment text, a second delivery of the same `(momentId, updatedAt, guestId)` does not push again, an expired moment pushes nobody.
- Browser test covers the sheet's empty, closed-window, and visible states. A real Apple or Google push service is not part of CI.
- Production deploy only when Rifky asks.

## Left to the builder

- Table and index names, as long as the behaviour above holds.
- Which VitePWA option loads the push handler.
- Queue retry count and batch size, as long as a give-up does not delete the moment and a retry does not double-ring.
