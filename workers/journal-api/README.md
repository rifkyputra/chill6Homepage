# Chill6 journal API

Private journaling backend. Dedicated Cloudflare Worker, D1 and private R2; independent from `workers/ulasan-api`. The separately built React UI is live at `https://chill6.space/jurnal`; its implementation/deployment receipt is in the [UI plan](../../docs/superpowers/plans/2026-12-05-journaling-ui.md).

Product/privacy contract: [approved design](../../docs/superpowers/specs/2026-12-04-journaling-backend-design.md). Delivery sequence: [backend plan](../../docs/superpowers/plans/2026-12-04-journaling-backend.md).

## Boundaries

- `identity`: official Better Auth username plugin, password hashing and persisted sessions through the minimal entrypoint and Drizzle D1 adapter. No social/email login, account linking or test-login endpoint. Cookie cache is disabled, so revocation applies on the next request.
- `journals`: personal/shared books, ownership, members, targeted invitations. A personal book has exactly one owner and no members; only one live personal book per user.
- `entries`: author-private drafts, explicit publishing, revision CAS, document V1, timeline, SQL-authorized FTS5 search and bounded calendar counts.
- `media`: entry-owned images, upload claims, authorized streaming and recoverable cleanup. R2 keys never leave the backend.
- `preferences`: viewer theme, independent of authored document style.
- `lounge`: island guest lists, private island snapshots and the `IslandRoom` Durable Object (one per owner, hibernating WebSockets). Every interactable, action, effect and limit comes from [`shared/lounge-rules.json`](../../shared/lounge-rules.json), imported at build time; the server only knows the generic effects. Contract: [Lounge multiplayer design](../../docs/superpowers/specs/2026-12-09-lounge-multiplayer-design.md).
- `moments`: independent 72-hour text/photo Stories, six per owner per WIB date, readable by their owner or the newest five island guests with a living own Story. Each creation enqueues metadata after commit; the queue delivers content-free web push rings.
- `http`: bounded input, exact-origin CORS, errors and shared D1 abuse counters. No generic repository or remote-service abstraction.

Authorization is present in the final SQL statement, not only an earlier lookup. Multi-statement invitation acceptance uses a D1 batch: a constraint failure rolls back; the immediate membership insert is also guarded by `changes()=1` because a zero-row UPDATE is not an error.

## Run and verify

This Worker owns its npm lockfile; the frontend's Bun workspace is unchanged. Node 24.22.0 is pinned locally for the installed `cf` release.

```sh
npm ci
npm run check-types
npm test
npm run build
npm run smoke
```

`build` targets staging using the native Cloudflare Vite builder. Vitest has separate configuration so deployment plugins cannot change the Node/Miniflare test environment. Tests use real local workerd, D1 and R2, not an in-memory SQL mock.

Development-tool patch overrides keep Miniflare's pinned `sharp`, `undici` and `ws` dependencies on security-fixed releases. Esbuild is pinned to 0.28.2. Remove the overrides only when the upstream lock resolves equivalent patched versions and the real-runtime checks still pass; do not apply the audit tool's suggested downgrade of `cf`.

`smoke` starts an isolated local runtime and calls its actual TCP HTTP listener. Three synthetic users register with random passwords, sign out and sign back in through the real Better Auth handler. It refuses a non-loopback listener. It covers private/shared books, targeted invitations, draft privacy, image upload/publication, search, concurrent edits, membership removal, session revocation and the actual scheduled cleanup handler. When `BB_THREAD_STORAGE` is set, results are saved as `journal-smoke.json`; passwords, cookies and invite tokens are never printed.

`npm run dev:lounge` is a local full-stack backend for the Lounge browser work: the bundled Worker in workerd on `127.0.0.1:8787` (refuses any non-loopback listener) with all migrations, private R2 and the room Durable Object, persisted in a fresh temporary directory per start. The allowed browser origin is `ALLOWED_ORIGIN` (default `http://localhost:3017`); run Vite on that origin with `VITE_JOURNAL_API_URL=http://localhost:8787`. Use `localhost`, not `127.0.0.1`, in the browser so the Lax session cookie is same-site. It uses the test signing secret and is never a deployment.

Path-scoped CI runs install, types, tests, build and HTTP smoke without deployment credentials. It never deploys. The existing frontend workflow is unchanged.

## HTTP contract

