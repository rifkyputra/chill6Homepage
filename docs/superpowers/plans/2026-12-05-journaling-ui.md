# Chill6 journaling UI implementation plan

> Implement the approved backend product contract and Rifky's explicit “lanjut UI dan deploy” instruction. Tracker: PERS-15. No new brainstorming gate: prior discussion and API contract are authoritative.

## Goal and architecture

A real authenticated journal room at `/jurnal` in the existing React/TanStack web app. Use the existing isolated API and native controls, not a second backend/auth/session implementation. Separate HTTP DTO/client, application shell/book management, and document editor. No new runtime dependency. No offline copies, autosave races, public sharing, or generic editor framework.

Spec: `../specs/2026-12-04-journaling-backend-design.md`; exact HTTP/document contract: `../../../workers/journal-api/README.md`.

## Design direction

Chill6's dark room with a quiet writing desk, not a dashboard. Reuse Geist, ink #141212/#1e1b1b/#2a2727, paper #f4f4f4, sun #ffd60a. Book shelf left / timeline right at desktop; stacked at 375px. The document itself may use plain/warm/rose/sage paper and sans/serif/handwritten font, independent of viewer preferences. Hierarchy through typography and whitespace; no decorative metrics. Existing 4px spacing and 8/12/16px radii. Label every input, targets >=44px, visible focus, live save/error states. SVG Lucide sticker icons, never executable HTML. Retain site design rather than introducing a new brand.

## Ownership and contracts

- `apps/web/src/lib/journal-api.ts`: DTOs and one credentialed no-store fetch helper, `JournalApiError(status,code,message)`; 401 emits `journal:unauthorized`. `journalRequest<T>(path, {method?, body?, revision?, signal?})`, raw Blob uploads supported; `journalMediaUrl(id)` for authenticated image requests. DTOs: `Journal`, `Entry`, `EntrySummary`, `JournalDocument`, `Block`, `EditableEntry`, `Preferences`, `Me`, `Page<T>`.
- `apps/web/src/components/journal-editor.tsx` (+ editor stylesheet): `JournalEditor({entry:Entry, userId:string, shared:boolean, onSaved:(entry:Entry)=>void, onDeleted:()=>void, onClose:()=>void})`. Own editable buffer, saved revision, explicit save/publish/delete, media, ordered blocks/styles and conflict recovery. Never mutate selected book or auth. `onSaved` updates timeline only; editor state remains stable. React key entry.id.
- `apps/web/src/routes/jurnal.tsx` and `components/journal-room.tsx`/stylesheet: auth gate, books, entries, search/filter pagination, members/invites, preferences/password. Never retain private data across signout/session expiry. Controller remounts on identity changes. Cancel/ignore stale requests when context changes. Native router blocker and beforeunload protect dirty editor; do not blindly overwrite on 412.
- Existing `header.tsx`, homepage, `scripts/pages.mjs`, `vite.config.ts`: add journal entrypoints, static `/jurnal` page, noindex, exclude journal API/media/auth from service worker caches. No changes to ulasan data/behavior.

## Task 1: API client and authenticated room

Read actual API response envelopes first. Implement signup/login/logout/password change with no self-service recovery claim; immutable username rules and password 12–128. List/create/select personal/shared books; create new empty draft first (client UUID) then editor. Search is POST, never URL query. Date range and cursor paging; members and invite lists page independently. Owner rename/delete/revoke/remove, member leave with explicit irreversible-action confirmations. Invitation code manually copied/pasted; never querystring tokens. Theme/palette saved per user. All 401s clear mounted private room; handle network errors and retry without impersonating logout. Privacy status is text, not color alone.

## Task 2: Real document editor

Render/edit all V1 block types; insert/remove/reorder with keyboard controls. Upload image using existing browser compression and API reservation/upload. No external image URLs. Render private images credentialed and clear on unmount. Save metadata/document with quoted revision; publish only saved content after explicit confirmation. Conflict keeps local buffer and offers latest comparison/reload, never automatic last-write-wins. Unsaved navigation guards including browser Back; in-flight operations prevent duplicate writes. Enforce document/field limits without silent truncation. Non-author entries read-only. Preserve failed upload/save buffers; unreferenced uploads rely on existing cleanup.

## Task 3: Site entrypoints and privacy

Add Jurnal room/navigation without removing existing rooms. Correct homepage “no account” wording to distinguish public rooms. Static journal HTML noindex; no private entries/tokens in URLs/sitemaps/localStorage/IndexedDB/cache. Existing PWA shell caching can continue, network-only private API routes. Do not hand-edit generated route tree; Vite generates it.

