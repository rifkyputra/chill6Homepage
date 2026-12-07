# Chill6 journaling — backend architecture and product contract

Status: backend implementation and deployment authorized by Rifky; username/password explicitly replaces the original Google-first proposal. Staging verification and remaining production gates are recorded below. Owner: Rifky. Prepared 2026-12-04 (WIB). Tracker: PERS-14.

## 1. Intent, evidence, and scope

Build personal journal books and private shared journal books, not a public feed or a diary with sharing bolted on. Preserve memories that can be found again; provide expressive pages without requiring graphic-design work. Login uses Better Auth.

The discussion explicitly supports personal versus group destinations, membership-controlled access, no public exposure of personal stories, expressive writing, and selectable themes. Author-private drafts, full published history for new members, owner/member permissions, immutable book type and entry destination, document blocks, and operational limits are approved engineering/product decisions rather than verbatim voice-note requirements. Rifky subsequently selected username/password login using Better Auth.

This document specifies a complete backend slice. Editor UI, theme controls, navigation and browser-side conflict recovery come afterward; their data/API contracts are included now. No AI, public sharing, follower graph, reactions, chat, collaborative editing, arbitrary plugin system, video processing, or offline synchronization in this slice. Existing ulasan behavior is unchanged.

### Repository evidence

- `apps/web/package.json`: React 19 + TanStack Router + Vite; no Better Auth dependency.
- `workers/ulasan-api/src/index.ts`: anonymous device identity and public review routes.
- `workers/ulasan-api/src/media.ts` and `README.md`: review media served when its post is visible; unsuitable as the private journal file boundary.
- `workers/ulasan-api/cloudflare.config.ts`: existing Worker, D1 and R2 infrastructure, managed with `cf`.
- Root `package.json`: Bun workspace covers `apps/*` and `packages/*`, NOT `workers/*`. The existing Worker has its own npm lockfile.
- `.github/workflows/main.yml`: frontend Pages deployment on main; do not change deployment topology for this feature.
- Discovery: all 13 PERS tasks and all repository PRs checked; no overlap. No existing `docs/` directory or Chill6 vault context found. On initial fetch, main was 0 ahead/0 behind. Existing dirty ulasan files belong to other work and must remain untouched.

## 2. Architecture decision

### ADR: isolated journal deployment, modular monolith within it

Create `workers/journal-api/`, deployed as `chill6-journal-api`, proposed hostname `journal-api.chill6.space`. Keep the current ulasan Worker and resources unchanged. Auth, books, membership, entries, private media and preferences live in this ONE new Worker. Use a dedicated `chill6-journal` D1 database and `chill6-journal-private` R2 bucket. Neither bucket public access nor a public R2 custom domain is allowed.

Use TypeScript, Hono for HTTP routing/middleware, Zod for closed input schemas, Better Auth with the Drizzle SQLite adapter, and Drizzle's D1 driver. Use explicit prepared SQL/D1 batches for atomic domain operations where necessary; keep these statements in the owning module's store file. No home-grown auth/session implementation. Use npm locally in this Worker, matching the existing Worker; do not rewrite the root Bun workspace or introduce a root dependency upgrade. Keep one `cloudflare.config.ts` deployment source; do not add a competing Wrangler deployment config.

Dependencies must be pinned to mutually compatible published versions at implementation time. Verify installed types and workerd behavior, not a copied import. D1 does NOT support interactive BEGIN/COMMIT transactions. Never enable an adapter transaction mode that emits them; prove credential/session persistence and recovery under the selected adapter before building domain features.

### Alternatives and tradeoffs

