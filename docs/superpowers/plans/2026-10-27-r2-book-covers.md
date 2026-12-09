# R2 book covers implementation plan

> **For agentic workers:** Use superpowers:executing-plans in this managed checkout. Track steps below; no .git initialization or worktree creation.

**Goal:** Persist book covers to existing private R2, backfill existing books with one click and manage/delete assets in admin.
**Architecture:** Per-entry D1 asset registry and cleanup outbox; guarded R2 downloads; authenticated same-origin image endpoint. SQL triggers queue new/changed entries and cleanup removed entries. Existing ten-minute cron plus explicit bounded batch endpoint processes jobs. Saved shelf/recent items carry a server-derived localCoverUrl; metadata input remains unchanged. Admin tab lists assets and invokes confirmation-protected deletion/retry and one-click persisted queue.
**Tech stack:** Workers, D1 SQLite, R2, React, existing Vitest/Miniflare/Playwright.
**Spec:** docs/superpowers/specs/2026-10-27-r2-book-covers-design.md (approved; further step confirmations waived).

## Global constraints

Reuse READER_FILES, covers/ prefix, private access; no public bucket. Preserve reading timing, PC paper layout and existing metadata. 2 MiB per image; validate allowed redirects, MIME and magic, forbid SVG/HTML; bounded time/concurrency. Admin deletion never deletes reading data. Deleted source remains suppressed until explicit restore or genuine source change. 20/page, aligned action columns and 44px controls. One-click ISBN matching uses free Open Library only. Main stays 6e13b3e682484be251d2300a55167f98466864e2; branch base a12dc50d2835da9585531c22536a86dde5e64b21.

## Review focus

- Delete during download must never publish resurrected data; CAS ownership plus cleanup outbox.
- Identical external source in different accounts remains independently deletable and inaccessible across accounts.
- Background migrations must not rerun paid lookups, retry forever, or fetch private hosts via redirects.
- Removing entries/users/books must revoke image reads and enqueue object cleanup.
- List/search pagination and busy/errors must survive navigation, logout and viewport changes.

### Task 1: Storage and guarded downloads
Files: cloudflare/migrations/0013_book_covers.sql, src/server/cloudflare/book-covers/{download,store}.ts, tests/integration/cloudflare/book-covers.test.ts.
- [x] Write failing tests for allowlist/size/magic, storage reuse, source changes, delete races and cleanup.
- [x] Add per-entry registry, queue/cleanup triggers and bounded state transitions. fetchCover(source) validates every redirect and bytes; saveCover(env,id) leases a generation, conditionally publishes and cleans losers.
- [x] Verify unit/Miniflare tests.

### Task 2: Image routes, migration and display
Files: book-covers/router.ts, worker.ts, router.ts, shelf-store.ts, reader-state-store.ts, bookshelf cover-url.ts, BookCard.tsx, RecentReading.tsx, types.
- [x] Test own/admin GET, anonymous/foreign rejection, POST origin checks, all existing source forms and private-cache headers.
- [x] Add bounded job processing and admin one-click enqueue/match; cron handles residual jobs with retry delay.
- [x] Return localCoverUrl from saved shelf/recent results and prefer it even when null. Preserve original metadata for editing; coverless/failed/deleted entries show text.
- [x] Verify legacy shelf/ISBN/recent and new image integration tests.

### Task 3: Admin management
Files: AdminCovers.tsx, AdminUsers.tsx, admin.css, book-covers admin types; tests/book-covers-browser.mjs.
- [x] Add Covers tab with paginated searchable rows, stats, thumbnails, bytes, state, retry/delete and confirmed restore.
- [x] One-click queues all eligible existing covers, processes bounded requests while visible; cron continues afterward. Show successes, failures, queued and deleted counts.
- [x] Test keyboard/touch sizes, delete confirmation, long names and four viewport widths; preserve account/book/EPUB tabs.

### Task 4: Review and delivery
- [x] Typecheck, full unit suite, targeted real Worker and cover browser regressions, production build.
- [x] Independent review, resolve material findings and repeat affected checks.
- [ ] Guarded upload to cloudflare-rebuild, confirm additive migration/deploy, read-only live and asset hash checks.
- [ ] Record delivery, describe button location and completion/failed behavior candidly.
