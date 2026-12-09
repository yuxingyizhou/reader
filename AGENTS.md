<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## UI / UX rules

- Avoid redundant secondary labels, subtitles, taglines, decorative descriptions and eyebrow text. Let hierarchy, spacing, grouping and controls explain the interface.
- Do not add English kicker text above Chinese headings. The product brand's romanization may remain.
- Give a view one clear primary heading; do not repeat its meaning in card labels and helper copy.
- Keep text that communicates destructive consequences, privacy or permissions, synchronization/offline state, unsaved changes, recovery, errors or non-obvious constraints (including reading time rules).
- Prefer direct labels such as “继续阅读”. Make an object or row a semantic link/button when it has one clear action; avoid nested interactive controls and redundant CTAs.
- Use whitespace and typography before adding bordered rounded cards. Library is flat, rooms atmospheric, reading focused and admin functional.
- Reuse semantic tokens from src/styles/design-tokens.css for UI colors, radii, shadows and type sizes. Do not invent near-duplicate values. Book cover artwork, 3D/amber materials and EPUB paper/content have independent palettes and must retain their visual meaning.
- Reading navigation may recede only if return, account and session controls remain accessible. Preserve draft/exit guards, timing rules and fullscreen/touch behavior.
- Review every new visible sentence: if removing it does not reduce comprehension, safety or recoverability, remove it.

### UI review checklist

Check for repeated kicker/heading/subtitle/CTA meanings, needless normal-state warnings, invisible navigation, nested buttons, new hardcoded UI colors or radii, and redundant cards. Verify keyboard focus, touch targets, night theme, overflow and private data boundaries before publishing.

Test the changed controls and any workflows they affect with realistic data and input methods. Check how lists and pickers behave on desktop and narrow screens as their contents grow.