All `/v1` routes require a live session with a username. Browser clients must use `credentials: 'include'`. Every mutation, including auth, requires the exact configured `Origin`. All responses, including Better Auth, errors, media and conditional responses, are private/no-store. CORS never uses a wildcard.

JSON is at most 300 KiB before parsing; auth bodies at most 32 KiB. Unknown JSON fields are rejected. Dates are valid `YYYY-MM-DD`; timezones must be recognized IANA names, not numeric offsets. Timestamps in responses are epoch milliseconds.

| Method | Path | Input / behavior |
|---|---|---|
| GET | `/health` | Liveness only; not proof that authentication or migrations are ready |
| POST | `/api/auth/sign-up/username` | Strict `{username,password}`; creates an account and session |
| POST | `/api/auth/sign-in/username` | Better Auth username/password login |
| GET | `/api/auth/get-session` | Better Auth session envelope |
| POST | `/api/auth/sign-out` | Revoke the current session |
| POST | `/api/auth/change-password` | `{currentPassword,newPassword,revokeOtherSessions:true}` to invalidate other sessions |
| GET | `/v1/me` | Current user and viewer preferences |
| PATCH | `/v1/me/preferences` | Optional `theme: system/light/dark`, `palette: neutral/rose/sage`; at least one required |
| GET/POST | `/v1/journals` | Paginated books; create `{id,kind:personal/shared,title}` |
| GET/PATCH/DELETE | `/v1/journals/:id` | Read; owner rename `{title}` or owner delete with current revision |
| GET | `/v1/journals/:id/members` | Paginated non-owner members plus separate `owner`; no member emails |
| DELETE | `/v1/journals/:id/members/:userId` | Owner removes a member, or member leaves; owner cannot leave |
| GET/POST | `/v1/journals/:id/invites` | Owner-only pending list; create `{username}` for an existing account, raw token returned once |
| DELETE | `/v1/journals/:id/invites/:inviteId` | Owner revocation; does not remove an already accepted member |
| POST | `/v1/invites/accept` | `{token}`; matching current immutable username only |
| GET/POST | `/v1/journals/:id/entries` | Paginated timeline; create `{id,title,entryDate,timezone,document}` as draft |
| POST | `/v1/journals/:id/entries/search` | `{query,from?,to?,limit?,cursor?}`; query stays out of URL logs |
| POST | `/v1/journals/:id/entries/calendar` | `{from,to,query?}`; inclusive 1–42 civil days; returns `{days:[{date,count}]}` in ascending date order |
| GET/PUT/DELETE | `/v1/entries/:id` | Read; author full replacement `{title,entryDate,timezone,document}` or delete with revision |
| POST | `/v1/entries/:id/publish` | No body or `{}`; publish saved content using current revision |
| POST | `/v1/entries/:id/media` | No body or `{}`; author reserves `{id,expiresAt}` |
| PUT | `/v1/media/:id/content` | Raw JPEG/PNG/WebP body; matching Content-Type, maximum 10 MiB |
| GET/HEAD | `/v1/media/:id/content` | Authorized image stream; single byte range and conditional HTTP supported |
| DELETE | `/v1/media/:id` | Author marks an unreferenced asset for cleanup; a saved reference returns 409 |
| GET | `/v1/lounge/guests` | Your island's guests `{items:[{username,addedAt}]}`, newest first; new additions capped at 5 |
| POST | `/v1/lounge/guests` | Strict `{username}` of an existing account, not yourself; 201 new, 200 already a guest; 404 `USER_NOT_FOUND`; 409 `GUEST_LIMIT` above 5 (`Tamu paling banyak 5 orang.`) |
| DELETE | `/v1/lounge/guests/:username` | Removes the guest from your own list and disconnects them from your room; repeatable, 204 |
| GET | `/v1/lounge/visits` | Islands you may visit `{items:[{owner,updatedAt}]}` (`updatedAt` null without a snapshot), newest 100 |
| PUT | `/v1/lounge/island` | `Content-Type: application/gzip` body; at most 1 MiB compressed and 6 MiB inflated (413), UTF-8 JSON object with `format:"chill6.lounge"` (else 400); returns `{updatedAt,byteSize}` |
| GET | `/v1/lounge/islands/:owner` | The owner's gzip snapshot as stored (`application/gzip`), for the owner or a current guest; otherwise or without a snapshot 404 |
| GET | `/v1/lounge/islands/:owner/room` | WebSocket upgrade: exact `Origin` (403), session (401), owner or current guest (404), `Upgrade: websocket` (426) |
| POST | `/v1/moments` | Strict `{text,mediaId,sticker?,background?}` with required nullable text/media and optional nullable styles (enums below); photo or trimmed text (1–140 Unicode code points) required; 201 new `MomentView`, 409 `STORY_LIMIT` at six per owner/WIB date or `MEDIA_NOT_READY` for an unavailable own photo |
| GET | `/v1/moments` | Your unexpired Stories `{items:MomentView[]}`, oldest first |
| GET | `/v1/lounge/islands/:owner/moments` | The owner's unexpired Stories `{items:MomentView[]}`, oldest first; owner always allowed; newest five guests need any unexpired own Story (403 `MOMENT_WINDOW` otherwise); other callers or unknown owner 404 |
| DELETE | `/v1/moments/:id` | Deletes any one of your own Stories; repeatable, 204; frees its creation date's quota slot immediately; no notifications |
| POST | `/v1/moments/media` | Empty body or strict `{}`; reserves a private photo, 201 `{id,expiresAt}` |
| PUT | `/v1/moments/media/:id/content` | JPEG/PNG/WebP bytes, matching Content-Type, at most 10 MiB; returns `{id,state:"ready",mime,byteSize}`; invalid image 400, too large 413, foreign/missing slot 404, unavailable own slot 409 |
| GET / HEAD | `/v1/moments/media/:id/content` | Ready, unexpired photo bytes/metadata for the owner, or one of the newest five guests with any unexpired own moment and a living owner moment referencing this photo; eligible guest without a window 403 `MOMENT_WINDOW`; otherwise 404 |
| GET | `/v1/push/key` | Session required; returns `{publicKey}` from `VAPID_PUBLIC_KEY` |
| PUT | `/v1/push/subscriptions` | Strict `{endpoint,p256dh,auth}` with an HTTPS endpoint; upserts by endpoint, keeps at most five per user by evicting the oldest; 204 |
| DELETE | `/v1/push/subscriptions` | Strict `{endpoint}`; removes only your own endpoint; repeatable, 204 |

