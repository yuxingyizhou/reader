# Books, notes and Cloudflare implementation plan

> **For agentic workers:** Use superpowers:executing-plans inline. Steps use checkboxes.

**Goal:** Deliver the approved real-book reading flow, private notes, five-hour visible amber, 3+1 anonymous discussion, account UI, natural audio and Cloudflare-ready deployment.
**Architecture:** Extend the existing Supabase authoritative visit ledger with book links and owner-only notes; new private discussion storage is accessible only through anonymous-output RPC. Keep Next.js and run its output on Cloudflare Workers through OpenNext.
**Tech Stack:** Existing pinned Next/React/Three/Supabase; OpenNext and Wrangler.
**Spec:** docs/superpowers/specs/2026-09-29-books-notes-cloudflare-design.md

## Global constraints
- PC, about ten readers, no payments. Existing confirmed time and room authorization remain authoritative.
- Per user per book amber at 18000 confirmed seconds; one amber/book, associated private notes.
- Every ended visit is a private record; normal ending requires user-written note; abnormal endings are pending notes.
- Three summary slots and one later-reflection slot/book/user; editing or hiding cannot reopen a slot.
- Preserve data and original Nuxt workspace; no administrator credentials in browser/repository.

## Review focus
- Retry after transaction ACK loss must not create a second note or credit time twice (Task 1).
- Book selection cannot change a resumed visit or attribute unrelated historical time (Task 1/2).
- Discussion must not disclose author UUID/email/private notes, including hidden posts (Task 1/4).
- Auth changes invalidate in-flight book/history requests and discussion ownership state (Task 2/3/4).
- Missing migration, failed audio load, WebGL loss and Worker runtime errors require visible recovery (Tasks 2/4/5/6).

## Task 1: Authoritative book and journal RPC
Files: legacy/supabase/migrations/202609290002_books_notes.sql; tests/integration/legacy/books.test.ts; tests/db-harness.ts.
Interfaces: catalog_books(query,offset), add_book(title,author), join_book_session(room,client,book,invite,takeover), save_reading_note(visit,body), finish_book_session(visit,epoch,seq,body), my_book_shelf(), my_reading_history(book,offset), discussion_list(book,offset), publish_summary(book,body,kind), edit_summary(post,body,withdraw), books_service_ready(). All RPC use auth.uid.
- [x] Write tests for dedup, validation, immutable book, notes/finish retry, owner isolation, pending records, 18000 boundary, 3+1/other-book/edit/withdraw/private returned fields and repeated migration.
- [x] Run new tests RED, add migration, run GREEN and all original database tests.

## Task 2: Book reading lifecycle and shelf
Files: src/lib/types.ts, src/lib/books.ts, src/lib/use-reading.ts, src/components/bookshelf/BookPicker.tsx, JournalPanel.tsx, Amber.tsx, ReadingApp.tsx; src/app/globals.css.
Interfaces: Book {id,title,author}; ShelfBook {book,seconds,amberCreatedAt}; JournalEntry {id,book,startedAt,endedAt,seconds,note}; Reading hook open accepts optional book and finish(body) handles transactional note ending through controller transport.
- [x] Implement RPC types/error states, book picker before new join, restore saved/active book server-side.
- [x] Implement paused ending note form and preserved drafts; same-visit retry; shelf/history editing and visible amber progress/interactive detail.
- [x] Browser check selecting a real book, rest/end/note and reload using RPC fixture; meaningful private lifecycle tests.

## Task 3: Visible accounts
Files: src/components/account/AccountDialog.tsx, ReadingApp.tsx, src/app/auth/callback/route.ts.
- [x] Provide visible login/signup independently of SMTP flag; flag gates mail operations with concrete configuration message.
- [x] Implement validated signup upgrade, verified password setup, password login, recovery, account/logout states and active-visit guard. Never infer verified status from email alone.
- [x] Check signed-in/unverified/error and callback states in browser; document SMTP and backend-created accounts.

## Task 4: Anonymous discussion
Files: src/components/discussion/DiscussionApp.tsx, src/app/discussion/page.tsx, src/lib/books.ts.
- [x] Add separate book discussion route, paginated anonymous list, mine edit/withdraw and 3+1 slot status; keep notes private unless explicitly submitted as new public text.
- [x] Browser check first three summaries, extra reflection, fifth rejection and identity change invalidation; SQL tests enforce same rules.

## Task 5: Audio
Files: public/audio/*, src/lib/audio.ts, src/components/SoundControls.tsx, docs/audio-sources.md.
- [x] Source licensed rain/page assets; keep author/source/license.
- [x] Decode/cache real recording, crossfade looping rain, filtered soft noise, volume ramp, master mute and close/dispose; avoid autoplay and audio switching race.
- [x] Browser verify audio outputs/volume/mute/resource release and provide sample for actual subjective listening.

## Task 6: Cloudflare
Files: package.json/lock, open-next.config.ts, wrangler.jsonc, .gitignore, public/_headers, docs/cloudflare.md.
- [x] Install pinned verified adapter/CLI, configure Worker/assets without extra database or R2 requirement.
- [x] Build Next and OpenNext, dry run compressed upload size, preview real Worker runtime and test health/callback/discussion routing; resolve errors.
- [x] Write GitHub import, build/runtime variables, SQL, SMTP and exact callback operations.

## Task 7: Verification, review and upload
- [x] Run relevant tests/typecheck/build/browser once final changes settle; fresh independent whole-change review and fix material issues with tests.
- [x] Prepare fast-forward GitHub API source upload excluding env/build/artifacts; preserve remote files and verify hashes.
- [x] Report implemented behavior/evidence, platform steps still requiring user account, and no false Cloudflare publish/10-reader claim.

## Execution rulings
2026-09-29: User's “做” authorizes implementation of the reviewed concrete design. Continue inline without another approval round. Existing mekuru is a separate project directory with no local Git checkout; reuse it, preserve artifacts and upload through previously authorized GitHub API path. Save ledger under docs/research/v2/progress.md. Remote publish occurs only through existing usable user authorization/platform access; lack of account access is a delivery condition, not a reason to stop local implementation.

## 最终验证边界
上述复选项的代码、文档及本地检查完成；不把本地 Auth fixture 当作实际邮箱验证。SMTP 邮件送达、开放注册、恢复密码、远端 SQL2 和十人长测待平台配置后执行。GitHub 上传最终结果见提交/回执；Cloudflare 构建和本地 Worker 已验收，未登录平台，正式发布由用户控制台完成。