| Alternative | Benefit | Rejection / revisit |
|---|---|---|
| Extend current ulasan Worker and DB | Fewest resources | Public device-based content and private account content would share routing/storage blast radius; requires touching actively changing review code. |
| Dedicated journal Worker + D1 + private R2 (recommended) | Reuses current operational stack; private resources and deploys isolated; SQL constraints and atomic batches | D1 single-writer and bounded DB size; revisit using measured thresholds below. |
| Journal Worker + managed PostgreSQL + R2 | Interactive transactions, mature concurrency and larger relational workloads | Adds another database/control plane without evidence of that workload today. Preferred escalation if relational growth or transaction complexity exceeds D1. |
| No backend change / browser-only storage | No new infrastructure | Cannot deliver authenticated cross-device books or group membership; fails the requirement. |

Database decision criteria, weights fixed before scoring: existing-stack operational fit 35; required correctness 30; growth headroom 20; migration reversibility 15. Scores 1–5 are engineering judgments, NOT measurements. D1: 5/4/2/3 = 3.80; PostgreSQL: 2/5/5/4 = 3.80. D1's fit follows the existing bindings; its correctness score depends on explicit batches; its headroom reflects documented single-threaded writes/size limits. PostgreSQL has stronger transaction/headroom properties but is not present in this repository. The tie is sensitive to a ±10 weight shift and a ±1 score change. The recommendation follows current operational simplicity, not a claim that D1 is universally more scalable. The first implementation gate must prove the atomic paths; failure reopens the database choice before domain code grows.

### Module boundaries and dependency direction

HTTP route -> validated command/query -> module service -> concrete store -> D1/R2. Better Auth resolves a trusted `Actor { userId, username }`; domain code does not accept user identity from JSON or device headers.

- `identity`: Better Auth configuration and session-to-Actor mapping; owns no journal rules.
- `journals`: book lifecycle, access predicates, members, targeted invitations; sole authority for book access.
- `entries`: document validation, entry lifecycle, revision checks, chronological listing/search; consumes journal access rules.
- `media`: bounded uploads and authenticated reads for entry-owned media; consumes entry visibility, not a separate sharing system.
- `preferences`: viewer-specific application theme; independent of page styling.
- `http`: errors, exact-origin rules, body limits, request identifiers and serialization. No domain policy here.
- `db`: connection, schema and migrations. Not a universal CRUD service.

Use functions and concrete stores; no BaseRepository, generic UnitOfWork, DI container, event bus, CQRS framework, Organization plugin used as a journal, or per-user databases. Cross-module exports are named use cases/predicates, not access to mutable internals. Direct store access from HTTP routes is disallowed. Policy predicates used for UI capabilities do not replace predicates in SQL mutations/queries.

```mermaid
flowchart LR
  WEB[Chill6 web - existing deployment] -->|credentialed HTTPS| API
  WEB -->|existing public routes| OLD[Ulasan Worker - unchanged]
  subgraph API[Journal API - one Worker]
    HTTP[HTTP boundary - Hono and validation] --> AUTH[Better Auth - username/password and session]
    HTTP --> BOOK[Books and membership]
    HTTP --> ENTRY[Entries and document schema]
    HTTP --> MEDIA[Private media]
    HTTP --> PREF[Viewer preferences]
    ENTRY --> BOOK
    MEDIA --> ENTRY
  end
  AUTH --> DB[(Dedicated D1)]
  BOOK --> DB
  ENTRY --> DB
  MEDIA --> DB
  PREF --> DB
  MEDIA --> R2[(Private R2)]
  CRON[Scheduled cleanup] --> DB
  CRON --> R2
```

## 3. Identity and trust boundary

Selected mode: username/password through Better Auth's official username plugin and built-in scrypt hashing. Usernames are trimmed/lowercased ASCII letters/digits/underscore, 3–30 characters, unique and immutable; passwords are 12–128 characters. Required private configuration is the Better Auth signing secret; base URL and exact web origin are explicit deployment configuration. No Google or mail-provider credentials are needed.