Create book/entry IDs are client UUIDs. A retry returns the existing permitted resource without overwriting it (200 instead of 201); another user's or tombstoned ID is a generic conflict. A personal-book create with a different new ID returns the existing live personal book.

Book rename/delete and entry replace/publish/delete require a quoted revision, e.g. `If-Match: "3"`. Responses expose `ETag`. Missing precondition is 428, malformed input 400, stale authorized revision 412, forbidden action on visible content 403, and invisible/missing resource 404. A lost race never returns success. Error shape: `{error:{code,message,requestId}}`; clients should branch on `code`, not localized prose.

All lists use `{items,nextCursor}`; default 20, maximum 50. Book/member/invite order is descending timestamp then ID. Entry order is descending `entryDate` then ID, with inclusive `from`/`to`. Cursors are opaque and scope-bound to actor/book/list/query/filter. They are not authorization tokens or a snapshot across date edits. Summaries contain excerpts, not full documents. Search accepts 1–100 Unicode characters and at most 8 whitespace-separated literal terms; FTS operators are not executable syntax.

Calendar counts use the same final-SQL access predicate and literal FTS terms as the timeline, grouping by `entryDate`, never publication time. They include all authorized matching entries regardless of content pagination, omit zero-count dates, and return no titles, content or author identities. Deleted books and non-members receive 404; another author's drafts never contribute. No schema migration is required.

Invites are 256-bit random tokens, stored only as SHA-256 digests, single-use, seven-day expiry. Do not log or put their raw tokens in query strings. Joining exposes all published history; the owner still cannot read another author's draft. Leaving/removal immediately revokes even the removed author's access, while published contributions remain attributed and visible to remaining members. A consumed invite cannot re-add a removed member.

Usernames are trimmed/lowercased, ASCII letters/digits/underscore, 3–30 characters, unique and immutable. Passwords are 12–128 characters and hashed by Better Auth's built-in scrypt implementation; no custom or weakened hashing. Registration supplies Better Auth's required email field internally as `<username>@journal.invalid`, with `emailVerified=false`. It is not a contact address or identity proof. Public email/social registration, email login, username changes, self-deletion and email/password-reset routes are unavailable. **There is no self-service forgotten-password recovery in this username-only mode; users must retain their password.** A signed-in user can change it with the current password.

Migration `0007_username_auth.sql` adds the unique/immutable username and renames the invitation target. It revokes old pending email invitations rather than reinterpreting them. Staging had zero users/invitations before this migration; no legacy accounts required migration.

