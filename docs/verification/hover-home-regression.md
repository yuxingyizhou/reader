# Hover and idle-home regression fixes

## Reproduced causes

The user's browser reported `[true,true,true]` for hover, fine pointer and reduced motion. A read-only Chrome probe downloaded production CSS and JavaScript from `https://read.yuxingyizhou.top/bookshelf`, intercepted every API request and supplied a browser-only fixture book. With normal motion it measured a 14px spine lift, both cover rotation axes and moving reflection. With reduced motion it measured no lift, no rotation variables and no moving reflection. The application had explicitly disabled all three effects, unlike the reference, which removes transition durations while preserving pointer-driven transforms.

The fix preserves the same direct mouse feedback in both preferences, removes transition durations when reduced motion is requested, and continues to ignore touch tilt. Spine hover transition selectors also take precedence over the site's generic `button:hover` transition.

The idle-home issue was reproduced with a real local Worker, D1 and Chrome: an expired/ended `active-reading-room` cache unconditionally triggered a join without a book; `BOOK_REQUIRED` opened the picker and left the old cache, repeating after every reload. Startup now validates that cache against the server's live reading context. No live context, malformed cache or a different room clears the old hint and leaves home idle. Only actual live reading resumes automatically. Manual start and invitation links retain their explicit selection flow. A visit ending between context lookup and resume clears the hint without opening another picker.

Startup captures both identity and open versions. A delayed context or error cannot overwrite an account switch, manual start or clear action. An independent review identified this race; the browser reproduced cache deletion after a delayed null result, and the final guard passed that regression.

## Validation

- Cloudflare static build and TypeScript checks passed.
- `node tests/browser/bookshelf/bookshelf-hover-browser.mjs`: passed normal and reduced-motion pointer tilt/reflection/lift, zero transitions under reduced motion, reset, touch fallback, keyboard/detail interaction, management layout and selection separation. The reduced-motion regression failed before the fix.
- `node tests/browser/rooms/reading-home-browser.mjs`: passed stale cache cleanup, idle refresh, manual book selection, same-visit recovery, server-ended reading, expiry between lookup/resume and delayed lookup during manual start. The stale-cache and delayed-result assertions each failed before their corresponding fix.
- 30 related Vitest checks passed across `controller`, `client-boundaries`, `cloudflare-client`, and `cloudflare/reading` using the forks pool.

No database migration or server-side reading threshold change is required. The deployed frontend must be updated for the user's existing browser preferences to receive the fix.