- Public auth paths are username signup/signin, get-session, sign-out and current-password-authorized change-password. Strict signup `{username,password}` is internally dispatched through Better Auth's rate-limited registration handler with `<username>@journal.invalid` for its required email field. This unverified internal address is never a contact address or identity proof. Public email/social signup/login, username changes, self-deletion and recovery routes are unavailable. There is no self-service forgotten-password recovery in this mode.
- Host-only Secure HttpOnly SameSite=Lax session cookie on the API host; no `.chill6.space` Domain cookie. Browser calls use credentials/include. Production web and API are cross-origin but same-site. Local HTTP exemptions are development-only and both sides use localhost.
- CORS allows exact origins with credentials; never wildcard. All unsafe methods, including auth, require the configured Origin. Better Auth retains its own CSRF/origin checks; no bypass or alternate public email endpoint.
- Database-backed sessions; disable session cookie caching. All authorization queries use direct primary D1 binding, no unconstrained replica sessions or membership cache.
- Every response under journal/auth API, including errors and media, uses `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`. This is defense in depth; authorization is the security boundary.
- No journal bodies, titles, search strings, passwords, email addresses, cookies or invite tokens in application logs. Log request ID and bounded internal error code only. Invocation logs and traces are disabled; platform query-string redaction remains enabled.
- No journal/offline caching in the existing PWA; frontend integration must explicitly exclude authenticated data and clear in-memory journal state on sign-out. No claim of end-to-end encryption, screenshot prevention, or retroactive erasure from another person's memory/downloads.

## 4. Domain model and invariants

All domain IDs are UUIDs. User IDs retain Better Auth's format. Store UTC timestamps as integer milliseconds; journal dates as validated Gregorian `YYYY-MM-DD` plus IANA timezone. Dates are user intent, not derived later from UTC. Multiple entries per date are valid.

| Entity | Key fields / constraints |
|---|---|
| Better Auth tables | Pinned user/account/session/verification schema plus nullable unique username and immutable-username trigger. Registered users have usernames; legacy null-username sessions cannot enter journal APIs. Keep domain FKs to user; no public account deletion. |
| `journals` | id, kind personal/shared, owner_id, title, revision, created_at, updated_at, deleted_at. Unique partial index on owner_id for live personal journals. Kind immutable. |
| `journal_members` | journal_id + user_id composite PK, joined_at. Rows only for non-owner members of shared books. Owner authority comes solely from journals.owner_id, not a second owner role. |
| `journal_invites` | id, journal_id, invited_username, token_hash UNIQUE, expires_at, revoked_at, accepted_at, accepted_by, created_at. Raw 256-bit random token returned once, never stored. |
| `entries` | id, journal_id, author_id, state draft/published, title, entry_date, timezone, document_json, content_text, revision, created_at, updated_at, published_at, deleted_at. Book/author immutable; revision starts 1. |
| `media_assets` | id, entry_id, uploader_id, object_key UNIQUE, state uploading/ready/deleting, mime, byte_size, created_at, expires_at. Assets belong to one entry forever. |
| `user_preferences` | user_id PK, theme light/dark/system, palette neutral/rose/sage. Viewer choices never mutate shared page content. |
| `entries_fts` | FTS5 derived title/content_text index; triggers keep it aligned with entry writes/deletion. Never query it without authorized entry/book joins. |

Minimum indexes: members(user_id,journal_id); journals(owner_id,kind,deleted_at); entries(journal_id,entry_date DESC,id DESC); entries(journal_id,author_id,state); invites(token_hash); invites(journal_id,expires_at); media(entry_id,state); media(state,expires_at). Test foreign keys and uniqueness in real SQLite/D1. A DB trigger rejects membership/invitation insertion into a personal book; services reject it too.

```mermaid
erDiagram
  USER ||--o{ JOURNAL : owns
  USER ||--o{ MEMBERSHIP : joins
  JOURNAL ||--o{ MEMBERSHIP : contains
  JOURNAL ||--o{ INVITE : issues
  JOURNAL ||--o{ ENTRY : contains
  USER ||--o{ ENTRY : authors
  ENTRY ||--o{ MEDIA : owns
  USER ||--o| PREFERENCES : chooses
  USER ||--o{ SESSION : authenticates
```

### Authorization matrix