## Lounge

Guests are rows keyed by owner and guest user id (`0008_lounge.sql`, FKs to `user`, owner ≠ guest). The guest cap, existence and self checks are in the inserting statement; snapshot reads, visits and room access use one SQL predicate (owner or listed guest). Snapshots are stored in the private `MEDIA` bucket under `lounge/`, one object per owner, overwritten on upload; keys never leave the backend. The server checks only the gzip/JSON envelope and `format`; browsers validate the scene. Guest and upload writes share the 60 writes/minute allowance.

The Worker authenticates, checks the exact Origin on the upgrade (cross-site WebSocket hijacking) and access in SQL, then forwards the upgrade to the owner's `IslandRoom` (`idFromName(owner user id)`) with the actor's id, username and role. The room re-checks guest rows after accepting, so a removal racing a connect still disconnects. Messages are JSON text, at most 4 KiB; `t` names the type.

Room capacity is 6 people including the owner (`limits.players`); a seventh receives `{t:"bye",reason:"full"}`. New guest invitations remain capped at 5. The cabin's `door`/`enter` actions and local photobooth actions share this island registry, but each cabin door retains its separate 5-occupant limit: a sixth island member can stay outside while five are inside. Existing saved guest rows are not pruned when the write cap changes.

Client → room: `hello {look:{gender:"male"|"female",outfit:"#rrggbb",skin:"#rrggbb",hat:boolean}}` (first and only once), `presence {p:[x,y,z],yaw,moving}` (finite, within ±100, at most `presencePerSecond` per second), `act {action,target?,value?}`, `release {}`, `chat {text}` (trimmed, 1–`chatLength` code points, one per second). Room → client: `welcome {you,owner,players:[{id,username,role,look,presence,state,occupying}],objects:{[target]:{occupants,state}},chat:[{id,username,text,at}]}`, `join {player}`, `leave {id}`, `presence {id,p,yaw,moving}` (to others), `player {id,state}`, `emote {id,action,target}`, `objects {target,occupants,state}`, `chat {id,username,text,at}`, `denied {action,target,reason:"full"|"forbidden"|"invalid"}` (to the actor) and `bye {reason}` before a close: `full` (more than `limits.players` users), `replaced` (same user connected again), `removed` (guest removed) or `abuse` (close code 1008). Ids are user ids; `owner` is the owner's username.

`act` resolves the action and the `<type>:<objectUuid>` target through the registry. Effects: `presence` sets the action's `field` on your player to a key of `values`; `emote` is relayed to everyone and never kept; `occupy` claims one of the type's `slots` (one slot per player, released by `release`, another occupy, leaving or replacement); `state` sets a field declared in the type's `state` with action `type` `boolean`, `enum` (`values`) or `number` (`min`/`max`), allowed for `who:"owner"` or `"guest"` (anyone in the room). Only `persist:true` state is written to the room's SQLite storage; other state, chat (last `chatHistory` lines) and rate meters are memory only and are cleared when the room empties. `local` and unknown actions are `invalid`. Distinct targets with state or occupants are capped at `limits.objects` (`full`). Acts and releases are limited to 10 per second per user. Malformed, oversized, binary, early or over-rate messages are dropped; more than 20 drops in 10 seconds closes the socket.

## Stories

Migration `0009_moments.sql` stores moment id, owner, text, nullable media id and creation/update/expiry timestamps, plus separate owner-scoped `moment_media` reservations. Forward migration `0011_stories.sql` adds nullable, enum-constrained `sticker` and `background` columns without changing existing ids, content, expiry, versions or delivery history. `MomentView` exposes `{id,createdAt,expiresAt,text,mediaId,sticker,background}`; timestamps are epoch milliseconds and legacy styles are null. `POST /v1/moments` requires both nullable `text` and `mediaId`. Optional `sticker` accepts `palm`, `sun` or `cloud`; optional `background` accepts `mint`, `peach` or `lilac`; either may be omitted or null. Either nonblank text or a ready own photo is required; both are allowed, but styles alone are not content. Missing, foreign, expired or not-ready photo ids return 409 `MEDIA_NOT_READY` without consuming a slot.

Text validation counts 1–140 Unicode code points after JavaScript trimming, including U+0000. The service enforces this length bound; SQL checks only for nonblank text, without SQLite `length(TEXT)`, which stops at the first U+0000.

