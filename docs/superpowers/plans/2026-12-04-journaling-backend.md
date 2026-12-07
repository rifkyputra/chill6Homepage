# Chill6 Journaling Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Native execution is recommended because authorization, SQL predicates and content/media ownership are tightly coupled; parallelize only genuinely independent work after the shared contract is proven. Do not start implementation until Rifky approves the linked design revision.

**Goal:** Deliver the authenticated backend for personal and shared journal books, including private drafts, membership, expressive document persistence, private images, chronological search and viewer preferences.

**Architecture:** One isolated journal Worker, modular internally; dedicated D1 and private R2. Better Auth owns identity, journals owns access, entries owns content and revisions, media derives access from entries. Existing ulasan Worker/resources remain untouched.

**Tech Stack:** TypeScript, Hono, Zod, Better Auth, compatible Drizzle SQLite adapter/D1 driver, Cloudflare Workers/D1/R2, npm and cf. Runtime tests use Vitest with local workerd/D1/R2; no remote bindings in tests.

**Spec:** [Backend design](../specs/2026-12-04-journaling-backend-design.md). Read both files. PERS-14 tracks implementation and authorized deployment. Rifky explicitly replaced Google-first auth with username/password; the receipt below records deployment limits rather than implying production completion.

## Global Constraints

- Proposed target: `workers/journal-api/`; no edits to existing ulasan files or root dependency migration. Existing frontend is unchanged during backend work.
- Preserve active branch. No checkout/worktree, commits, push or deploy without the applicable explicit authorization. Fetch/status/ahead-behind check before execution and any authorized commit/push.
- Development deliverable uses local isolated bindings; staging/prod resources and secrets are separate. Use `cloudflare.config.ts` and cf, not a second deployment config.
- Better Auth with its official username plugin and built-in password hashing. No test-login endpoint, hardcoded user, public email/social auth fallback, or credentials in repository/logs.
- Journal kind and entry destination/author are immutable. One live personal book per user. No public mode or entry move API.
- Approved book semantics: owner alone manages membership; members see published history; only author sees drafts. Removal loses future access but retains contributions.
- DB-backed auth sessions without cookie caching; direct primary D1 queries for access checks. Unsafe methods enforce exact allowed Origin. All private responses and errors are no-store.
- D1 atomic batches, not interactive SQL transactions. Zero affected rows must not produce dependent side effects. D1/R2 consistency uses the explicit media lifecycle.
- Entry mutations require `If-Match: "<revision>"`: 428 absent, 412 stale, 404 inaccessible/missing. Book metadata/delete also use If-Match.
- Limits: journal title 1–80; entry title draft 0–160/published 1–160; document <=256 KiB UTF-8, <=200 blocks, <=50,000 Unicode code points, <=20 unique image blocks; caption <=500. Media JPEG/PNG/WebP <=10 MiB, <=20 slots per entry; upload expiry 1h, unused-ready expiry 24h. Invitations expire 7d.
- Closed V1 document: paragraph/heading/quote/image/divider/sticker; heading 1–3; stickers heart/star/flower/sparkle. Paper plain/warm/rose/sage; font sans/serif/handwritten. Viewer theme light/dark/system and palette neutral/rose/sage are independent.
- Pagination default 20/max 50; key `(entryDate DESC,id DESC)`; summaries excerpt <=240 chars. Search 1–100 chars, <=8 literal tokens. Dates validate Gregorian day and IANA timezone; multiple entries/day allowed.
- Per-user write abuse limit 60/min; invitation creation 10/hour; media reservations 20/hour. Enforce before expensive operations; account/IP abuse controls never become authorization.
- No AI, public links, feed/reactions/chat, multiplayer editor, offline sync, video pipeline, generic repository framework or microservice split.

## Review Focus

1. **Revocation during another operation:** prove SQL guards reject mutations authorized after removal; already in-flight bytes cannot be retracted. Owned by Tasks 2–5.
2. **Lost response and concurrent edits:** retry create must not duplicate; stale update must not overwrite; zero-row batch must not grant membership. Owned by Tasks 2–3.
3. **Private draft media and cleanup races:** a valid image ID is not authorization; unreferenced previews remain uploader-only; deletion cannot remove a newly referenced object. Owned by Task 5.
4. **Membership/history surprises:** group owner must not read member drafts; consumed invite must not re-add removed member; full published history is deliberately visible on join. Owned by Tasks 2–3.
5. **Unicode/date/search and storage boundaries:** byte limit differs from character count; invalid local dates/timezones reject; FTS never leaks inaccessible snippets; no D1 transaction emulation. Owned by Tasks 1, 3–4.