| Action | Personal owner | Shared owner | Current member | Outsider |
|---|---|---|---|---|
| Read book and published entries | Yes | Yes | Yes | No |
| Read an entry draft | Own only | Own only | Own only | No |
| Create entries | Yes | Yes | Yes | No |
| Edit/publish/delete entry | Own only | Own only | Own only | No |
| Rename/delete book, invite/revoke/remove member | Rename/delete | Yes | No | No |
| Leave book | Not applicable | Must not abandon ownership | Yes | No |
| Fetch image | Same entry visibility AND referenced in saved document AND ready | Same | Same | No |

A book owner cannot read another author's draft or edit their prose. They can delete the entire shared book, which makes all its content inaccessible; confirmation must make this impact explicit. Ownership transfer and individual-entry moderation are not silently included.

Approved membership contract: a new member sees all published book history, not other people's drafts. Invite UI must state this. Only owner invites/removes; any member can leave. Removing/leaving immediately prevents subsequent reads/writes/media requests, even on the member's own entries in that book. Existing contributions remain attributed and visible to remaining members. Rejoining restores book access.

Invitations target an existing immutable username, expire after 7 days, and are single-use. An unregistered target is rejected rather than allowing later username registration to capture an invitation. The owner copies the invitation link; no mail service is required. Future UI transports the token in the URL fragment, clears it before navigation/login, and posts it in the acceptance body. Never include tokens in query strings/logs. Invalid, expired, revoked, consumed or wrong-username invitations return the same `INVITE_UNAVAILABLE`. Acceptance checks both the live session's username and current user row; consumption and membership insertion commit atomically. An existing member can consume an invite without duplicate membership. Consumed invites cannot restore removed membership.

### Entry lifecycle and content contract

Create author-private draft inside its immutable destination book. Saving a draft does not publish it. Publish is an explicit author action. Published updates remain published and visible to current members; no hidden draft-revision system. Deletion hides immediately, then schedules physical cleanup. No endpoint moves an entry between private and shared books or changes a book's kind.

`JournalDocumentV1 = { schemaVersion: 1, style: { paper: plain|warm|rose|sage, font: sans|serif|handwritten }, blocks: Block[] }`.

Closed block union: paragraph/heading/quote with plain text; image with assetId and plain-text caption; divider; sticker with allowlisted stickerId. Heading levels 1–3. No raw HTML, remote media URLs, scripts, arbitrary CSS, embedded iframes or executable links. Initial sticker IDs: heart, star, flower, sparkle. Frontend may arrange consecutive images; backend does not assume a specific editor library's internal JSON. Unknown schema versions/types reject, never silently discard.

Proposed limits: title 0–160 characters for drafts, 1–160 when published; book title 1–80; 200 blocks; 50,000 total Unicode code points across block text/captions; serialized document <=256 KiB UTF-8; 20 image blocks, unique asset IDs; caption <=500 characters; publish requires at least non-whitespace prose or one ready image (stickers alone do not suffice). Client-supplied `content_text`, author, owner, member role or revision increment is rejected. Derive search text on the server. Structured image references must belong to the same entry and be ready.

## 5. Atomicity, concurrency, and deletion

Every entry update/delete/publish uses strong `If-Match: "<revision>"`; missing -> 428, stale -> 412. An atomic conditional update checks current membership, author, live book/entry and revision, then increments revision. If unauthorized/nonexistent -> 404 without exposing another user's revision; if authorized but stale -> 412. Do not blindly retry user edits after a conflict.

Authorization cannot be a select-then-unconditional-write. Use SQL EXISTS predicates in the mutation and authorized SELECT joins in reads. An operation already authorized/in flight when access is removed may finish; the guarantee is that requests authorized after removal commits are denied, not that previously delivered bytes can be retracted.