Every accepted POST creates an independent Story, including identical submissions. There is no overwrite/upsert endpoint: `PUT /v1/moments/today` no longer exists. Count and insert are guarded in one SQL statement inside a D1 batch, so concurrent requests cannot exceed six stored rows created by that owner within the current WIB (`Asia/Jakarta`) calendar date, including the final slot. Existing rows count toward the quota. A full date returns 409 `STORY_LIMIT` without publishing. Owner-scoped hard deletion immediately frees the deleted item's creation-date slot; deleting an older date does not change today's count, and repeated/foreign deletes cannot free another slot. Each new item's expiry is exactly 259200000 ms (72 hours) after its own creation; preexisting expiry is preserved. This is not an 18-item living-window cap: 72 rolling hours can span four WIB dates and retain 24 Stories. Moment-media reservations impose no separate living-item cap that would prevent six photo Stories on each of those dates; existing authentication, Origin and write-rate limits still apply.

Photo reservations expire after 259200000 ms. Uploads use the shared `readImage` validator and its 10 MiB limit; only complete JPEG, PNG and WebP containers with matching Content-Type are accepted. Upload claims prevent concurrent overwrites and ready photos are immutable. Private R2 keys are `moments/{ownerId}/{mediaId}` and never appear in API responses. Moment photos do not create journal `media_assets` or use the journal upload endpoint. Attaching a photo atomically extends its availability to cover the moment's original expiry if needed, without extending the moment itself.

Lists filter expiry at read time and sort by creation timestamp then id ascending; they return `{items}` without pagination. Deletes are owner-scoped and idempotent. Island lists and photo reads (including HEAD) always allow the owner; other callers must be among the newest five `lounge_guests` by `added_at DESC, username ASC` and have any own moment with `expires_at > now`, not necessarily today's. Callers outside that circle get 404 before the window check; an eligible guest without a living own moment gets 403 `MOMENT_WINDOW`. Photo metadata selection additionally requires a living owner moment referencing the photo for guests, so deletion, detachment and expiry revoke subsequent byte reads immediately. All routes inherit session authentication, mutation Origin checks and private no-store headers.

The final moment-row and photo-metadata SQL statements recheck the bounded circle and living-moment predicates rather than trusting preliminary access checks. If a final read returns no rows, access is checked again to distinguish an empty island or unavailable photo from a revoked guest (404) or closed caller window (403 `MOMENT_WINDOW`). Revocation committed before the final SQL read cannot expose the owner's content.

`momentGuests(db, ownerId)` returns `{id,username}` for at most five current guests, ordered by `added_at DESC, username ASC`. Lists, photo reads and rings use that same circle. This is a read-only bound: older rows stay in the table and retain island-visiting access, not moment-reading access. It does not change the Lounge guest-add cap or room player limit.

Each creation publishes only after the D1 transaction commits. The queue message is exactly `{v:1,momentId,ownerId,kind:"created",updatedAt}`; `updatedAt` is returned by the INSERT, not guessed outside the transaction. Every POST has a fresh id, so same-millisecond creations have distinct delivery identities even when their timestamps match. No sentence, photo, style, username or push endpoint is queued. Rejected creates and deletes publish nothing. Already queued legacy `kind:"replaced"` messages remain deliverable while their original item lives; there is no replacement HTTP route or alias.

`MOMENT_PUSH` and its consumer both use queue `moment-push-staging` in staging and `moment-push` in production, matching the workers' existing suffix. Production does not set `PUSH_SINK`. The test runtime instead sets `PUSH_SINK="1"` and creates `moment_push_sink(body TEXT NOT NULL)` itself, with no production migration or queue binding. The publisher inserts `JSON.stringify(message)` into the sink only in that mode, then awaits `MOMENT_PUSH.send(message)` if a binding exists. A publish failure logs only `MOMENT_PUSH_FAILED` and the request id and still returns the saved moment. There is no replay for a save that never queued.

Migration `0009_moments.sql` also defines `push_subscriptions`, `moment_push_subscription_deliveries`, and `moment_push_deliveries`. All subscription/key routes require a session; mutations inherit the existing Origin and write-limit checks. Endpoint upserts and five-cap eviction are one D1 batch. Upserting the same user's endpoint rotates keys without resetting its age; equal creation timestamps use insertion order. Deletion is scoped to the current user.

