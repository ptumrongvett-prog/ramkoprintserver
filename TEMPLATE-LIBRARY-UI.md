# Template Library panel — UI plan

Scope: the **Design → Template library** block in the left rail
(`src/components/TemplateGallery.tsx`, styles in `src/App.css` §"Template library folders").
Design tokens come from the vendored Ramko UI kit (`src/styles/tokens.css`,
`src/styles/components.css` — byte-identical to `ramko-ui/styles/components.css`),
so **no new colors, radii or spacing values**: use `--space-*`, `--radius-*`,
`--color-*`, `--text-*` and the existing `.btn* / .badge / .chip / .card /
.empty / .skeleton / .menu` classes.

Constraint that drives everything: the rail is `minmax(260px, 300px)`
(`.workspace.three`), i.e. **~230px of usable content width**. Any row that
assumes desktop width will break here.

Themes: **Light** and **Brand** only. Verify both.

## Status

P0–P3 are shipped. Bulk multi-select is the one item deliberately deferred —
see "Deferred" at the end. Screenshots were taken by rendering the real
component at 232px in a headless Chrome harness; the harness is not committed.

---

## P0 — defects (shipped)

| # | Defect | Cause | Fix |
|---|---|---|---|
| 1 | Folder row: count badge, "Import here", chevron and "Rename" painted on top of each other | `.template-folder-head` was a single non-wrapping flex row. `.btn` is `white-space: nowrap` with no `flex-shrink: 0`, and `.folder-actions` had no basis, so at 230px every box was squeezed below its text width and the labels overflowed onto each other. `.folder-title` (`min-width: 0`) collapsed to zero, so the folder name vanished. | Head wraps: toggle takes `flex: 1 1 100%` (row 1), `.folder-actions` takes `flex: 1 1 100%` and wraps (row 2). Icon / badge / chevron are `flex: 0 0 auto`, title `flex: 1 1 auto` truncates with ellipsis, date moved into the actions row (`margin-right: auto`). |
| 2 | "New folder ⌐" — clipped label, and two controls both reading "New folder" | Not two buttons: an `input` (placeholder "New folder name") next to the "New folder" button. `.folder-create-row .input { flex: 1 }` left ~90px, clipping the placeholder. | Input gets the full row (`flex: 1 1 100%`), button wraps under it right-aligned; placeholder shortened to **"Folder name"** so it no longer echoes the button. |
| 3 | Stale copy "Import zip into a folder" / "Choose a zip in the browser picker…" | **Not a regression.** `57c752b` is in `main`, and the deployed bundle already serves "Import into a folder" / "Choose a label pack zip in the file picker". The screenshot came from a browser tab (or desktop build) holding the pre-`57c752b` JS. | None needed — hard-reload the tab. Hashed `/assets/*` are `immutable`, `index.html` is `no-cache`, so a reload always picks up the new bundle. |

Verified by rendering the row headless at 232px in both the deployed CSS and the
patched CSS (`before`/`after`) — the "before" reproduces the screenshot exactly.

---

## P1 — layout & hierarchy (shipped)

1. **One heading, not two competing ones.** `.library-eyebrow` "TEMPLATE LIBRARY"
   plus `<h2>` "My template folders" both read as titles, and the `h2`
   (`--text-h2`, 1.5rem) wraps to three lines in the rail. → Eyebrow dropped;
   one `h2` left. **Deviation from the plan:** it keeps the small uppercase
   caption style that `.templates h2` already gives every section in this rail
   ("STOCK TEMPLATES", "CUSTOM SIZE") rather than the proposed `--text-h3`,
   because a 19px mixed-case heading was the odd one out among its siblings.
   **S** — `TemplateGallery.tsx`, `App.css` (`.template-library-head h2`).
2. **Spacing scale.** `.template-library` uses `--space-3` padding with
   `--space-2/3` gaps everywhere, so nothing groups visually. → Card padding
   `--space-4`, `--space-5` between blocks, `--space-2` inside a block; convert
   the container to the kit's `.card` / `.card-head` / `.card-body`. **M** —
   `App.css` 500–566.
3. **One primary action.** "New folder" (`btn-outline`, full-width-ish) competes
   with the `btn-primary` import CTA. → Import stays the only filled button;
   "New folder" becomes `btn-ghost btn-sm` with a `+` glyph, or an inline
   affordance at the end of the folder list. **S** — `TemplateGallery.tsx`
   257–262.
4. **Helper text budget.** Two long muted paragraphs (`.hint` +
   `.folder-import-note`, `--text-caption` at `--color-text-muted`) sit above
   the list. → One line under the heading ("Imported label packs, saved in this
   browser."); move the "filename becomes the folder name" detail into the
   import button's `title`/tooltip or show it only while importing. **S** —
   `TemplateGallery.tsx` 254–256, 280.
5. **Row rhythm.** Folder rows are `--radius-md` cards inside a card
   (double borders). → Flatten to `.list-item`-style rows separated by
   `--color-border`, card border only on the container. **M** — `App.css`
   556–615.

## P2 — polish (shipped)

1. **Folder row v2**: name + count badge on line 1; date + a single `btn-icon`
   overflow menu (kit `.menu`: Import here / Rename / Delete) on hover or
   focus. Removes the 3-button wrap the P0 fix leaves behind. **M** —
   `TemplateGallery.tsx` 290–312, `App.css` `.folder-actions`.
2. **Empty states**: use the kit's `.empty` (icon + one line + one action)
   instead of the bare `.folder-empty` sentence, and add a library-level empty
   state when no folders exist at all. **S–M**.
3. **Hover / focus / active**: rows have no hover; the toggle has no visible
   focus ring. → `--color-surface-hover` on row hover, `--color-focus` ring via
   `:focus-visible`, `--color-accent-subtle` for the expanded row. **S** —
   `App.css`.
4. **Iconography**: replace the `▰` / `⌄` / `›` text glyphs with the inline
   16px SVGs already used in `DesignRibbon.tsx` (folder, chevron, upload).
   **M**.
5. **Busy state**: `importBusy` only swaps the CTA label. → `.btn-loading` on
   the CTA plus `.skeleton` rows in the target folder while parsing. **S–M**.

## P3 — aspirational (shipped, except bulk actions)

1. **Real thumbnails** — `previewSrcFromDoc` only finds embedded raster images;
   render a small canvas/SVG preview from the label doc so every card has a
   thumb. **L** — new `lib/renderThumb.ts` + `imported-template-card`.
2. **Drag-and-drop import** — drop a zip on a folder row or the panel;
   reuses `onImportBartenderZip`. **M**.
3. **Search / filter** — name search across folders, on top of the existing
   size chips. **M**.
4. **Grid vs list toggle** — kit `.segmented`, persisted per user. **M**.
5. **Bulk actions** — deferred, see below.

## Deferred

**Bulk multi-select (move/delete many templates).** Everything else in P3 is
presentation over data that already exists, but this one needs new persistence:
`templateLibrary.ts` has `deleteLibraryEntry` and no move-between-folders API at
all, and entries can be Controlled/checked-out via the relay, so a bulk mutation
has to decide what happens to locks and version history. That is a data-model
change, not a UI change, and multi-select in a 232px rail is awkward regardless
— a dedicated full-width library manager is the better home for it.
