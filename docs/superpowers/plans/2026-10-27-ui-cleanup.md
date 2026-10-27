# UI simplification implementation plan
> Use superpowers:executing-plans inline, one fresh final reviewer. User requested direct completion against attached reference; reuse existing approved platform and publishing workflow.
**Goal:** Reduce repeated UI chrome/copy while keeping actions discoverable and data protected.
**Architecture:** Existing components and protocols; additive semantic tokens, stateful view controls; no new dependency.
**Spec:** docs/superpowers/specs/2026-10-27-ui-cleanup-design.md
## Constraints
10-minute rule, per-book sessions, private uploads/annotations, deletion confirmation, guarded navigation, PC fullscreen paper geometry retained. Managed checkout without .git; no initialization or deletion. Baseline52e281d9; main6e13b3e6.
## Review Focus
- Hidden navigation must leave all exit/account actions accessible and preserve failed drafts.
- Mutually exclusive views preserve filter/sort/page and bulk capabilities without hidden duplicate controls.
- Recent links retain exact private file hash; no extra cross-account metadata.
- Presence and room object buttons have keyboard semantics, outside/Escape close and no nested controls.
- Mode tokens respect night reading and do not recolor scene/book/amber artwork.
## Tasks
- [x] 1 Write real-browser regressions for search/view/returning home/presence/chrome; watch RED; add backend ISBN test RED. Then implement library and recent rows, guards unchanged.
- [x] 2 Simplify room cards/home/presence and reader chrome/help, keeping recovery and prompts; targeted GREEN.
- [x] 3 Copy/AGENTS/tokens visual cleanup, inspect PC/tablet/night screenshots and original paper geometry.
- [ ] 4 Full tests/build, targeted browser flows, one final independent review and fixes; protected upload and read-only production checks.
