# Bookshelf hover and management layout

The shelf now groups batch deletion and removed books to the right of the status/search/sort toolbar. Selection controls appear only in batch mode. Completing selection remains available when the last book on a page disappears. Existing removal, restore and permanent deletion handlers are preserved.

Reading books have a small paper-colored badge in the cover's upper-left corner. Batch selection stays in the upper-right. Narrow windows use fewer columns so these controls do not collide.

## Reference and behavior

Inspected the actual delivered JavaScript and CSS of [Atharva's Shelf](https://read.atharvashah.com/), including `main-WEFrNXY5.js` and `util-dE9OoJVL.css`:

- Spine hover raises a book 14px with a spring-like 350ms transition.
- Covers use 900px perspective; horizontal pointer position produces ±8° rotation and vertical position ±6° rotation.
- A diagonal 115° soft-light reflection moves with the horizontal pointer, with an 18% fade on either side.

Our implementation measures a stationary wrapper, clamps pointer values, updates CSS variables once per animation frame and cancels pending frames on leave, cancellation or unmount. It resets smoothly and supports genuine cover images and text fallbacks. Reduced-motion preference cancels animated transitions while retaining direct mouse-controlled rotations, lift and reflection, matching the reference behavior. Touch pointers do not initiate tilt. Keyboard detail opening and focus indication remain available.

## Verification

- `npm run build:cloudflare`: static build passed.
- `npm run typecheck`: passed.
- All 28 Vitest files / 167 distinct tests passed, run in two groups using `--pool=forks` after the default Windows test runner stalled: `run tests/integration/cloudflare` and `run --exclude 'tests/integration/cloudflare/**'`. The first path filter also matched the shared client/config files, which were covered in both groups.
- `node tests/browser/bookshelf/bookshelf-hover-browser.mjs`: real Chrome/local Worker/D1; new badge and toolbar assertions failed before implementation, then passed. Verified 1366/1440px toolbar alignment, batch-only selection controls, reading-only badge, spine lift, both tilt axes, moving reflection, reset, selection separation at 375/700/701/750/800/801px, keyboard details, reduced motion and touch fallback. No page errors.
- `node tests/browser/bookshelf/bookshelf-bulk-browser.mjs`: passed page selection, cancellation, permanent batch and individual deletion, removed-book navigation, in-reading priority, matching spine/cover order, selected import status and preservation of existing state.
- `node tests/browser/bookshelf/bookshelf-spines-browser.mjs`: passed 24-book scrolling, title layout, keyboard/details, stable styles after sorting and empty shelf.

Screenshots were inspected from isolated local test data, including the resting toolbar, selection mode and tilted image cover. Test cover requests used a local SVG fixture; production cover handling is unchanged.

Independent review identified badge/selection overlap in narrow windows. A browser regression reproduced it, and the responsive column adjustment passed that regression. No further important findings remained.

This update has no new database migrations. Deploy the latest `cloudflare-rebuild` revision with the existing Cloudflare build/deploy configuration.
