# Journal calendar implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Preserve the active branch; no source commit or branch operation is authorized.

**Goal:** Add daily, Monday-first weekly, monthly and optional agenda views to each journal book without changing direct publication.

**Architecture:** Existing entryDate remains the civil-date source of truth. Add one bounded, SQL-authorized daily-count endpoint; reuse existing paginated entry/search endpoints for content. Share date/range calculations and navigation across views, with responsive rendering and no calendar dependency or schema migration.

**Tech Stack:** React/TypeScript, existing journal CSS tokens, Hono/Zod, D1 SQL, workerd/Vitest, Bun.

**Spec:** User-approved plan in BB thread thr_i3366fimsd, “Go ahead with the plan.” Scope reproduced below.

## Approved scope and implementation decisions

- Daily: selected day's entries; new writing uses the selected date. Navigating dates never creates entries.
- Weekly: Monday–Sunday, seven desktop columns; mobile day strip and selected day's list. Days with entries beyond the loaded page must show a real count and a route to that day's complete paginated list, never a false empty state.
- Monthly: Monday-first grid, today/selection indicators, complete per-day counts; selecting a date opens its entries below the calendar.
- Agenda: default view, entries grouped by date. Ruling: agenda navigation uses a labelled calendar month so the shared previous/next controls have a deterministic meaning; there is no unbounded history fetch.
- One compact toolbar: Hari/Minggu/Bulan/Agenda, previous/next period, Hari ini, labelled date picker. Keep search; period selection replaces the old competing date-range filter.
- Maintain view and selected date when returning from the editor. Switching books resets to agenda/today, avoiding another book's data or selection leaking through.
- Preserve direct Terbitkan / Terbitkan perubahan, author-only drafts, shared membership authorization and private/no-store responses. No reminders, hourly events, recurrence, drag/drop or new persistent preferences.

## Global constraints

- Use entryDate, not updatedAt/publishedAt; civil arithmetic uses UTC internally and never shifts a journal date through a viewer timezone.
- API POST /v1/journals/:id/entries/calendar accepts {from,to,query?}; inclusive 1–42 days, strict valid YYYY-MM-DD, existing search term rules. Returns {days:[{date,count}]}, ascending nonzero dates only, no titles/identities/content.
- Aggregate with ENTRY_ACCESS in the final SQL and existing FTS quoting. Unauthorized/deleted books return 404; missing auth 401. Counts cover all matching entries, independent of content pagination.
- No dependencies, schema changes, credentials, private production content or public caching. Synthetic runtime fixtures only.
- Work in the current main checkout; preserve existing uncommitted work. Backend-first compatible deployment, then existing gh-pages artifact publication. No source commit/push or branch switch.

## Review focus

- Date edges: leap February, month-end clamping, Sunday/year boundary and DST-independent civil dates.
- Counts: >50 same-day entries; private drafts and removed membership must not affect another user's counts.
- Navigation races: fast date/query/book changes must not display stale counts or stories; partial failures must not look like an empty day.
- Paging: multiple dates and same-date entries, search, week columns with more entries than loaded, and selected dates with zero results.
- Interaction: opening a date creates no draft; writing/publishing on a selected historical day and returning keeps that context; keyboard and 375px/1280px light/dark surfaces.

## Task 1 — Authorized date summary

Files: workers/journal-api/src/entries/{contracts,routes,service,store}.ts; tests/calendar.test.ts; README.md.
- [x] Add real-runtime tests for complete counts, boundaries, search, private drafts, deletion and revocation; observe missing endpoint failure.
- [x] Reuse search validation/FTS quoting and implement bounded calendar schema, SQL aggregate and route.
- [x] Run backend typecheck/tests and actual HTTP smoke after implementation is integrated.

## Task 2 — Civil dates and four views