## Verification

Use actual local workerd+D1+R2 and Chromium, not mocked fetch. Before code: confirm `/jurnal` absent. After integration: types and site build once; browser 375px and 1280px, signup, password failure/login/logout, personal draft/photo/save/reload, shared invite accept, private draft invisibility, publish visibility, edit conflict retaining buffer, revocation, themes, search, date range, keyboard and dirty navigation. Inspect Cache Storage for private URLs and clear test state. Backend suite only if backend changes. No permanent UI wiring tests; runtime smoke captures user-visible behavior.

## Deployment and rollback

Freshness: main fetched, 0 ahead/0 behind, existing backend untracked files preserved. GitHub Pages API reports build_type=legacy, source gh-pages; root `bun run deploy` is the existing publish mechanism. User authorized UI deploy: publish built site to that established artifact branch without moving local main, pushing source main, or changing hosting topology. Record previous gh-pages hash for rollback. Preserve current public API configuration. Verify live `/jurnal` HTML/assets and run signed-in production browser scenarios with synthetic data. No billing/resource deletion changes. Full load and journal D1/R2 recovery acceptance remain PERS-14, not silently satisfied by UI proof.

## Execution receipt — 2026-12-05 WIB

Implemented the three slices without new dependencies. Before implementation, `/jurnal` had no route. Typecheck and production build passed. Nineteen real-browser checks against isolated workerd/D1/R2 covered auth, private/shared books, private image upload, all document blocks, draft privacy, explicit publication/read-only membership, invitations/removal, conflict-buffer preservation, dirty-close/router guards, offline transport failure/retry, preferences, password change, 21-entry pagination/date filtering, private-cache absence and author deletion. Screenshots inspected at 375px and 1280px. Self-review corrected active-control contrast, misleading indeterminate-network copy, initial-loading state, and a redundant dynamic image-helper import.