D1 multi-statement actions use `DB.batch` with constraint failures rolling back the entire batch. A conditional UPDATE affecting zero rows is NOT a SQL error. For dependent actions explicitly gate the immediately following statement with SQLite `changes() = 1`, with no intervening statement, and verify both statement results. Use this for consume-invite -> insert-member and entry-update -> any dependent bookkeeping. Prove zero-row, constraint-failure and concurrent acceptance cases against local workerd/D1 before relying on this mechanism. Do not invent a transaction(callback) wrapper.

```mermaid
sequenceDiagram
  participant C as Signed-in client
  participant A as Journal API
  participant B as Better Auth
  participant D as Primary D1
  C->>A: Save entry with If-Match revision
  A->>B: Resolve live session
  B->>D: Read session
  B-->>A: Trusted actor or 401
  A->>A: Validate document and media references
  A->>D: Conditional UPDATE with author, access and revision predicates
  alt one row changed
    D-->>A: New revision and saved entry
    A-->>C: 200 and new ETag
  else no row changed
    A->>D: Authorized lookup only
    D-->>A: Visible entry or none
    A-->>C: 412 conflict or 404 unavailable
  end
```

Create APIs accept a client-generated UUID as the resource ID, allowing safe retry after a lost response. If an existing resource ID belongs to the same actor and same destination/type, return its current representation without overwriting; if it belongs elsewhere return the same generic 409 as an ID conflict. This does not authorize arbitrary upsert. Personal-book creation returns the existing live personal book even if a different proposed ID raced; DB uniqueness decides the winner.

Entry/book deletion sets deleted_at atomically with access/revision predicates. Every read and mutation, including media, checks both tombstones. Scheduled cleanup processes at most 100 objects per invocation; first marks assets deleting in D1, then removes R2 objects idempotently, then removes metadata. Do not delete metadata before object removal succeeds. Deleted content is eligible for purge immediately; retries are durable in existing rows, not in-memory jobs. Shared-book cascading cleanup is bounded and repeated, not one huge transaction. D1 recovery copies can outlive live-data deletion according to the active plan's retention; disclose that rather than claiming instant backup erasure. Account self-deletion remains disabled until a shared-contribution policy exists; do not accidentally expose Better Auth deletion with destructive cascades.

## 6. Private media lifecycle

Photos are the concrete media requirement for this backend slice: JPEG/PNG/WebP, <=10 MiB per upload, <=20 assets per entry. Existing ulasan videos are not automatically part of journaling. Server verifies file signature/dimensions and bounds bytes; no SVG/HTML. Do not trust a filename, MIME header, dimensions, arbitrary R2 key, or claimed length. Reject oversized streaming bodies even without Content-Length.

1. Author requests a media slot for an accessible entry. Count reservation and insertion are atomic, not SELECT count then INSERT. Asset is `uploading`, expires after 1 hour, and has a server-generated opaque object key.
2. `PUT /v1/media/:id/content` streams bounded bytes through Worker to private R2 after auth. Only uploading assets can receive content; ready assets are immutable. Concurrent puts claim an upload with an atomic state/lease field (include `upload_started_at` in schema), with no second claimant. Re-check entry/access before marking ready. Failed/expired claims are garbage-collected, not silently reused.
3. A final authorized conditional write marks ready with actual size/type. A successful R2 write followed by failed D1 update is an orphan, not a publicly readable object. Return success only after metadata commits.
4. Entry save may reference only its ready assets, verified in the save's database predicate as well as validation. Never allow cross-entry reuse or cross-book references.
5. GET/HEAD bytes and metadata require a live session, current book access, visible entry, ready asset, and an image block referencing this asset in the saved JSON. Unreferenced ready images are accessible only to their uploader while they still have book/entry access, for editor preview; they are never visible to other members. Same policy applies to Range/conditional requests; no 304 shortcut before auth.
6. Explicit author deletion of an unused asset marks deleting; referenced assets return 409 until removed from the document. Cleanup expires abandoned uploading assets and ready-but-unreferenced assets after 24 hours. Claiming cleanup and attaching an asset race through state predicates so cleanup cannot delete a referenced asset. No public bucket URLs or bearer download links.