Files: apps/web/src/lib/journal-calendar.ts; src/components/journal-{calendar,book-contents}.tsx and journal-calendar.css; journal-room.tsx; journal-api.ts; DESIGN.md.
- [x] Add civil-date helpers with focused edge regression coverage using the existing Bun runtime.
- [x] Extract BookContents without changing room/book actions; retain it while the editor is open and suspend its requests while inactive.
- [x] Implement shared request cancellation/generation, date navigation and search, summary counts and paginated detail lists.
- [x] Implement day list, week columns/mobile day selection, month grid and grouped agenda. Empty/error/loading states and labelled keyboard-operable controls are required.
- [x] Verify runtime editing, publication, date/context retention, pagination and visual layouts. No mocked/source-text UI tests.

## Task 3 — Release proof

- [x] Run final frontend types/build, backend full suite/types/build and actual runtime HTTP/browser scenarios. Review privacy boundaries and race handling.
- [x] Deploy compatible API first to staging and production, verify summary behavior with synthetic users, then publish frontend artifacts.
- [x] Verify live asset/API versions and date navigation + direct publication in production. Remove only generated production fixtures. Record exact evidence and limitations here and in BB Tasks.

## Discovery / execution record

Discovery found PERS-14 (backend), PERS-15 (existing UI); no calendar implementation in repo docs/code and no GitHub PRs. PERS-8 is a different project. Starting branch main fetched 0 ahead/0 behind; previous work remains uncommitted. Approved execution proceeds inline; root branch-preservation and scoped publishing rules override generic worktree/commit suggestions.

### Verification and deployment receipt — 2026-12-05 WIB

- Backend: 128/128 real-runtime tests, TypeScript, native build and actual TCP HTTP/scheduled smoke pass. Four calendar regressions cover complete counts, authorization/deletion/revocation, literal search/date bounds, and navigation not consuming the publication write allowance. The write-allowance test failed with 429 before excluding the calendar read endpoint.
- Frontend: 4/4 civil-date tests (16 assertions), TypeScript and production build pass. Existing large-chunk and stale browser-data warnings remain; no dependency changes.
- Local Chromium: 61 synthetic entries; agenda pagination 50→58 without duplicates, 53-entry day count, unloaded weekly days, search, six-week month, leap day, month-end clamping, historical-date publication and retained context. Delayed December requests could not overwrite February results. A simulated summary outage exposed a false mobile empty state; the corrected UI offers daily drill-down instead. Tested 375px/1280px light/dark.
- Staging HTTPS: signup, authorized draft search/count, no-store, publication, book deletion and summary revocation pass. Worker version `1c693315-9d0e-495b-8d75-fa9133755c6c`.
- Production API version `2964ee6e-61ea-4e01-ac70-f10ef3eec136`; deployed before the frontend. No schema migration or resource/billing change.
- Frontend artifact `869e4caa4a152bc2ada069f8cf1e55eadef4159c`; [Pages run 47521516779](https://github.com/rifkyputra/chill6Homepage/actions/runs/47521516779) succeeded. Live `/jurnal` loads `/assets/index-DZ2rnTh7.js`.
- Live Chromium: username signup, no draft from date selection, direct historical-date publication, retained month/date, all four views, search, keyboard date selection, book-switch isolation, 375px/1280px responsive layouts and logout pass. Calendar response is `private, no-store`; no private page/API entries in Cache Storage.
- Only synthetic fixtures were used. Staging and production cleanup verified zero fixture users/books/entries/assets; no real journal content was read or changed.
- Evidence in BB thread storage: `calendar-tests.json`, `calendar-frontend-checks.log`, `calendar-backend-checks.log`, `calendar-staging-smoke.json`, `calendar-production-smoke.json`, `calendar-*-cleanup.json`, deployment logs and `calendar-live-*.png`. BB task PERS-16 awaits Rifky's review.
- Source remains uncommitted on the original `main`; publication only pushed generated `gh-pages` artifacts. Original PERS-14 load and independent D1/R2 recovery gates remain open; this feature is not a capacity or disaster-recovery sign-off.