The queue consumer skips missing, expired and wrong-owner moments, but delivers every queued creation while its item lives, plus preexisting queued versions superseded by legacy edits. It selects at most five current guests through `momentGuests` and sends `{title:"chill6",body:"<stored username> naruh Story",url:"https://chill6.space/lounge"}` for creation, or `ganti Story` for legacy replacement messages. There are no quiet hours: 01:30 WIB still sends. It never selects the sentence, photo or styles. Before contacting the provider, each device is atomically claimed under `(moment_id,updated_at,guest_id,endpoint)` in `moment_push_subscription_deliveries`; the same SQL statement rechecks the current newest-five circle, so revocation during an earlier send prevents a later guest's claim. Only the consumer that inserts the claim attempts that device. A device failure does not stop later devices; only a definite transient provider rejection releases that device's claim. The guest-level `moment_push_deliveries` row is inserted only when every current subscription has a durable attempt claim, with a final SQL recheck for subscriptions added during delivery. Retries skip completed guests and already claimed devices; each distinct saved identity has separate claims. Failed messages retry; successful messages are explicitly acknowledged. Queue consumers are serialized with `maxConcurrency:1`.

The sender implements RFC 8291 `aes128gcm` payload encryption and RFC 8292 ES256 VAPID using Web Crypto and `fetch`, without a web-push package. Configure `VAPID_PUBLIC_KEY` (base64url uncompressed P-256 point), `VAPID_PRIVATE_KEY` (base64url 32-byte scalar), and `VAPID_SUBJECT` (contact URI) through the declared secret bindings. Redirects are not followed; non-2xx responses fail delivery. No credentials, endpoints, sentences, photos, or transport error details are logged.

The external push service and D1 cannot commit atomically. The crash policy is claim-before-send: persist the device row first and never retry a possibly accepted attempt. A crash after that claim and before provider acceptance misses that one ring instead of risking a second ring. Network errors may also have ambiguous acceptance, so those device claims are retained rather than resent. An explicit HTTP 429 or 5xx response is a definite transient rejection: only that device claim is released so the queue retry can contact it, without replaying accepted devices. Other non-2xx responses retain the existing permanent-rejection behavior. Body disposal cannot hide the response status. A D1 claim failure prevents the provider call; a guest-completion failure never replays claimed devices. Claims survive subscription removal/re-addition until the moment is deleted. This does not guarantee provider acceptance or delivery to the phone.

The hourly handler retains the existing journal `cleanupMedia` call and also reclaims at most 100 expired moment rows and 100 expired moment photos per invocation. Migration `0010_moment_media_cleanup.sql` retires detached/deleted photos transactionally when no reference remains, preserving shared references. Expiry cleanup also retires a photo whose reservation outlives its moment unless another living moment references it. Candidates are atomically claimed with a separate `cleanup_after` deadline, deferred one minute and ordered by that deadline before expiry/id, following journal-media cleanup rotation. A failed R2 delete or observed in-flight upload marker retains the tracked key without starving later expired objects. The observed marker is never discarded merely because time elapsed; R2 deletion precedes metadata deletion and ready/live attachments remain fenced from cleanup. Both device-progress and guest-completion rows cascade away with their moment.




## Document V1

The authoritative closed schema is `src/entries/document.ts`:

- `schemaVersion: 1`.
- `style.paper`: `plain`, `warm`, `rose`, `sage`; `style.font`: `sans`, `serif`, `handwritten`.
- Flat blocks: `paragraph {text}`, `heading {level:1|2|3,text}`, `quote {text}`, `image {assetId,caption}`, `divider`, `sticker {stickerId:heart|star|flower|sparkle}`; each also has `type`.
- Maximum 200 blocks, 50,000 Unicode code points across text/captions, 256 KiB serialized UTF-8, 20 distinct images, 500 code points per caption and 160 per title. Book titles are 1–80 code points.
- No raw HTML, external image URLs, arbitrary attributes, nested blocks or executable content.
- Publishing requires a nonblank title and text or an image. Empty drafts are allowed. Already-published content cannot be replaced with empty content.
- Image references must be ready and owned by the same entry in the atomic entry write. Destination and author are immutable.

## Media, deletion and capacity

Upload states are `uploading → ready` or `deleting`. Reservations expire after one hour; an unreferenced ready upload becomes cleanup-eligible after 24 hours. At most 20 outstanding asset rows occupy an entry, including rows waiting for deletion. Ready objects cannot be overwritten. Uploader-only previews do not grant a shared-book owner access to unsaved images. Shared readers need both a visible published entry and a saved image reference.