---

## File map and ownership

All paths below relative to `workers/journal-api/` unless explicitly stated.

| Files | Responsibility |
|---|---|
| `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `.dev.vars.example`, `cloudflare.config.ts` | Standalone Worker and scripts; env names only; no credentials or resource IDs invented. |
| `src/index.ts`, `src/app.ts`, `src/env.ts` | Fetch/scheduled entrypoints, composition and binding contract. No domain SQL here. |
| `src/http/{errors,security,limits}.ts` | Typed error envelope, CORS/origin/no-store, body/rate limits. |
| `src/db/{client,auth-schema,journal-schema}.ts`, `drizzle.config.ts`, `migrations/*.sql` | Drizzle mapping, generated auth schema, domain constraints/indexes; numbered SQL is deployment authority. |
| `src/identity/{auth,actor}.ts` | Better Auth factory and session mapping. |
| `src/journals/{routes,service,store,policy,contracts}.ts` | Books, membership and invitations; book access SQL predicate ownership. |
| `src/entries/{routes,service,store,document,contracts}.ts` | Content, drafts/publishing, revision CAS, timeline and search. |
| `src/media/{routes,service,store,images,cleanup}.ts` | Private upload/read lifecycle, type/dimension checks and idempotent cleanup. |
| `src/preferences/{routes,store,contracts}.ts` | User-specific theme/palette. No service wrapper unless it has actual policy. |
| `vitest.config.ts`, `tests/helpers/{runtime,identity}.ts`, `tests/*.test.ts` | Runtime tests with real local bindings; test identity creation never exported in product. |
| `scripts/smoke.mjs`, `README.md` | HTTP smoke and local/staging/production operation instructions. Smoke never accepts/logs production credentials. |
| `.github/workflows/journal-api-check.yml` (repo root) | Path-scoped CI for new Worker, no deploy step and no modification of Pages workflow. |

Do not create empty files ahead of the task that gives them behavior. If a service merely forwards a single query, keep it in the module store/route boundary rather than creating ceremony; access and multi-write use cases remain explicit services.

### Shared interface vocabulary

- `Actor = { userId: string; username: string }`; produced only from a live Better Auth session with an immutable canonical username.
- `handleAuth(request,env)` exposes only username signup/signin, session, sign-out and password change. `requireActor(request,env): Promise<Actor>` rejects 401 without a live username session. Internal required email values are unverified routing placeholders, never identity authority.
- `AppError(code, status, message)` is safe to serialize; HTTP boundary maps unexpected exceptions to INTERNAL_ERROR/requestId.
- `Page<T> = { items: T[]; nextCursor: string | null }`; cursors remain untrusted input.
- `JournalView = { id, kind, ownerId, title, revision, capabilities }`; capabilities are server-derived booleans, not authority tokens.
- `EntryView = { id, journalId, authorId, state, title, entryDate, timezone, document, revision, createdAt, updatedAt, publishedAt }`.
- `EntrySummary` omits document and includes excerpt/author display; never email. Timestamps are numbers in UTC milliseconds.
- `RequestContext = { db: D1Database; actor: Actor; now: number }`; request-local values passed explicitly. Services accept concrete D1, not an invented database-neutral interface.
- `readableJournal(actorId)` and `readableEntry(actorId)` in owning policy/store modules produce parameterized SQL fragments for AND/EXISTS composition, never SQL with interpolated input. Mutations additionally require author/owner and revision. Expose no globally cached authorization result.

## Task 1 — Prove identity and the actual storage/runtime contract

**Files:** Worker configuration, HTTP boundary, identity, db client/auth schema, `migrations/0001_auth.sql`, `tests/identity.test.ts`, `tests/d1-atomicity.test.ts`, runtime helpers, README. Create only these files initially.

**Consumes:** env variables/bindings from design; selected exact dependency versions.
**Produces:** `handleAuth`, `requireActor`, Worker fetch/scheduled handlers; `/api/auth/*`, `/health`, `/v1/me`; shared types/errors. Scripts `dev`, `check-types`, `test`, `smoke`, `build`.

- [ ] Resolve mutually compatible current package versions via registry metadata; pin them. Inspect cf CLI help for binding, migration and build commands. Set Node compatibility only as required by Better Auth and prove workerd support.
- [ ] Add local workerd test setup using current Cloudflare Vitest integration; configure D1/R2 in test options without adding a second deploy config. CI must have no remote bindings or production secrets. Generate Better Auth schema with the selected version, review it, and create migration 0001. Drizzle schema and migration must agree.
- [ ] Add failing behavioral tests: `anonymous_me_is_401`, `expired_and_revoked_session_is_401`, `valid_session_resolves_actual_user`, `unsafe_disallowed_origin_is_rejected`, `no_private_response_is_cacheable`, `batch_constraint_failure_rolls_back`, `batch_zero_row_guard_prevents_second_insert`, `batch_guard_only_fires_once_under_concurrent_calls`. Fixture schema for atomicity test stays test-only.
- [ ] Run `npm test -- tests/identity.test.ts tests/d1-atomicity.test.ts`; observe relevant failures before implementation, never rerun a reported failure just to confirm it.
- [ ] Implement real Better Auth username/password + Drizzle/D1 integration and HTTP security. Test signup, actual password verification, session persistence/revocation, password change and database-backed auth limits; no mocked session resolver.
- [ ] Run focused tests and `npm run check-types`. Exercise actual loopback HTTP with real registration/login/logout and domain flows. Prove auth schema migrations apply twice safely through migration tracking.
- [ ] Separately exercise real browser username signup/login/logout from the web origin to isolated staging. Local tests are not deployed cookie proof. Adapter/atomicity failure stops domain implementation and reopens the DB choice.

**Acceptance:** real Worker/auth/DB path works locally; no auth bypass; atomicity mechanism proven. No commit unless requested.

## Task 2 — Books, membership, and targeted invitations

**Files:** `src/journals/*`, `src/db/journal-schema.ts`, `migrations/0002_journals.sql`, `tests/journals.test.ts`, `tests/invitations.test.ts`; mount in app.

**Consumes:** Task 1 Actor/context/security and atomic batch semantics.
**Produces:** book create/list/get/rename/delete; `createInvite(ctx,journalId,username): Promise<{id,token,expiresAt}>`; pending invite listing; atomic acceptance; revocation; member removal/listing and book access SQL fragments. `PageInput={limit?:number,cursor?:string}`; `MemberView={userId:string,name:string}`; `InviteView={id:string,username:string,expiresAt:number}`. Lists default to 20, max 50; member envelope includes separate owner.

- [ ] Add one-live-personal-book, composite membership, username-targeted/token-hash invitations and personal-book member/invite rejection constraints. Identity fields come from the authenticated actor. Target accounts must already exist; usernames are unique and immutable.
- [ ] Cover concurrent personal creation, safe create retries, outsider isolation, personal-book SQL constraints, owner/member authority, wrong username/expiry, concurrent/revoked acceptance, replay after removal and deleted-book invitations.
- [ ] Cover bounded stable book/member/invite pagination, owner-only pending targets, and exclusion of invitation tokens/hashes; assert exact authorized records across page boundaries.
- [ ] Run `npm test -- tests/journals.test.ts tests/invitations.test.ts` and observe failures.
- [ ] Implement schema-backed services and routes from design. Invite consume -> member insertion uses the proven atomic two-statement guarded batch; membership removal never trusts client role. Use crypto random 256-bit token and SHA-256 storage; responses/logs do not leak target identity to non-owners.
- [ ] Extend HTTP smoke: A creates personal/shared books, B is denied until A invites B's username, C cannot accept, A removes B, and subsequent reads/replay remain denied. Include concurrent acceptance.

**Acceptance:** owner/member history boundary is real and concurrent invitation handling is safe, not just membership CRUD.

## Task 3 — Private drafts, publishing, expressive documents and revision conflicts

**Files:** `src/entries/{routes,service,store,document,contracts}.ts`, `migrations/0003_entries.sql`, `tests/entries.test.ts`, `tests/documents.test.ts`, journal-schema updates.

**Consumes:** Task 2 authorized book predicates; Actor/context.
**Produces:** `validateDocument(input:unknown): JournalDocumentV1`; `deriveContentText(doc):string`; `createEntry(ctx,journalId,input:CreateEntryInput):Promise<EntryView>`; `getEntry(ctx,id)`; `replaceEntry(ctx,id,input:EditableEntry,expectedRevision)`; `publishEntry(ctx,id,expectedRevision)`; `deleteEntry(ctx,id,expectedRevision)`; `readableEntry(actorId)`.

- [ ] Define complete V1 document and DTO schemas, date/timezone validation, exact code-point and UTF-8 limits from Global Constraints. Image nodes are part of the contract but fail with INVALID_INPUT until their referenced ready assets exist; do not create a fake media success path. Tests for actual image success belong to Task 5.
- [ ] Add failing tests: `shared_owner_cannot_read_member_draft`, `publish_makes_entry_visible_to_current_members`, `member_cannot_edit_another_author`, `removed_author_cannot_write_old_book`, `stale_save_and_publish_do_not_overwrite`, `missing_if_match_is_428`, `deleted_book_hides_entries`, `retry_create_returns_existing_without_overwrite`, `cannot_change_destination_or_author`, `rejects_html_unknown_blocks_and_versions`, `unicode_byte_limit_is_enforced`, `invalid_calendar_day_or_timezone_rejects`, `multiple_entries_same_date_allowed`.
- [ ] Run `npm test -- tests/entries.test.ts tests/documents.test.ts` and observe failures.
- [ ] Implement conditional D1 writes with author/live-book/membership/revision predicates; implement 404-versus-412 classification using only authorized follow-up lookup. Server derives content_text, published_at and next revision. No draft fallback on malformed content and no general JSON blob accepting unknown keys.
- [ ] Run tests, then HTTP smoke: B creates a shared draft inaccessible to A; B publishes, A reads; two edits with the same revision produce one success and one 412; after removal, B's next write fails. Delete entry/book then prove direct GET denies.

**Acceptance:** complete text/styled journal lifecycle with no lost updates or draft leak; structured image contract awaits Task 5, so do not claim full backend acceptance yet.

## Task 4 — Read-again experience and independent viewer preferences

**Files:** entries store/contracts/routes additions, `src/preferences/*`, `migrations/0004_search_preferences.sql`, `tests/discovery.test.ts`, `tests/preferences.test.ts`.

**Consumes:** Task 3 entry visibility/content extraction and Task 2 book access.
**Produces:** `listEntries(ctx,journalId,input:TimelineQuery):Promise<Page<EntrySummary>>`; `searchEntries(ctx,journalId,input:SearchQuery):Promise<Page<EntrySummary>>`; `updatePreferences(ctx,input:{theme?,palette?}):Promise<Preferences>`.

- [ ] Add indexed date/keyset paths, FTS5 table/triggers and preference schema. Confirm FTS5 in actual local D1 runtime, not just desktop SQLite. Search is POST body to avoid content in URL logs.
- [ ] Add failing tests: `same_date_cursor_returns_every_id_once`, `filter_cursor_mismatch_rejects`, `search_excludes_other_author_drafts`, `search_excludes_deleted_or_revoked_books`, `fts_updates_and_deletes_match_entry_revision`, `fts_operators_are_literal_not_executable`, `preferences_do_not_change_shared_document`, `empty_results_have_null_cursor`.
- [ ] Run `npm test -- tests/discovery.test.ts tests/preferences.test.ts` and observe failures.
- [ ] Implement authorization in the SQL query before LIMIT; escape literal FTS terms and cap query/token counts. No N+1 full-document fetch for summaries. Date filters inclusive; order is deterministic, not a snapshot across subsequent date edits.
- [ ] Run focused tests and HTTP smoke through list/search routes using mixed-author drafts, shared published entries and deleted books. Inspect EXPLAIN QUERY PLAN for book/date path and capture actual rows read for representative synthetic search; do not claim global performance from a tiny fixture.

**Acceptance:** users can find their allowed memories again without search excerpts becoming a privacy side channel.

## Task 5 — Private photos and recoverable D1/R2 lifecycle

**Files:** `src/media/*`, `migrations/0005_media.sql`, entry store media-reference predicates, scheduled handler in index, `tests/media.test.ts`, `tests/cleanup.test.ts`.

**Consumes:** Task 3 entry visibility, immutable destination, revision update and document validation; R2 binding.
**Produces:** `reserveMedia(ctx,entryId):Promise<{id,expiresAt}>`; `uploadMedia(ctx,assetId,request:Request,bucket:R2Bucket):Promise<MediaView>`; `readMedia(ctx,assetId,request:Request,bucket:R2Bucket):Promise<Response>`; `deleteMedia(ctx,assetId):Promise<void>`; `cleanupMedia(env:Env,now:number,limit=100):Promise<{deleted:number,remaining:boolean}>`.

- [ ] Add entry-owned asset schema with state, upload_started_at, expiry and indexed cleanup eligibility. Slot count+reservation must be one conditional INSERT; upload claim must be atomic. Add real bounded stream reader and supported image-signature/dimension parser; use a small vetted parser if hand-writing format validation would be brittle.
- [ ] Add failing tests: `known_asset_id_does_not_bypass_access`, `group_owner_cannot_read_draft_photo`, `unreferenced_ready_photo_is_uploader_only`, `referenced_photo_visible_after_publish`, `member_removal_denies_head_get_and_range`, `cross_entry_asset_reference_rejected`, `fake_image_and_oversize_chunked_upload_rejected`, `concurrent_reservations_respect_twenty_slots`, `concurrent_upload_has_one_claimant`, `r2_success_db_failure_stays_unreadable`, `cleanup_does_not_delete_newly_referenced_asset`, `delete_retries_after_r2_failure`, `referenced_asset_cannot_be_explicitly_deleted`.
- [ ] Run `npm test -- tests/media.test.ts tests/cleanup.test.ts` and observe failures.
- [ ] Implement upload and ready-transition access rechecks, immutable ready objects, authenticated streaming, proper range response headers/416, and no-store on all paths. Entry save's atomic SQL predicate rejects not-ready, deleting, foreign-entry or missing image IDs; don't rely solely on a preliminary SELECT.
- [ ] Implement bounded cron cleanup with durable asset states. Claim only still-unreferenced eligible assets in SQL; then delete object; then metadata. Delete assets before purging deleted entries/books. Retry missing R2 objects safely; never discard failed-delete metadata.
- [ ] Run tests and HTTP smoke with an actual local image stored in R2: A/B/C access matrix, draft->publish, access removal, deletion, orphan failure injection, repeated cleanup. Inspect local R2/DB state to prove inaccessible objects are eventually removed and live references survive.

**Acceptance:** photos are as private as entries and partial storage failures cannot publish or permanently strand untracked data. Text-only proof is insufficient.

## Task 6 — Abuse limits, integrated backend proof, and release handoff

**Files:** `src/http/limits.ts`, `migrations/0006_rate_limits.sql`, tests/limits.test.ts, tests/backend-flow.test.ts, `scripts/smoke.mjs`, README, root `.github/workflows/journal-api-check.yml`. Update design with measured results, not a second behavior contract.

**Consumes:** all preceding real routes, SQL policy and media lifecycle.
**Produces:** runnable backend with reproducible local evidence and explicit staging release gates; no frontend UI/deploy in this task.

- [ ] Add behavioral tests for shared/atomic hourly invite and media caps, bounded JSON before parse, no in-memory auth rate-limiter fallback, authorized-user edit flood limiting and independent users not sharing user-based quota. Clock comes from test context, not sleeps. Bound expired rate-counter cleanup.
- [ ] Implement exact-origin CORS, per-route error/no-store consistency, security/request logging rules and all rate limits without adding a queue/KV dependency merely for counting. Validate Better Auth production limiter configuration against selected package types and exercise it across independently constructed Worker app instances.
- [ ] Finish smoke script to call real HTTP endpoints using three synthetic users and persisted sessions in an isolated test runtime; refuse production base URLs. Assert private book, group invitation, draft privacy, publish, image visibility, search, conflict, revocation and deletion end to end. Never print cookies or invitation tokens.
- [ ] Run once after integration: `npm run check-types`, `npm test`, `npm run build`, and `npm run smoke`. Capture JSON test reports and smoke outcomes in BB thread storage. Fix failures then rerun the affected gate; no source-text assertion tests.
- [ ] Seed synthetic 10,000-entry book and run the stated 20-client staging load scenario only with authorized isolated resources. Record p95, errors, DB rows and active account capacity. Without staging authorization, mark performance untested; do not substitute extrapolation for measurement.
- [ ] Add path-scoped CI: exact lockfile, types, runtime tests and build; no production secrets/automatic deploy. Document discovered cf migration/deploy commands, signing secret, auth base URLs, private R2, rollback and purge.
- [ ] Before production, exercise real browser/password/cookie and deployed member/media revocation, D1 restore and independent R2 backup/restore. Capacity, billing or recovery-policy approval cannot be replaced with simulated success.

**Acceptance:** the complete backend path is exercised locally, release gaps are explicit, and implementation is ready for human review. Backend completion does not mean the journaling frontend exists.

## Frontend handoff, after backend acceptance

A separate frontend plan consumes these exact contracts: Better Auth client + credentials/include, book chooser with persistent audience indicator, author-private draft/publish controls, block editor and page styles, image upload/progress, chronological archive/search, theme preferences, conflict-preserving unsaved text, and explicit invitation/history/removal warnings. Exclude journal routes/data from PWA runtime caches and reset journal state on logout. This is preserved product scope, not permission to begin frontend work now.

## Self-review and execution gate

Design-to-task coverage: identity/security T1/T6; book/access/invites T2; content/drafts/conflicts T3; recall/preferences T4; private media/deletion T5; integration/operations/scaling T6. Diagrams specify architecture; the execution receipt separately records deployed evidence.

No commit/push or branch change is implied. Rifky authorized implementation/deployment and explicitly selected username/password, but not subscription upgrades or deletion of unrelated databases. Never substitute test login, weaken password hashing, or make private R2 public to bypass a release gate.

Owner: Rifky / Date: 2026-12-04 WIB / Revisit: design changes, failed T1 feasibility, or measured scale thresholds in the linked design.

## Execution receipt — 2026-12-04

Rifky approved implementation and subsequent deployment in the working thread. Work stayed on the existing `main`; no commit, push, branch change or unrelated ulasan edit was made by this task. BB task PERS-14 is the live execution record; the checklist above preserves the original implementation sequence.

Tasks 1–5 and local Task 6 integration are implemented and exercised. The username cutover passed 124 tests, typecheck, native Cloudflare build and actual HTTP/scheduled smoke. The prior dependency audit has zero findings; this auth change adds no dependency. Tests run one workerd suite at a time to bound shared-host memory without increasing test timeouts.

The 10,000-entry local query probe confirms the date index and bounded row reads (timeline 22, representative search 42); it is not a deployed 20-client load result. Large staging load remains unexecuted under the shared Free account quota. Real browser and deployed privacy tests now pass.

File layout adjustments: entry FTS is in `0003_entries.sql`; media in `0004_media.sql`; preferences and application rate limits in `0005_preferences_limits.sql`; an additive auth-counter cleanup index is `0006_auth_limit_cleanup.sql`. Native `cf` builds require the Cloudflare Vite plugin; Miniflare tests use a separate Vitest config. Internal create services return `{resource,created}` to distinguish retry 200 from creation 201; external response shapes stay direct resources.

The original Google credential blocker is superseded by Rifky's username/password decision. Migration 0007 adds immutable usernames and revokes old pending email invitations; staging had zero users/invites before cutover. Seven migrations are applied. Staging version `76d11ebd-e4b1-42be-a48c-6dbd127b2791` is live at `https://journal-api-staging.chill6.space`; the signing secret stayed private.

Actual Chromium from `chill6.space` verified registration, wrong-password rejection, login, logout/revocation and Secure HttpOnly host-only SameSite=Lax cookies. Deployed HTTPS proof exercised personal isolation, username-targeted invites, draft/image privacy, R2 byte integrity, publication, search, optimistic conflicts, member revocation including HEAD/Range and deletion. Synthetic users/books/image were removed; unrelated data and ulasan remain untouched.

The initial production provisioning failed with code 7406 (ten-database account limit). This capacity blocker was resolved by Rifky's subsequent explicit instruction to delete only `cobat4` and retry. Other database deletion and billing changes remain unauthorized.

## Production retry receipt — 2026-12-05

`cobat4` was exported to private mode-0600 SQL storage and restored locally; integrity/FK checks and row counts passed before deletion. Other existing databases were preserved. Separate production APAC D1 `chill6-journal` (`b81c4246-2d18-4c8a-b29d-06795cb843f1`) and private R2 `chill6-journal-private` were provisioned, seven migrations applied, and a separate private signing secret installed.

Production Worker version `4253c29f-f783-412f-8639-0165066b3374` is live at `https://journal-api.chill6.space`. Fresh 124 tests, typecheck, local HTTP/scheduled smoke and native production build passed. Actual production HTTPS and Chromium exercised username/password auth, secure cookies, privacy, membership, media bytes, publish/search, concurrent-write conflicts, removal/HEAD/Range revocation and deletion. Synthetic accounts/books/image were removed.

The requested deletion/retry is complete. Broader Task 6 operational acceptance is not: the full staging load and journal D1/R2 backup/retention/restore gates remain open. The production upload does not establish those guarantees. No frontend work, billing change, commit or push was performed.