D1 and R2 do not share a transaction. This explicit lifecycle and bounded cleanup are necessary correctness mechanisms, not an abstract background-jobs platform.

## 7. HTTP contract

Domain prefix `/v1`; Better Auth retains `/api/auth/*`. JSON errors: `{ error: { code, message, requestId } }`. Auth endpoints retain Better Auth's native envelope. Domain codes/statuses: UNAUTHENTICATED 401; NOT_FOUND 404 for missing/inaccessible resource; FORBIDDEN 403 for disallowed actions within a book the actor can already read; INVALID_INPUT 400; ID_CONFLICT/ASSET_IN_USE 409; REVISION_CONFLICT 412; PRECONDITION_REQUIRED 428; PAYLOAD_TOO_LARGE 413; RATE_LIMITED 429; INTERNAL_ERROR 500 without raw exception. Invite-unavailable uses 404. Limits are server-side and input unknown keys reject.

| Method/path | Input / behavior |
|---|---|
| GET `/health` | Liveness only; no secrets, data, binding identifiers. |
| GET `/v1/me` | Actor's safe profile/preferences; no tokens. |
| GET/POST `/v1/journals` | Paginated owned/member books; create `{id,kind,title}`; personal uniqueness as above. |
| GET/PATCH/DELETE `/v1/journals/:id` | Read, owner rename `{title}`, tombstone. Mutations use book If-Match. |
| GET `/v1/journals/:id/members` | Paginated current members; owner separately in envelope; safe display names, no member email disclosure. |
| GET/POST `/v1/journals/:id/invites` | Owner lists pending metadata (ID/username/expiry, never token/hash), or creates `{username}` for an existing account -> one-time token/invite ID/expiry. |
| DELETE `/v1/journals/:id/invites/:inviteId` | Owner revokes, without changing consumed membership. |
| POST `/v1/invites/accept` | `{token}` with matching authenticated username -> membership atomically. |
| DELETE `/v1/journals/:id/members/:userId` | Owner removes member, or that member leaves; owner cannot leave/remove self. |
| GET `/v1/journals/:id/entries` | Authorized summaries only; optional inclusive from/to dates, limit 1–50 default 20, cursor. |
| POST `/v1/journals/:id/entries/search` | `{query,from?,to?,limit?,cursor?}`; search text in body, not URL; same visibility and date ordering. |
| POST `/v1/journals/:id/entries` | `{id,title,entryDate,timezone,document}` -> private draft. |
| GET/PUT/DELETE `/v1/entries/:id` | Read, complete replacement of editable fields, tombstone; PUT/DELETE require If-Match. |
| POST `/v1/entries/:id/publish` | If-Match; draft -> published; verify nonempty content. |
| POST `/v1/entries/:id/media` | Author reserves upload, returns asset ID, not R2 key. |
| PUT `/v1/media/:id/content` | Author uploads raw bounded image bytes. |
| GET/HEAD `/v1/media/:id/content` | Authorized image stream; honors one byte range or returns 416; no-store. |
| DELETE `/v1/media/:id` | Author deletes unused asset; 409 if referenced. |
| PATCH `/v1/me/preferences` | `{theme?,palette?}`, only this user's settings. |

Keyset cursor encodes last `(entryDate,id)` and filter fingerprint. Validate shape and matching book/filter; never treat a cursor as authority. Stable ordering `(entry_date DESC,id DESC)`; fetch limit+1; return `{items,nextCursor}` without expensive total count. Date edits between pages may reposition entries; no snapshot-pagination promise. Lists/search return title, date, author display, state, excerpt <=240 characters and revision; full document only on entry GET. FTS query accepts 1–100 characters, <=8 literal tokens; quote/escape tokens, do not expose FTS operators or unrestricted query grammar. All returned drafts are the current author's. FTS filtering occurs in SQL before limit/pagination, never by fetching other users' results into memory.

