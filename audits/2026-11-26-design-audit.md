---
target: .
p3_count: 2
total_score: 11
max_score: 20
p0_count: 0
p1_count: 3
p2_count: 6
title: "ATTE Production Manager"
target_identity: "file:C:\\xampp\\htdocs\\atte_ms_NEW"
timestamp: 2026-11-26T14-57-12Z
slug: project
---
## Audit Health Score

| # | Dimension | Score | Key Finding |
|---|-----------|-------|-------------|
| 1 | Accessibility | 2 | Header menus "Admin", "Profil" and the notification bell are `<a>` without `href`, so Tab skips them |
| 2 | Performance | 3 | 7 render-blocking CDN requests in `<head>`; one unpinned CDN script |
| 3 | Theming | 2 | 878 hex literals in CSS, 129 in PHP, 349 inline `style=` attributes beside per-module token sets |
| 4 | Responsive Design | 2 | 36 of 59 tables have no `.table-responsive`; notification dropdown is fixed at 500px |
| 5 | Implementation Integrity | 2 | Two visual eras (legacy Bootstrap pages vs. tokenised purchase module); 32 detector side-tab hits |
| **Total** | | **11/20** | **Acceptable (significant work needed)** |

## Implementation Integrity Verdict
**Fail (partial).** The purchase/warehouse module (`receipts-ui.css` as base, plus `.wh-`, `.cx-`, `.dx-`, `.vx-` page scopes) is a coherent, product-specific system: shared tokens, focus rings, tabular numbers, Polish copy. The rest of the app (Production, Transfer, Commissions JS, Admin Components/BOM edit, header) is stock Bootstrap 4 with inline styles. The app reads as two products. Detector: 32 `side-tab` hits. Row-status stripes on dense data tables (receipts, delivery, cart, vendors) are a defensible Operate pattern. The stripes on rounded cards are the flagged pattern: `.rx-stat::before`, `.rx-sheet::before`, `documents-send.css:147`, `vendor-edit-ui.css:729`, `view-mode.css:39`.

Rendered check did not run: pages need a logged-in session. All findings come from source.