Validation checks MIME/signature agreement, positive dimensions and complete JPEG/PNG/WebP containers using `image-size` for dimensions. It is not full raster decoding, malware scanning or EXIF stripping. Known-length uploads allocate their stated size; unknown-length streams are bounded to 10 MiB. Limits apply to bytes read, not just the declared length.

Deleting an entry/book hides it immediately. The hourly scheduled handler processes at most 100 objects, deleting R2 before metadata, then bounded batches of empty tombstoned entries/invites/members/books. Failed object deletion retains durable state. It also removes at most 100 expired request counters and 100 old auth-rate counters per invocation. Large books purge across multiple runs, not in one transaction.

An interrupted upload retains a deleting row while its writer's marker exists. Elapsed time cannot prove a delayed R2 PUT is impossible. The marker snapshot prevents late-write/metadata-removal races; retry rotation avoids starving later objects. A permanently interrupted writer can retain a tracked tombstone indefinitely. Operators must not clear these markers simply because they are old.

Limits are shared through D1, not per-isolate memory: 60 authenticated writes/minute/user, 10 invitations/hour/user and 20 media reservations/hour/user across books/entries. Search and calendar summaries are reads despite using POST; navigating dates does not consume the publication write allowance. Better Auth uses its database-backed limiter: configured general 60/minute/IP/path plus the package's stricter sensitive-endpoint policies. In Cloudflare only `CF-Connecting-IP` is trusted.

D1 remains a single writer. Storage ceilings and any load targets must be validated against the actual account plan; local correctness tests are not capacity evidence. No Redis, queue or service split is needed for the present contract.

## Environments and deployment

| Mode | Worker | D1 | Private R2 | API |
|---|---|---|---|---|
| staging | `chill6-journal-api-staging` | `chill6-journal-staging` | `chill6-journal-private-staging` | `https://journal-api-staging.chill6.space` |
| production | `chill6-journal-api` | `chill6-journal` | `chill6-journal-private` | `https://journal-api.chill6.space` |

The configured browser origin is exactly `https://chill6.space`. `workers.dev` is disabled. No public R2 domain/r2.dev access should be enabled. Invocation logs and traces are disabled; query strings are redacted. Application error logs contain only a generated request ID and stable code, never journal text, email, cookies, tokens, raw requests or exceptions.

Each environment also declares the `IslandRoom` Durable Object class with SQLite storage (`exports` in `cloudflare.config.ts`) and binds it as `ISLAND_ROOM`. Apply `0008_lounge.sql` before deploying a Worker that serves the Lounge routes.

Required secret: `BETTER_AUTH_SECRET` (cryptographically random, at least 32 characters). Keep its value in a private credential store, never repository files or command arguments. Username/password mode requires no Google client or email-provider credentials.

Deployment commands were discovered from this installed `cf` CLI. First inspect its help if the pinned release changes. Apply migrations to the explicit D1 UUID for the intended environment before deploying:

```sh
npx cf d1 migrations apply DATABASE_UUID --dir ./migrations
npm run deploy -- --secrets-file /private/path/to/staging-secrets.json
npm run deploy:production -- --secrets-file /private/path/to/production-secrets.json
```

`deploy` defaults to staging. Production is a separate explicit script. The native config resolves bindings by environment-specific resource name; never point staging at production storage. A secrets JSON file contains only secret names/values to upload. Existing secrets not included are preserved by the CLI.

Before production accepts real memories: complete actual browser-cookie signup/login/logout, deployed membership/media revocation, account-capacity confirmation, isolated D1 restore, independently restorable private R2 backup/retention and a restore drill. Do not weaken password hashing to fit a plan's CPU allowance or claim recovery from a health check. A successful `/health` is not release acceptance.

Rollback restores the previous compatible Worker version while preserving journal storage. Keep schema changes additive; do not roll back by deleting D1 or R2. D1 recovery alone does not back up images. Future frontend work must exclude journal routes/data from PWA caches, clear in-memory data on logout and preserve unsaved text across 412 conflicts.

### Deployment receipt — 2026-12-04

Staging is live at `https://journal-api-staging.chill6.space`, version `76d11ebd-e4b1-42be-a48c-6dbd127b2791`, with seven migrations. Username cutover passed 124 tests, typecheck, native build and actual HTTP/scheduled smoke. Chromium from the real web origin verified signup, password login/rejection, logout/revocation and secure host-only cookies. Deployed HTTPS smoke verified private/shared access, R2 bytes, publish, search, conflicts, removal/HEAD/Range revocation and deletion. Synthetic accounts/books/image were removed.

