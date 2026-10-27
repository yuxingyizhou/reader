# Room entrance and book list implementation plan
> Use superpowers:executing-plans inline; one final fresh reviewer. User directs list/interaction priority. Managed checkout; no .git initialization.
**Goal:** Give room entry an accurate static preview and clear same-page book selection before live3D.
**Spec:** docs/superpowers/specs/2026-10-27-room-entry-lists-design.md
**Architecture:** RoomPoster assets, existing RoomPicker/BookPicker, explicit join success in useReading.open; no service protocol changes.
**Constraints:** Preserve private/public boundary,10minutes/perbook, existing confirmation/draft guards. Baselinefee97b60/main6e13b3e6. No zoom/new3Dplay.
## Review Focus
- Failed joins preserve list/draft/search; successful join only hides preview after actual snapshot.
- Async searches/room/account changes do not leak stale results or duplicate actions.
- BookPicker shared by Discussion; no unintended reading timer/publish.
- Static preview has no fake live occupants; fullness/room capacity revalidated by existing server join.
- Keyboard focus, touch and constrained landscape height keep list/actions usable.
## Tasks
- [x]1 RoomPoster assets/component and list regression RED; actual static room screenshots; no initial WebGL.
- [x]2 BookPicker real row list with busy/empty/error/retry/clear/paging/manual form and keyboard; Vite browser RED→GREEN.
- [x]3 Inline room preview/picker flow, guarded room switch and explicit success/failure; isolated Worker RED→GREEN.
- [x]4 Visual PC/tablet, timing/private/session/Discussion regressions; full tests/build, final review, protected upload and readonly verification.

## Verification and review
51 files /318 unit tests, typecheck and Cloudflare production build passed. Browser coverage includes row keyboard/search/paging/manual add, invitation metadata retry and full-room reload, pending navigation, full-room draft preservation, takeover, real touch landscape/portrait, Discussion isolation, room/reader mode and private-session guards. Existing reader full controls/tablet annotation/admin/record checks passed. Single final review found three Important issues; all reproduced RED and fixed GREEN. No dependency or schema changes; static assets are actual 1/2/6-room renders under100KB each. Protected branch upload and production comparison follow.

Production delivery verified after repository reconnection/dashboard command correction:43JS/CSS/poster assets match verified local hashes; read-only pages/health/readiness/private unauthenticated access pass.