Book/member/invite lists are bounded too: limit default 20/max 50. Books and invites use `(created_at DESC,id DESC)`; members use `(joined_at DESC,user_id DESC)` with the owner separately returned once. Each returns items/nextCursor; owner data is a separate members-envelope field. Cursors are scoped to actor/book and list type. Pending invites exclude expired/revoked/consumed records. Add matching order indexes rather than sorting every row in application memory.

Initial abuse policy (engineering defaults): platform per-user write limit 60/minute; invite creation 10/hour/user; media reservations 20/hour/user; uploads still constrained by 10 MiB/file and 20 assets/entry. Use atomic D1 fixed-window counters for hourly caps where the platform limiter cannot express them; the minute limiter is abuse mitigation, not a financial quota. Better Auth's production limiter must use supported shared storage, not Worker-isolate memory. Bound request bodies before parsing. No silent fallback to unlimited requests when storage is unavailable.

## 8. Scale, rollout and operational proof

Workers are stateless; indexed book-scoped queries, bounded documents/files and keyset pagination avoid work proportional to all users. No cache/replica for authorization. D1 is a single writer per database, not infinite horizontal write scaling. Published limits: 500 MB Free / 10 GB Paid per DB. The live account rejected an eleventh database with error 7406, confirming its enforced ten-database account ceiling.

Proposed engineering targets, NOT measured claims: under seeded 10,000 entries/book and 20 concurrent clients, list/read p95 <=500 ms in staging, write p95 <=800 ms excluding uploads and authentication; no lost updates or permission bypass. Record latency, errors, rows read/written and query plans with synthetic data. Revisit PostgreSQL if storage reaches 50% of active plan cap, optimized write p95 remains above 800 ms for 7 days at observed peak, or D1 overload occurs during expected load. Do not pre-shard: shared membership makes per-user shards the wrong unit. Migrate relational domain and auth together using stable IDs if justified; explicit SQL remains owned by stores.

Deployment ordering: local real-workerd proof -> isolated staging plus real browser username/password and privacy proof -> capacity/load/recovery gates -> authorized production resource creation/migrations -> API deploy -> frontend integration/release. Rifky authorized deployment, not billing changes or removal of unrelated databases. Existing anonymous API remains independent. Never reuse production storage for CI/staging. No production frontend calls are enabled by this backend change.

Rollback: disable journal entry points and restore previous compatible Worker version; preserve journal storage. Additive schema migrations first, no destructive migration bundled with rollback. Test restore to an isolated D1 database and reconcile R2 metadata/objects before making recovery claims. D1 recovery alone is NOT a full R2 backup. Before accepting irreplaceable production memories, configure an independently restorable private R2 backup/retention mechanism and execute a restore drill; operations credentials/retention choice must be approved. Production backup coverage remains unverified until that receipt exists.

## 9. Acceptance and review gates

- Anonymous and unrelated signed-in users cannot list/read/search/update any private entry or fetch its media by ID.
- Personal books cannot acquire members/invites, including direct SQL constraint tests; no conversion/move route exists.
- Shared owner cannot read member draft; publishing reveals to current members; revoked members lose entry/search/media access on subsequent authorization.
- Invite replay, wrong username, expiry, revoke and concurrent acceptance cannot grant extra access; consumed invites cannot recreate removed membership.
- Stale save/publish/delete returns conflict without overwriting; zero-row guard cannot commit dependent membership/media side effects.
- Upload limit/signature checks, cross-entry media references, draft photos, orphan compensation, cleanup/attachment race and book deletion all follow the same access boundary.
- Search/date pagination never leaks drafts or deleted entries; Unicode/date boundaries and multiple same-date entries behave deterministically.
- Runtime tests use workerd + local D1/R2; HTTP smoke exercises real handlers with synthetic accounts and real persisted Better Auth sessions. Tests may provision sessions in isolated fixtures, never ship an auth bypass.
- Real browser signup/password login/session/logout from the web origin to staging is a separate gate; local session fixtures do not establish deployed browser-cookie behavior.
- Existing ulasan deployment/contracts remain unchanged. Frontend behavior is not claimed complete by backend proof.