The initial production D1 attempt failed with 403/code 7406 (ten-database account limit). That provisioning blocker was resolved on 2026-12-05 by the specifically authorized deletion of `cobat4`, after a private SQL backup and successful local restore/integrity check. No other existing database or subscription was changed.

### Production retry receipt — 2026-12-05

Production API is live at `https://journal-api.chill6.space`, Worker version `4253c29f-f783-412f-8639-0165066b3374`. Its separate APAC D1 is `b81c4246-2d18-4c8a-b29d-06795cb843f1` (`chill6-journal`), with seven migrations and replication disabled. Private R2 `chill6-journal-private` has managed public access disabled and no custom domains. Its signing secret is separate from staging and was not logged.

Fresh verification passed: 124 tests, typecheck, actual local HTTP/scheduled smoke, native production build, production HTTPS signup/password login/logout, personal/shared isolation, targeted invitations, draft/image publication, exact R2 bytes, search, concurrent revision conflict, membership revocation including HEAD/Range, and deletion. Chromium from `chill6.space` confirmed host-only Secure HttpOnly SameSite=Lax cookies, password rejection and immediate logout revocation. Synthetic accounts/books/image were removed.

This completes the requested database deletion and backend deployment retry, not full operational acceptance. The original 10,000-entry/20-client load, isolated journal D1 recovery, and independent R2 backup/retention/restore gates remain open. The `cobat4` backup check is not a journal disaster-recovery receipt. No journaling frontend, billing upgrade, commit or push was performed.

### Frontend integration receipt — 2026-12-05

The existing GitHub Pages site now includes `/jurnal`: username/password login, personal/shared book management, V1 document editing, private photo upload, explicit publication, revision conflicts, search/date pagination, targeted invitations/membership, viewer preferences and password change. No API code or backend deployment changed in this frontend slice. UI build/type checks and real-browser verification passed; operational load and journal recovery gates above remain open.

### Calendar release receipt — 2026-12-05

Daily, Monday-first weekly, monthly and grouped agenda views are live at `/jurnal`. The new bounded calendar endpoint shares timeline authorization and literal search semantics, counts beyond pagination, and does not consume the publication write allowance. No migration or dependency change.

128 backend tests, four frontend date tests, both typechecks/builds, actual local HTTP smoke, staging HTTPS and production Chromium checks passed. Staging Worker: `1c693315-9d0e-495b-8d75-fa9133755c6c`; production: `2964ee6e-61ea-4e01-ac70-f10ef3eec136`. Frontend artifact `869e4caa4a152bc2ada069f8cf1e55eadef4159c`, Pages run `47521516779`. Synthetic fixtures were removed from both environments. The [calendar plan and receipt](../../docs/superpowers/plans/2026-12-05-journal-calendar.md) records browser race/failure/pagination proof and the unchanged operational load/recovery limitations.

### Lounge multiplayer receipt — 2026-12-09

Commit `7032071`. Migration `0008_lounge.sql` was applied to staging (`chill6-journal-staging`) and production (`chill6-journal`) before deployment. Cloudflare created the `IslandRoom` Durable Object namespace in both Workers: staging version `176ef7a3-3d0d-432b-befd-721767edbbb0`, production version `92ae1072-ad9f-4e1e-93a1-5ef242b2f3fe`. Existing secrets were kept.

Before release: 153 tests, typecheck, native build, and a two-browser local run against workerd. Staging was checked over HTTPS and WebSocket from Node with the `https://chill6.space` Origin, 16/16: upload, invite, visits, download, a non-guest refused, foreign Origin, no login and non-guest room refusals, join, presence, a single swing rider with the second denied, pose, chat, and removal disconnecting the guest. Production without a session: health 200, `get-session` null, lounge routes 401, room refused. Two Chromium browsers on `https://chill6.space/lounge` with production accounts: 10/10 (invite, visit, mutual names, movement, swing in use, chat both ways, removal sends the guest home, no page errors). All synthetic accounts, sessions, lounge rows and R2 snapshots were removed from staging and production afterwards.

Still open: no hello timeout (an invited socket that never says hello holds a slot); chat and unpersisted room state can disappear if an idle room hibernates; persisted object state is not pruned when an island's object ids change (no `state` actions exist yet).