UI published to `https://chill6.space/jurnal`, artifact commit `7cb3276eb9f878fad82bbaff1d9d22ce8852e8ee`. GitHub Pages [run 47457684468](https://github.com/rifkyputra/chill6Homepage/actions/runs/47457684468) succeeded; live HTML 200/noindex/no-referrer and script `/assets/index-oeH6L-W5.js` match the local production build. Six production-browser checks covered signup, password login/logout, draft/photo save/render, persistence, mobile layout, book deletion, revoked-session/private-cache cleanup and the final revision's initial writing flow. Synthetic production user, two books, entries and one R2 object were removed; scoped counts are zero. Backend code and deployment unchanged.

Publishing transport: the existing deploy script built successfully but its temporary clone could not authenticate over SSH. The working repo had a local SSH-to-HTTPS rewrite, while global Git config rewrote HTTPS back to SSH outside that repo. Published with the existing `gh-pages` binary over HTTPS using `gh auth git-credential` and a process-scoped, exact-repository longest-match URL override. No global credential/config changes or secret output. The built `CNAME` preserves `chill6.space`. Local source branch stayed `main`, fetched 0 ahead/0 behind before publication; source remains uncommitted, with only built artifacts pushed to `gh-pages`.

Rollback reference before this feature: `f5bb52d1d5ee6f9b1dca25cddae30e4625f73d1e` on `gh-pages`; redeploy that build if authorized, not a source-branch reset. A previously installed PWA initially served its old shell; service-worker update plus reload picked up the new route. Journal page/API fetches are explicitly network-only; no authenticated response was found in browser Cache Storage, localStorage or sessionStorage.

Evidence lives in BB thread `thr_i3366fimsd`: `journal-ui-browser-proof.json`, `journal-ui-production-proof.json`, `journal-ui-production-cleanup.json`, build/type/publish logs and desktop/mobile screenshots. No permanent mock/wiring tests were added. Remaining limits: existing media bundle-size/browser-database warnings, no forgotten-password recovery, backend full-load and D1/R2 recovery acceptance in PERS-14. This release does not claim those operational guarantees.

## UI review correction — content before controls

User review rejects the form-heavy hierarchy. Replace the journal route's marketing chrome with a compact application bar. Open the first available book automatically; use a desktop shelf and compact mobile book selector. Keep stories above the fold. Creation, joining, account preferences and book management move to explicitly opened native dialogs with keyboard dismissal and focus restoration. Search stays compact; date filters are optional.

Writing opens directly on the page: title and text first, document metadata in a dialog, insertion controls collapsed, save/publication actions reachable without scrolling past settings. Preserve all existing authorization, revision conflict, dirty-buffer and private-media behavior. No API changes, new dependencies or generic overlay framework.

Affected surfaces: journal route/root shell, room, settings, editor and their CSS; one shared journal dialog component. Verify real authenticated list/editor flows against workerd/D1/R2 at 375px and 1280px, dialog focus/Escape, settings, filtering, save/reopen and dirty navigation. Publish to the existing gh-pages artifact branch, verify the live build and clean synthetic production data. Backend operational gates remain separate.

### Overhaul execution receipt

Implemented the focused application shell, automatically selected first book, mobile book selector, editorial story rows, optional date filters and native dialogs. The editor starts with writing, collapses block/insertion controls and keeps save/publication distinct in a sticky action strip. No backend changes or dependencies. Public homepage navigation/footer remain intact.

Final typecheck and production build passed. Eleven real-browser checks against isolated workerd/D1/R2 covered signup/create, automatic selection, search/date reset, dialog sizing/Escape/focus restoration, background controls excluded from modal tab order, preferences/password-panel reachability, book rename/shared management, dirty-close preservation, style/insertion/save/reopen, explicit publication and public shell isolation. At 375px the first story begins at y=340.58px; at 1280px, y=319.47px. Neither viewport overflows horizontally. Native Chromium dialog tab order can visit browser chrome before returning to the dialog; an initially overstrict assertion was corrected after inspecting the actual focus sequence, without custom focus-trap code.

Published artifact `4aea1b27c1032e0703c139db9d329328558fb162`; [Pages run 47474574697](https://github.com/rifkyputra/chill6Homepage/actions/runs/47474574697) succeeded. Live `/assets/index-DOcIHeyr.js` matches the built application. Six production browser checks covered live provenance/privacy metadata, signup/create/write/detail/save/reload, mobile list geometry, password login and persisted formatting, dialog-based book deletion, and revoked-session return to login. One synthetic user/book/entry was removed; scoped users/books/entries/assets counts are zero, with no R2 object created. An existing browser initially used the previous shell; service-worker update and reload picked up the new revision.

Evidence in thread storage: `journal-overhaul-browser-proof.json`, `journal-overhaul-production-proof.json`, `journal-overhaul-production-cleanup.json`, `journal-overhaul-pages-run.json`, type/build/publish logs and desktop/mobile/list/editor screenshots. Local source branch remains `main`, fetched 0/0 before publishing; source remains uncommitted. Rollback artifact is the preceding `7cb3276eb9f878fad82bbaff1d9d22ce8852e8ee`. Existing bundle/browser-database warnings and PERS-14 load/recovery gates remain unchanged; this UI correction does not claim those gates passed.

### Direct publication correction

Rifky requested removal of the separate save step. The editor now exposes only “Terbitkan” for drafts and “Terbitkan perubahan” for published entries, without a second publication confirmation. Shared-book visibility is stated beside the action. The current buffer is validated for publication before any write; changed content is PUT with the known revision, then a draft is published with the revision returned by that write. Published entries only need the PUT. No autosave, API change or backend deployment.

The two existing HTTP operations remain non-atomic: when writing a draft succeeds but publishing fails, the editor retains the confirmed draft revision and explicitly reports uncertain publication. Retrying does not rewrite an unchanged draft. Conflicts still preserve local content and show the remote version; no automatic overwrite.

The old UI was observed disabling publication for valid unsaved content. Five real-browser scenarios against local workerd/D1/R2 now pass: latest-buffer publication in one click, updating published content in one click, validation before writes, concurrent-edit conflict preservation, and interrupted publication followed by retry without a redundant write. The transport-failure scenario bypassed the browser service worker during interception so the publish request was actually blocked; normal worker behavior was restored afterward. Final TypeScript check and production build passed. Evidence: `journal-direct-publish-proof.json`, type/build/deploy logs and mobile screenshot in thread storage.

Deployed artifact `91c7e23e7a2dfd55baff9001c3bd5ae9ff660321`; [Pages run 47476393222](https://github.com/rifkyputra/chill6Homepage/actions/runs/47476393222) succeeded. Live `/assets/index-CGfPuwtX.js` matched the build. A production browser published newly typed content with one click, updated the published content with one click, and reopened the persisted result after reload. Mobile had exactly one footer action and no horizontal overflow. Generated synthetic user/book/entry were removed and scoped users/books/entries/assets counts are zero. Evidence: `journal-direct-publish-production.json` and `journal-direct-publish-cleanup.json`. Source remains uncommitted on main; prior artifact `4aea1b27c1032e0703c139db9d329328558fb162` is the rollback reference. Backend operational gates remain unchanged.