## Executive Summary
- Score: **11/20** (Acceptable)
- Issues: P0 0 · P1 3 · P2 6 · P3 2
- Top issues:
  1. Header nav controls that keyboard users cannot reach
  2. `--rx-faint` (#9aa5b1) is used as a text color in 103 rules; it has 2.5:1 contrast on white
  3. Icon-only controls with no accessible name (notification bell, Archive pagination, 6 `<img>` without `alt`)
  4. Legacy pages ignore the token system (hex literals, inline styles)
  5. Wide tables with no overflow wrapper on narrow screens

## Detailed Findings by Severity

### P1
- **[P1] Header controls not keyboard-focusable**
  - Location: `public_html/assets/layout/header.php:133` (bell), `:139` (Admin), `:190` (Profil): `<a data-toggle="dropdown">` with no `href`
  - Category: Accessibility
  - Impact: A link without `href` is not focusable, so all admin navigation is unreachable without a mouse.
  - WCAG: 2.1.1 Keyboard (A)
  - Fix: use `<button type="button">` or add `href="#" role="button"`. Add `aria-label="Powiadomienia"` to the bell. Also remove the stray `</a>` at line 184.
  - Command: `/impeccable harden`
- **[P1] Faint text below contrast minimum**
  - Location: `--rx-faint: #9aa5b1` (`receipts-ui.css`), `--vm-faint`, and `--bom-faint: #a3adb8`. Used as `color:` in 103 rules plus 17 `.text-faint` usages, including text such as `.js-vpc-text.is-empty` and `.dx-sub-sep`.
  - Category: Accessibility
  - Impact: 2.5:1 on white and 2.35:1 on canvas, so helper text and empty values are hard to read on shop-floor screens.
  - WCAG: 1.4.3 Contrast (AA)
  - Fix: keep faint for decorative icons and separators only. Move text to `--rx-muted` (#6b7785, 4.56:1 on white), or darken muted to about #5f6b78 so it also passes on `--rx-canvas` (it is 4.29:1 there now).
  - Command: `/impeccable colorize`
- **[P1] Controls and images with no accessible name**
  - Location: `archive-view.js:901,902,907` (chevron pagination buttons); modal `.close` buttons in `header.php:45,65`; 6 `<img>` without `alt` (`header.php:70`, `edit-component-view.php:112–116,157`); the marking images are the only content of their checkbox labels.
  - Category: Accessibility
  - Impact: Screen readers announce "button" or the file name. The THT marking checkboxes have no label.
  - WCAG: 4.1.2 Name, Role, Value (A); 1.1.1 Non-text Content (A)
  - Fix: add `aria-label` (Polish) to icon buttons and `alt` such as "Oznaczenie: koło" to the marking images.
  - Command: `/impeccable harden`

### P2
- **[P2] Very small type** — 117 `font-size` declarations under .75rem (about 9.6–11.8px), concentrated in the purchase module (`.dx-cur-caret .6rem`, chips, badges). Hard to read on dense tables. Set a .75rem floor for text. `/impeccable typeset`
- **[P2] Reduced-motion coverage gaps** — infinite animations `rxShimmer`, `rxSpin`, `vxLoadBar`, `prxLoadBar`, `vpxLoadBar`, `dxLoadBar`, `whLoadBar` and the flashes `receiptRowFlash`/`flashSelected` have no `prefers-reduced-motion` alternative. Only `delivery-ui`, `commissions-ui` and `view-mode` handle it. Fix: show a static busy state with the same meaning. WCAG 2.3.3. `/impeccable animate`
- **[P2] Hard-coded color and inline styles outside the token system** — 878 hex literals in CSS, 129 in PHP, 349 `style=""` attributes. Top files: `commissions-view-cancel.js` (28), `transfer-view.php` (27), `cart-view.php` (24), `edit-component-view.php` (20). Three near-duplicate "faint" tokens. Fix: promote the `.rx-page` palette to one shared token file and migrate legacy pages. `/impeccable extract`
- **[P2] Table overflow and fixed widths** — 36 of 59 tables have no `.table-responsive`. The notification dropdown is `width:500px` (`header.php:135`). `header.css` patches this with `body { overflow-x: auto }` under 400px. Wide BOM and transfer tables push the page sideways on tablets. `/impeccable adapt`
- **[P2] Floating "Synchronizacja" panel** — `header.php:205`: `position:absolute; top:70px; z-index:9999` with a `float` that has no effect. It sits on top of page content for admins and does not follow navbar height when the menu collapses. Move it into the navbar or the view-mode bar. `/impeccable layout`
- **[P2] Side-stripe accents on cards** — `.rx-stat::before`, `.rx-sheet::before`, `documents-send.css:147,1683`, `vendor-edit-ui.css:729`, `delivery-ui.css:754,980`, `view-mode.css:39`. Replace with a tinted background or a leading status label. Keep the row-status stripes in tables. `/impeccable polish`

### P3
- **[P3] Invalid markup/CSS** — `padding-top: 0.75rem+1px` (`header.css`, ignored by the browser); stray `</a>` at `header.php:184`. `/impeccable polish`
- **[P3] Render-blocking, unpinned CDN assets** — 7 CSS/JS requests in `<head>` without `defer`. `bs-custom-file-input` has no version pin, so an upstream release can change behavior unannounced. Pin the version and `defer` the scripts. `/impeccable optimize`

## Patterns & Systemic Issues
- Two design eras: the purchase/warehouse module has a real token system; legacy modules use raw Bootstrap plus inline styles.
- The "faint" grey is overused as a text color across 6+ CSS files.
- `outline: none` appears 38 times. Each is replaced by a `box-shadow` ring, so focus stays visible, but box-shadow rings disappear in Windows High Contrast. Add `outline: 2px solid transparent` alongside.
- Hard-coded `http://` and `/atte_ms_new/` URLs throughout. This blocks HTTPS and is a mixed-content risk.

## Positive Findings
- `<html lang="pl">` and the viewport meta are set once in the shared layout.
- New modules use about 886 `aria-*` attributes, `:focus-visible` (16 rules) and consistent focus rings (`--rx-ring`).
- No `will-change` abuse, no `transition: all`. Only one layout-property transition (`receipts-ui.css:606`, a progress bar width).
- Page-scoped CSS (`.rx-page`, `.wh-page`, …) prevents style leaks. Comments document shared-base dependencies.
- `delivery-ui.css` handles reduced motion well and is the model to copy.

## Recommended Actions
1. **[P1] `/impeccable harden`**: make header dropdown triggers real buttons, label the bell, pagination and modal close buttons, add `alt` to images (header.php, archive-view.js, edit-component-view.php)
2. **[P1] `/impeccable colorize`**: move text off `--rx-faint`/`--bom-faint` to a passing muted tone; darken `--rx-muted` for canvas backgrounds
3. **[P2] `/impeccable typeset`**: set a .75rem floor for the 117 sub-12px declarations
4. **[P2] `/impeccable animate`**: add reduced-motion alternatives for load bars, shimmer, spin and row flashes
5. **[P2] `/impeccable adapt`**: wrap the 36 bare tables; replace the 500px notification dropdown width with `max-width`
6. **[P2] `/impeccable extract`**: one shared token file from `.rx-page`; migrate legacy inline styles
7. **[P2] `/impeccable layout`**: dock the floating Synchronizacja panel
8. **[P2/P3] `/impeccable polish`**: side-stripes on cards, invalid CSS, stray `</a>`
9. **[P3] `/impeccable optimize`**: pin and defer CDN scripts
