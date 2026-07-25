# Super Application Creation

> **SAC** — John's cross-project playbook for building, verifying, and shipping web/desktop apps the way Ramko Track ships them.
> Distilled from Ramko Track + sibling projects (Control Cabinet Studio, A1Vision-Web, Stem Player, ClearScribe, WikiBrain, TikTok Reply Copilot, Brain, Cursor Offline Backup) + the App Creation / Editing MD folder (`md files/software-creation` + `software-editing`). Igus-specific docs deliberately excluded.

**How to use this:** it's a checklist-first operational guide, not a tutorial. Jump to the section you need, copy the commands, ship. Every "Worked" and "Pitfall" callout is a real thing that already bit us — trust them.

---

## Table of contents

1. [The 60-second ship loop](#1-the-60-second-ship-loop)
2. [Hosting & permanent URLs](#2-hosting--permanent-urls)
3. [Cache busting (so users see the new build)](#3-cache-busting)
4. [Git workflow](#4-git-workflow)
5. [Auth & seed users (never put passwords in docs)](#5-auth--seed-users)
6. [Canvas / Konva text pitfalls](#6-canvas--konva-text-pitfalls)
7. [OCR / Smart Scan](#7-ocr--smart-scan)
8. [Fonts](#8-fonts)
9. [Cloud serials, relay & Google Sheets audit](#9-cloud-serials-relay--google-sheets-audit)
10. [Verify before you claim done (smoke + Playwright)](#10-verify-before-you-claim-done)
11. [STATUS.md session logging](#11-statusmd-session-logging)
12. [Durable patterns from other apps](#12-durable-patterns-from-other-apps)
13. [Today's Ramko Track checklist replay](#13-todays-ramko-track-checklist-replay)
14. [From the App Creation / Editing MD folder](#14-from-the-app-creation--editing-md-folder)
15. [Source files mined](#15-source-files-mined)
16. [Ramko UI Defaults (full)](#16-ramko-ui-defaults-full)

---

## 1. The 60-second ship loop

The path John uses on every app: **develop locally until it works → commit + push → redeploy the permanent URL → verify live.**

```bash
cd ~/Documents/GitHub/<app>
npm run dev            # iterate until the change actually works
npm run smoke          # headless checks pass
git add -A && git commit -m "describe change" && git push   # backs up source
npm run deploy         # publishes the permanent public URL
```

- **Push alone does NOT update the live site.** It only backs up code on GitHub. You must run `npm run deploy` (or the project's deploy script) to refresh the public URL.
- **Verify order matters:** commit/push source *first*, then deploy the built artifact. (Control Cabinet Studio §7.)
- Docs-only changes: commit + push is enough — no deploy needed.
- **Greenfield tip (from BUILD playbook):** design briefly → ship one **thin vertical slice** end-to-end (data → API/UI → run path) before polishing architecture. Prefer working MVP over a perfect plan doc.

---

## 2. Hosting & permanent URLs

Two hosting shapes show up across John's apps. Pick per project; keep the URL stable.

### A. Firebase Hosting (Ramko Track)

Permanent UI at **https://a1-ramko-ai-agent.web.app** (alias `.firebaseapp.com`), GCP/Firebase project `a1-ramko-ai-agent` (`it@ramko.com`).

```bash
npm run build          # → dist/
npm run deploy         # = npm run deploy:web = build + firebase deploy --only hosting
```

Config lives in `firebase.json` (SPA rewrite: everything → `/index.html`) and `.firebaserc`.

> **Honest split (write this in every app's STATUS):** a permanent *UI* is not a permanent *backend*. Ramko's serials, Parts DB, audit, Sheet sync, and LAN network print still need `npm run relay` running on the Mac with a reachable Master URL + token. Publish the split so nobody assumes "the site is up" means "everything works remotely."

### B. Google Apps Script + GitHub Pages mirror (Control Cabinet Studio)

Same source, two targets: Apps Script (`script.google.com/macros/s/…/exec`, always-on, Mac off) and GitHub Pages (`user.github.io/<repo>/`, clean first-party `localStorage`).

```bash
npm run deploy:gas     # build:gas + clasp push -f + clasp deploy -i <FIXED_DEPLOYMENT_ID>
npm run deploy         # GITHUB_PAGES=1 build + gh-pages -d dist -b gh-pages
```

> **Worked:** pin `deploy:gas` to a **fixed deployment ID** so the share URL never changes between updates. Store the ID in `package.json` and an `INSTALL_LINK.txt`.

> **Pitfall (Apps Script only):** Google re-tokenizes served HTML and **corrupts inlined minified JS** (`SyntaxError: Unexpected token ')'`). Fix: embed the bundle as **base64** in `<script type="application/base64">` + a tiny decode-and-run loader. Base64 survives transit. Also: the sandboxed iframe can **block `localStorage`** — wrap all storage in a `safeStorage` probe that falls back to an in-memory `Map`, or first render throws and the screen goes blank. Add an on-screen error overlay because you can't read the sandbox console.

### Tunnels are temporary, not a product

`npm run web:tunnel` (Cloudflare quick tunnel → Vite) dies when the Mac sleeps and Chrome shows "deceptive site" warnings on `*.trycloudflare.com`. Use only for live-HMR demos. Prefer the permanent URL for sharing; for production use a company domain / named tunnel / Vercel.

---

## 3. Cache busting

So users actually see the new deploy instead of a stale bundle.

**Two mechanisms, use both:**

1. **`data-ui-version` on `<html>`** — bump it every meaningful UI ship. Ramko's is at `index.html` line 2:

```startLine:2:endLine:2:index.html
<html lang="en" data-theme="brand" data-ui="ramko" data-ui-version="11">
```

2. **No-cache headers on the HTML shell, immutable on hashed assets** (`firebase.json`):

- `/index.html` and `/` → `Cache-Control: no-cache, no-store, must-revalidate`
- `/assets/**` (content-hashed by Vite) → `public,max-age=31536000,immutable`

That combo means the browser always re-fetches the tiny HTML (which points at the new hashed JS/CSS), but caches the big fingerprinted assets forever.

> **Pitfall:** "UI changes not visible" is almost always a stale bundle. Hard-refresh (⌘⇧R). In dev, a stale Vite on the fixed port serves an old build — kill the port and re-run `npm run dev`, or `rm -rf node_modules/.vite`.

---

## 4. Git workflow

- **GitHub `main` is the single source of truth.** Not iCloud, not Google Drive, not the Cursor Files mirror. Before work: `git fetch origin && git pull`. After: commit + `git push origin main`. (A1Vision, WikiBrain, TrueScale all state this verbatim.)
- If offline copies drift, **GitHub wins** — re-clone or `git reset --hard origin/main` after stashing anything you still need. Don't hand-merge Drive/iCloud trees; that's what produced A1Vision's broken partial copy.
- **Live folder = `~/Documents/GitHub/<AppName>`.** Never `git init` on Drive/iCloud as source of truth — copy/rsync there first, then link. One-shot link playbook: §14 → *GitHub link any folder*.
- **John's day-to-day:** commit + push via **GitHub Desktop** (or `git`), then `npm run deploy`.
- **Never `git stash drop` / discard unpushed work** — label/serial/canvas work is painful to reconstruct. Commit WIP to a branch instead. (Ramko USER-GUIDE §8.)
- **Keep secrets out of git.** Ramko learned this the hard way: `server/relay.config.json`, `server/data/ramko-state.json{,.lock}` were `.gitignore`d but still tracked, so the relay token + live serial counters were pushed on every change. Fix was `git rm --cached` them. Audit `git ls-files` against `.gitignore` when secrets are involved.

---

## 5. Auth & seed users

Every John app that has a login uses a **client-side seed-user** model. Rules that keep it sane:

- **Never write real passwords into any Markdown / committed file.** Point to the seed array instead. Ramko's convention: "Default passwords live only in `SEED_USERS` in `src/lib/accessControl.ts` locally — ask John; not published in docs." Control Cabinet Studio keeps its shared credential in `src/components/Login.tsx` (change + redeploy).
- **`localStorage` users are per-origin.** `https://…web.app` and `http://localhost:1420` are **separate stores.** Rotating a password on prod does not change a local-dev login until that origin runs the reseed. This surprises people constantly — document it.
- **Versioned one-shot rotation beats hash-matching.** Ramko's first admin password change "looked deployed but login failed" because rotation only rewrote the hash if it matched a *known retired seed* — John's stored hash didn't match, so nothing applied. The fix (`ADMIN_PASSWORD_ROTATION`): when the station's stored rotation version is behind the constant, **force-set only the `admin` hash** to the current seed regardless of prior hash; leave other accounts intact. Bump the constant to push the next rotation.
- **Bump the storage key to force a reseed.** Ramko moved `ramko-track-users-v2` → `-v3` so stations holding stale admin records reseed on next load.
- **Always ship a "Forgot password — restore default accounts."** It wipes stored users and reseeds from `SEED_USERS` (locally-added accounts lost; templates + history untouched). No console commands for the user.
- Passwords accept **words or numbers** (4–64 chars, symbols/spaces-inside OK) — don't force digits-only.

> **Pitfall:** don't confuse "hash didn't match a retired seed" with "user typed the wrong password." The rotation path must be able to overwrite an *unknown* hash, or a station that already diverged never gets the update.

---

## 6. Canvas / Konva text pitfalls

Hard-won from Ramko's label editor (Konva + React).

- **Last character clipped (`INPUT`→`INPU`, `WORDS`→`WORD`).** Root cause: text was measured at 100px, then scaled to paint size; glyph rounding made the measured box too narrow, and a **fixed Konva `width` hard-clips overflow.** Fix: **measure at the real paint size**, and give single-line text **no fixed width** at all. (Commit `47f8d98`.)
  - Don't chase the wrong theory first — the missing "t" looked like an OCR/box-width bug; it was Konva fixed-width truncation from scaled font metrics.
- **Full-bleed border stealing hits.** A label border rect drawn on top intercepted clicks so barcodes couldn't be selected/resized (inspector said "Editing Box"). Fix: draw the border **behind** content and set `listening={false}` until it's explicitly selected from Layers.
- **Sparse text un-draggable.** Glyph-only hit targets mean empty width steals clicks. Give text a **full-box invisible hit rect** so all of it is grabbable; use a **tight hit box** for sparse text so empty width doesn't steal *other* clicks.
- **Inline editor blocking drags.** A floating editor that opened on single-click blocked dragging other objects. Make the on-canvas editor **double-click only**; Escape closes; ensure the Delete key still works while the editor is focused.
- **Transformer aspect ratio.** QR / DataMatrix use `keepRatio` on the Transformer; linear barcodes stretch width freely. Commit w/h in mm on `onTransformEnd`.
- **Multi-select must fan out to every selected object.** "2 selected" was single-select in disguise — the inspector wrote only to the last-clicked object. Every control (bold, font, size, text, stroke, position…) must broadcast to the whole selection in **one `setDoc`** so it's a **single undo step**. Properties travel only where they belong (a `value`/date `format` stays inside its own kind so editing text can't overwrite a co-selected barcode). Show "Mixed" placeholders / indeterminate checkboxes when selected values disagree. (`b68f510` / `8b62727`, pure helpers in `src/lib/multiEdit.ts`.)

> **Export caveat:** Ramko's PNG/PDF export still squeezes overflowing runs via `maxWidth` (characters kept, can look condensed). The canvas single-line clip is fixed; export squeeze is left on purpose. Keep the render paths consistent (`exportLabel.ts` for PNG/PDF, `zpl.ts`/`tspl.ts` for printers).

### Big-image canvas sharpness (Control Cabinet Studio)

When a stage is laid out at **natural pixel size** then fit/zoomed with `transform: scale(fit × zoom)` (not `width:100%` + scale, which downscales-then-upscales and looks soft), fixed `2px` borders and small label fonts become hairlines at Fit. Fix: set a `--photo-ui-scale = 1/(fit×zoom)` CSS var on the stage and counter-scale overlay chrome + SVG stroke widths so boxes/labels/wires stay screen-readable at any zoom. Keep hotspot coordinates image-relative (% of image) so same-aspect swaps stay aligned.

---

## 7. OCR / Smart Scan

Ramko's `ScanDialog` + `src/lib/scan.ts` two-stage pipeline, plus the tokenizing rules verified today.

- **Two-stage decode:** first try to actually decode the symbol with **ZXing** (`@zxing/library`: Code128, QR, EAN/UPC, DataMatrix, PDF417, ITF…). **If it can't decode, OCR the human-readable digits underneath** with `tesseract.js` and fill the value anyway. Badge the result ("Decoded barcode" vs "Read digits (OCR)"), show confidence, keep the value editable with alternative OCR readings as chips.
- **Lazy-load both libraries** on first scan so the initial bundle is unchanged (ZXing splits into its own ~415 KB chunk). `tesseract.js` fetches its worker/wasm/English model from a CDN on first OCR → **decode works offline, OCR fallback needs internet the first time.**
- **One word = one asset.** Select-all → OCR tokenizes by whitespace so each word becomes its own checklist item / placed asset. **A barcode stays one asset** (never split). Verified today: source `HELLO BIG WORLD` → checklist `["HELLO","BIG","WORLD"]`, each its own asset.
- **Bulk kind on checked rows.** Changing Text/Barcode on any checked OCR row updates **all checked rows** (value edits stay per-row). Verified today: three checked rows → `["barcode","barcode","barcode"]`.
- Wire Scan buttons into the inspector's barcode-data input (also sets detected symbology) and every text/number field in the print form. Add "Convert image (OCR)…" to reuse the same checklist for a selected/clipboard image.

---

## 8. Fonts

- **Use a real font picker with live per-row previews**, not a native `<select>`. A browser paints every `<option>` in the system UI font, so a grouped catalog still reads as one long list of look-alike names. Ramko's `FontPicker` (`src/components/FontPicker.tsx`) renders each row in its own typeface (like Google Docs / Figma), with type-to-filter, sticky Sans/Serif/Mono/Display headers, a check on the current font, and the closed control showing the active face. Full keyboard support (↑/↓, Home/End, Enter, Esc, Tab-trap), `combobox`/`listbox`/`option` roles, `position: fixed` popup that flips above when there's no room and clamps on-screen.
- **Prefer web-safe / OS-installed faces; don't download webfonts** so offline design and print stay byte-identical. Keep a **single source of truth** for the catalog (`FONT_FAMILY_GROUPS`) and derive flat lists + maps from it, so a family can't appear in the list but be missing from a group.
- **OS-specific faces caveat:** Windows-only faces (Calibri, Cambria, Consolas, Franklin Gothic, Segoe UI) fall back to their nearest sibling on macOS — a Mac shows ~22 of 29 visually-distinct faces; a Windows station resolves more. Keep the system-UI default.

---

## 9. Cloud serials, relay & Google Sheets audit

Ramko's shared-state layer. Reusable pattern: **single-writer for anything that must never duplicate; block rather than fall back.**

### Never-repeat serials

- **Cloud (Firestore) path (preferred, no Mac):** Controlled-template serials allocate from Firestore in `a1-ramko-ai-agent` (`src/lib/cloudSerials.ts`). Allocate is a **Firestore transaction** (read → reserve → write) so two browsers can't get the same block; an append-only `serialAllocations` ledger records every grant.
- **LAN relay path:** `npm run relay` serves one central `server/data/ramko-state.json`. Race-safe allocation = single-writer mutex + temp-file/fsync/rename atomic writes + a lock file, persist awaited before reply.
- **The rule that matters:** if the authority (cloud or relay) is unreachable, Controlled print is **blocked** — it **never falls back to a local counter.** A duplicate barcode is worse than a stopped job. `npm run test:relay` fires 50 parallel allocations and asserts the union is unique and contiguous.
- Local (non-Controlled) serials use a durable localStorage counter (`ramko-track-serial-counters-v1`) that never re-issues after print.

### Relay + secrets

- One relay owns one state file (lock file enforces it). Don't run two relays on the same state file. `npm run relay -- --force` only if a crashed relay left a stale lock.
- **Relay token** lives only in gitignored `server/relay.config.json` (or `RAMKO_RELAY_TOKEN` / `--token`). Set it **before** any public tunnel so `/parts*` returns 401 without `Authorization: Bearer …`. Never publish tokens.
- Parts DB / audit live only on the relay host, not in the static bundle.

### Google Sheets audit/backup (off-Mac, searchable)

- Durable print/login log in a Google Sheet (Ramko's **MasterDataBaseGH → PrintTrace / Users / README_TRACE**). One row per event; **passwords/PINs are never written.**
- Two feed paths: **Mac relay** (`server/sheets-sync.mjs` + `sheetsSync.enabled`, uses `gcloud` as `it@ramko.com`, no SPA client ID needed) or **browser** (`src/lib/googleSheetsAudit.ts`, GIS OAuth token client, id-deduped append, queues offline).
- **Serials never come from Sheets** — Sheets is backup/visibility only; allocation stays single-writer on the relay/cloud.
- Optional per-event **AES-256-GCM** encryption at rest when `auditKey`/`AUDIT_KEY` set; soft size limit alerts, never auto-deletes.

> **Manual step that can't be scripted:** creating a standard **Web OAuth client ID** is Console-only (no API). Everything else (enabling Sheets/Drive APIs, consent branding) can be pre-done. Ship a "Connect requires setup" hint + `npm run set-google-client-id -- <id>` (writes to gitignored `.env`, rejects a pasted secret) rather than a dead button.

---

## 10. Verify before you claim done

**Never say "done" or "deployed" without a runtime check.** Deploy only *after* verify.

- **Headless smoke first:** `npm run smoke` (Ramko: `tsx scripts/smoke-test.mts`) for pure-logic assertions.
- **Playwright for UI behavior:** Ramko proved today's fan-out with `scripts/verify-multiselect-inspector.mts` (Bold/Font/Size/Text all land on both objects, single-select unchanged); OCR word-split + kind-bulk have their own verifiers with screenshots + a `RESULTS.txt` ("ALL PASS"). Control Cabinet Studio has a whole `e2e-*.mjs` suite (packed artifact, mobile touch, live URL, persistence-after-reload).
- **Save proof artifacts.** Screenshots + a `RESULTS.txt` under `scripts/artifacts/<feature>/` so a claim is auditable later.
- Playwright needs Chromium once: `PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright npx playwright install chromium`, then prefix runs with the same var.
- **Don't ship speculative fixes.** Stem Player's rule: before rewriting the seek/audio path, confirm it isn't a launch/OOM issue (grew `error.log`? `.ips` report? reproduce with a detached launch). Get runtime proof first.
- **Anti-loop (FIX-CHECKLIST):** max **3 diagnosis rounds**, then write a fix. Reading the same file forever is failure. Never claim "fixed" unless you **wrote an edit** and can explain why it works. If code looks correct but the app doesn't work → check **environment** first (`file://`, stale cache, missing server). Details in §14.

---

## 11. STATUS.md session logging

Ramko's `STATUS.md` is the source of truth for *what's done, what's missing, and how to run.* Keep this shape:

- **Header table:** app, goal, local path, GitHub, links to USER-GUIDE / PLAN / CHANGELOG, date, "Leaving off" (what's unfinished), accountability model.
- **Dated session log with two honest buckets:**
  - **Worked (shipped / verified)** — each item with the commit hash and the one-line root cause + fix.
  - **Didn't work / false starts / caveats** — the wrong theories, the misreads, the things left on purpose. This is the highest-value part; it stops the next session from repeating a dead end.
- **Living reference sections:** how to run, dev gotchas table (symptom → fix), known-issues table, phase map, "suggested first commands next session," and a one-line handoff.
- **CHANGELOG.md** is the by-date "what shipped" (Added/Changed/Fixed/Notes per entry); STATUS links into it.
- **Passwords/tokens never appear** — point to the seed/config.

> Format the "worked / didn't" as literal buckets. Example from 2026-07-25: *Worked* — Konva last-char clip (`47f8d98`), FontPicker 29 faces (`632cbfa`), admin versioned rotation (`028d64f`), OCR per-word (`b3cab4b`), kind-bulk (`730de1c`), canvas multi-select (`b68f510`). *Didn't* — first admin rotation only rewrote a matching hash so login failed; misread "select all → bold" as OCR bulk when the real ask was canvas multi-select; blamed OCR for the missing "t" when it was Konva fixed-width.

---

## 12. Durable patterns from other apps

Credited so you know where to look for the full version.

- **Source-of-truth discipline** *(A1Vision-Web, WikiBrain, TrueScale)* — a short `SOURCE_OF_TRUTH.md` at repo root that says "GitHub `main` wins; re-clone if the mirror drifts." Cheap insurance against multi-machine drift.
- **Rebuild-from-one-prompt spec** *(A1Vision `A1Vision_AI_CONTEXT.md`)* — a single doc containing everything to rebuild the app: stack, deps with versions, file map with per-file responsibility, UI layout ASCII, architecture. "Give this to any AI and say Build this app."
- **`safeStorage` wrapper** *(Control Cabinet Studio)* — probe `localStorage` once, fall back to in-memory `Map` if it throws. Mandatory for anything that might run in a sandboxed iframe.
- **On-screen error overlay** *(Control Cabinet Studio)* — when you can't reach the console (sandbox, packaged app), render startup errors in red on the page. It's how Bug 2 was even found.
- **Launcher owns the process, not the Terminal** *(Stem Player)* — a `.app` that `exec`s the interpreter, so closing a Terminal window can't SIGKILL the GUI. Diagnose "it crashed" as launch/OOM before touching feature code. Free big model/tensor RAM after use (`del` + `empty_cache()` + `gc.collect()`); RAM-preflight before loading huge inputs and show "Too large" instead of a silent kill.
- **Copy-on-write for big buffers** *(Stem Player)* — don't eagerly clone multi-GB data "just in case"; share until a mutation needs a private copy. Two eager copies of a 1-hour multitrack = ~15 GB = jetsam SIGKILL (exit 137).
- **Manual-review safety boundary** *(TikTok Reply Copilot)* — for anything touching a platform's ToS, keep the risky action in the user's hands (copy-only, no auto-post), flag prompt-injection/abuse before hitting the AI provider, keep API keys server-side only (`.env.local`, gitignored), and warn against deploying an AI key without auth in front.
- **Local-first with optional cloud** *(WikiBrain, Ramko)* — works fully offline/local, with an opt-in online/shared layer. Overlay stores where "saved copies win on match."
- **Honesty notes section** *(Brain)* — explicitly state what's real vs modeled/heuristic, and measure "smarter" as held-out task scores, not vibes. Don't overclaim in docs.
- **Cross-platform parity, no leakage** *(ClearScribe)* — same features on macOS + Windows; platform packages never include the other OS's binaries/metadata. Ship offline-by-default; network calls are opt-in and named.
- **Incremental backup direction is explicit** *(Cursor Offline Backup)* — rsync source→destination, never `--delete` unless deliberately chosen; log per-day; schedule via LaunchAgent.
- **Design system as tokens** *(RAMKO-UI-DEFAULTS)* — see next.

### Ramko UI standard (design system)

Every new Ramko app copies `styles/tokens.css` and follows `RAMKO-UI-DEFAULTS.md`. Short reminder: Light + Brand (default) themes; all color/spacing/type/radius from tokens; no hardcoded hex; status colors for state only. **Full document (verbatim) is in [§16 Ramko UI Defaults (full)](#16-ramko-ui-defaults-full)** — edit `RAMKO-UI-DEFAULTS.md` and re-copy there when the standard changes.

---

## 13. Today's Ramko Track checklist replay

Everything shipped on 2026-07-25, in an order that recreates it end-to-end. Live UI: **https://a1-ramko-ai-agent.web.app**.

```bash
cd ~/Documents/GitHub/Ramko-Track
npm install
npm run dev            # http://localhost:1420
```

- [ ] **Fix Konva last-character clipping** — measure text at real paint size; single-line text gets **no** fixed Konva `width`. Verify `INPUT`/`WORDS` render whole. *(`47f8d98`)*
- [ ] **Font catalog → real FontPicker** — 29 web-safe faces, live per-row previews, keyboard nav, single source of truth `FONT_FAMILY_GROUPS`; also wire Font + Size onto date/time objects. *(`7984f40` → `632cbfa`)*
- [ ] **Admin seed rotation (versioned one-shot)** — `ADMIN_PASSWORD_ROTATION` force-sets only the `admin` hash when the station is behind; other accounts untouched; forgot-password still reseeds. (First attempt `9afaf6e` failed because it only rewrote a matching hash.) *(`028d64f` / `8c77242`)*
- [ ] **OCR select-all → one asset per word** — tokenize by whitespace; barcode stays whole. Verify `HELLO BIG WORLD` → 3 checklist items / 3 assets. *(`b3cab4b`)*
- [ ] **OCR checklist kind bulk** — Text/Barcode on any checked row updates all checked rows; value edits stay per-row. Verify 3 checked → all `barcode`. *(`730de1c`)*
- [ ] **Canvas multi-select Edit Selected** — Bold/font/size/text and shared props apply to every selected object in one `setDoc` (single undo); `value`/date `format` stay in their own kind. Prove with `scripts/verify-multiselect-inspector.mts`. *(`b68f510` / `8b62727`)*
- [ ] **Also shipped** (see CHANGELOG): default shop pack + zip size folders, Smart OCR pipeline, cloud Controlled serials (Firestore), protected Sheet backup, image cut/copy/convert, blank-area paste.
- [ ] **Verify** — `npm run smoke`; run the Playwright verifiers; confirm screenshots + `RESULTS.txt` say ALL PASS.
- [ ] **Bump `data-ui-version`** in `index.html` so the deploy busts caches.
- [ ] **Ship** — `git add -A && git commit -m "…" && git push`, then `npm run deploy`, then hard-refresh the live URL and re-verify.
- [ ] **Log the session** in STATUS.md (Worked / Didn't) and add dated CHANGELOG entries.

---

## 14. From the App Creation / Editing MD folder

**Folder mined:** `/Users/exey-macbook-pro/Documents/Cursor-Offline/A1 Apps/MY APPS/md files/`  
(subfolders `software-creation/` + `software-editing/`; plus root `WORKING_WITH_AI.md`, `GITHUB-LINK-ANY-FOLDER.md`)

John's pre-existing playbook for *how agents should create and edit apps*. Distilled here so SAC stands alone — deep originals stay in that folder for hard problems. Skipped: Igus, dobot product notes, generic `ai-prompts/`, lyrics/llm research side folders.

### Ship rules (non-negotiable)

From `APP-DEVELOPMENT-MASTER.md` §0 — these override ceremony in the deep prompts:

| Rule | Meaning |
|------|---------|
| **Ship by default** | When asked to make an app, **build it**. Short plan → implement. Don't pause for approval theater. |
| **Decide, don't interview** | Prefer best judgment over preference questions when the path is clear. |
| **Greenfield ≠ FAILSAFE** | New files are free. FAILSAFE applies when **editing existing** structured files. |
| **Behavior is sacred when editing** | Preserve product behavior unless the user asked for a change. |
| **Minimal + working** | Working MVP > perfect architecture document. Design for ~10×, not imaginary 1000×. |
| **Fix > diagnose loops** | Max 3 diagnosis rounds, then write a fix. |
| **Don't break structure** | Never truncate files, orphan tags, or delete closing envelopes. |
| **Shareable web apps get a short link** | TinyURL (or equivalent) + `INSTALL_LINK.txt` (+ QR for phone/tablet). Don't leave only a giant `/exec` URL. |

### Mode picker (auto-select)

| Intent | Mode | Deep file |
|--------|------|-----------|
| New app / major feature | **BUILD** (+ **MAC** if tkinter desktop) | `BUILD-deep.md`, `MAKING_MAC_APPS.md` |
| Something broken (esp. web) | **FIX-CHECKLIST** or **DEBUG** | `FIX-CHECKLIST-deep.md`, `DEBUG-deep.md` |
| Slow / heavy | **PERF** | `PERF-deep.md` |
| Messy but works | **REFACTOR** (behavior unchanged) | `REFACTOR-deep.md` |
| Unfamiliar codebase | **AUDIT** (read-only) or **ONBOARD** (audit → quiet upgrades) | `AUDIT-deep.md`, `ONBOARD-deep.md` |
| Deploy / scale infra | **INFRA** | `INFRA-deep.md` |
| UI components / UX states | **UI** | `UI-deep.md` |
| Big trade-off | **LEAD** (decide + proceed) | `LEAD-deep.md` |
| Edit XML/JSON/paired constructs | **FAILSAFE** first | `FAILSAFE-deep.md` |
| Put folder on GitHub | **GITHUB** | `GITHUB-LINK-ANY-FOLDER.md` |

**Common sequences:**
```
New app:              BUILD (+ MAC) → smoke → README → (GITHUB) → deploy
Broken web app:       FIX-CHECKLIST (≤3 rounds) → verify in browser
Production incident:  DEBUG → fix → verify → (AUDIT to prevent recurrence)
Join messy repo:      ONBOARD Phase 1 (audit only) → small REFACTOR passes
Hard file edit:       FAILSAFE preflight → edit → postflight
```

### Universal principles (every mode)

- Evidence over assumptions — read real code, cite paths, then act.
- No drive-by changes — touch only what the task needs.
- Production mindset — errors handled/logged, no secrets in source, rollback-friendly diffs.
- Edge cases up front: empty, loading, error, timeout, partial failure, concurrent access.
- Prefer boring proven tech. Match existing conventions when editing.
- Never claim done on a broken app/file.

### BUILD — greenfield MVP

1. Cut ruthlessly to MVP; list what you're **not** building.
2. Design briefly (architecture, folder tree, schema/API/UI sketch) — then **immediately implement**.
3. Ship one thin vertical slice: data → one path → one screen with loading/empty/error/success → run/deploy path.
4. Day-one production checklist: env/secrets out of code, input validation at boundaries, health/ready if there's a server, graceful errors (no stack traces to users), pagination on lists.
5. Scale checklist = design for, don't over-build (stateless apps, CDN for static, indexes, async for heavy work).

### FIX-CHECKLIST — broken web apps (act fast)

Born from PixelHunt: AI read every file 20×, claimed "found the bug," **never wrote an edit**. Real bug was `file://` blocking `fetch()`.

**3-round rule:** Round 1 read once → Round 2 refine hypothesis → Round 3 **write the fix**. Round 4 without an edit = looping → stop and patch the highest-probability cause.

**7 deadly bugs (check before deep analysis):**
1. `file://` protocol (serve via `python3 -m http.server` / Vite / etc.)
2. Silent `.catch` swallowing errors — surface to UI
3. Script load order / dependency order
4. Missing CSS → invisible / 0-size element
5. DOM not ready (`DOMContentLoaded` / scripts at end of `<body>`)
6. CORS / network failure (test in **browser**, not only curl)
7. Cached old JS (⌘⇧R / disable cache)

Never say "the code looks correct" without testing execution. Environment is often the bug.

### DEBUG — production / root cause

- Triage first (severity, blast radius, mitigate before deep fix).
- Timeline: deploys, config, traffic, migrations, upstream APIs.
- Root cause = **mechanism**, not symptom. Trace trigger → failure with file:line.
- Don't trust comments — verify against code/API/docs/live test.
- Fix minimal + add prevention (test / log / alert / guard). Never say "fixed" without explaining **why**.

### FAILSAFE — editing existing structured files

> **Right math + wrong boundaries = dead file.**

- **Parse as a tree**, don't pattern-match flat text.
- Never define a block's end as "start of the next block" (fails on the **last** block → grabs to EOF → deletes closing tags).
- Preflight: count paired opens/closes; note last 5 lines (must keep root terminator).
- Postflight: pairs balanced, file still parses, target app still loads — or report failure honestly.
- Applies to XML/JSON/YAML/code with paired constructs; optional for pure appends.

### REFACTOR / ONBOARD — improve without changing behavior

- **Behavior is sacred** — same inputs → same outputs → same UI.
- No tests on a critical path? Write **characterization tests first**.
- One small pass per PR; never refactor + features in the same pass.
- ONBOARD: Phase 1 is **read-only audit** (ranked P0/P1/P2); Phase 2 quiet upgrades one module at a time. Never skip Phase 1 on an unfamiliar codebase.
- Layer direction: Presentation → Application → Domain ← Infrastructure (outer depends on inner, never reverse).

### PERF — measure, then optimize

- **Profile first.** No optimizing guesses. Zero behavior change.
- Hunt order: **DB → network → application → frontend → memory**.
- Common wins: kill N+1 / missing indexes / unbounded queries; batch chatty APIs; CDN + cache headers; code-split / virtualize long lists; fix leaks (listeners, caches without TTL).
- Document what you deliberately did **not** optimize.

### UI — production frontend checklist

- Every component handles: **loading, empty, error, success, disabled** (+ responsive at ~320 / 768 / 1280).
- Hierarchy: primitives → composites → features → pages/layouts.
- Server state in a query library; don't duplicate it in local state. Prefer `variant`/`size` enums over boolean prop explosion.
- A11y: semantic HTML, keyboard reachability, visible focus, contrast ≥ 4.5:1, modal focus trap + Escape.
- **Ramko-branded apps** still follow §12 Ramko UI tokens — not the older purple/cyan utility prefs in `WORKING_WITH_AI.md`.

### LEAD / INFRA — decisions & growth

- **LEAD:** restate the goal; challenge "do we need this now?"; 2–3 honest options; pick **one**; write an ADR-style decision log; list what's explicitly deferred + revisit triggers. Bias to boring tech.
- **INFRA:** managed services for velocity; horizontal path from day one; every component needs monitor/alert/backup/rollback; secrets in env/secret manager only; CI: lint/test → staging smoke → prod → health check; design for 10×–100× without building 1000×.

### Anti-patterns to reject

- Resume-driven architecture (microservices for a solo/MVP team)
- Framework tourism / premature abstraction (before second use case)
- Silent failure / god components / unbounded queries
- Secrets in source / no observability
- Refactor + feature in one PR
- Optimistic UI without rollback confirmation

### GitHub link any folder (one-shot)

From `GITHUB-LINK-ANY-FOLDER.md` (GitHub user on this Mac: `JohnCavazos1`):

1. Live folder under `~/Documents/GitHub/<AppName>` (copy off Drive/iCloud first).
2. Refuse secrets before `git add` (`.env`, credentials, pems, `node_modules`/`venv`).
3. `git init -b main` if needed → commit → `gh repo create <NAME> --private --source=. --remote=origin --push`.
4. Add GitHub Desktop to that **same** path. Optional `SOURCE_OF_TRUTH.md` pointing at GitHub + local path.
5. Done when: `origin` is correct, `main` tracks remote, `gh repo view` works, no secrets in `git ls-files`.

### Mac desktop (tkinter) pitfalls

From `MAKING_MAC_APPS.md` — only when building Python Mac apps:

- **`tk.Button` ignores colors on macOS** — use Frame+Label "buttons" (or styled `ttk`/`clam`).
- Prefer SF Pro / SF Mono; don't use `os.getcwd()` for app location — use the script's directory.
- Manual dark theme (tkinter doesn't follow system Dark Mode). Use `.command` launchers; log errors to `error.log`.
- SSL / certifi gotchas on packaged Mac Python; Apple Silicon: prefer `mps` when using PyTorch.

### Stack defaults (when inventing a new app)

| Kind | Default |
|------|---------|
| Mac desktop | Python 3 + tkinter, `app.py`, `.command`, `requirements.txt`, `error.log` |
| Simple web | HTML/CSS/JS served over **http://** (never rely on `file://` for fetch) |
| Richer web | Vite/React (or Next when needed) — Ramko-style: Firebase Hosting or GAS + Pages |
| Phone/tablet shop web | Apps Script + mobile-first + QR / Add to Home Screen |
| Packaging Mac | PyInstaller `--windowed` when distributing |

---

## 15. Source files mined

Read and distilled into this doc (Igus-specific files **excluded** by name/path):

**Ramko Track (this repo)**
- `STATUS.md`, `CHANGELOG.md`, `README.md`, `USER-GUIDE.md`, `RAMKO-UI-DEFAULTS.md`
- `package.json`, `firebase.json`, `index.html`
- `scripts/artifacts/scan-word-split/RESULTS.txt`, `scripts/artifacts/scan-kind-bulk/RESULTS.txt`
- (referenced, not fully quoted: `PLAN.md`, `BARTENDER-IMPORT.md`, `BARTENDER-GAP.md`, `THERMAL-PRINT.md`, `TEMPLATE-LIBRARY-UI.md`, `server/README.md`)

**Sibling projects (`~/Documents/GitHub/`)**
- `BACKUPS/control-cabinet-studio-20260721-2216/BUILD_AND_DEPLOY.md`
- `A1Vision-Web/SOURCE_OF_TRUTH.md`, `A1Vision-Web/A1Vision_AI_CONTEXT.md`
- `Stem-Player-Mac/BUILD_GUIDE.md`, `Stem-Player-Mac/WHY-IT-CRASHED.md`
- `typescript-starter/README.md` (ClearScribe)
- `WikiBrain/README.md`, `Brain/README.md`
- `tiktok-reply-copilot/README.md`
- `CursorOfflineBackup/README.md`

**App Creation / Editing MD folder** (`~/Documents/Cursor-Offline/A1 Apps/MY APPS/md files/`)
- `WORKING_WITH_AI.md`, `GITHUB-LINK-ANY-FOLDER.md`
- `software-creation/`: `APP-DEVELOPMENT-MASTER.md`, `SOFTWARE-ENGINEERING-SUPER-PROMPT.md`, `BUILD-deep.md`, `FIX-CHECKLIST-deep.md`, `INFRA-deep.md`, `LEAD-deep.md`, `MAKING_MAC_APPS.md`
- `software-editing/`: `AUDIT-deep.md`, `DEBUG-deep.md`, `FAILSAFE-deep.md`, `ONBOARD-deep.md`, `PERF-deep.md`, `REFACTOR-deep.md`, `UI-deep.md`, `WORKING_WITH_AI.md` (duplicate of root)
- **Skipped:** `dobot/`, `ai-prompts/`, `lyrics-finder/`, `llm/`, `network-monitor-app/` (product/side content, not general app-creation methodology)

**Excluded:** any file matching `igus` (case-insensitive) in name or path. Note: Control Cabinet Studio's *app content* documents an igus/Commonplace-Robotics cabinet, but its build/deploy/hosting **methodology** was mined; no igus product specifics were copied here.

---

## 16. Ramko UI Defaults (full)

> Verbatim copy of `RAMKO-UI-DEFAULTS.md` from this repo root. Do not paraphrase — when the standard changes, update the source file and re-copy the entire body here.

# Ramko UI — Application Design Standard

| | |
|---|---|
| Document | RAMKO-UI-DEFAULTS |
| Version | 1.1 |
| Status | Active |
| Applies to | All new Ramko internal and desktop applications |
| Reference kit | `ramko-ui/` (open `index.html` for component reference) |
| Last revised | July 2026 |

This document defines the default appearance for Ramko applications. New applications follow this standard unless a project has an approved exception.

---

## 1. Summary

- Two selectable themes: light and brand (default). Applications may also keep legacy dark token definitions for compatibility, but must not offer Dark in the UI.
- Light uses a monochrome accent. Brand uses Ramko logo blue (`#2E6EB0`) with silver secondary text tones on black.
- Status colors (success, warning, danger, info) are used only to convey state, never as decoration.
- All colors, spacing, type sizes, and radii come from `styles/tokens.css`. Components never hardcode hex values.
- Header may show the official Ramko logo mark (`assets/ramko-logo.png` — RAMKO wordmark only).

---

## 2. Files

| File | Purpose |
|---|---|
| `styles/tokens.css` | Required. Token definitions for light and brand (legacy dark tokens optional). Copy into every new project. |
| `styles/base.css` | Optional. Reset and page layout utilities. |
| `styles/components.css` | Optional. Reference component styles (buttons, inputs, tables, alerts). |
| `scripts/theme.js` | Optional. Theme selection and persistence. |
| `assets/ramko-logo.png` | Official logo crop (no Injection Inc. line). |
| `index.html` | Component reference. Run locally to view every element in all themes. |
| `RAMKO-UI-DEFAULTS.md` | This document. Distribute with the kit. |

Minimum integration for a new application:

```html
<html lang="en" data-theme="brand">
<link rel="stylesheet" href="styles/tokens.css" />
```

```css
.my-button {
  background: var(--color-accent);
  color: var(--color-accent-fg);
  border-radius: var(--radius-md);
  min-height: var(--control-h-md);
  padding: 0 var(--space-4);
}
```

---

## 3. Themes

The theme is set with `data-theme="light"` or `data-theme="brand"` on the `<html>` element.

- Brand is the default.
- On first launch, follow the saved preference if one exists and is `light` or `brand`; otherwise use brand. If a legacy saved value is `dark`, migrate to `brand` and persist.
- Persist the user's choice (web: `localStorage` key `ramko-theme`; macOS: `UserDefaults`).
- Provide a visible Light / Brand control, labeled with text. Do not offer Dark.

Switching the theme changes token values only. Component CSS must not branch on theme.

---

## 4. Color tokens — dark theme (legacy, not selectable)

| Token | Value | Use |
|---|---|---|
| `--color-bg` | `#0E0E0E` | Application canvas |
| `--color-bg-subtle` | `#161616` | Panels, row striping |
| `--color-surface` | `#1C1C1C` | Cards |
| `--color-surface-hover` | `#242424` | Hover |
| `--color-surface-active` | `#2B2B2B` | Pressed, selected |
| `--color-control` | `#2F2F2F` | Tracks, chips |
| `--color-border` | `rgba(255,255,255,.07)` | Hairlines |
| `--color-border-default` | `rgba(255,255,255,.12)` | Inputs, dividers |
| `--color-border-strong` | `rgba(255,255,255,.18)` | Emphasis borders |
| `--color-text-strong` | `#FFFFFF` | Headings |
| `--color-text` | `#F2F2F2` | Body text |
| `--color-text-secondary` | `#C8C8C8` | Secondary text |
| `--color-text-muted` | `#9A9A9A` | Placeholder, disabled |
| `--color-accent` | `#D0D0D0` | Primary actions |
| `--color-accent-hover` | `#EAEAEA` | Primary action hover |
| `--color-accent-fg` | `#111111` | Text on accent |
| `--color-accent-subtle` | `rgba(255,255,255,.08)` | Selected background |
| `--color-focus` | `rgba(255,255,255,.28)` | Focus ring |
| `--color-success` | `#4CC38A` | Status: success |
| `--color-warning` | `#D9B023` | Status: warning |
| `--color-danger` | `#E5484D` | Status: danger |
| `--color-info` | `#52A9E0` | Status: information |

Each status color has a matching `-subtle` background token at low opacity.

---

## 5. Color tokens — light theme

Same token names, different values. Set `data-theme="light"`.

| Token | Value | Use |
|---|---|---|
| `--color-bg` | `#F5F5F7` | Application canvas |
| `--color-bg-subtle` | `#EEEEF0` | Panels, row striping |
| `--color-surface` | `#FFFFFF` | Cards |
| `--color-surface-hover` | `#F6F6F8` | Hover |
| `--color-surface-active` | `#ECECF0` | Pressed, selected |
| `--color-control` | `#E5E5EA` | Tracks, chips |
| `--color-border` | `#E5E5EA` | Hairlines |
| `--color-border-default` | `#D8D8DE` | Inputs, dividers |
| `--color-border-strong` | `#C7C7CE` | Emphasis borders |
| `--color-text-strong` | `#000000` | Headings |
| `--color-text` | `#141418` | Body text |
| `--color-text-secondary` | `#33333C` | Secondary text |
| `--color-text-muted` | `#55555F` | Placeholder, disabled |
| `--color-accent` | `#1A1A1A` | Primary actions |
| `--color-accent-hover` | `#333333` | Primary action hover |
| `--color-accent-fg` | `#FFFFFF` | Text on accent |
| `--color-accent-subtle` | `rgba(0,0,0,.06)` | Selected background |
| `--color-focus` | `rgba(0,0,0,.28)` | Focus ring |
| `--color-success` | `#18794E` | Status: success |
| `--color-warning` | `#946800` | Status: warning |
| `--color-danger` | `#CB2431` | Status: danger |
| `--color-info` | `#1662C4` | Status: information |

---

## 6. Color tokens — brand theme (logo palette)

Set `data-theme="brand"`. Black canvas with Ramko blue primary actions and cool silver secondary text. Derived from the official logo (blue ~`#2E6EB0`, silver ~`#A8AEB8`).

| Token | Value | Use |
|---|---|---|
| `--color-bg` | `#000000` | Application canvas |
| `--color-bg-subtle` | `#070B10` | Panels |
| `--color-surface` | `#0C121A` | Cards |
| `--color-surface-hover` | `#141C28` | Hover |
| `--color-surface-active` | `#1A2534` | Pressed, selected |
| `--color-control` | `#1C2736` | Tracks, chips |
| `--color-border` | `rgba(120,150,190,.10)` | Hairlines |
| `--color-border-default` | `rgba(140,170,210,.18)` | Inputs, dividers |
| `--color-border-strong` | `rgba(160,185,220,.28)` | Emphasis borders |
| `--color-text-strong` | `#F4F6F8` | Headings |
| `--color-text` | `#D8DCE2` | Body text |
| `--color-text-secondary` | `#A8AEB8` | Secondary / silver |
| `--color-text-muted` | `#7A8490` | Placeholder, disabled |
| `--color-accent` | `#2E6EB0` | Primary actions (logo blue) |
| `--color-accent-hover` | `#3F82C4` | Primary action hover |
| `--color-accent-fg` | `#FFFFFF` | Text on accent |
| `--color-accent-subtle` | `rgba(46,110,176,.22)` | Selected background |
| `--color-focus` | `rgba(63,130,196,.45)` | Focus ring |
| `--color-success` | `#4CC38A` | Status: success |
| `--color-warning` | `#C9A227` | Status: warning |
| `--color-danger` | `#E5484D` | Status: danger |
| `--color-info` | `#5B9FD4` | Status: information |

Logo asset: `assets/ramko-logo.png` (RAMKO wordmark only; tagline and Injection Inc. removed).

---

## 7. Typography, spacing, radius

| Category | Tokens |
|---|---|
| Type sizes | `--text-display`, `--text-h1`, `--text-h2`, `--text-h3`, `--text-body` (17px), `--text-small`, `--text-caption` |
| Weights | `--weight-regular` (500), `--weight-medium` (600), `--weight-semibold` (700), `--weight-bold` (750) |
| Spacing | `--space-1` through `--space-16`, 4px base unit |
| Radius | `--radius-sm` (6px), `--radius-md` (10px), `--radius-lg` (14px), `--radius-full` |
| Motion | `--dur-fast`, `--dur`, `--dur-slow`, `--ease` |

The typeface is the system UI stack. No external webfonts.

---

## 8. Rules

1. Use token variables for every color, size, and radius. No hardcoded hex values in component styles.
2. Support light and brand in the application UI. Verify screens in each selectable theme before release.
3. Light accents stay monochrome. Brand accent is logo blue only — do not add other accent pickers.
4. Status colors express state only: success, warning, danger, information.
5. No gradient buttons or invented decorative gradients. The official Ramko logo image is allowed as-is.
6. No colored glow shadows. Elevation uses the neutral `--shadow-*` tokens.
7. Icons are line icons (1.5–2px stroke). Do not use emoji as icons.
8. Interactive targets are at least 40px tall. All focusable elements show a `:focus-visible` ring using `--color-focus`.
9. Honor `prefers-reduced-motion`.
10. When building a new screen, open the reference kit alongside it and match spacing, radius, and type across themes.

---

## 9. Component class names

Projects that include `components.css` use these names:

| Category | Classes |
|---|---|
| Buttons | `.btn` with `.btn-primary`, `.btn-secondary`, `.btn-outline`, `.btn-ghost`, `.btn-subtle`, `.btn-destructive`; sizes `.btn-sm`, `.btn-lg`; modifiers `.btn-icon`, `.btn-pill` |
| Inputs | `.input`, `.textarea`, `.select`, `.input-wrap`, `.field` |
| Selection | `.check`, `.radio`, `.switch`, `.segmented`, `.chip` |
| Feedback | `.alert` with `.alert-success`, `.alert-warning`, `.alert-danger`, `.alert-info`; `.toast`, `.progress`, `.spinner`, `.badge` |
| Data | `table.data`, `.stat-tile`, `.card`, `.avatar`, `.list-item` |

---

## 10. Running the reference kit

```bash
cd ramko-ui
python3 -m http.server 8000
```

Open `http://localhost:8000`. Serve over HTTP rather than opening the file directly. The Light / Brand control in the top bar is live; all other components are static reference specimens.

---

## 11. Revision history

| Version | Date | Change |
|---|---|---|
| 1.0 | July 2026 | Initial standard. Dark and light themes, monochrome accent. Brand theme (logo blue/silver) and logo asset added. |
| 1.1 | July 2026 | Selectable themes reduced to Light / Brand (default brand). Legacy dark tokens may remain; migrate saved `dark` to `brand`. |

---

*Keep this doc current: when a new app teaches a durable lesson, add it to §12 with a one-line project credit. When the MD folder teaches a sharper rule, strengthen §14. When Ramko ships another session, mirror the Worked/Didn't discipline in STATUS.md — this playbook stays the "how," STATUS stays the "what."*
