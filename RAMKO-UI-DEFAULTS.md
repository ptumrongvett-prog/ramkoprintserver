# Ramko UI — Application Design Standard

| | |
|---|---|
| Document | RAMKO-UI-DEFAULTS |
| Version | 1.2 |
| Status | Active |
| Applies to | All new Ramko internal and desktop applications |
| Reference kit | `ramko-ui/` (open `index.html` for component reference) |
| Last revised | July 2026 |

This document defines the default appearance for Ramko applications. New applications follow this standard unless a project has an approved exception.

---

### HARD RULE — Ramko logo (do not invent)

- The logo file **already exists**. It is **NOT** on the internet. **NEVER** "download", curl, wget, or invent a URL for it.
- **Copy** from this absolute path (Mac):  
  `/Users/exey-macbook-pro/Documents/GitHub/Ramko-Track/public/assets/ramko-logo.png`
- Destination in a new/sibling app: `<app-root>/assets/ramko-logo.png` (or `public/assets/ramko-logo.png` for Vite).
- Wire the header/login: `<img src="/assets/ramko-logo.png" alt="RAMKO" class="brand-logo" />` (or kit-equivalent).
- If the source file is missing, **STOP and ask John** — do not substitute text "RAMKO", a generated SVG, a placeholder, or a web download.
- Skipping the logo is a **failed** Ramko UI implementation.

Runtime URL in Vite apps: `/assets/ramko-logo.png`. Kit-relative path in docs: `assets/ramko-logo.png`. Both refer to the **local binary you copied** — never a remote fetch.

---

## 1. Summary

- Two selectable themes: light and brand (default). Applications may also keep legacy dark token definitions for compatibility, but must not offer Dark in the UI.
- Light uses a monochrome accent. Brand uses Ramko logo blue (`#2E6EB0`) with silver secondary text tones on black.
- Status colors (success, warning, danger, info) are used only to convey state, never as decoration.
- All colors, spacing, type sizes, and radii come from `styles/tokens.css`. Components never hardcode hex values.
- Header **must** show the official Ramko logo mark — **copy** the local file into `assets/ramko-logo.png` (RAMKO wordmark only). See HARD RULE above. Do not download it.

---

## 2. Files

| File | Purpose |
|---|---|
| `styles/tokens.css` | **Required.** Token definitions for light and brand (legacy dark tokens optional). Copy into every new project. |
| `assets/ramko-logo.png` | **Required.** Official logo crop (no Injection Inc. line). **Copy** from Ramko-Track `public/assets/ramko-logo.png` — never download. |
| `styles/base.css` | Optional. Reset and page layout utilities. |
| `styles/components.css` | Optional. Reference component styles (buttons, inputs, tables, alerts). |
| `scripts/theme.js` | Optional. Theme selection and persistence. |
| `index.html` | Component reference. Run locally to view every element in all themes. |
| `RAMKO-UI-DEFAULTS.md` | This document. Distribute with the kit. |

**Minimum kit files for a new application (all required — logo copy is not optional):**

1. `styles/tokens.css` (copied from kit / Ramko-Track)
2. `assets/ramko-logo.png` (**copied** from `/Users/exey-macbook-pro/Documents/GitHub/Ramko-Track/public/assets/ramko-logo.png`)
3. Header/login wired to `/assets/ramko-logo.png` with `class="brand-logo"`
4. `data-theme="brand"` (or light) on `<html>`

Minimum integration for a new application:

```html
<html lang="en" data-theme="brand">
<link rel="stylesheet" href="styles/tokens.css" />
<img src="/assets/ramko-logo.png" alt="RAMKO" class="brand-logo" />
```

```css
.my-button {
  background: var(--color-accent);
  color: var(--color-accent-fg);
  border-radius: var(--radius-md);
  min-height: var(--control-h-md);
  padding: 0 var(--space-4);
}

.brand-logo {
  height: 28px;
  width: auto;
  display: block;
  object-fit: contain;
}
```

---

## 3. Themes

The theme is set with `data-theme="light"` or `data-theme="brand"` on the `<html>` element.

- Brand is the default.
- On first launch, follow the saved preference if one exists and is `light` or `brand`; otherwise use brand. If a legacy saved value is `dark`, migrate to `brand` and persist.
- Persist the user's choice (web: `localStorage` key `ramko-theme`; macOS: `UserDefaults`). Do not invent an app-specific theme key — see SAC **HARD GATES** (theme key drift).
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

Logo asset: **copy** `assets/ramko-logo.png` from Ramko-Track (see HARD RULE). RAMKO wordmark only; tagline and Injection Inc. removed. Never download.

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
5. No gradient buttons or invented decorative gradients. The official Ramko logo image is allowed as-is (**copied locally** — never downloaded or invented).
6. No colored glow shadows. Elevation uses the neutral `--shadow-*` tokens.
7. Icons are line icons (1.5–2px stroke). Do not use emoji as icons.
8. Interactive targets are at least 40px tall. All focusable elements show a `:focus-visible` ring using `--color-focus`.
9. Honor `prefers-reduced-motion`.
10. When building a new screen, open the reference kit alongside it and match spacing, radius, and type across themes.
11. **Logo is required.** Copy `ramko-logo.png` from Ramko-Track before shipping UI. See HARD RULE at the top of this document.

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
| 1.2 | July 2026 | HARD RULE: logo is a local binary — **copy** from Ramko-Track; never download/curl/wget/invent a URL. Logo copy required in minimum kit. |