## 10. Primary references and unresolved prerequisites

Verified documentation (2026-12-04):
- [Better Auth Drizzle adapter](https://www.better-auth.com/docs/adapters/drizzle)
- [Drizzle D1 driver](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1)
- [Better Auth username plugin](https://better-auth.com/docs/plugins/username)
- [Better Auth sessions and revocation/cache tradeoff](https://www.better-auth.com/docs/concepts/session-management)
- [D1 atomic batches](https://developers.cloudflare.com/d1/worker-api/d1-database/)
- [D1 limits and single-writer model](https://developers.cloudflare.com/d1/platform/limits/)
- [D1 primary versus replica consistency](https://developers.cloudflare.com/d1/best-practices/read-replication/)
- [Workers runtime testing](https://developers.cloudflare.com/workers/testing/vitest-integration/)

Implementation receipt (2026-12-04): the dependency/adapter combination, persisted-session revocation, D1 atomicity, personal/shared authorization, FTS, private R2 lifecycle and actual local HTTP/scheduled handlers have been exercised. The implementation and command contract are in `workers/journal-api/README.md`; the existing ulasan API/frontend remain untouched by this work.

Isolated APAC D1/R2 were provisioned with no public R2 access/domain. The initial Google deployment attempt was blocked by missing client credentials. Rifky explicitly changed to username/password; migration 0007 was applied after confirming zero users/invites, and staging version `76d11ebd-e4b1-42be-a48c-6dbd127b2791` deployed at `https://journal-api-staging.chill6.space`.

The local 10,000-entry D1 probe used `entries_journal_date`; its bounded 21-row timeline query reported 22 rows read and its representative literal search 42 rows read. These are local query-plan/scan receipts, NOT a deployed 20-client latency result or a production capacity claim.

Material implementation rulings: use the official Better Auth minimal entrypoint with Drizzle; separate the native Cloudflare Vite build from Miniflare/Vitest configuration; keep interrupted-upload deleting metadata until its writer settles, with retry rotation to avoid starvation. A permanently interrupted writer can retain a tracked tombstone. Image validation establishes signatures, dimensions and container completeness, not full raster decoding or EXIF removal.

Username cutover receipt: 124 tests, typecheck, native build and actual TCP HTTP/scheduled smoke passed. Real Chromium on `https://chill6.space` verified signup, password rejection/login, logout/revocation and host-only Secure HttpOnly SameSite=Lax cookies. Deployed HTTPS smoke verified targeted invitations, draft/media privacy, R2 image bytes, publication, FTS, concurrent revision conflict, member removal including HEAD/Range, deletion and logout. Synthetic accounts, journals and image were removed afterward.

The initial production provisioning failed with Cloudflare 403/code 7406 (ten-database limit). On 2026-12-05 Rifky explicitly authorized deletion of `cobat4` and another deployment attempt. Its application SQL/schema/migrations were privately backed up and restored locally with integrity/FK checks before deletion; other databases and billing were unchanged. The freed slot became the separate production journal D1.

Production API version `4253c29f-f783-412f-8639-0165066b3374` is live at `https://journal-api.chill6.space`, with separate APAC D1/R2 and signing secret. Fresh 124-test/type/build/local-smoke checks passed. Actual production HTTPS and Chromium verified password/session behavior, cookie flags, private/shared ownership, targeted invites, draft/media visibility, image bytes, search, concurrent-write conflicts, member revocation, deletion and logout. Synthetic verification data was removed.

The API upload occurred on the authorized retry while the original operational acceptance gates remain open: 10,000-entry/20-client staging load, isolated journal D1 restore, and independent R2 backup/retention/recovery. The account is again at ten databases; no extra database deletion or billing change is authorized. The `cobat4` restore check is not journal recovery proof. No journaling frontend or full production-readiness claim is made.

Owner: Rifky / Date: 2026-12-04 WIB / Revisit: approved product/privacy contract changes, failed adapter atomicity gate, or scale thresholds in section 8.
