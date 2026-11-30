# Plan — Reformat of the Purchase Modules

**Status:** Draft template — not yet filled in.
**Branch:** `chore/purchase-modules-reformat` (cut from `main` @ `b1ce8a7`)
**Owner:** TBD
**Started:** 2026-11-30

This document is the **plan of action** for reformatting (restructuring,
renaming, de-duplicating, re-styling) the purchase-related UI modules.
It is filled in **per view**: for every page we list what work is needed,
in what order, and how we verify it.

> Nothing in this document is work yet. It is the placeholder that we fill
> in together before touching code.

---

## 0. Executive summary

**Read-only recon of all 7 pages + the shared domain layer is complete.** Every
problem below is backed by a `path:line` reference in the per-page sections.

> **235 findings are recorded in the bug register (§7)**, with severity, location,
> symptom and a suggested fix. That register is the authoritative list — the
> per-page work-item tables (§3) reference the same issues in execution order.
> Everything in §7 is **deferred**: it is not part of the structural reformat.

### 0.1 Scale

| | |
|---|---|
| Pages | 7 (P1–P7) |
| Component files | ~120 across 7 folders |
| Component LOC | ~28,000 |
| Shared domain layer | 4,762 LOC / 29 files (`src/classes/Utils/Purchase/**`) |
| Largest file | `cart-view.js` — 3,465 LOC |
| Largest class | `PurchaseActionHandler` — 3,099 LOC (the docs claim 460) |
| Automated tests / CI / linter | **none** — every check is manual |

### 0.2 What is actually broken (not just ugly)

| Severity | Defect | Where |
|----------|--------|-------|
| **Fatal** | `self::` called at global scope → the email-drafts list page dies when a vendor points at a non-default draft | P7 |
| **Security** | 2 endpoints have **no method gate — a GET mutates data** | P3 |
| **Security** | `esc()` does not escape `"` → a `title="…"` attribute can be broken out of | P5 (and every page sharing the helper) |
| **Security** | Raw PDO message + SQLSTATE leaked to the browser | P4, P5, P6, P7 |
| **Bug** | `isActive` silently dropped on CREATE — the repository hard-codes `1` | P4, P5, P6 |
| **Bug** | UPDATE of a missing row reports success (`BaseDB::update()` returns `execute()`) | P5, P7, P6 |
| **Bug** | Deep pagination: the total counts both tables, the row set is capped per type → pages past ~5 are empty and the JS silently resets to page 1 | P2 |
| **Bug** | The part search returns HTTP 200 + an error object → the client throws and the user sees **no error at all** | P3 |
| **Bug** | The default currency silently reverts to PLN after adding an article in the cart | P3 |
| **Bug** | The cart's "single transaction" claim is false — `createDocument()` commits internally, so a failed item insert leaves an orphan header | P3 |
| **Bug** | The PO label map is missing `in_progress` → the raw machine value shows in the UI | P2 |
| **Bug** | The seed pack is inserted twice — it survives only because of `INSERT IGNORE` / `ON DUPLICATE KEY` | P6 |

### 0.3 What is structurally messy

- **The module boundary is broken.** 8 of the 14 files in `purchases/documents/` are admin-only backends; 8 of the 30 files in `purchases/receipts/` are dead or orphaned. The cart calls an endpoint in the Admin tree; the shared close-PO modal lives in the receipts folder but is used by 3 modules.
- **~60 raw SQL queries sit in component files** that bypass the repository layer, plus 3 copies of the same "open PO items" query — one of them a verbatim copy of `DeliveryMatcher::loadCandidateItems()`.
- **The duplication is systemic**: 12 copies of `esc()`, 5 copies of the state→label map, 5 copies of the pack-size query, 4 copies of the list-page scaffolding (the P4/P5/P6 list pages are near-clones), 36 files carrying the auth gate in 3 different shapes.
- **Dead code**: 9 orphan endpoints/files across the module (2 of them mutate-capable), 2 comment-only "row template" files, 18 zero-call-site repository methods.
- **Polish/UX**: 4 different pluralisation implementations, a `"z 5 dokumentu"` grammar bug, raw English enum values and machine state tokens leaking into the UI, "Aktywne" vs "Aktywni" on the same page.

### 0.4 What the reformat must not break

See §4.2 — the frozen contracts. `PurchaseActionHandler::getDeliveryState()` is the
contract of the entire P1 page; `PurchaseActionHandler` (3,099 LOC) stays frozen
until the last phase.

---

## 1. Scope

### 1.1 Pages in scope

| # | Route | Module folder | Status |
|---|-------|---------------|--------|
| P1 | `/atte_ms_new/purchase/receipts` | `public_html/components/purchases/receipts/` | ☐ planned ☐ in progress ☐ done |
| P2 | `/atte_ms_new/purchase/documents` | `public_html/components/purchases/documents/` | ☐ planned ☐ in progress ☐ done |
| P3 | `/atte_ms_new/purchase/cart` | `public_html/components/purchases/cart/` | ☐ planned ☐ in progress ☐ done |
| P4 | `/atte_ms_new/admin/purchase/vendors` | `public_html/components/Admin/Purchase/Vendors/` | ☐ planned ☐ in progress ☐ done |
| P5 | `/atte_ms_new/admin/purchase/producers` | `public_html/components/Admin/Purchase/Producers/` | ☐ planned ☐ in progress ☐ done |
| P6 | `/atte_ms_new/admin/purchase/vendor-parts` | `public_html/components/Admin/Purchase/VendorParts/` | ☐ planned ☐ in progress ☐ done |
| P7 | `/atte_ms_new/admin/purchase/email-drafts` | `public_html/components/Admin/Purchase/EmailDrafts/` | ☐ planned ☐ in progress ☐ done |

### 1.2 Adjacent code that is *not* a separate page but will be touched

| Area | Location | Why it is affected | Status |
|------|----------|--------------------|--------|
| Admin document views (edit / respond / send) | `public_html/components/Admin/Purchase/Documents/` | Shares the document domain with P2; reformatting P2 may force changes here | ☐ planned ☐ in progress ☐ done |
| Domain + repository classes | `src/classes/Utils/Purchase/**` (`Master/`, `Order/`, `class-packlistparser.php`) | Called by every page above; signatures may change | ☐ planned ☐ in progress ☐ done |
| Routing | `index.php` (cases `purchase/*`, `admin/purchase/*`) | Route/case names may change | ☐ planned ☐ in progress ☐ done |
| Docs | `docs/procurement/PLAN.md`, `docs/code/MODULES.md`, `docs/code/CLASSES.md`, `docs/system/ROUTING.md` | Must be updated when structure changes | ☐ planned ☐ in progress ☐ done |

### 1.3 Explicitly out of scope

- Business-logic changes (new fields, new states, new workflows) — this is a **reformat** pass.
- Visual redesign of the whole UI (a reformat keeps the current look; only structural CSS cleanup).
- Modules other than purchase (production, warehouse, transfers, commissions, BOM).
- Fixing Polish wording — UI strings stay Polish (see `AGENTS.md` → Polish language audit).

---

## 2. Ground rules for the whole reformat

Filled in once, applied to every page.

### 2.1 Global conventions

- [ ] **Naming:** `<entity>-<action>.php` for AJAX endpoints, `<entity>-view.php` / `<entity>-view.js` / `<entity>-ui.css` for a page triple. Every new file must match one of these patterns.
- [ ] **Folder naming:** `components/purchases/**` (user-facing) vs `components/Admin/Purchase/**` (admin) — decide whether `Admin/Purchase` stays capitalised and whether the two trees mirror each other.
- [ ] **JS:** `let`/`const` only, never `var` (project rule). One global namespace object per page instead of loose globals.
- [ ] **PHP:** PSR-12-ish formatting, `declare(strict_types=1)` where the file already has type hints, early returns instead of deep nesting.
- [ ] **Endpoint contract:** every AJAX endpoint starts with `Content-Type: application/json`, an auth gate (`$_SESSION['isAdmin']`), a method gate (`405` on non-POST), validation, and **exactly one** `echo json_encode(...); exit;`.
- [ ] **Error handling:** one consistent error shape across all endpoints, e.g. `{success:false, error:"…"}`; server errors logged, not printed.
- [ ] **Inline styles:** no `style="…"` in templates — all in the page's `*-ui.css`.
- [ ] **Duplication:** shared behaviour moves to a helper (`*-helpers.php` / `*-common.php`) or a class — not copied between pages.
- [ ] **SQL:** all queries through `BaseDB`/repository helpers; no raw PDO in component files; watch out for the `order` keyword (needs backticks).
- [ ] **Comments:** Polish business terms stay as-is; code comments in English, explaining *why*, not *what*.
- [ ] **Dead code:** anything unused gets deleted in the same commit (no "keeping it just in case").

### 2.2 Definition of Done (per page)

- [ ] Page renders identically to before (or better, with the agreed visual changes listed in the page section).
- [ ] All its AJAX endpoints still answer with the same JSON shape and status codes.
- [ ] No `var` in touched JS; no inline styles in touched templates.
- [ ] No dead files left behind (or explicitly listed as "kept, reason: …").
- [ ] `php -l` passes on every touched PHP file.
- [ ] Manual smoke path executed and recorded in the page's verification table.
- [ ] Docs updated where the file map or routes changed.

### 2.3 Working rules

- [ ] One page per pull request / one commit series per page — no "reformat everything" mega-commit.
- [ ] Refactor commits stay behaviour-preserving; any behaviour change is a separate, explicitly labelled commit.
- [ ] Each page's work is validated by a fresh run through the page after every file move (routes are hard-coded in `index.php` and in JS `$.ajax` URLs — search before renaming).

---

## 3. Per-page sections

> Copy the block below for each page P1–P7 and fill it in.

---

### P1 — `/atte_ms_new/purchase/receipts` (Przyjęcia towaru)

**Route(s):** `purchase/receipts`, `purchase/receipts/new`, `purchase/receipts/view`, `purchase/receipts/receive` (redirect)
**Entry point:** `public_html/components/purchases/receipts/receipts-view.php`
**Related docs:** `docs/procurement/RECEIPT_INVOICE_FLOW_PLAN.md`

#### P1.1 Current inventory (pre-filled)

> LOC below = measured total lines (incl. comments/blanks). The earlier estimate in this
> template was code-only and understated every file — refreshed from the recon pass.

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `delivery-page.js` | 3255 | Delivery page logic, one closure | **split** | 13 banner seams → 7 files (core/api/header/sidebar/lines/entry/post) |
| `receipts-ui.css` | 1937 | List + detail styles | **split** | list vs detail vs dead legacy `.rx-qrow` block |
| `receipts-view.js` | 1776 | Receipts list logic, 3 tabs | **split** | core / queue / queue-render / history+drafts |
| `delivery-ui.css` | 1141 | Delivery styles — also styles the *list* page | **split** | list-page rules live here; `.dv-legacy` dead |
| `receipt-view.php` | 560 | Receipt detail page | **refactor** | 3 raw JOINs; inline `onclick`; `w-75` |
| `delivery-page.php` | 545 | Delivery page markup | **split** | 4 inline modals → partials; `window.DV_MAGAZINES` global |
| `close-po.js` | 516 | Close/cancel-PO controller | **refactor** | unused public API; unreachable `items` branch |
| `receipts-view.php` | 394 | Receipts list markup | **refactor** | unused `receipts-helpers.php` include; stale `receipts.css` refs |
| `receipts-queue.php` | 221 | PO queue endpoint | **refactor** | raw SQL; hand-rolled guard |
| `receipts-history.php` | 205 | Legacy history endpoint | **delete** | **no caller** since the 2026-11-11 migration |
| `delivery-common.php` | 179 | Guard helpers + one domain query | **keep / refactor** | good helper; `JSON_PARTIAL_OUTPUT_ON_ERROR`; SQL inside |
| `close-po-modal.php` | 174 | Shared close/cancel modal markup | **move** | used by 3 modules → `purchases/_shared/` |
| `receipt-close-po.php` | 129 | Close-PO endpoint | **keep / refactor** | rename to `delivery-close-po.php` for family consistency |
| `receipts-helpers.php` | 117 | `rx_*` PHP formatters | **keep** | used only by `receipt-view.php` |
| `receipt-get.php` | 110 | Receipt detail endpoint | **delete** | orphan — the modal it served no longer exists |
| `delivery-part-search.php` | 94 | Part search endpoint | **keep / refactor** | SQL in component |
| `delivery-vendors.php` | 58 | Vendors endpoint | **keep / refactor** | SQL in component |
| `delivery-line-save.php` | 45 | Line save endpoint | **keep / refactor** | quantity passed as raw string |
| `delivery-list.php` | 41 | Draft/posted list endpoint | **keep / refactor** | returns up to 5000 rows |
| `delivery-post.php` | 41 | Post endpoint | **keep** | contract-compliant |
| `delivery-line-allocate.php` | 38 | Manual allocation endpoint | **keep / refactor** | no `po_item_id > 0` / numeric qty validation |
| `receipt-view.js` | 37 | Print + back-nav | **keep / refactor** | duplicate back-nav mechanism |
| `delivery-post-preview.php` | 31 | Preview endpoint | **keep / refactor** | unused `$userId` |
| `delivery-create.php` | 29 | Create-draft endpoint | **keep** | contract-compliant |
| `delivery-cancel.php` | 26 | Cancel endpoint | **keep** | contract-compliant |
| `delivery-open-items.php` | 25 | Open PO lines endpoint | **keep** | thin wrapper |
| `delivery-header-save.php` | 24 | Header save endpoint | **keep** | contract-compliant |
| `delivery-get.php` | 20 | Delivery state endpoint | **keep** | contract-compliant |
| `delivery-discard.php` | 20 | Discard draft endpoint | **keep** | contract-compliant |
| `delivery-line-delete.php` | 19 | Line delete endpoint | **keep** | contract-compliant |

#### P1.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Receipts list (3 tabs) | `/purchase/receipts` | `receipts-view.php/.js`, `receipts-ui.css`, `delivery-ui.css`, `receipts-queue.php`, `delivery-list.php` | 3 tabs in one JS file; history+drafts are two implementations of the same list; CSS split across two files with cross-page rules; dead `.rx-qrow` CSS; `w-75`; hard-coded `aria-selected`; `window.confirm` for draft delete; 3 different labels for the same PO state | 4 JS files; CSS split per page; one renderer for delivery lists | High | ☐ |
| Receipt detail page | `/purchase/receipts/view?id=N` | `receipt-view.php/.js`, `receipt-get.php` | 3 raw JOINs in the view; inline `onclick`; duplicated back-navigation; orphaned `receipt-get.php` | SQL → `OrderReceiptRepository`; single back-nav; delete orphan | Medium | ☐ |
| Delivery / invoice entry | `/purchase/receipts/new` | `delivery-page.php/.js`, `delivery-ui.css` | 3255-line JS; 4 modals in one markup file; `window.DV_MAGAZINES` global; 5-field entry row vs 3 documented; inline styles; silent `.catch()` | 7 JS files; modals as partials; magazines via `data-*` | High | ☐ |
| Close-PO flow | queue rows, documents list, admin document edit, delivery post summary | `close-po-modal.php`, `close-po.js`, `receipt-close-po.php` | lives in the receipts folder but used by 3 modules; public API + `items` branch unreachable; duplicated guard idiom | move to `purchases/_shared/`; drop unused API surface; one guard helper | Medium | ☐ |
| Part search (typeahead) | inside the delivery page | `delivery-page.php:335-346`, `delivery-page.js:2003-2500`, `delivery-part-search.php` | no `aria-activedescendant` / option ids; dropdown state mixed with entry state; SQL in the component | combobox a11y fix; dropdown state extracted; query → repository | Medium | ☐ |

#### P1.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1.1 | Dead code | Delete `receipts-history.php` (no caller) and `receipt-get.php` (orphan) | S | — | ☐ |
| 1.2 | Dead code | Delete legacy `.rx-qrow` / `.dv-legacy` / `.dv-byvendor` CSS blocks (no markup in repo) | S | — | ☐ |
| 1.3 | Dead code | Remove unused `window.ReceiptClosePo` API + unreachable `items` branch in `close-po.js` | S | — | ☐ |
| 1.4 | Dead code | Remove unused `receipts-helpers.php` include from `receipts-view.php`; drop stale `receipts.css` references | S | — | ☐ |
| 1.5 | Contract | Drop `JSON_PARTIAL_OUTPUT_ON_ERROR` from `delivery_json()`; fix `http_response_code()` before `header()` ordering | S | — | ☐ |
| 1.6 | Contract | Unify the guard idiom: make the 4 non-`delivery-*` endpoints use `delivery-common.php` | M | 1.5 | ☐ |
| 1.7 | Contract | Document/enforce the guard split: write endpoints require `user_id`, read endpoints do not | S | 1.6 | ☐ |
| 1.8 | Validation | Validate `po_item_id > 0` + numeric quantity in `delivery-line-allocate.php`; numeric validation in `delivery-line-save.php` | S | — | ☐ |
| 1.9 | SQL | Move raw SQL out of components into `src/classes/Utils/Purchase/Order/**` (queue, detail joins, vendors, part search, open items, `delivery-common.php`) | L | — | ☐ |
| 1.10 | SQL | Move the router's raw SQL (`index.php:268-272`) into a repository; drop unreachable `break;`; use a relative `Location` header | S | — | ☐ |
| 1.11 | Structure | Split `delivery-page.js` → core/api/header/sidebar/lines/entry/post; single `window.DV` namespace; keep the write queue owned by `api` only | L | 1.9 | ☐ |
| 1.12 | Structure | Split `receipts-view.js` → core/queue/queue-render/history; one renderer for history+drafts (`state` param) | L | 1.9 | ☐ |
| 1.13 | Structure | Extract the 4 delivery modals from `delivery-page.php` into partials; replace `window.DV_MAGAZINES` with a `data-*` payload | M | 1.11 | ☐ |
| 1.14 | Structure | Move `close-po-modal.php` + `close-po.js` to `purchases/_shared/`; grep `purchases/documents` + `Admin/Purchase/Documents` before renaming | M | — | ☐ |
| 1.15 | Duplication | Extract shared `esc`/`escAttr`/`fmtQty`/`plural`/date helpers (currently 4 copies) into one shared JS module | M | 1.11 | ☐ |
| 1.16 | Duplication | Single source of truth for the PO-state label map (3 copies that already disagree) | S | 1.15 | ☐ |
| 1.17 | Duplication | Unify the 3 alert helpers (`showError`/`showOk`/`setAlert`) and the 2 network helpers (`getAjax`/`fetchJson`) | M | 1.15 | ☐ |
| 1.18 | CSS | Split `receipts-ui.css` (list vs detail) and `delivery-ui.css` (move list-page rules out) | M | 1.12 | ☐ |
| 1.19 | UX | Replace `window.confirm()` for draft delete / delivery cancel with the in-app modal pattern | M | 1.13 | ☐ |
| 1.20 | UX | Server-side filtering for the history tab instead of loading up to 5000 rows and filtering in JS | L | 1.9 | ☐ |
| 1.21 | A11y | Combobox: add option `id`s + `aria-activedescendant`; `role="img"` on icon-only elements; `aria-labelledby` on all `<section>`s | M | 1.13 | ☐ |
| 1.22 | A11y | Fix `role="tablist"` on `<ul>` with `<li>` children; remove hard-coded `aria-selected` | S | 1.12 | ☐ |
| 1.23 | Polish | Fix „pozycje" → „pozycji" pluralization; unify the 3 PO-state labels; fix the stale draft empty-state text | S | 1.16 | ☐ |
| 1.24 | Polish | Translate raw server error strings surfaced to the operator; unify „Błąd serwera" / „Błąd komunikacji z serwerem" | S | 1.17 | ☐ |
| 1.25 | Docs | Refresh `docs/procurement/RECEIPT_INVOICE_FLOW_PLAN.md` — 9 divergences found (tab order, entry-row fields, two-step header gate, legacy history, endpoint count, GET vs POST) | M | 1.11 | ☐ |
| 1.26 | Docs | Fix `docs/system/ROUTING.md:109` — documents a route `admin/purchase/receipts` that no longer exists | S | — | ☐ |

#### P1.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | 18-endpoint contract matrix (auth gate / method gate / validation / JSON shape) — re-verify after each move | | |
| UI smoke | V1–V24 in the recon report: queue → filter → close-PO → history → draft → delivery entry → allocate → post → detail → cancel | | |
| Regression | stock booked correctly on post; `quantity_received` grows by allocated qty; cancel restores it | | |
| Cross-module | `/purchase/documents` + `/admin/purchase/documents/edit` still open the shared close-PO modal | | |
| Route | `/purchase/receipts/receive?po_id=N` → 302 to `/purchase/receipts/new?vendor_id=N` | | |
| Perf | history tab no longer transfers ~3800 rows | | |

---

### P2 — `/atte_ms_new/purchase/documents` (Zamówienia / zapytania)

**Route(s):** `purchase/documents`
**Entry point:** `public_html/components/purchases/documents/documents-view.php`

#### P2.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `documents-view.js` | 1403 | List logic (19 mutable module-scope `let`s, 3 XHR handles) | **split** | list / stats+modal / row-menu |
| `documents-ui.css` | 561 | Page styles | **refactor** | duplicates the tone hexes from `receipts-ui.css`; missing `.dx-modal` rules |
| `documents-table.php` | 398 | JSON list endpoint (named like a markup partial) | **rename + refactor** | **no method gate**; no `success` key; string-concatenated SQL; count-vs-page mismatch |
| `documents-send-ajax-load.php` | 411 | Send-wizard loader | **move to Admin tree + split** | only consumer is the Admin wizard; GET/POST docblock mismatch; duplicated `valueBreakdown` SQL |
| `document-po-respond-ajax.php` | 386 | PO respond endpoint | **move to Admin tree + merge** | ~150-line twin of the RFQ one |
| `documents-view.php` | 395 | List markup | **refactor** | duplicate auth gate; vendor SQL in the view; `aria-hidden` header row; `Close` label |
| `document-rfq-respond-ajax.php` | 328 | RFQ respond endpoint | **move to Admin tree + merge** | twin of the PO one |
| `document-send-ajax.php` | 158 | Send endpoint | **move to Admin tree + refactor** | PO label map missing `in_progress` |
| `vendor-supplier-create-ajax.php` | 132 | Supplier create | **merge** | duplicates `Admin/Purchase/Vendors/supplier-add.php` |
| `vendor-supplier-update-ajax.php` | 131 | Supplier update | **merge** | duplicates `Admin/Purchase/Vendors/supplier-update.php` |
| `document-confirm-ajax.php` | 117 | Confirm endpoint | **delete** | **no caller** — superseded by `document-po-respond-ajax.php` |
| `rfq-convert.js` | 166 | RFQ→PO conversion (shared widget) | **keep + refactor** | hard-codes the components path |
| `rfq-convert-modal.php` | 84 | RFQ→PO modal (included by **both** trees) | **move + refactor** | `.dx-modal` CSS missing on P2; `aria-label="Close"` |
| `document-cancel-ajax.php` | 83 | Cancel endpoint | **keep** | consumed by `receipts/close-po.js` — a shared endpoint, not a P2 one |
| *(new)* `documents-list-ajax.php` | — | renamed `documents-table.php` | **create (rename)** | |
| *(new)* shared state-label map | — | state → label/tone | **create (merge)** | 4 copies today, already drifting |
| *(new)* shared per-item parser | — | respond-item normaliser | **create (merge)** | the RFQ/PO respond twins |

> **Module boundary:** of the 14 files in `purchases/documents/`, only **4** back the P2
> list page. 8 are admin-only backends, 1 is dead, 1 is cross-shared with P1.

#### P2.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Document list (RFQ + PO) | `/purchase/documents` | `documents-view.php/.js`, `documents-ui.css`, `documents-table.php` | **module boundary broken** (8 of 14 files are admin backends); `documents-table.php` has **no method gate** (a GET returns the default list) and no `success` key; **pagination bug** — the total counts both tables but the row set is capped per type, so pages past ~5 come back empty and the JS silently resets to page 1; 4 state-label maps already disagree; Polish plural bug "z 5 dokumentu"; the whole header row is `aria-hidden` | correct folder boundary; method gate + envelope; fixed pagination; one label source | High | ☐ |
| RFQ respond | modal | `document-rfq-respond-ajax.php` | ~150-line twin of the PO parser | one shared normaliser | Medium | ☐ |
| PO respond | modal | `document-po-respond-ajax.php` | the *only* variant accepting `datetime-local` — that behaviour must survive any merge | one shared normaliser | Medium | ☐ |
| RFQ → PO convert | modal | `rfq-convert-modal.php`, `rfq-convert.js` | the shared modal has no CSS on P2 (`.dx-modal` only exists in the Admin tree) → it looks different on the two pages; English `aria-label="Close"`; the success message may be wiped by the immediate reload | one shared widget that renders identically everywhere | Medium | ☐ |
| Send document | modal | `document-send-ajax.php`, `documents-send-ajax-load.php` | live in the *user-facing* folder but are admin-only; the PO label map is missing `in_progress` → the raw machine value shows in the UI | move to the Admin tree | High | ☐ |
| Confirm / cancel | row action | `receipts/close-po-modal.php`, `receipts/close-po.js`, `document-cancel-ajax.php` | shared with P1; the `?closed=` alert says "Zamówienie … anulowano" even when an RFQ was cancelled | one shared implementation; type-aware message | Medium | ☐ |
| Vendor supplier add/edit | modal | `vendor-supplier-*-ajax.php` | duplicates the Vendors page endpoints with a different response shape | one endpoint, one shape | Medium | ☐ |

#### P2.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 2.1 | **Bug** | Fix the deep-pagination mismatch: `totalCount` sums both tables while the row set is capped per type → pages past ~5 are empty and the JS silently resets to page 1 | M | — | ☐ |
| 2.2 | **Bug** | Add the missing POST method gate to `documents-table.php` — a GET currently returns the default unfiltered list | S | — | ☐ |
| 2.3 | **Bug** | Add the `in_progress` key to the PO label map in `document-send-ajax.php` + `documents-send-ajax-load.php` — the raw machine value leaks into the UI | S | — | ☐ |
| 2.4 | **Bug** | Fix the Polish plural "z 5 dokumentu" → "z 5 dokumentów" (`documents-view.js:1204`) | S | — | ☐ |
| 2.5 | **Bug** | Fix the "Ukryj zakończone" wording vs the actual SQL (it hides fewer states than the title claims) | S | — | ☐ |
| 2.6 | Bug | Unify the tile count semantics: the same tile shows two different numbers in the toolbar and in the "Ukryte karty" modal | M | 2.11 | ☐ |
| 2.7 | Security | Adopt the `{success:…}` envelope in `documents-table.php` (403 currently returns a bare `{error}`; the success payload has no `success` key) | S | — | ☐ |
| 2.8 | Security | Replace the string-concatenated SQL in `documents-table.php` with prepared statements (10 sites) | M | — | ☐ |
| 2.9 | Structure | Fix the module boundary: move the 6 admin-only endpoints out of `purchases/documents/` into the Admin tree (or `_shared/`) | M | — | ☐ |
| 2.10 | Structure | Rename `documents-table.php` → `documents-list-ajax.php` (it is an endpoint, not a partial) | S | 2.7 | ☐ |
| 2.11 | Structure | Split `documents-view.js` → list / stats+modal / row-menu; introduce one page state object (19 loose `let`s today) | M | — | ☐ |
| 2.12 | Structure | Merge the RFQ/PO respond endpoints' ~150-line per-item parsers into one shared normaliser — keep the PO variant's `datetime-local` acceptance | M | — | ☐ |
| 2.13 | Structure | Merge `vendor-supplier-{create,update}-ajax.php` with the Vendors page endpoints into one endpoint per action, one response shape | M | — | ☐ |
| 2.14 | Duplication | One state→label/tone source (4 copies, already drifting) incl. the missing `in_progress` | M | 2.3 | ☐ |
| 2.15 | Duplication | One `valueBreakdown` query (2 copies; the second is self-documented as a copy) | M | — | ☐ |
| 2.16 | Duplication | One date normaliser (4 copies that **disagree**: the confirm endpoint rejects a `datetime-local` value that the PO-respond endpoint accepts) | M | — | ☐ |
| 2.17 | Duplication | One `esc()`/date/plural helper set across the module (4 + 3 copies) | M | — | ☐ |
| 2.18 | Dead code | Delete `document-confirm-ajax.php` (no caller) | S | — | ☐ |
| 2.19 | Dead code | Remove the unused `snapshot_ts` request parameter (sent by the JS, never read by the endpoint) — or implement it | S | — | ☐ |
| 2.20 | Dead code | Remove the duplicate auth gate in `documents-view.php` (redirects to `/` while `requireAdmin()` redirects to `/login`) | S | — | ☐ |
| 2.21 | Dead code | Hoist `rfqDocsConds()`/`poDocsConds()` out of the HTTP endpoint into a repository/helper; drop the `function_exists` guard | M | — | ☐ |
| 2.22 | Dead code | Remove the stale "designer lane / placeholder" comments in `index.php:214-218` and the dead `documents-send-get` log tag | S | — | ☐ |
| 2.23 | Dead code | Remove the duplicated tone-hex CSS; add `.dx-modal` rules or drop the class | M | — | ☐ |
| 2.24 | Polish | `aria-label="Close"` → "Zamknij"; the "Ukryte karty" modal shows 3 footer buttons at once (2 look primary) | S | — | ☐ |
| 2.25 | A11y | The list is `div`-based with the header row `aria-hidden` → no table semantics; give rows `role`/`aria-label` and restore the header | M | 2.11 | ☐ |
| 2.26 | A11y | `aria-expanded` on the split-button caret is hard-coded `false`; `aria-current` missing on pagination; date inputs have no visible label | S | 2.11 | ☐ |
| 2.27 | Error handling | `loadHiddenStatCounts()` has no `.fail()` handler → the modal silently shows "–" | S | — | ☐ |
| 2.28 | Docs | Update `docs/code/MODULES.md:314-328`, `docs/procurement/PO_ITEM_DELIVERY_DATE.md:76`, `docs/system/ROUTING.md` after the moves | M | 2.9 | ☐ |

#### P2.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file (baseline: all 11 pass today) | | |
| Endpoints | GET `documents-table.php` → 405; POST unauth → 403 with `success:false` | | |
| UI smoke | default view → tiles → type switch → search → date presets → pagination → row menus → RFQ→PO convert | | |
| **Pagination** | with RFQ ≫ PO (e.g. 1000/5), go to page 8+ → must not silently reset to page 1; "Wyświetlanie X–Y z N" must match | | |
| Polish | correct plural at 1 / 2 / 5 results; "Ukryj zakończone" hides what it claims | | |
| Cross-module | `/purchase/receipts` trash/cancel still works (`document-cancel-ajax.php` is shared) | | |
| Admin regression | `/admin/purchase/documents/send` (4 wizard steps), `/respond`, `/edit` — all still work after the moves | | |
| A11y | keyboard pass over tiles/filters/rows; screen-reader pass on the column headers | | |

---

### P3 — `/atte_ms_new/purchase/cart` (Koszyk)

**Route(s):** `purchase/cart`
**Entry point:** `public_html/components/purchases/cart/cart-view.php`

#### P3.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `cart-view.js` | 3465 | Cart logic — one IIFE with 8 concerns, ~30 loose module `let`s | **split (6 files)** | core / variants / docs / cart / api / events |
| `cart-ui.css` | 1020 | Page styles | **refactor** | re-declares `.packages-uneven`; copies the RFQ/PO tag block with a drifted `min-width` |
| `cart-view.php` | 746 | Page shell + 5 inline modals + 6 raw SQL queries | **split + refactor** | 5 modals → partials; 20 inline `style="display:none"`; global `VENDOR_PARTS_INDEX` |
| `cart-create-document.php` | 180 | Submit → RFQ/PO | **refactor** | leaks `$e->getMessage()`; raw `UPDATE`/`DELETE`; the "single transaction" docblock is **false** (`createDocument()` commits internally) |
| `cart-active-docs.php` | 130 | Active-docs badges | **refactor** | **no POST gate**, no `success`, no trailing `exit`, header sent twice, 403 without a status code |
| `vendor-part-search.php` | 117 | Part search | **refactor** | returns a **bare array**; 403 without a status code; no trailing `exit`; raw LIKE SQL |
| `vendor-part-pack-add.php` | 75 | Pack size | **refactor** | **no POST gate — a GET mutates**; no `success`; no `exit`; duplicate `header()`; **3rd writer** of the pack table |
| `cart-vendors-refresh.php` | 74 | Vendor/part picker refresh | **refactor / merge** | docblock says GET, code enforces POST; duplicates the view's SQL; returns a **reduced** payload → the default currency silently reverts to PLN |
| `vendor-shop-url.php` | 53 | Shop URL | **keep** | the only endpoint in the folder that already follows the contract — use it as the template |
| `vendor-part-comment.php` | 38 | Article comment | **refactor** | **no POST gate — a GET mutates**; no `success`; no `exit`; duplicate `header()`; raw `UPDATE` |
| `purchases.css` | 79 | Shared stylesheet (lives in the cart folder, used by 3 pages) | **move + refactor** | 3 dead rule groups |
| *(new)* `cart-partials/*.php` (5) | — | The 5 modals | **create** | |
| *(new)* shared doc-state map | — | state → label/tone | **create (merge)** | the cart copy is missing `converted` and `in_progress` → raw English tokens leak into the UI |

#### P3.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Cart page shell | `/purchase/cart` | `cart-view.php`, `cart-view.js`, `cart-ui.css` | 3465-line JS with 8 hand-written `$.ajax` blocks (no shared wrapper → no single place for auth/timeout/error handling); global `VENDOR_PARTS_INDEX`; 5 inline modals; 6 raw SQL queries in the view; 20 inline `style="display:none"`; the page shows `2.5` in one place and `2,5` in another | split JS; one `api` module; partials; SQL in repositories; one number format | High | ☐ |
| Add-position panel (3 steps) | in-page | `cart-view.php`, `cart-view.js` | the variant chooser is a **hidden `<select>` used as a data bus** — its `data-*` attributes are the page's de-facto API, so any markup change is a behaviour change; button ids disagree with their visible labels | a real payload, not a DOM data bus | Medium | ☐ |
| Part-search modal | in-page | `vendor-part-search.php`, `cart-view.js` | the endpoint returns **HTTP 200 + an error object** → the client's `.done` runs the success path on an object → `vpSearchRows.forEach is not a function` → **the user sees no error at all** and the `.fail` handler never runs | proper envelope + status code; no client crash | High | ☐ |
| Vendor grouping / cart table | in-page | `cart-view.js`, `cart-active-docs.php` | **two independent caches** for the same endpoint (2 POSTs, 2 payload shapes, 2 invalidation paths); the cart table has **no accessible column headers** (the header row is `aria-hidden`, the cell labels are `display:none` on desktop) → a screen reader hears no cell names | one cache; real table semantics | High | ☐ |
| Pack size + comments | in-page | `vendor-part-pack-add.php`, `vendor-part-comment.php` | **both endpoints have no method gate — a GET mutates**; the comment save is implemented twice (picker + row) with two error paths | POST gate + one implementation | High | ☐ |
| Submit → document | in-page | `cart-create-document.php`, `cart-view.js` | the docblock claims "one transaction" but `createDocument()` commits internally → a failed item insert leaves an orphan header, papered over with a hand-written `DELETE`; raw `UPDATE`/`DELETE` instead of the repositories; PDO text leaked | one real transaction; repository writes; no leak | High | ☐ |
| "Artykuł" mode | in-page | `cart-view.js` → `Admin/Purchase/VendorParts/vp-add.php` | the cart calls an **Admin-tree** endpoint; `cart-vendors-refresh.php` returns a reduced payload → after adding an article the **default currency silently reverts to PLN** | the endpoint returns the full payload; the cross-tree call is documented or moved | Medium | ☐ |

#### P3.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 3.1 | **Security** | Add the missing POST method gate to `vendor-part-pack-add.php`, `vendor-part-comment.php`, `cart-active-docs.php` — **they currently mutate on a GET** | S | — | ☐ |
| 3.2 | **Bug** | Fix the client crash: `vendor-part-search.php` returns HTTP 200 + an error object → the `.done` path runs on an object and throws `vpSearchRows.forEach is not a function`; the user sees no error | S | 3.3 | ☐ |
| 3.3 | **Bug** | Fix `cart-active-docs.php` / `cart-vendors-refresh.php` / `vendor-part-search.php`: HTTP 200 on a 403 + no `success` key → the badges silently render as "—" and the error is swallowed | M | — | ☐ |
| 3.4 | **Bug** | Fix the currency regression: `cart-vendors-refresh.php` returns a reduced payload (no currency/lead time/comment) → after adding an article the default currency silently reverts to PLN | S | 3.3 | ☐ |
| 3.5 | **Bug** | Fix the false "single transaction" claim in `cart-create-document.php` — `createDocument()` commits internally, so a failed item insert leaves an orphan header; use the repositories' `update()` instead of raw `UPDATE`/`DELETE` | M | — | ☐ |
| 3.6 | Security | Stop leaking `$e->getMessage()` in `cart-create-document.php` and `vendor-shop-url.php` | S | — | ☐ |
| 3.7 | Contract | Add the missing trailing `exit;` and the `{success:…}` envelope to the 4 non-conforming endpoints; send `Content-Type` once | M | 3.3 | ☐ |
| 3.8 | Structure | Split `cart-view.js` → core / variants / docs / cart / api / events; delete the dead parts (`destroyAndReinitSelectpicker`, 3 unused DOM refs, the write-only `state.lastDerived`) | L | — | ☐ |
| 3.9 | Structure | Extract one `api` module for all 8 `$.ajax` calls — one place for auth/timeout/error handling | M | 3.8 | ☐ |
| 3.10 | Structure | Split `cart-view.php` → shell + 5 modal partials; move the 6 raw SQL queries into the repositories | L | — | ☐ |
| 3.11 | Structure | Replace the global `VENDOR_PARTS_INDEX` with a `data-` payload (and `JSON_HEX_TAG` escaping — a vendor name containing `</script>` currently breaks the page) | M | — | ☐ |
| 3.12 | Structure | Replace the hidden `<select>` data bus with a real payload | M | 3.11 | ☐ |
| 3.13 | Structure | Merge the two active-docs caches into one call + one invalidation path | M | 3.9 | ☐ |
| 3.14 | Duplication | One doc-state map (the cart copy is missing `converted`/`in_progress` → raw English tokens leak) | M | — | ☐ |
| 3.15 | Duplication | One number format: the page shows `2.5` and `2,50` for the same value | S | — | ☐ |
| 3.16 | Duplication | One `esc`/`escAttr`/`fmtQty`/`fmtMoney` set (4 + 3 + 3 copies) | M | — | ☐ |
| 3.17 | Duplication | Move `purchases.css` to `purchases/_shared/` (used by 3 pages, lives in the cart folder) and delete its 3 dead rule groups | S | — | ☐ |
| 3.18 | Duplication | Remove the duplicated `.packages-uneven` rule and the copied RFQ/PO tag block | S | — | ☐ |
| 3.19 | Dead code | Delete `destroyAndReinitSelectpicker`, the 3 unused DOM refs, the write-only `state.lastDerived`, the pointless `refreshVendorPartRow` wrapper | S | — | ☐ |
| 3.20 | Dead code | Make the 3 pack-table writers into one (the repository) — the cart's `vendor-part-pack-add.php` is the 3rd | M | — | ☐ |
| 3.21 | Dead code | Fix the stale header docblock (it describes a picker that is now a hidden `<select>`) | S | — | ☐ |
| 3.22 | Polish | "Usunąć pozycje dostawcy?" — wrong number/gender agreement; "pozycje"/"pozycji" mixed; "3 wynik(ów)" | S | — | ☐ |
| 3.23 | Polish | "Dodano 2 do istniejącej pozycji (id 123)" exposes an internal id and prints a raw float | S | — | ☐ |
| 3.24 | A11y | The cart table has **no accessible column headers** (header row `aria-hidden`, cell labels `display:none` on desktop) | M | 3.8 | ☐ |
| 3.25 | A11y | `aria-live` on the search result counter; focus transfer/restore for the 5 modals; announce the inline-row-edit mode; `aria-controls` needs an `id` | M | 3.8 | ☐ |
| 3.26 | HTML | Move the 3 `<link>` tags out of `<body>`; `scope="col"` on the variants table (the docs table already has it — two conventions in one page) | S | 3.10 | ☐ |
| 3.27 | URLs | `ROOT_DIR`/`COMPONENTS_PATH` are hard-coded to `/atte_ms_new`; `cart-create-document.php` hard-codes `http://` → deep-links break on another prefix/port | S | — | ☐ |
| 3.28 | Docs | Fix `docs/system/ROUTING.md:108` (route is `purchase/cart`, not `admin/purchase/cart`), `docs/code/MODULES.md:296-299,337` (mentions the deleted `cart-action.php`; wrong `purchases.css` path), `docs/procurement/PLAN.md:587` | S | — | ☐ |

#### P3.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on all 7 PHP files; `node --check cart-view.js` | | |
| Endpoints | the 7-endpoint contract matrix in the recon report (GET → 405, POST unauth → 403, one `echo` + `exit`, no SQLSTATE) | | |
| UI smoke | pick → step 3 → pack → comment → add → merge → 2nd vendor tab → inline row edit → submit → artykuł mode → shop URL → active docs | | |
| **Security** | a GET to `vendor-part-pack-add.php` / `vendor-part-comment.php` → must not mutate | | |
| **Bug** | trigger an error on the part search → must show an error, not crash silently | | |
| **Bug** | add an article in "Artykuł" mode → the default currency must still follow the vendor | | |
| Regression | `purchase__order_item` / `purchase__rfq_item` fields correct after submit; localStorage cart survives a refresh with the 7-day TTL | | |
| Cross-module | `/purchase/receipts` and `/purchase/documents` still load `purchases.css` correctly | | |
| Portability | deep-links work on a non-default port / prefix | | |
| A11y | the cart table announces column names; keyboard pass over pickers, steppers, tabs, modals | | |

---

### P4 — `/atte_ms_new/admin/purchase/vendors` (Dostawcy)

**Route(s):** `admin/purchase/vendors`, `admin/purchase/vendors/edit`
**Entry point:** `public_html/components/Admin/Purchase/Vendors/vendors-view.php`

#### P4.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `edit/vendor-edit-view.php` | 1137 | Edit page: 4 cards + relations modal, all inline | **split** | 1137-line monolith; 4× copy-pasted card header; 5 inline column widths |
| `edit/vendor-edit-view.js` | 1012 | Edit logic | **split** | 5 separate `$(document).ready()` blocks; duplicated `esc()`, pager, skeleton |
| `edit/vendor-edit-ui.css` | 858 | Edit styles | keep / refactor | split by section |
| `vendors-view.js` | 616 | List logic | **refactor** | hard-codes `/atte_ms_new` URL prefix; dead `?updated/?created` flash block |
| `vendors-ui.css` | 307 | List styles | **refactor** | byte-identical duplicated `@media` block; missing `.is-spinning` |
| `vendors-view.php` | 214 | List markup | **refactor** | unused `MsaDB`; includes `edit/table-row-template.php`; "Aktywne" vs "Aktywni" |
| `edit/vendor-edit-save.php` | 208 | Save endpoint (create+update) | **refactor** | no trailing `exit;`; leaks PDO/SQLSTATE; `isActive` ignored on CREATE; no transaction |
| `edit/vendor-parts-modal-list.php` | 167 | Vendor-parts modal list endpoint | **refactor** | leaks PDO text; `per_page` vs `itemsPerPage` |
| `vendor-list.php` | 93 | List endpoint | **refactor** | unused `stats['all']` query + `createdAt`; global `filterBool()`; no `error_log` |
| `supplier-update.php` | 47 | Supplier update endpoint | **refactor / merge** | input block duplicated verbatim from `supplier-add.php` |
| `supplier-add.php` | 42 | Supplier add endpoint | **refactor** | no `vendor_id > 0` / non-empty `name` validation; no email format check |
| `edit/table-row-template.php` | 41 | Row template | **delete** | contains only a comment — no template; included from the list page |
| `supplier-toggle-active.php` | 37 | Supplier toggle endpoint | **merge** | line-for-line twin of the orphan `vendor-part-toggle-active.php` |
| `vendor-part-toggle-active.php` | 37 | Vendor-part toggle endpoint | **delete** | **no caller anywhere in the repo**; still publicly reachable |

#### P4.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Vendors list | `/admin/purchase/vendors` | `vendors-view.php`, `vendors-view.js`, `vendors-ui.css`, `vendor-list.php` | hard-coded `/atte_ms_new` URLs break on non-default port; dead flash block; unused stats query; duplicated `@media`; "Aktywne/Nieaktywne" grammar | URLs from `COMPONENTS_PATH`/`BASEURL`; dead code removed; grammar fixed | High | ☑ done (adresy z serwera `data-add-url`/`data-edit-url` + adres własnego skryptu; wspólne helpery z `_shared/`; brak `?updated/?created`; „Aktywni/Nieaktywni"; „Czas dostawy") |
| Vendor edit | `/admin/purchase/vendors/edit?id=N` | `edit/vendor-edit-view.php`, `edit/vendor-edit-view.js`, `edit/vendor-edit-ui.css`, `edit/vendor-edit-save.php` | 1137-line monolith; 5 ready blocks; card summary format duplicated PHP↔JS (must stay byte-identical) | split into partials + 4 JS modules; single source of truth for summaries | High | ☑ done (shell + `partials/` ×5 + 4 moduły JS; `prx_card_summary()` / `PurchaseUI.cardSummary()` jako jedno źródło formatu) |
| Contact persons (suppliers) | inside edit modal | `supplier-add.php`, `supplier-update.php`, `supplier-toggle-active.php` | full page reload after every mutation discards unsaved vendor-form changes; English repository errors shown to user | AJAX in-place update; Polish error messages | High | ☑ done (nowy `supplier-list.php`; lista odświeża się w miejscu — strona się nie przeładowuje) |
| Vendor-parts modal | inside edit modal | `edit/vendor-parts-modal-list.php` | leaks PDO text; `per_page` key inconsistent; UI placeholder promises a producer search that does not exist | consistent contract; placeholder matches behaviour | Medium | ☑ done (brak wycieku PDO; `itemsPerPage`; placeholder zgodny z zachowaniem — nazwa części jest szukana przez `searchAlsoPartName`, a producent przez `p.name`) |

#### P4.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 4.1 | Dead code | Delete `vendor-part-toggle-active.php` (orphan) and `edit/table-row-template.php` (comment-only) | S | — | ☑ `31de5bc` |
| 4.2 | Security | Stop leaking PDO/SQLSTATE to the client in `vendor-edit-save.php` + `vendor-parts-modal-list.php`; log server-side | S | — | ☑ `0c60b92` |
| 4.3 | Contract | Add missing trailing `exit;` to `vendor-edit-save.php`; add `X-Content-Type-Options: nosniff` to all 6 endpoints | S | — | ☑ `0c60b92` — 7 endpointów (6 + nowy `supplier-list.php`) |
| 4.4 | i18n | Translate repository exceptions to Polish in all endpoints (currently English: "Vendor name cannot be empty.") | M | 4.2 | ☑ `36293ff` |
| 4.5 | Bug | Honour `isActive` on vendor CREATE (currently hard-coded active in `class-vendorrepository.php:95`) | S | — | ☑ `36293ff` |
| 4.6 | Bug | Wrap `update()` + `toggleActive()` in one transaction | S | 4.5 | ☑ `36293ff` — wszystkie pola w JEDNYM UPDATE, więc transakcja zbędna; `update()` zwraca `false` dla brakującego rekordu |
| 4.7 | Validation | Validate `vendor_id > 0`, non-empty `name`, email format in supplier endpoints | S | — | ☑ `0c60b92` |
| 4.8 | URLs | Replace hard-coded `/atte_ms_new` in `vendors-view.js:55-56` with `COMPONENTS_PATH` / `BASEURL` | S | — | ☑ `31de5bc` |
| 4.9 | Dead code | Remove unused `MsaDB` (`vendors-view.php:34`), `stats['all']` (`vendor-list.php:75`), `createdAt` (`vendor-list.php:65`), `?updated/?created` flash block (`vendors-view.js:93-108`), single-use `postAjax()` | S | — | ☑ `31de5bc` — `postAjax()` został jako metoda obiektu strony (używana przez wszystkie zapytania listy) |
| 4.10 | Structure | Split `edit/vendor-edit-view.php` into shell + partials (cards, relations modal, supplier form/table, vp block) | L | 4.1 | ☑ `056deed` |
| 4.11 | Structure | Split `edit/vendor-edit-view.js` into `vendor-form.js` / `vendor-suppliers.js` / `vendor-parts-list.js` / `vendor-modal.js`; collapse 5 ready blocks into 1 | L | 4.10 | ☑ `056deed` — bootstrap `window.VendorsEdit` + 4 moduły, każdy z jednym `init()` |
| 4.12 | Duplication | Extract shared `esc()`, skeleton-row builder, pager renderer, Polish pluralization into one shared module | M | 4.11 | ☑ `31de5bc` + `056deed` — `_shared/purchase-helpers.js` |
| 4.13 | Duplication | Single source of truth for the collapsed-card summary (PHP + JS currently duplicated and must stay byte-identical) | M | 4.10 | ◐ `056deed` — obie strony używają wspólnego helpera (`prx_card_summary()` / `PurchaseUI.cardSummary()`) z tą samą listą elementów; pełne scalenie w jedno źródło wymaga renderowania podsumowań po stronie serwera — jak w P5 5.15 |
| 4.14 | CSS | Remove duplicated `@media` block; add `.is-spinning`; move inline column widths into `vendor-edit-ui.css` | S | 4.10 | ☑ `31de5bc` + `056deed` — `.is-spinning` ma już regułę w `receipts-ui.css:389`, więc ikona się kręci; szerokości szkieletów i kolumn przeniesione do CSS |
| 4.15 | UX | Replace full-page reload after supplier mutations with in-place AJAX update | M | 4.11 | ☑ `056deed` — nowy `supplier-list.php`; liczniki aktualizowane w miejscu |
| 4.16 | Polish | "Aktywne/Nieaktywne" → "Aktywni/Nieaktywni"; "Lead time" → Polish; unify search placeholders | S | — | ☑ `31de5bc` + `056deed` — „Czas dostawy" w nagłówku kolumny, etykiecie pola i podsumowaniu karty |
| 4.17 | A11y | `scope`/`caption` on tables; `aria-live` on pagers; focus return after confirm strip | S | 4.10 | ☑ `31de5bc` + `056deed` — `scope`/`caption` na 4 tabelach, `aria-live` na hostach alertów i podsumowaniach, fokus wraca do przycisku po zamknięciu modalu |

#### P4.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | OK — 24 pliki PHP (widoki + partials, 7 endpointów, 2 klasy, `_shared`, 3 skrypty testowe) | 2026-11-30 |
| JS syntax | `node --check` on each touched JS file | OK — 10 plików JS (6 plików strony + `_shared/purchase-helpers.js` + 2 harnessy + README) | 2026-11-30 |
| Static checks | `grep -rn "\bvar\s" …/Vendors/` · `grep -rn 'style="' …/Vendors/` · `grep -rn "SELECT\|INSERT\|UPDATE\|DELETE" …/Vendors/` | OK — 0 `var`, 0 inline `style` (2 trafienia to `data-style="rx-picker-btn"` dla bootstrap-select), 0 zapytań SQL w komponentach (trafienia w komentarzach) | 2026-11-30 |
| Repository | CLI (`php tests/p4-smoke.php`): `create()` z `isActive=false` → `update()` → `update()` na nieistniejącym id → osoby kontaktowe `create()`/`update()` (wszystko w transakcji, `ROLLBACK`) | OK — `isActive=0` zapisany, `update()` na brakującym id → `false`, `update()` osoby na brakującym id → `false` | 2026-11-30 |
| Endpoints | POST bez sesji admina → 7 endpointów P4 | OK — `403` + `{"success":false,"error":"Brak uprawnień"}`, nagłówek `X-Content-Type-Options: nosniff`; **uwaga**: GET na endpoint zwraca 404 routera (reguła `.htaccess` blokuje pliki `.php` poza `index.php`), więc „GET → 405 JSON" jest nieosiągalne w obecnym `.htaccess` | 2026-11-30 |
| JSON contract | `vendor-list.php` (rows/total/page/itemsPerPage/stats, bez `stats.all` i bez `createdAt`), `vendor-parts-modal-list.php` (`itemsPerPage`, bez `per_page`), `supplier-list.php` (rows/total) | OK | 2026-11-30 |
| Render | CLI (`php tests/p4-smoke.php`): widok listy + karta dostawcy | OK — brak warningów PHP, oba widoki wyrenderowane | 2026-11-30 |
| JS (jsdom) | `node tests/jsdom/p4-list.js` — kafelki, segmenty, wyszukiwarka, pager, odświeżanie, wyczyść filtry | OK — 18/18; każdy przycisk wysyła oczekiwane żądanie (to wyłapało dwa realne defekty) | 2026-11-30 |
| JS (jsdom) | `node tests/jsdom/p4-edit.js` — podsumowania kart, przycisk zapisu, submit, alert o błędzie, osoby kontaktowe, lista artykułów (wiersze, plakietki opakowań, podsumowanie) | OK — 28/28 | 2026-11-30 |
| Summary parity | `node tests/jsdom/p4-summary-parity.js` — `prx_card_summary()` (PHP) vs `PurchaseUI.cardSummary()` (JS) dla 13 list elementów | OK — HTML i tooltip identyczne (test wyłapał dwa rozjazdy: PHP zostawiał znaki nowej linii w wartości, a U+FEFF spinał tylko JS) | 2026-11-30 |
| UI smoke | list → filter → search → paginate → edit → add contact → toggle → vendor-parts modal | ⛔ do wykonania w przeglądarce | — |
| Regression | vendor data unchanged after save; `isActive` honoured on create | ⛔ do wykonania w przeglądarce (CLI: potwierdzone na poziomie repozytorium) | — |
| Port test | page served on a non-default port → list/edit links still work | ⛔ do wykonania w przeglądarce (kod: adresy z serwera + adres endpointu z adresu skryptu) | — |
| No-JS | form must not POST to a dead URL | ⛔ do wykonania w przeglądarce (kod: formularz ma `action`, endpoint bez JS odpowiada 303 z powrotem na kartę) | — |

---

### P5 — `/atte_ms_new/admin/purchase/producers` (Producenci)

**Route(s):** `admin/purchase/producers`, `admin/purchase/producers/edit`
**Entry point:** `public_html/components/Admin/Purchase/Producers/producers-view.php`

#### P5.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `edit/producer-edit-ui.css` | 670 | Edit styles — a **declared deliberate copy** of `vendor-edit-ui.css` | **refactor** | extract the shared card system |
| `producers-view.js` | 577 | List logic | **refactor** | hard-codes `/atte_ms_new`; dead `?updated/?created` block; `esc()` doesn't escape `"` |
| `edit/producer-edit-view.php` | 554 | Edit page markup + server data fetch | **split** | 3 global functions; 3 page bodies in one file; 2 queries for one count |
| `edit/producer-edit-view.js` | 283 | Edit logic | **refactor** | two `$(document).ready` blocks in one IIFE; state on a function object |
| `producers-ui.css` | 278 | List styles | **keep / refactor** | 2 modifier classes with no CSS rule |
| `producers-view.php` | 197 | List markup | **refactor** | unused `MsaDB`; duplicate admin gate after the header was flushed; `window.PR_ADD_URL` global |
| `edit/producer-edit-save.php` | 122 | Save endpoint (create+update) | **refactor** | no trailing `exit;`; leaks PDO/SQLSTATE; `isActive` ignored on CREATE; no transaction |
| `producer-list.php` | 88 | List endpoint | **refactor** | unused `stats['all']` COUNT; server/client default mismatch; no type check on `search` |
| `edit/table-row-template.php` | 32 | Row template | **delete** | comment-only; template id referenced nowhere |
| `class-producerrepository.php` | 221 | Backing repository | **refactor** | `create()` hard-codes `isActive = 1`; no name-uniqueness check; English exception messages |

#### P5.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Producers list | `/admin/purchase/producers` | `producers-view.php/.js`, `producers-ui.css`, `producer-list.php` | hard-coded `/atte_ms_new` (breaks on a different prefix/port) while the header button builds the same URL from `BASEURL` → two sources of truth; dead flash block; unused COUNT; 1 wasted COUNT per keystroke; `esc()` escapes `& < >` but **not `"`** → a producer name containing a quote breaks out of the `title=` attribute (**XSS**); `aria-label` identical on every row button | URLs from the server; shared `escAttr`; per-row labels | High | ☑ done (URLs z serwera, `escAttr`, etykiety per wiersz; wspólne helpery w `_shared/`) |
| Producer edit | `/admin/purchase/producers/edit?id=N` | `edit/producer-edit-view.php/.js/.css`, `edit/producer-edit-save.php` | 554-line file with 3 page bodies; 3 global functions in a view; PHP↔JS summary duplication that must stay byte-identical; 2 different pluralisation rules; `<form>` without `action` + disabled submit → unusable without JS | split into shell + card partials; shared summary source; no-JS fallback | High | ☑ done (shell + 4 partiali, helpery w `_shared/`, formularz działa bez JS) |
| Vendor-parts modal | inside edit | `producer-edit-view.php` | count and rows fetched in 2 separate queries; row markup built by string concatenation | one query; extracted renderer | Medium | ☑ done (jedno zapytanie, renderer w `partials/producer-vp-modal.php`) |

#### P5.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 5.1 | **Bug** | Honour `isActive` on CREATE (`ProducerRepository::create()` hard-codes `1`) — the 3rd occurrence of this pattern (vendors, vendor-parts, producers) | S | — | ☑ |
| 5.2 | **Bug** | Fix the dead "producer not found" branch — `BaseDB::update()` returns `true` on 0 rows matched, so saving against a deleted id reports success | S | — | ☑ (repo sprawdza istnienie rekordu i zwraca `false`; `BaseDB::update()` bez zmian — patrz B13) |
| 5.3 | **Bug** | Fix the `=== 0` comparison on a `$_POST` string (`producer-edit-save.php:65` can never be true) | S | — | ☑ |
| 5.4 | **Security** | Fix the `title=` attribute XSS: `esc()` does not escape `"` — use the existing `escAttr()` (`close-po.js:29`) | S | — | ☑ (`escAttr()` w `_shared/purchase-helpers.js`) |
| 5.5 | Security | Stop leaking raw PDO text + SQLSTATE to the client | S | — | ☑ |
| 5.6 | Contract | Add the missing trailing `exit;` after every `echo json_encode(...)` (4 paths) | S | — | ☑ (każda ścieżka: 1 `echo` + `exit`) |
| 5.7 | Contract | Unify the server-side status fallback with the page default (`'all'` vs `'active'`); type-check `search`/`status` (an array `search[]=x` reaches `trim((string)…)`) | S | — | ☑ (fallback `'active'`, `is_scalar()` na `search`/`status`/`page`) |
| 5.8 | Bug | Wrap `update()` + `toggleActive()` in one transaction (a failure between them leaves `isActive` stale) | S | — | ☑ (oba zapisy scalone w jeden `UPDATE` — nie ma okna na niespójność, transakcja zbędna) |
| 5.9 | URLs | Derive `editBase` / `addUrl` from server-provided URLs instead of hard-coding `/atte_ms_new`; remove the `window.PR_ADD_URL` global in favour of a `data-` attribute | S | — | ☑ (`data-add-url` / `data-edit-url`; adres endpointu z adresu własnego skryptu) |
| 5.10 | Dead code | Delete `edit/table-row-template.php` (comment-only, no consumer) | S | — | ☑ |
| 5.11 | Dead code | Remove the unreachable `?updated/?created` flash block; remove the unused `MsaDB`; remove the duplicate admin gate (it sits after the header was flushed — "headers already sent" if reached) | S | — | ☑ |
| 5.12 | Dead code | Remove the unused `stats['all']` COUNT; the 2 dead CSS modifier classes; the dead `prVpCollapse` id | S | — | ☑ |
| 5.13 | Structure | Split `producer-edit-view.php` → shell + card partials + vendor-parts modal; move the 3 global functions into a shared helper | L | — | ☑ (shell + `partials/` ×4; helpery w `_shared/purchase-format.php`) |
| 5.14 | Structure | Merge the 2 `$(document).ready` blocks; move `prFlash._dismissTimer` to a closure variable | S | 5.13 | ☑ |
| 5.15 | Duplication | One card-summary source (PHP + JS must stay byte-identical today); one pluralisation rule (PHP handles 2–4, JS only 1-vs-rest) | M | 5.13 | ◐ (oba zestawy helperów w `_shared/` i zgodne co do bajtu; reguła 2–4 jest w `PurchaseUI.plural()` — pełne scalenie PHP/JS w jedno źródło wymaga renderowania podsumowań po stronie serwera) |
| 5.16 | Duplication | Move `producer-edit-ui.css` onto the shared card system instead of a declared copy of `vendor-edit-ui.css` | L | — | ☐ (wspólny system kart nie istnieje, a strona dostawcy jest poza zakresem P5 — odłożone do fazy P4) |
| 5.17 | Duplication | One skeleton-row builder + one pagination renderer (shared with the Vendors and VendorParts lists) | M | — | ☑ (`PurchaseUI.skeletonRows()` + `PurchaseUI.pagerBtn()/pagerMenu()`) |
| 5.18 | CSS | Move the inline skeleton widths + the 2 inline column widths into CSS | S | — | ☑ |
| 5.19 | Polish | "Aktywni/Nieaktywni" (tiles) vs "Aktywne/Nieaktywne" (toolbar) on one page; "Niekompletne dane" vs "Bez artykułów"; CREATE mode shows the tab title "Edytuj producenta"; two phrasings for "not found" | S | — | ☑ (jedno nazewnictwo: „Aktywni/Nieaktywni" i „Bez artykułów"; tytuł karty zależy od trybu; jedno brzmienie „Nie znaleziono producenta #N") |
| 5.20 | Polish | "Producent #" + the literal `1` instead of the real id | S | — | ☑ (flash z `?created` usunięty) |
| 5.21 | A11y | Per-row `aria-label` (identical on every row today); `aria-current` on the pager; `aria-live` on the save alert; the card summaries are mouse-only | M | 5.13 | ☑ (etykieta zawiera nazwę producenta, `aria-current="page"` w pagerze, `role="status" aria-live="polite"` na hoście alertu, podsumowania kart mają `role="button"` + klawiaturę) |
| 5.22 | HTML | `<form>` without `action` + a disabled submit → the form is unusable without JS; add a fallback | S | — | ☑ (`action` + przycisk aktywny w HTML; endpoint bez JS odpowiada 303 z powrotem na kartę) |
| 5.23 | Repo | Add `isActive` to `ProducerRepository::create()`/`update()`; add a name-uniqueness check (no unique index exists); translate the English exception messages | M | 5.1 | ☑ |

#### P5.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | OK — 12 plików (PHP + indeks) | 2026-11-30 |
| Static checks | `grep -rn "\bvar\s" …/Producers/` · `grep -rn 'style="' …/Producers/` · `grep -rn "echo json_encode" …/Producers/` · `grep -rn "SELECT\|INSERT\|UPDATE\|DELETE" …/Producers/` | OK — 0 `var`, 0 inline `style`, 1 `echo json_encode` na ścieżkę (każda z `exit`), 0 zapytań SQL w komponentach | 2026-11-30 |
| Repository | CLI: `create()` z `isActive=false` → `update()` → `update()` na nieistniejącym id → duplikat nazwy (wszystko w transakcji, `ROLLBACK`) | OK — `isActive=0` zapisany, `update()` na brakującym id → `false`, duplikat nazwy → `InvalidArgumentException` | 2026-11-30 |
| Endpoints | POST bez sesji → `producer-list.php` i `producer-edit-save.php` | OK — `403` + `{"success":false,"error":"Brak uprawnień"}`, nagłówek `X-Content-Type-Options: nosniff`; **uwaga**: GET na endpoint zwraca 404 routera (reguła `.htaccess` blokuje pliki `.php` poza `index.php` — tak samo dla wszystkich endpointów modułu), więc „GET → 405 JSON" jest nieosiągalne w obecnym `.htaccess` | 2026-11-30 |
| Render | CLI: widok listy + karta producenta w trybie CREATE / EDIT / „nie znaleziono" | OK — brak warningów PHP, wszystkie sekcje wyrenderowane | 2026-11-30 |
| UI smoke | list → tiles → toolbar → search → paginate → edit → create → save | ⛔ do wykonania w przeglądarce | — |
| **Bug** | CREATE mode with "Nieaktywny" → the row must be inactive in the DB | ⛔ do wykonania w przeglądarce (CLI: potwierdzone na poziomie repozytorium) | — |
| **Bug** | `POST` the save endpoint with `id=999999` → must error, not "saved" | ⛔ do wykonania w przeglądarce (CLI: `update()` → `false` → komunikat „Nie znaleziono producenta #999999") | — |
| **XSS** | a producer named `a" onmouseover="x` → the `title` attribute must not break out | ⛔ do wykonania w przeglądarce (kod: `escAttr()` w obu atrybutach `title=`) | — |
| Portability | serve on a non-default port / different prefix → the row links and "Dodaj producenta" still resolve | ⛔ do wykonania w przeglądarce (kod: adresy z serwera + adres endpointu z adresu skryptu) | — |
| Polish | one agreed wording for the status dimension | ⛔ do akceptacji (przyjęto: „Aktywni/Nieaktywni", „Bez artykułów", „Nie znaleziono producenta #N") | — |
| Regression | producers + their vendor parts + `list__vendor_part` counts unchanged after a save; the Sheets importer still finds producers by name | ⛔ do wykonania w przeglądarce (importer nie używa `ProducerRepository` — sprawdzone w kodzie) | — |

---

### P6 — `/atte_ms_new/admin/purchase/vendor-parts` (Artykuły u dostawcy)

**Route(s):** `admin/purchase/vendor-parts`, `admin/purchase/vendor-parts/edit`
**Entry point:** `public_html/components/Admin/Purchase/VendorParts/vendor-parts-view.php`

#### P6.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `vendor-parts-view.js` | 662 | List logic (state + filter + render + pager in one file) | **refactor / split** | hard-codes `/atte_ms_new` URLs; dead `?updated/?created` block; no IIFE |
| `edit/vendor-part-edit-view.php` | 623 | Edit page markup + summary builders | **refactor / split** | global `vp_render_options*` functions; SQL in view; pack rows as one 700-char line |
| `class-vendorpartrepository.php` | 613 | Backing repository | **refactor** | 4 copy-pasted getters; 3 dead methods; docblock contradicts code; owns 2 tables |
| `edit/vendor-part-edit-ui.css` | 544 | Edit styles | **refactor** | `vp-pack-*` selectors leak into the `vpe-` namespace |
| `edit/vendor-part-edit-view.js` | 433 | Edit logic | **refactor** | duplicates the PHP summary formatters byte-for-byte |
| `vendor-parts-ui.css` | 302 | List styles | **refactor** | re-implements the shared `.rx-stat-group*` block |
| `vendor-parts-view.php` | 253 | List markup | **refactor** | SQL in view; duplicated admin gate; `<link>` tags inside `<body>` |
| `edit/vendor-part-edit-save.php` | 209 | Save endpoint (create+update) | **refactor** | leaks PDO/SQL; `isActive` dropped on CREATE; no trailing `exit;`; `update()` result discarded |
| `vp-add.php` | 113 | Legacy add endpoint — **used by the cart, not by this page** | **move** | cross-module dependency: `purchases/cart/cart-view.js:2125` |
| `vp-list.php` | 89 | List endpoint | **refactor** | unused `stats.all` COUNT; hand-rolled entity→array mapping |
| `vp-filter-options.php` | 46 | Filter cascade endpoint | **keep** | contract-compliant |
| `table-row-template.php` | 35 | Row template | **delete** | template id referenced nowhere; real rows built in JS |
| `vp-search-parts.php` | 34 | Parts lookup | **delete** | no caller; GET-only → unreachable behind `.htaccess` |
| `vp-search-producers.php` | 34 | Producers lookup | **delete** | same |
| `vp-search-units.php` | 34 | Units lookup | **delete** | same |
| `class-vendorpart.php` | 50 | DTO | **refactor** | unused import; `vendorJmId` non-nullable vs nullable in DB; no `toArray()` |

#### P6.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|---------------|----------|--------|
| Vendor-parts list + filters | `/admin/purchase/vendor-parts` | `vendor-parts-view.php/.js`, `vendor-parts-ui.css`, `vp-list.php`, `vp-filter-options.php` | hard-coded `/atte_ms_new` breaks on non-default port; 5 SQL queries per load (1 unused); dead flash block; 3 representations of one boolean (`'all'` → `null/true/false` → `bool`); mixed camelCase/snake_case in one payload; shared `SelectRenderer` does **not** escape option text | URLs from `COMPONENTS_PATH`/`BASEURL`; 1 representation per dimension; escaped options | High | ☐ |
| Vendor-part edit | `/admin/purchase/vendor-parts/edit?id=N` | `edit/vendor-part-edit-view.php/.js/.css`, `edit/vendor-part-edit-save.php` | 623-line file mixing markup + summary builders; PHP↔JS summary duplication that must stay byte-identical; global functions leak into the namespace; `<form>` without `action`; pack rows on one line | shared PHP summary helper (delete JS twin); escaping renderer; formatted markup | High | ☐ |
| Pack sizes | inside edit | `edit/vendor-part-edit-save.php`, `class-vendorpartrepository.php` | pack normalisation implemented **3×**; pack table has **3 writers**; repo docblock says it does *not* insert packs while it does → seed pack inserted twice, surviving only via `INSERT IGNORE` / `ON DUPLICATE KEY` | one writer (the repository); one normalisation | High | ☐ |

#### P6.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 6.1 | Dead code | Delete `table-row-template.php`, `vp-search-parts.php`, `vp-search-producers.php`, `vp-search-units.php` (no callers; GET-only → unreachable) | S | — | ☐ |
| 6.2 | Dead code | Remove unused `stats.all` COUNT (`vp-list.php:81`), the `?updated/?created` flash block (`vendor-parts-view.js:106-124`), and the `&created=1` redirect param | S | — | ☐ |
| 6.3 | Dead code | Delete the 4 unused repository methods (`getAll`, `getByVendor`, `getByPart`, `getPackQuantities`) and collapse the 4 copy-pasted getters into one `findBy()` | M | — | ☐ |
| 6.4 | Bug | Fix the repo docblock↔code contradiction: `create()` inserts the seed pack while the docblock says it does not → seed pack inserted twice | S | — | ☐ |
| 6.5 | Bug | Make the repository the **only** writer of `list__vendor_part_pack` (3 writers today); remove the duplicate normalisation in the endpoints | M | 6.4 | ☐ |
| 6.6 | Bug | Honour `isActive` on CREATE (currently hard-coded `1` in `class-vendorpartrepository.php:389`) — same defect as the vendors page | S | — | ☐ |
| 6.7 | Bug | Check the `update()` return value (`edit/vendor-part-edit-save.php:181`); the repo returns `true` unconditionally → saving a deleted row reports success | S | — | ☐ |
| 6.8 | Security | Stop surfacing raw PDO/SQL text to the operator (`edit/vendor-part-edit-save.php:216-219`, `:223-226`) | S | — | ☐ |
| 6.9 | Security | Fix the shared `SelectRenderer::renderArraySelect*` — it injects vendor/producer/part names into `<option>` **without** `htmlspecialchars` (XSS vector); the local `vp_render_options` does escape | M | — | ☐ |
| 6.10 | Contract | Add the missing trailing `exit;` to `edit/vendor-part-edit-save.php`; unify the 403/405-vs-200 error convention inside the folder | S | — | ☐ |
| 6.11 | Contract | Replace the exact-English-message error map with a stable error-code contract (`'VendorPart vendorId must be positive.'` → code) | M | 6.8 | ☐ |
| 6.12 | Contract | Move `vp-add.php` into `purchases/cart/` (it is the cart's endpoint) or document the cross-module dependency | S | — | ☐ |
| 6.13 | URLs | Replace hard-coded `/atte_ms_new` in `vendor-parts-view.js:46-47` and `edit/vendor-part-edit-view.js:99` with `COMPONENTS_PATH`/`BASEURL`; drop the hard-coded `http://` in PHP URL builders | S | — | ☐ |
| 6.14 | Structure | Split `vendor-parts-view.js` → state / render / wiring; wrap in an IIFE like the edit JS | M | — | ☐ |
| 6.15 | Structure | Split `edit/vendor-part-edit-view.php` → markup + summary helper; move the summary builders into a shared PHP helper and delete the JS twin | M | — | ☐ |
| 6.16 | Structure | Replace the global `vp_render_options*` functions in the view with an escaping renderer method | M | 6.9 | ☐ |
| 6.17 | Duplication | Remove the re-implemented `.vpx-stat-group*` CSS block in favour of the shared `.rx-stat-group*` | S | — | ☐ |
| 6.18 | Duplication | Extract the duplicated `esc()` helper (2 copies) into the shared JS helper module | S | — | ☐ |
| 6.19 | Duplication | Normalise the boolean filter representation to one form across UI → wire → repo | M | 6.14 | ☐ |
| 6.20 | SQL | Move the `list__parts` query out of both views into the repository | S | — | ☐ |
| 6.21 | SQL | Move the duplicate-id lookup (`edit/vendor-part-edit-save.php:110-113`) into the repository (the existing method returns only a bool) | S | — | ☐ |
| 6.22 | Boundary | Move the view-specific `searchAlsoPartName` flag out of the data layer into the query that needs it | S | 6.3 | ☐ |
| 6.23 | Polish | Translate the remaining English repository messages surfaced to the user (`vp-add.php:64`, `:118-123`); unify "Niekompletne dane" vs "Bez opakowanie"; unify "JM" vs "jednostka miary" | S | 6.11 | ☐ |
| 6.24 | A11y | Stat tiles: consistent `aria-pressed`; give the "cannot turn off the last status" rule a visible/announced reason; `aria-hidden` on skeleton rows; `aria-current="page"` on pagination | M | 6.14 | ☐ |
| 6.25 | HTML | `<link>` tags inside `<body>` → move to the layout; format the pack rows one per line; `<form action>` fallback | S | 6.15 | ☐ |

#### P6.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on every touched PHP file + the 2 classes | | |
| Endpoints | `vp-list.php` → `{success, rows, total, page, itemsPerPage, stats}`; GET → 405; non-admin → 403 | | |
| UI smoke | list → status filter → vendor⇄producer cascade → search → date range → pack filter → paginate → edit → add/remove pack → save | | |
| Data | `list__vendor_part` + `list__vendor_part_pack` row counts and contents identical before/after a save round-trip (no duplicate pack rows) | | |
| Bug | CREATE mode with "Nieaktywny" → row is actually inactive in the DB | | |
| Bug | duplicate `vendor_part_no` on the same vendor → Polish error, no row inserted; saving the *same* no on the edited row → succeeds | | |
| Cart regression | `/purchase/cart` "add new vendor part" still works; `picked_pack_size` still falls back to the smallest pack | | |
| Cross-page | producers/vendors vendor-part lists unchanged after the repository refactor | | |

---

### P7 — `/atte_ms_new/admin/purchase/email-drafts` (Szkice e-maili)

**Route(s):** `admin/purchase/email-drafts`, `admin/purchase/email-drafts/edit`
**Entry point:** `public_html/components/Admin/Purchase/EmailDrafts/email-drafts-view.php`

#### P7.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `edit/email-draft-edit-view.php` | 674 | Edit page — **232 lines are an inline `<style>`** | **refactor / split** | extract CSS; variable catalogue duplicated 4×; `<form>` without `action`; submit disabled |
| `email-drafts-view.php` | 473 | List page — **194 lines are an inline `<style>`**, no JS at all | **refactor** | **fatal `self::` at global scope**; row HTML built by string concatenation |
| `edit/email-draft-edit-view.js` | 431 | Edit logic | **refactor** | bespoke `edFlash` alert system; unguarded `COMPONENTS_PATH`; duplicated tokenizer |
| `edit/email-draft-edit-save.php` | 198 | Save endpoint (create+update) | **refactor** | missing `exit;` on 4 paths; PDO/SQLSTATE leak; UPDATE of a missing id reports success |
| `class-emaildraftrepository.php` | 591 | Backing repository | **refactor** | 3 inconsistent projection shapes; `create`/`update` write 2–3 tables without a transaction; `toggleActive()` has no caller |
| `class-emaildraft.php` | 46 | DTO | keep | |
| *(new)* `email-drafts.css`, `edit/email-draft-edit.css` | — | Module CSS | **create** | the module has no CSS file, unlike every sibling module |
| *(new)* shared template-token catalogue | — | Token list + substitution | **create (merge)** | today duplicated 4× (PHP catalogue, JS samples, wizard catalogue, runtime builder) |

#### P7.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Draft list | `/admin/purchase/email-drafts` | `email-drafts-view.php`, `class-emaildraftrepository.php` | **fatal error** when a vendor points at a non-default draft (`self::` at global scope); 194 lines of inline CSS; no JS at all yet ships an unused `#alertContainer`; no toggle/delete despite `toggleActive()` existing | no fatal; CSS extracted; consistent with the other list pages | **High (bug)** | ☐ |
| Draft edit | `/admin/purchase/email-drafts/edit?id=N` | `edit/email-draft-edit-view.php/.js`, `edit/email-draft-edit-save.php` | 232 lines of inline CSS; token catalogue duplicated 4×; bespoke alert system; 2 validation UIs; collapse header not keyboard-operable; radio group unlabelled; preview ≠ real mail body | CSS extracted; one token source; shared `setAlert`; accessible controls | High | ☐ |
| Send-flow coupling | `/admin/purchase/documents/send` step 4 | `documents-send.js` (external) | the wizard mirrors the editor's catalogue — the comment says "TRZY miejsca", there are effectively four; labels have already drifted | one source consumed by both | Medium | ☐ |

#### P7.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 7.1 | **Bug** | Fix the fatal `self::ed_vendor_chip(...)` call at global scope (`email-drafts-view.php:434,437`) — PHP 8 `Error: Cannot access "self" when no class scope is active`; trigger = a vendor points at a non-default draft | S | — | ☐ |
| 7.2 | **Bug** | Fix UPDATE of a non-existent draft reporting success (`BaseDB::update()` returns `true` on 0 rows matched) — validate the row first | S | — | ☐ |
| 7.3 | **Bug** | Fix the same bad id throwing a raw PDO error when the default-pointer flags are set | S | 7.2 | ☐ |
| 7.4 | Bug | Wrap the draft + pointer-table writes in a transaction (`create`/`update` in the repository) | M | — | ☐ |
| 7.5 | Security | Stop returning the raw PDO message + SQLSTATE in the save payload | S | — | ☐ |
| 7.6 | Contract | Add the missing `exit;` after every `echo json_encode(...)` (4 paths) | S | — | ☐ |
| 7.7 | Contract | Unify the POST payload key casing (`isActive` camel vs `applies_to` snake) | S | — | ☐ |
| 7.8 | Structure | Extract the 194 + 232 lines of inline `<style>` into `email-drafts.css` + `edit/email-draft-edit.css` | M | — | ☐ |
| 7.9 | Structure | Move the variable catalogue into one shared source consumed by the editor **and** the send wizard (kills the 4-way duplication + label drift) | L | — | ☐ |
| 7.10 | Structure | Extract the shared template tokenizer (`applyTemplate` / `insertAtCursor`) into one file used by both the editor and the wizard | M | 7.9 | ☐ |
| 7.11 | Structure | Replace the bespoke `edFlash` alert system with the repo-wide `setAlert()` + a real `#alertContainer` | S | — | ☐ |
| 7.12 | Dead code | Remove the unreachable admin gate in both views (`index.php` already calls `requireAdmin()`); remove the unused `#alertContainer` on the list page | S | — | ☐ |
| 7.13 | Dead code | Remove `EmailDraftRepository::toggleActive()` **or** wire it up to a toggle in the list UI | S | — | ☐ |
| 7.14 | Dead code | Remove the stale `refreshMailtoHref()` rationale (the function no longer exists) and fix the docblock numbering | S | — | ☐ |
| 7.15 | Polish | Fix the pluralization: "1 dostawców" → "1 dostawca / 2 dostawcy / 5 dostawców" | S | — | ☐ |
| 7.16 | Polish | Replace the raw enum list "rfq, po, both" with Polish; fix "Metryczka" → "Metryka"; unify the chip-group label | S | — | ☐ |
| 7.17 | Error handling | Wrap the repository calls in both views in try/catch → a Polish error instead of a white screen | S | — | ☐ |
| 7.18 | A11y | Make the collapse header keyboard-operable (`tabindex`/real `<button>`); label the "Status" radio group (`id` + `aria-labelledby`) | S | — | ☐ |
| 7.19 | A11y | Distinguish the per-row edit buttons (`aria-label` must name the draft) | S | — | ☐ |
| 7.20 | UX | Explain why the submit button is disabled; remove the duplicate native/JS validation UIs | M | — | ☐ |
| 7.21 | UX | Make the editor preview match the real mail body (today the preview substitutes an HTML table, the mail gets a `<<<ATTE_ITEMS_TABLE>>>` marker) | M | 7.9 | ☐ |

#### P7.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| **Bug repro** | point a vendor at a non-default draft → open the list → **must not fatal** | | |
| **Bug repro** | `POST` the save endpoint with `id=999999` → must error, not "Szablon zapisany." | | |
| Endpoints | POST → 200 JSON; GET → 405; non-admin → 403; no SQLSTATE in any payload | | |
| UI smoke | list → edit → insert token → preview → save → toggle inactive → verify the row greys out | | |
| Polish | "1 dostawca / 2 dostawcy / 5 dostawców"; no raw enum values | | |
| Coupling | the wizard's "Wstaw zmienną" menu and the editor's chips list the same tokens in the same groups with the same labels | | |

---

## 4. Shared layer — contracts and cross-cutting work

### 4.1 The domain layer at a glance

`src/classes/Utils/Purchase/**` — **4,762 lines across 29 files**.

| Area | Classes | LOC |
|------|---------|-----|
| `Master/` | `Vendor`, `VendorSupplier`, `Producer`, `VendorPart`, `EmailDraft` + 5 repositories + `CurrencyRepository` | ~2,400 |
| `Order/` | `RFQ`, `RFQItem`, `PurchaseOrder`, `PurchaseOrderItem`, `OrderReceipt`, `Delivery`, `DeliveryLine`, `DeliveryAllocation` + repositories + `DeliveryMatcher` + **`PurchaseActionHandler`** | ~2,300 |
| `Purchase/` root | `PackListParser` (1 caller) | 43 |

### 4.2 Frozen contracts — a reformat must not break these

These are the de-facto public API of the module. Changing any of them is a
**cross-page change**, not a page-local one.

| Contract | Owner | Consumed by |
|----------|-------|-------------|
| `PurchaseActionHandler::getDeliveryState()` payload (`snake_case`) | `class-purchaseactionhandler.php:2428` | the whole P1 page + `delivery-page.js` |
| `PurchaseActionHandler::previewDeliveryPost()` / `postDelivery()` / `cancelPostedDelivery()` | same file | P1 delivery flow |
| `PurchaseActionHandler::allocateDocumentNumber()` / `createDocument()` / `addItem()` | same file | P2 documents, P3 cart |
| `PurchaseActionHandler::allowedEditStates()` | same file | `Admin/Purchase/Documents/document-item-*.php` |
| `VendorRepository::search()` / `count()` filter contract | `class-vendorrepository.php:297,351,376` | P4 list |
| `ProducerRepository::search()` / `count()` | `class-producerrepository.php:114,152,176` | P5 list |
| `VendorPartRepository::search()` / `count()` / `create()` / `update()` | `class-vendorpartrepository.php:181,269,284,304` | P6 list+edit, **and the cart via `vp-add.php`** |
| `EmailDraftRepository::resolvePickerState()` (static, 4 args) | `class-emaildraftrepository.php:77` | P4 vendor edit, P7 email-drafts |
| `OrderReceiptRepository::buildSelectJoin()` — a **public SQL fragment** | `class-orderreceiptrepository.php:20` | `receipts-history.php` (to be deleted) |
| `DeliveryRepository::listForUi()` / `countForUi()` / `UI_LIST_MAX = 5000` | `class-deliveryrepository.php:26,156,173` | P1 history + drafts tabs |
| `DeliveryMatcher::OPEN_PO_STATES` / `PRICE_TOLERANCE` | `class-deliverymatcher.php:34-35` | P1, and duplicated in 3 component files |

### 4.3 JSON convention drift (must be unified, but only after every consumer is mapped)

| Convention | Where |
|------------|-------|
| camelCase rows + camelCase top level | `vendor-list.php`, `producer-list.php`, `vp-list.php` |
| snake_case rows | `documents-table.php`, `class-deliveryrepository.php`, `cart-active-docs.php` |
| snake_case delivery state | `class-purchaseactionhandler.php:2428` |
| mixed within one payload | `receipts-history.php:194` (`per_page` + camelCase rows) |
| bare array, no envelope | `vendor-part-search.php` (cart) |
| `per_page` vs `itemsPerPage` | `receipts-history.php` vs the 3 master lists |

### 4.4 Cross-cutting work

| # | Area | Task | Est. | Status |
|---|------|------|-----|--------|
| C1 | Shared | One canonical endpoint naming scheme (`<entity>-<action>.php`) applied everywhere | M | ☐ |
| C2 | Shared | One canonical JSON envelope + one key convention (camelCase vs snake_case) — decide, then migrate consumer-by-consumer | L | ☐ |
| C3 | Shared | One canonical error shape: `{success:false, error:'…'}` + HTTP 200 for validation errors; log server-side, never leak PDO text | M | ☐ |
| C4 | Shared | Extract the 12 copies of `esc()` and the 5/3/3/3 copies of `fmtQty`/`fmtDate`/`plural`/`formatPrice` into one shared JS helper module | M | ☐ |
| C5 | Shared | Extract the 3 copies of the list-page JS scaffolding (`triBool`/`gatherFilters`/`renderStats`/`renderPagination`/`skeletonHtml`/…) into one base module — the P4/P5/P6 list pages are near-clones | L | ☐ |
| C6 | Shared | Extract the 3 copies of the auth+method gate boilerplate into one helper (36 files carry the gate, in 3 different shapes) | M | ☐ |
| C7 | Shared | One canonical state→label/tone map (5 copies today, 2 of them identical PHP) | M | ☐ |
| C8 | Shared | One canonical pack-size query (5 copies) + one pack-list normaliser (4 copies) + one `PackListParser` consumer | L | ☐ |
| C9 | Shared | One canonical "open PO items" query (4 copies, incl. a verbatim copy of `DeliveryMatcher::loadCandidateItems()`) | L | ☐ |
| C10 | Shared | One canonical comma-decimal parse (19 sites across 6 files) | S | ☐ |
| C11 | Shared | One canonical value-breakdown query (4 copies) | M | ☐ |
| C12 | Shared | Move the raw SQL out of the component layer into the repositories (~60 query sites) | L | ☐ |
| C13 | Shared | Move the domain rules out of `*-view.js` (pack divisibility, state visibility, delivery flags, template substitution) | L | ☐ |
| C14 | Shared | Make `PurchaseActionHandler` inject its 9 repositories instead of `new`-ing them inline in **59 places** | L | ☐ |
| C15 | Shared | Remove the dead public methods (18 zero-call-site methods across the repos) | M | ☐ |
| C16 | Shared | Remove the 9 unused `use Atte\DB\MsaDB;` imports in the DTOs | S | ☐ |
| C17 | Shared | Fix `OrderReceiptRepository::buildSelectJoin()` — a public SQL fragment used by a file being deleted | S | — |
| C18 | Shared | Move `PurchaseActionHandler` out of the `Order/` folder into its own `Purchase/Workflow/` namespace (3099 lines) — **last** | L | ☐ |
| C19 | Docs | Fix `docs/code/CLASSES.md:487` — it claims the handler is "~460 lines"; it is 3099 | S | ☐ |
| C20 | Docs | Update `docs/code/MODULES.md`, `docs/code/CLASSES.md`, `docs/system/ROUTING.md` after each page | M | ☐ |

### 4.6 Systemic defects (reproduced on ≥2 pages — fix once, centrally)

These are not per-page issues. Each one appears on several pages and should be
fixed in the shared layer, then verified on every page that uses it.

| # | Defect | Pages affected | Fix location |
|---|--------|----------------|--------------|
| S1 | **`isActive` silently dropped on CREATE** — the repository hard-codes `1`, the endpoint ignores the flag | vendors, vendor-parts, producers (3 of 4 master pages) | `VendorRepository::create()`, `VendorPartRepository::create()`, `ProducerRepository::create()` |
| S2 | **UPDATE of a missing row reports success** — `BaseDB::update()` returns `$query->execute()` → `true` on 0 rows matched | producers, email-drafts (and it affects vendor-parts) | `BaseDB::update()` → return the affected-row count, or add `findById()` checks in the endpoints |
| S3 | **Raw PDO message + SQLSTATE leaked to the browser** | vendors, vendor-parts, producers, email-drafts (4 pages) | one shared error helper: log server-side, return a generic Polish message |
| S4 | **Missing trailing `exit;`** after `echo json_encode(...)` | vendors, vendor-parts, producers, email-drafts (4 pages) | the shared endpoint helper |
| S5 | **No transaction around multi-statement writes** (`update()` + `toggleActive()`; draft + pointer rows) | vendors, vendor-parts, producers, email-drafts | the shared endpoint helper / the repositories |
| S6 | **Hard-coded `/atte_ms_new` URL prefix in JS** (breaks on a different prefix or port) | vendors, vendor-parts, producers, receipts, documents, cart | one shared URL builder fed by `BASEURL` / `COMPONENTS_PATH` |
| S7 | **`esc()` does not escape `"`** → a `title="…"` attribute can be broken out of | producers (and every page using the same helper) | adopt the existing `escAttr()` (`close-po.js:29`) in the shared helper |
| S8 | **English repository exception messages shown in a Polish UI** | vendors, vendor-parts, producers, email-drafts | error-code contract instead of matching on message text |
| S9 | **`<form>` without `action` + a `disabled` submit** → the form is unusable without JS | vendors, vendor-parts, producers, email-drafts, receipts | one convention for the no-JS fallback |
| S10 | **Dead `?updated/?created` flash blocks** | vendors, vendor-parts (producers too) | delete — nothing ever navigates back with those params |
| S11 | **Unused `stats['all']` COUNT** | vendors, vendor-parts, producers | delete the query |
| S12 | **Duplicate auth gate after the header was flushed** | vendors, vendor-parts, producers, email-drafts, documents | delete — `index.php` already calls `requireAdmin()` |

### 4.5 Known duplication clusters (measured copies)

| Cluster | Copies | Note |
|---------|--------|------|
| `esc()` HTML escape | 12 | highest-count duplication in the module |
| list-page JS scaffolding | 3–4 | P4/P5/P6 list pages are near-clones |
| open PO items query | 4 | one is a verbatim copy of the matcher's |
| pack-size GROUP_CONCAT query | 5 | |
| pack-list normalisation | 4 | |
| value-breakdown SUM/GROUP BY | 4 | one is self-documented as a copy |
| auth+method gate boilerplate | 36 files / 3 shapes | |
| comma-decimal parse | 19 sites / 6 files | |
| state→label/tone map | 5 | |
| `buildSearchWhere` + `count` + `search` | 3 repos | |
| `normaliseDate` | 3 | |
| e-mail template substitution | 2 | |
| `is_default_rfq/is_default_po` JOIN block | 4 | in `EmailDraftRepository` |
| receipt header/item JOIN | 3 | |
| `$type === 'po' ? … : …` table mapping | 6 sites / 4 files | |
| doc-state guard block | 4 | |

---

## 5. Order of work

### 5.1 Phase 0.5 — hotfixes first, before any restructuring

Five defects are worth fixing **now**, as small isolated commits, while the code
is still familiar and before the files move. They are independent of the
reformat and each one is a self-contained diff.

| # | Page | Defect | Bug ID | Severity | Est. |
|---|------|--------|--------|----------|------|
| H1 | P7 | `self::` called at global scope → **fatal error** on the email-drafts list page | B01 | S1 | **done** `371d472` |
| H2 | P3 | `vendor-part-pack-add.php` + `vendor-part-comment.php` have **no method gate — a GET mutates data** | B02, B03 | S1 | S |
| H3 | P2 | Deep pagination returns empty pages past ~5 and silently resets to page 1 | B21 | S1 | M |
| H4 | P4/P5/P6 | `isActive` silently dropped on CREATE (3 pages) | B10, B11, B12 | S1 | ◐ producenci (`c95e24c`), dostawcy (`36293ff`); P6 do zrobienia |
| H5 | P2/P4/P5 | `esc()` does not escape `"` → a `title="…"` attribute can be broken out of (XSS) | B04 | S1 | ◐ P5 (`a22899f`), P4 (`31de5bc`, `escAttr` w `_shared/`); P2 do zrobienia |

> Everything else stays in the §7 register and is dealt with later.

### 5.2 Structural phases

| Phase | Pages | Rationale | Status |
|-------|-------|-----------|--------|
| 0 | — | Fill in this document (plans for every page) | ☑ done |
| 0.5 | P2/P3/P4/P5/P7 | The 5 hotfixes above | ☐ |
| 1 | P5 (producers) | Smallest surface (9 files, 1 repo, 1 endpoint); validates the conventions on a low-risk page | ☑ done (`7637992`…`d41ae4b`) |
| 2 | P4 (vendors) | Same shape as P5; reuses the conventions | ☑ done (`36293ff`…`c5c592d`) |
| 3 | P7 (email-drafts) | Small, isolated; the list page has no JS at all | ☐ **następny** |
| 4 | P6 (vendor-parts) | Medium; depends on producers/vendors being settled | ☐ |
| 5 | P2 (documents) | Medium; shared domain with `Admin/Purchase/Documents` — settle the Admin tree first | ☐ |
| 6 | P3 (cart) | Large JS file; do after conventions are proven | ☐ |
| 7 | P1 (receipts) | Largest and most complex; `PurchaseActionHandler` is frozen until here | ☐ |
| 8 | — | Cross-cutting work (§4.4): shared helpers, contract unification, domain-layer cleanup | ☐ |

> Alternative order is acceptable — record the reason here:
> **Decision:** P5 (faza 1) zrobione jako pilota — ustalilo konwencje:
> `_shared/purchase-helpers.js` + `_shared/purchase-format.php`, podział
> widoku na partiali, kontrakt endpointu, `escAttr()` w atrybutach,
> usuwanie `.bind(this)` w handlerach delegowanych (pułapka, która
> wyłączyła wszystkie przyciski listy). P4 (faza 2) zrobione w tych
> samych konwencjach — plus harness, o którym była mowa: `tests/`
> (`p4-smoke.php` + `tests/jsdom/`) wyłapał dwa realne defekty, których
> nie wykryły `php -l`, `node --check` ani grep. Kolejna strona:
> **P7 (faza 3)**.

---

## 6. Risk register

| # | Risk | Impact | Mitigation | Owner | Status |
|---|------|--------|------------|-------|--------|
| R1 | Broken hard-coded URLs after file moves | High | Grep all `$.ajax`/redirect targets before and after each move; the JS hard-codes `/atte_ms_new` in ≥6 places | | ☐ |
| R2 | Silent behaviour change in a large JS file (cart 3261 LOC, receipts 2986 LOC) | High | Behaviour-preserving commits; manual smoke path per page | | ☐ |
| R3 | No automated tests, no linter, no CI in this repo | High | Manual smoke checklist per page (§Verification in each page block) | | ☐ |
| R4 | Scope creep into feature work | Medium | Keep business-logic changes out; separate commits | | ☐ |
| R5 | Polish UI text accidentally translated | Medium | Never touch visible strings in this pass | | ☐ |
| R6 | `Admin/Purchase` vs `purchases` divergence | Medium | Cross-cutting task C7 | | ☐ |
| R7 | `PurchaseActionHandler` (3099 LOC) is entangled with everything | High | **Treat as frozen until the last phase.** Its `getDeliveryState()` shape is the contract of the whole P1 page | | ☐ |
| R8 | Changing a JSON key silently breaks a consumer | High | Enumerate every consumer of a payload before renaming a key; the module mixes camelCase/snake_case | | ☐ |
| R9 | `close-po.*` is used by 3 modules | High | Never rename/move without grepping `purchases/documents` + `Admin/Purchase/Documents` | | ☐ |
| R10 | `receipts-view.php` vs `receipt-view.php` — one character apart | Medium | Any rename must update `index.php:252/289`, `docs/system/ROUTING.md`, `docs/code/MODULES.md` | | ☐ |
| R11 | Schema drift: `expected_delivery_date` and `delivery_line.currency` exist only via migrations, not in `atte_ms_struct.sql` | Medium | Do not regenerate or trust the schema dump; check the live DB | | ☐ |
| R12 | `PurchaseActionHandler` instantiates 9 repositories inline in 59 places | Medium | Changing to injection changes construction order — do it in one dedicated commit, late | | ☐ |
| R13 | `.htaccess` blocks all GETs to component files → the PHP 405 gate is unreachable; endpoints are POST-only by necessity | Low | Document the deviation; never add a GET endpoint | | ☐ |
| R14 | Deleting the "duplicate pack insert" workaround could change pack data | High | Before touching the pack writers, snapshot `list__vendor_part_pack` and compare row-for-row | | ☐ |
| R15 | `VendorPartRepository::update()` and `create()` have deliberately asymmetric signatures (pack list vs single qty) | Medium | Do not unify them in this pass | | ☐ |

---

## 7. Bug register — findings to be dealt with separately

Every defect found during the recon, recorded here. **None of these are part of
the structural reformat** — they are tracked and fixed in their own commits
(§5.1 suggests which first).

Severity:
**S1** = breaks the page / data loss / security · **S2** = wrong behaviour visible to the user ·
**S3** = wrong behaviour under an edge case · **S4** = polish / a11y / consistency.

Status column: `☐` = open. Tick when fixed and note the commit.

### 7.1 S1 — blocking, security and data-integrity defects

| # | Page | Location | What happens | Suggested fix | Status |
|---|------|----------|--------------|---------------|--------|
| B01 | P7 | `email-drafts-view.php:434,437` | `self::ed_vendor_chip(...)` called at global scope → **PHP fatal** `Cannot access "self" when no class scope is active`. Trigger: a vendor points at a draft that is not the global default | drop `self::` / move the helper to a class | ☑ `371d472` |
| B02 | P3 | `vendor-part-pack-add.php`, `vendor-part-comment.php` | **no method gate** — a GET request mutates data (pack list / comment). They are POST-only only by accident of `.htaccess` | add the POST gate | ☐ |
| B03 | P3 | `cart-active-docs.php` | **no method gate** — a GET returns the document set | add the POST gate | ☐ |
| B04 | P5 (and every page using the same helper) | `producers-view.js:253-254,272` | `esc()` escapes `& < >` but **not `"`** → a producer name containing a quote breaks out of the `title="…"` attribute (**XSS**) | use the existing `escAttr()` (`close-po.js:29`) everywhere | ☑ `a22899f` |
| B05 | P4 | `edit/vendor-edit-save.php:198-202`; `edit/vendor-parts-modal-list.php:156-165` | raw PDO message + SQLSTATE returned to the browser (table/column names leak) | log server-side, return a generic Polish message | ☐ | ☑ `0c60b92` |
| B06 | P5 | `edit/producer-edit-save.php:111-114,118-121` | raw PDO message + SQLSTATE returned to the browser | same as B05 | ☑ `c95e24c` |
| B07 | P6 | `edit/vendor-part-edit-save.php:216-219,223-226` | raw PDO message + SQLSTATE returned to the browser | same as B05 | ☐ |
| B08 | P7 | `edit/email-draft-edit-save.php:188-192` | raw PDO message + SQLSTATE returned to the browser | same as B05 | ☐ |
| B09 | P3 | `cart-create-document.php:129,166`; `vendor-shop-url.php:51` | raw exception text returned to the browser | same as B05 | ☐ |
| B10 | P4 | `class-vendorrepository.php:95` + `edit/vendor-edit-save.php:165-178` | **`isActive` silently dropped on CREATE** — the repository hard-codes `1`; creating a vendor as "Nieaktywny" stores it active, with no error | pass `isActive` to `create()` | ☐ | ☑ `36293ff` |
| B11 | P5 | `class-producerrepository.php:58-62` + `edit/producer-edit-save.php:75` | **same `isActive` bug** for producers | pass `isActive` to `create()` | ☑ `c95e24c` |
| B12 | P6 | `class-vendorpartrepository.php:389` + `edit/vendor-part-edit-save.php:140-149` | **same `isActive` bug** for vendor-parts | pass `isActive` to `create()` | ☐ |
| B13 | P5/P6/P7 | `src/classes/DB/class-basedb.php:108-121` → `BaseDB::update()` | returns `$query->execute()` → **`true` even when 0 rows matched**, so updating a deleted row reports success | return the affected-row count, or check the row first | ☑ `c95e24c` — poprawione w repozytorium producentów (`update()` sprawdza rekord); `BaseDB::update()` bez zmian → P6/P7 | ☑ `c95e24c` (producenci), `36293ff` (dostawcy) — `update()` sprawdza rekord w repozytorium; `BaseDB::update()` bez zmian → P6/P7 |
| B14 | P6 | `class-vendorpartrepository.php:351-354` vs `:391-395` | the docblock says `create()` does **not** insert packs while the code **does** → the seed pack is inserted **twice** and survives only thanks to `INSERT IGNORE` / `ON DUPLICATE KEY` | fix the contract; one writer for the pack table | ☐ |
| B15 | P3 | `cart-create-document.php:32-33` (docblock) | claims "the whole create is wrapped in a single transaction" — **false**: `PurchaseActionHandler::createDocument()` commits internally (`:80,88`), so a failed item insert leaves an **orphan header**, papered over by a hand-written `DELETE` (`:158-164`) | one real transaction, or use the repositories' `update()` | ☐ |
| B16 | P6 | `src/classes/Utils/ComponentRenderer/class-selectrenderer.php:261-284` | `renderArraySelect()` / `renderArraySelectWithSubtext()` inject vendor/producer/part names into `<option>` **without `htmlspecialchars`** (**XSS**) — the local `vp_render_options` does escape | escape in the shared renderer | ☐ |
| B17 | P2 | `documents-table.php` (whole file) | **no method gate** — a plain GET returns the default unfiltered document list | add the POST gate | ☐ |
| B18 | P3 | `vendor-part-search.php:25-28` | 403 is returned as **HTTP 200** with an error object → the client's `.done` runs the success path on an object → `vpSearchRows.forEach is not a function` → **the user sees no error at all** and `.fail` never runs | proper status code + envelope | ☐ |
| B19 | P3 | `cart-active-docs.php:24-28`, `cart-vendors-refresh.php`, `vendor-part-search.php` | 403/validation errors return **HTTP 200** → the client stores the error body as data → the badges silently render as "—" (**silent data loss, no error surfaced**) | proper status codes + `{success:false,error}` | ☐ |
| B20 | P3 | `cart-view.php:744` | `json_encode($vendorPartsIndex, JSON_UNESCAPED_UNICODE)` emitted unescaped inside `<script>` → a vendor/part name containing `</script>` **breaks the page** | add `JSON_HEX_TAG\|JSON_HEX_APOS\|JSON_HEX_AMP\|JSON_HEX_QUOT` | ☐ |
| B21 | P2 | `documents-table.php:164-169` vs `:178-210` | **deep-pagination bug**: `totalCount` sums both tables but the row set is capped per type → pages past ~5 come back **empty**, and the JS silently resets to page 1 (`documents-view.js:668-672`) | one pagination model across both types | ☐ |

### 7.2 S2 — wrong behaviour visible to the user

| # | Page | Location | What happens | Suggested fix | Status |
|---|------|----------|--------------|---------------|--------|
| B22 | P3 | `cart-vendors-refresh.php:34-50` | returns a **reduced** payload (no currency/lead time/comment) → after adding an article the **default currency silently reverts to PLN** (`cart-view.js:611-616` vs `:2242`) | return the full payload, or merge the endpoint into the repository one | ☐ |
| B23 | P2 | `document-send-ajax.php:121-128`, `documents-send-ajax-load.php:121-128` | the PO label map has **no `in_progress` key** → a PO in that state shows the raw machine value `in_progress` in the UI | add the key | ☐ |
| B24 | P2 | `documents-view.js:1204` | `plural(totalCount, 'dokumentu', …)` → **"z 5 dokumentu"** | use the correct triple (as at `:1141`) | ☐ |
| B25 | P2 | `document-send-ajax.php:76-84`, `document-confirm-ajax.php:78-86`, `document-rfq-respond-ajax.php:94-102`, `document-po-respond-ajax.php:139-153` | 4 date normalisers that **disagree** — the confirm endpoint rejects a `datetime-local` value that the PO-respond endpoint accepts | one normaliser | ☐ |
| B26 | P2 | `documents-view.js:496-516` vs `:734-761` | the same tile shows **two different numbers** in the toolbar and in the "Ukryte karty" modal | one counting source | ☐ |
| B27 | P2 | `documents-table.php:83-113` / `:114-146` | ~150-line per-item parsers duplicated in the RFQ/PO respond endpoints (the files call each other "Bliźniak") | one shared normaliser — keep the PO variant's `datetime-local` acceptance | ☐ |
| B28 | P2 | `documents-view.js:44-54`, `document-send-ajax.php:114-128`, `documents-send-ajax-load.php:113-128`, `documents-edit.php:198-227` | 4 state→label maps that **already disagree** — `converted` is rendered as "Skonwertowane na PO" / "Przekonwertowane" / "skonwertowane na PO" | one map | ☐ |
| B29 | P3 | `cart-view.js:533-560` | the cart's state map is **missing `converted` and `in_progress`** → those states render the **raw English token** | one shared map (B28) | ☐ |
| B30 | P3 | `cart-view.js:396-407` vs `:909-929` | the same value is rendered as **`2.5`** in one place and **`2,50`** in another (dot vs `pl-PL`) | one number format | ☐ |
| B31 | P3 | `cart-view.js:2030` | "Dodano 2 do istniejącej pozycji (**id 123**)" — exposes an **internal id** and prints a raw float | format the quantity, drop the id | ☐ |
| B32 | P3 | `cart-view.js:3204-3207` | "Usunąć pozycje dostawcy?" + "**zostanie trwale usuniętych**" — wrong number/gender agreement (wrong for n=1) | proper pluralisation | ☐ |
| B33 | P3 | `cart-view.js:1456` | "3 **wynik(ów)**" — the `(ów)` hack | proper pluralisation | ☐ |
| B34 | P3 | `cart-view.js:1747` vs `:1852` | "Pokaż **pozycje**" vs "Usuń wszystkie **pozycje**" — `pozycje`/`pozycji` mixed | one rule | ☐ |
| B35 | P7 | `email-drafts-view.php:111-117` | "**1 dostawców**" / "2 dostawców" — Polish needs *dostawca / dostawcy / dostawców* | proper pluralisation | ☐ |
| B36 | P7 | `email-draft-edit-save.php:133` | the raw enum list "**rfq, po, both**" is shown to the operator | Polish labels | ☐ |
| B37 | P5 | `producers-view.php:93,99` vs `:134-135` | "Aktywni/Nieaktywni" (tiles) vs "Aktywne/Nieaktywne" (toolbar) — the same dimension labelled two ways on one page | one wording | ☑ `a22899f` |
| B38 | P4 | `vendors-view.php:136-137` vs `:89,95` | the same defect on the vendors page ("Aktywne/Nieaktywne" vs "Aktywni/Nieaktywni") | one wording | ☐ | ☑ `31de5bc` |
| B39 | P5 | `producers-view.php:41` vs `:114` | the group is called "Niekompletne dane" but its single tile reads "Bez artykułów" | one wording | ☑ `a22899f` |
| B40 | P6 | `vendor-parts-view.php:64` vs `:141`, `:226` | one dimension with two names: "Niekompletne dane" vs "Bez opakowanie" | one wording | ☐ |
| B41 | P5 | `producers-view.js:98` + `producer-edit-view.js:123` | "Producent #" is followed by the **literal `1`**, not the real id | pass the real id | ☑ `a22899f` |
| B42 | P5 | `index.php:181` vs `producer-edit-view.php:203` | in CREATE mode the tab title says "**Edytuj producenta**" while the page says "Dodaj producenta" | title per mode | ☑ `ec55648` |
| B43 | P2 | `documents-view.php:118-121` vs `documents-table.php:87,118` | "Ukryj zakończone" claims to hide *skonwertowane / odebrane w całości / anulowane* but the SQL hides fewer states | fix the wording or the query | ☐ |
| B44 | P2 | `documents-view.php:167-174` vs `documents-view.js:85` | the tile "Częściowo przyjęte" actually covers **two** states (`in_progress` + `partially_received`), whose picker label is "Częściowo odebrane" | one label per state | ☐ |
| B45 | P1 | `receipts-view.php:219` vs `:281`, `receipts-view.js:67`, `receipts-helpers.php:91` | 3 different labels for the same PO state ("Przyjęcie w toku" / "Częściowo przyjęte") | one map | ☐ |
| B46 | P1 | `receipts-view.js:1219` | "N zamówień ma **pozycje** po terminie" — wrong for 5+ ("pozycji") | proper pluralisation | ☐ |
| B47 | P1 | `receipts-view.js:1602` vs `delivery-page.php:246` | the empty state says "Szkic zapisuje się sam, gdy zaczniesz wpisywać dostawę" — the flow now requires clicking "Zapisz dokument dostawcy" first | update the text | ☐ |
| B48 | P1 | `delivery-common.php:65` vs `delivery-page.js:281` | two different server-error messages for the same class of failure ("Błąd serwera" / "Błąd komunikacji z serwerem") | one wording | ☐ |
| B49 | P1 | `close-po.js:165-169` + `:484-487` | "przyjęto **0 z 0** pozycji" is shown although the queue only knows aggregates | hide the counts when unknown | ☐ |
| B50 | P5 | `producer-edit-save.php:65` | `($isActiveRaw === '0' || $isActiveRaw === 0)` — `$_POST` values are strings, so `=== 0` can never be true | drop the dead comparison | ☑ `c95e24c` |
| B51 | P5 | `producer-edit-save.php:92-95` | the "producer not found" branch is **dead** (see B13) — saving a deleted producer reports success | see B13 | ☑ `c95e24c` |
| B52 | P5 | `producer-edit-save.php:106-107` | the duplicate-name branch is **unreachable** — `list__producer` has no unique index and the repository performs no check; the comment claims otherwise | add a real uniqueness check, or drop the branch | ☑ `c95e24c` |
| B53 | P5/P6/P7/P4 | `producer-list.php:23,33`, `vp-list.php`, `vendor-list.php`, `email-draft-edit-save.php` | `$_POST['search']` is not type-checked → `search[]=x` reaches `trim((string)…)` → **"Array to string conversion"** | type-check the input | ☑ `8d8ad21` | ☑ `8d8ad21` (producenci), `0c60b92` (dostawcy) |
| B54 | P2 | `documents-table.php:90-142`, `:236,259,297,327,360` | **string-concatenated SQL** (10 sites) instead of prepared statements | bind the parameters | ☐ |
| B55 | P2 | `vendor-supplier-create-ajax.php:76-81` | the comment says the email check is "only a warning, does not block the save" but the code **exits with an error** | fix the comment or the code | ☐ |
| B56 | P2 | `vendor-supplier-update-ajax.php:61` | the error message leaks a raw English field key (`"Nieprawidłowa wartość pola {$f}."` → `job_title`) | use the Polish label | ☐ |
| B57 | P5 | `producer-edit-view.php:74` + `:82` | the vendor-part count and rows are fetched in **2 separate queries** for one number | one query | ☐ |
| B58 | P4/P5/P6/P7/P2/P3 | `index.php` + every view | the auth gate is **re-implemented in the views** although `index.php` already calls `requireAdmin()`; on the vendors/producers pages it sits **after** the header was flushed, so reaching it would emit "headers already sent" | delete the duplicated gates | ◐ `a22899f`, `ec55648` — producenci; pozostałe strony (P4/P6/P7/P2/P3) do zrobienia | ◐ `a22899f`, `ec55648` (producenci), `31de5bc` (dostawcy: `vendors-view.php` + `vendor-edit-view.php`); pozostałe strony (P6/P7/P2/P3) do zrobienia |
| B59 | P3 | `cart-view.js:2125` + `Admin/Purchase/VendorParts/vp-add.php` | the cart calls an endpoint in the **Admin tree** — the folder boundary is inverted | move the endpoint or document the dependency | ☐ |
| B60 | P3 | `cart-view.js:1590-1608` vs `:1620-1644` | **two independent caches** for the same endpoint → 2 POSTs, 2 payload shapes, 2 invalidation paths | one cache | ☐ |
| B61 | P3 | `cart-view.js:1607`, `:1639-1643` | a **failed** active-docs fetch is indistinguishable from "no documents" → the badges show "—" with no error | surface the failure | ☐ |
| B62 | P3 | `cart-view.js:2227-2229`, `:2702-2704`, `:2772-2776`, `:1458` | the server's Polish error message is **discarded** and replaced by a generic string | surface `r.error` | ☐ |
| B63 | P1 | `delivery-page.js:3143` | `.catch(function () {})` **silently swallows** the error | handle it | ☐ |
| B64 | P1 | `close-po.js:381`, `:441` | the `.fail` handler falls back to the raw status string as the user-facing message ("error") | use a Polish message | ☐ |
| B65 | P1 | `delivery-page.js:2590`, `:2805`, `:2818` | raw server error strings are surfaced to the operator without translation | translate | ☐ |
| B66 | P4 | `vendor-edit-view.js:120-125` | every supplier mutation does a **full page reload**, discarding the unsaved vendor form | update in place | ☐ | ☑ `056deed` |
| B67 | P4 | `edit/vendor-edit-save.php:184-185` | `update()` + `toggleActive()` are 2 statements with **no transaction** → a failure between them leaves the row half-updated | one transaction | ☐ | ☑ `36293ff` |
| B68 | P4/P5/P6/P7 | the save endpoints | multi-statement writes (row + pointer table) are **not transactional** | one transaction | ☐ | ◐ `36293ff` (dostawcy), `c95e24c` (producenci) — zapis jednym UPDATE; P6/P7 do zrobienia |
| B69 | P2/P5/P6/P4/P3 | the JS | URLs are built from a **hard-coded `/atte_ms_new`** prefix → every deep-link breaks on a different prefix or port (and `cart-create-document.php:170` / `index.php:277` hard-code `http://`) | one URL builder fed by `BASEURL` / `COMPONENTS_PATH` | ☐ | ◐ `a22899f` (P5), `31de5bc` (P4) — adresy z serwera + adres własnego skryptu; P2/P6/P3 do zrobienia |
| B70 | P3 | `cart-view.php:348-350` + `cart-view.js` (854, 872, 938, 1077, 1377) | a **hidden `<select>` is used as the data bus** — its `data-*` attributes are the page's de-facto API, so any markup change is a behaviour change | a real payload | ☐ |
| B71 | P2 | `documents-table.php` + `documents-view.js:660` | `snapshot_ts` is sent on every request and **never read** by the endpoint | implement or remove | ☐ |
| B72 | P2 | `documents-view.php:59-62` | a duplicate auth gate redirects to `/` while `requireAdmin()` redirects to `/login` — two auth conventions on one page | delete the duplicate | ☐ |
| B73 | P3 | `cart-vendors-refresh.php:14` | the docblock says "GET only, no params" while the code **enforces POST** | fix the docblock | ☐ |
| B74 | P1 | `delivery-common.php:24` | `JSON_PARTIAL_OUTPUT_ON_ERROR` → on an encoding failure PHP emits **partial/invalid JSON** with HTTP 200 | fail loudly | ☐ |
| B75 | P1 | `delivery-line-allocate.php:25-33` | no `po_item_id > 0` check and a non-numeric `quantity` passes through | validate | ☐ |
| B76 | P1 | `delivery-line-save.php:20,34-42` | the quantity is passed to the handler as a **raw string**, with no numeric validation at the endpoint | validate | ☐ |
| B77 | P1 | `delivery-list.php:28` | the endpoint returns **up to 5,000 rows** in one payload; the client then filters locally | server-side filtering | ☐ |
| B78 | P1 | `receipts-view.js:39,1566-1569` | "Pokaż więcej" increments the page size by 500 client-side instead of paging | real paging | ☐ |

### 7.3 S3 — edge cases and dead code

| # | Page | Location | What happens | Suggested fix | Status |
|---|------|----------|--------------|---------------|--------|
| B79 | P1 | `receipts-history.php` (205 lines) | **no caller** since the 2026-11-11 migration — duplicated paging SQL | delete | ☐ |
| B80 | P1 | `receipt-get.php` (110 lines) | **no caller** — it served the modal that was replaced by the detail page | delete | ☑ `7637992` |
| B81 | P1 | `receipts-view.php:58` | includes `receipts-helpers.php` but **never calls a single `rx_*` function** | drop the include | ☐ |
| B82 | P1 | `receipts-view.php:49-50`, `receipts-ui.css:3,1148,1153` | references to a **deleted stylesheet** `receipts.css` | remove | ☐ |
| B83 | P1 | `receipts-history.php:84,163` | comments point at JS functions that **no longer exist** (`applyHistoryView()`, `historyRowHtml()`) | remove | ☐ |
| B84 | P1 | `delivery-post-preview.php:19` | `$userId` is assigned and never used | remove | ☐ |
| B85 | P1 | `close-po.js:143-206` vs `:474-500` | the `items` branch is **unreachable** — no caller ever passes a position list | remove | ☐ |
| B86 | P1 | `close-po.js:448-451` | `window.ReceiptClosePo` is exported but **never called** anywhere | remove | ☐ |
| B87 | P1 | `receipts-ui.css:411-680`, `delivery-ui.css:1025-1053,1129` | legacy `.rx-qrow` / `.dv-legacy` / `.dv-byvendor` CSS with **no markup anywhere in the repo** | delete | ☐ |
| B88 | P1 | `receipts-queue.php:104,138,187`, `delivery-common.php:131` | the `in_progress` state is still filtered/counted although **nothing produces it** since Q4 | decide and remove | ☐ |
| B89 | P4 | `Admin/Purchase/Vendors/vendor-part-toggle-active.php` | **no caller anywhere** — an orphan endpoint that is still publicly reachable | delete | ☐ | ☑ `31de5bc` |
| B90 | P4 | `edit/table-row-template.php` | contains only an HTML comment — **no template**; included by the list page from the `edit/` folder | delete | ☐ | ☑ `31de5bc` |
| B91 | P5 | `edit/table-row-template.php` | the same — the `producerRowTemplate` id is referenced nowhere | delete | ☐ |
| B92 | P6 | `table-row-template.php` | the same — the template id is referenced nowhere | delete | ☐ |
| B93 | P6 | `vp-search-parts.php`, `vp-search-producers.php`, `vp-search-units.php` | **no callers**, GET-only → unreachable behind `.htaccess:24`; they return a bare array, breaking the envelope | delete | ☐ |
| B94 | P2 | `document-confirm-ajax.php` (117 lines) | **no caller** — superseded by `document-po-respond-ajax.php` | delete | ☐ |
| B95 | P2 | `Admin/Purchase/RFQs/search-vendor-parts.php` + the whole `Admin/Purchase/RFQs/` folder | **no references**; the folder has no `index.php` case | delete | ☐ |
| B96 | P3 | `cart-view.js:336-344` | `destroyAndReinitSelectpicker` — **no callers** | delete | ☐ |
| B97 | P3 | `cart-view.js:106-108` | `$cartQtyWrap`, `$cartPriceWrap`, `$cartCurrencyWrap` — **never referenced** | delete | ☐ |
| B98 | P3 | `cart-view.js:50` (+ 9 write sites) | `state.lastDerived` is **write-only** — never read | delete | ☐ |
| B99 | P3 | `purchases.css:7-15,19-28` | `#selectionDocsHeader…`, `.clear-picker-link`, `.select-vendor-link` — **no markup anywhere** | delete | ☐ |
| B100 | P4/P5/P6 | `vendor-list.php:75`, `producer-list.php:70`, `vp-list.php:81` | the `stats['all']` COUNT is computed on every list load and **never used** | remove | ☑ `8d8ad21` | ☑ `8d8ad21` (producenci), `0c60b92` (dostawcy) |
| B101 | P4/P5/P6 | `vendors-view.js:93-108`, `producers-view.js:87-105`, `vendor-parts-view.js:106-124` | the `?updated/?created` flash blocks are **unreachable** — nothing ever navigates back with those params | remove | ☑ `a22899f` | ☑ `a22899f` (producenci), `31de5bc` (dostawcy) |
| B102 | P4/P5/P6 | `vendor-edit-view.js:160-165`, `producer-edit-view.js:438`, `vendor-part-edit-view.js:438` | the `&created=1` flag is appended to the edit URL, but the **edit page never reads it** | remove | ☑ `25a32da` | ☑ `25a32da` (producenci), `056deed` (dostawcy) |
| B103 | P6 | `edit/vendor-part-edit-save.php:86-91` | the pack-validation loop is **unreachable** — entries are already filtered to `$f > 0` | remove | ☐ |
| B104 | P6 | `class-vendorpartrepository.php:81-97,99-117,139-157,513-527` | `getAll`, `getByVendor`, `getByPart`, `getPackQuantities` — **zero call sites** | delete | ☐ |
| B105 | shared | `class-vendorrepository.php:38,269`; `class-producerrepository.php:24,41`; `class-emaildraftrepository.php:469`; `class-rfqrepository.php:41,55,68`; `class-purchaseorderrepository.php:46,60,73`; `class-orderreceiptrepository.php:90,140`; `class-deliveryrepository.php:92,101,113,127`; `class-vendorsupplierrepository.php:115,149,203` | **18 public repository methods with zero call sites** | delete | ◐ `c95e24c` — repozytorium producentów (`getAll`, `getByName`, `countVendorParts`); pozostałe repozytoria → P4/P6/P7 | ◐ `c95e24c` (producenci), `36293ff` (dostawcy: `VendorRepository::getAll()` + `countSuppliers()`, `VendorSupplierRepository::listByVendor()` + `setPrimary()` + `countPrimariesForVendor()`); pozostałe → P6/P7 |
| B106 | shared | `class-purchaseactionhandler.php:221,391,1351,1675` | 4 public handler methods with zero call sites | delete | ☐ |
| B107 | shared | 9 DTO files (`class-vendor.php:4`, `class-producer.php:4`, `class-vendorpart.php:4`, `class-vendorsupplier.php:4`, `class-rfq.php:4`, `class-rfqitem.php:4`, `class-purchaseorder.php:4`, `class-purchaseorderitem.php:4`, `class-orderreceipt.php:4`) | `use Atte\DB\MsaDB;` is imported but **never used** | remove | ◐ `c95e24c` — DTO producenta; pozostałe 8 plików → P4/P6/P7 (4 z nich w zamrożonym `Order/`) | ◐ `c95e24c` (DTO producenta), `36293ff` (DTO `Vendor` + `VendorSupplier`); pozostałe 7 plików → P6/P7 (4 w zamrożonym `Order/`) |
| B108 | shared | `class-vendorpart.php:13,36` | `vendorJmId` is typed `int` (non-nullable) but the DB allows NULL → it is coerced to `0` and rendered as "no unit selected" | make it `?int` | ☐ |
| B109 | shared | `class-vendorpartrepository.php:170-173,226-233` | the `searchAlsoPartName` flag exists **only** for a view concern (the vendor modal) — a view concern documented inside the data layer | move it to the query that needs it | ☐ |
| B110 | shared | `class-vendorpartrepository.php:456-459` | the comment claims "PDO rolls back automatically when `inTransaction()` is false on entry" but the method **calls `beginTransaction()` itself** | fix the comment | ☐ |
| B111 | shared | `class-vendorpartrepository.php:220` vs `vp-search-*.php:13` | LIKE escaping differs — the repository escapes `\` too, the endpoints do not | unify | ☐ |
| B112 | shared | `class-emaildraftrepository.php:22,142,192-194,520-523` | 3 inconsistent projection shapes from one repository (camelCase / snake_case / stdClass) | unify | ☐ |
| B113 | shared | `class-purchaseactionhandler.php:210` | `itemRepository(string $type)` has **no return type** | add it | ☐ |
| B114 | shared | `class-purchaseactionhandler.php:2002,2140,2160,1882,1901,1927` | untyped parameters in the delivery flow | type them | ☐ |
| B115 | shared | 13 repository/handler files | `private $MsaDB;` — untyped property, always set from a typed constructor argument | type it | ☐ |
| B116 | shared | `class-deliverymatcher.php:36` vs `class-purchaseactionhandler.php:2531,2541,2542,2577` vs `delivery-common.php:147` | the same epsilon is written **3 ways** (`1e-6`, `0.000001`) | one constant | ☐ |
| B117 | shared | `class-purchaseactionhandler.php` (59 sites) | the 9 repositories are instantiated **inline** instead of being injected | inject them (last) | ☐ |
| B118 | shared | `class-purchaseorderitemrepository.php:23`, `class-deliverylinerepository.php:30,117` | the code selects `expected_delivery_date` and `delivery_line.currency`, which exist **only via migration scripts** — not in `atte_ms_struct.sql` | keep the schema dump in sync | ☐ |
| B119 | docs | `docs/code/CLASSES.md:487` | claims `PurchaseActionHandler` is "~460 lines" — it is **3,099** | fix | ☑ `1ff50cd` |
| B120 | docs | `docs/system/ROUTING.md:108` | documents the route as `admin/purchase/cart` — the real route is `purchase/cart` | fix | ☐ |
| B121 | docs | `docs/system/ROUTING.md:109` | documents a route `admin/purchase/receipts` that **no longer exists** | fix | ☐ |
| B122 | docs | `docs/code/MODULES.md:296-299` | documents `cart-action.php` — the file **no longer exists** | fix | ☐ |
| B123 | docs | `docs/code/MODULES.md:337` | says `purchases.css` lives in `assets/layout/` — it lives in `components/purchases/cart/` | fix | ☐ |
| B124 | docs | `index.php:214-218` | a stale comment says the include path is "a placeholder until the designer lane publishes it" — it **is** published | fix | ☐ |
| B125 | docs | `documents-send.php:40`, `documents-send-ajax-load.php:408` | both point at a **non-existent** `documents-send-get.php`; the log tag says `'documents-send-get error'` | fix | ☐ |
| B126 | docs | `documents-send-ajax-load.php:11` | the docblock says "**GET** (query string)" but the file enforces POST | fix | ☐ |

### 7.4 S4 — consistency, accessibility and polish

| # | Page | Location | What happens | Suggested fix | Status |
|---|------|----------|--------------|---------------|--------|
| B127 | P1/P2/P3 | the cart grid, the document list, the cart table | the tables are `div`-based with the header row `aria-hidden` → a screen reader hears **no column names** (P1/P2) or no cell names (P3) | real table semantics, or `role="row"/"cell"` + header labels | ☐ |
| B128 | P3 | `cart-view.js:1856` | the cart table header row is `aria-hidden="true"` and the per-cell labels are `display:none` on desktop | as B127 | ☐ |
| B129 | P3 | `cart-view.js:1440-1444` | the search-result counter has no `aria-live` → the count is silent for AT | add a live region | ☐ |
| B130 | P1 | `delivery-page.php:339-341`, `delivery-page.js:2114` | the combobox has no `aria-activedescendant`, the options have **no `id`**, and there is no `aria-haspopup` → the highlighted option is not announced | complete the combobox pattern | ☐ |
| B131 | P1 | `delivery-page.js:3090-3106` | the click-to-confirm pattern changes the button label with **no `aria-live`** | add a live region | ☐ |
| B132 | P1 | `delivery-page.php:511` | the post modal is `data-backdrop="static" data-keyboard="false"` → the operator cannot escape with Esc, and the cancel button is hidden until the preview loads | allow Esc | ☐ |
| B133 | P1 | `receipts-view.js:1653`, `delivery-page.js:2799,2810` | `window.confirm()` is used for the draft delete and the delivery cancel (the project convention reserves it for destructive ops — these qualify, but an in-app modal is the house style) | use the in-app modal | ☐ |
| B134 | P1/P4/P5/P6/P7 | the edit forms | `<form>` without `action` + a `disabled` submit → the form is **unusable without JS**, and a manual POST is dropped by the `.htaccess` POST rule | add a fallback / a `<noscript>` hint | ◐ `ec55648` — producenci; pozostałe strony do zrobienia | ◐ `ec55648` (producenci), `056deed` (dostawcy: `action` + `<noscript>` + 303 z endpointu); pozostałe strony do zrobienia |
| B135 | P4/P5/P6/P7 | the edit pages | the collapsed-card summary is a mouse-only `<p>` with a click handler (the header button is the accessible control) | make the summary non-interactive, or focusable | ☑ `ec55648` — producenci (podsumowania kart mają `role="button"` + klawiaturę) | ☑ `ec55648` (producenci), `056deed` (dostawcy) |
| B136 | P5 | `producers-view.js:271-272` | the row `aria-label` is **identical on every row** → a screen-reader user cannot tell which producer the button edits | name the row | ☑ `a22899f` |
| B137 | P6 | `vendor-parts-view.php:110-129` vs `:213-216` | two mirrored "Status" controls with **inconsistent ARIA** (`aria-pressed` on one, not the other) | unify | ☐ |
| B138 | P6 | `vendor-parts-view.js:207-212` | clicking the last lit status tile does **nothing at all** — the rule is only in a `title` attribute | announce the reason | ☐ |
| B139 | P6 | `vendor-parts-view.php:220,230-235` | the visible segment labels are `aria-hidden="true"`; the date inputs have only `aria-label` | add visible labels | ☐ |
| B140 | P7 | `email-draft-edit-view.php:517-527` | the collapse header is a `<div role="button">` with **no `tabindex`** → not keyboard-operable | make it a real `<button>` | ☐ |
| B141 | P7 | `email-draft-edit-view.php:586` | the "Status" radio group has no `for`/`id`/`aria-labelledby` (the adjacent "Typ dokumentu" group does) | label it | ☐ |
| B142 | P7 | `email-drafts-view.php:463` | the row edit button's `aria-label` is identical on every row | name the row | ☐ |
| B143 | P2 | `rfq-convert-modal.php:62` | `aria-label="Close"` (English) while the identical button on the same page says "Zamknij" | unify | ☐ |
| B144 | P2 | `documents-view.js:1059-1075` | `aria-expanded="false"` is hard-coded and never updated after the menu opens | update it | ☐ |
| B145 | P2/P5/P6 | the pagers | the current page is not marked with `aria-current="page"`; the entries are `href="#"` dead links | mark the current page | ☐ |
| B146 | P1 | `receipt-view.php:292-295` | an **inline `onclick`** handler in the template | move it to `receipt-view.js` | ☐ |
| B147 | P1 | `receipts-view.php:111-133` | `role="tablist"` is on a `<ul>` whose children are `<li>` → the ARIA parent/child relation is broken | use the proper structure | ☐ |
| B148 | P1 | `receipts-view.php:114,121,128` | `aria-selected` is hard-coded although Bootstrap manages it | let Bootstrap own it | ☐ |
| B149 | P1 | `delivery-page.php:183` | the element carries both `rx-seg` and `dv-seg` — two styling systems on one control | one | ☐ |
| B150 | P1 | `delivery-page.php:125,264,406` | most `<section>`s have no `aria-labelledby` | add it | ☐ |
| B151 | P4/P5/P6/P3 | the list pages | the stat tiles carry `aria-pressed="false"` in the markup although the default state is on → wrong before JS runs | set the correct initial state | ☑ `a22899f` | ☑ `a22899f` (producenci), `31de5bc` (dostawcy) |
| B152 | P2 | `documents-view.php:373-375` | the "Ukryte karty" modal shows **three footer buttons** at once (two look primary) | one primary action | ☐ |
| B153 | P2 | `documents-view.js:1352-1384` | the `?closed=` alert says "Zamówienie … anulowano" even when the closed document was an **RFQ** | make it type-aware | ☐ |
| B154 | P2 | `rfq-convert-modal.php:51` + `documents-view.php:394` | the shared modal has **no CSS on P2** (`.dx-modal` exists only in the Admin tree) → it looks different on the two pages | ship the CSS with the widget | ☐ |
| B155 | P3 | `cart-view.php:1734-1739` | the "+" button carries `role="tab"` although it is an **action** | fix the role | ☐ |
| B156 | P3 | `cart-view.php:383-396` vs `cart-view.js:1485-1487` | one table emits `scope="col"`, the other does not — two conventions on one page | unify | ☐ |
| B157 | P3 | `cart-view.php:733`, `cart-view.php:637` | `role="alert"` on one box, but the search-status counter has no live-region role | unify | ☐ |
| B158 | P3 | `cart-view.php:21,266,314,338,356,359,366,378,403,415,424,437,444,484,503,530,533,544,564,571,598,615,637,661` | **20 inline `style="display:none"`** (18 of them) — avoidable; the page already uses `d-none`/`d-flex` elsewhere | use the classes | ☐ |
| B159 | P2/P5/P6/P3 | the list pages | 6 inline `style="width:…"` skeleton spans / inline column widths | move to CSS | ☐ |
| B160 | P4 | `edit/vendor-edit-view.php:879,979-981,1110,1115` | 5 inline styles (margin + 4 column widths) | move to CSS | ☐ | ☑ `056deed` |
| B161 | P7 | `email-drafts-view.php:371-379`, `email-draft-edit-view.php:157,523,568-570` | 8 inline styles (column widths, letter-spacing) | move to CSS | ☐ |
| B162 | P7/P4/P5 | the edit views | the module has **no CSS file** — 426 lines of inline `<style>` live in the two PHP views | extract to CSS | ☐ |
| B163 | P4 | `vendors-ui.css:118-137` | a **byte-identical** `@media (max-width: 575.98px)` block, duplicated | remove one | ☐ | ☑ `31de5bc` |
| B164 | P6 | `vendor-parts-ui.css:50-82`, `:36` | re-implements the shared `.rx-stat-group*` block that already exists in `receipts-ui.css:1419-1448` | use the shared block | ☐ |
| B165 | P3 | `purchases.css:39-46` vs `cart-ui.css:144-145`; `documents-ui.css:35-55` vs `cart-ui.css:105-120` | `.packages-uneven` and the RFQ/PO tag block are duplicated (the copy has a drifted `min-width`) | one definition | ☐ |
| B166 | P4 | `vendors-ui.css` / `vendor-edit-ui.css` | `.vx-sep` and `.vxe-vp-sep` are used in the markup but **have no CSS rule** | define or remove | ☐ | ☑ `31de5bc` + `056deed` — klasy `.vx-sep` / `.vxe-vp-sep` usunięte, separator rysuje wspólne `.text-faint` |
| B167 | P4 | `vendors-view.js:481` | `setBusy()` toggles `is-spinning` but **no `.is-spinning` rule exists** → the refresh icon never spins | add the rule | ☐ | ☑ — nie jest defektem: reguła `.is-spinning .rx-spin-icon` jest w `receipts-ui.css:389`, a strona ładuje `receipts-ui.css` jako bazę — ikona odświeżania kręci się |
| B168 | P5 | `producers-view.php:83,104` | `prx-stat-group--status` / `--gaps` modifier classes have **no CSS rule** | define or remove | ☑ `a22899f` |
| B169 | P5 | `producer-edit-view.php:455` | `id="prVpCollapse"` is referenced nowhere | remove | ☑ `ec55648` |
| B170 | P5 | `producer-edit-view.php:91-97` | `pr_fmt_qty()` returns an **already-escaped** string in one branch and a raw one in the other, and the caller escapes again | one escaping contract | ☐ |
| B171 | P5 | `producer-edit-view.php:514` + `:482` | a `const`-style local (`$COMMENT_TRUNCATE_AT`) is reassigned on every loop iteration | hoist it | ☐ |
| B172 | P5 | `producer-edit-view.php:483` vs `:73` | `$isActive` shadows the meaning of `$producerIsActive` | rename | ☐ |
| B173 | P4 | `edit/vendor-edit-view.php:937,943` vs `:550,556` | two sibling forms use the same radio `name="isActive"` — a footgun (correct today, fragile tomorrow) | namespace the names | ☐ | ☑ `056deed` |
| B174 | P4 | `edit/vendor-edit-view.php:995-1005` | every supplier row embeds a **full JSON copy** of the row in `data-supplier-json`, duplicating the rendered cells | pass an id instead | ☐ | ☑ `056deed` |
| B175 | P4 | `edit/vendor-edit-view.php:989-990` | the inactive badge is **red** here, while the list deliberately uses **neutral grey** ("never red" per the code comment) | one semantic | ☐ | ☑ `056deed` |
| B176 | P4 | `edit/vendor-edit-view.php:1067-1070` vs `vendor-parts-modal-list.php:74-77` | the search placeholder promises a **producer search that is not implemented** | match the behaviour | ☐ | ☑ — nie jest defektem: modal wyszukuje po numerze u dostawcy, numerze u producenta, nazwie producenta (`p.name`) i nazwie części (`searchAlsoPartName`) — placeholder zgadza się z wyszukiwaniem |
| B177 | P4 | `edit/vendor-edit-view.php:200,741`; `vendors-view.php:200`; `vendors-view.js:287` | "**Lead time**" left in English in an otherwise Polish UI | translate | ☐ | ☑ `31de5bc` + `056deed` |
| B178 | P4 | `vendor-list.php:87` vs `vendor-parts-modal-list.php` | the page size is returned as `itemsPerPage` in one endpoint and `per_page` in the other | one key | ☐ | ☑ `0c60b92` |
| B179 | P5 | `producer-list.php:48` vs `class-producerrepository.php:176` | the page size is hard-coded to 10 while the repository's default is 25 | one source | ☐ |
| B180 | P5 | `producer-list.php:41-43` vs `producers-view.js:55` | the server's `status` fallback is `all` while the page's default is `active` | align | ☐ |
| B181 | P6 | `vendor-parts-view.js:49,166-170` vs `class-vendorpartrepository.php:252-255` | one boolean travels in **3 representations** (`'all'` → `'true'/'false'/null` → `bool`) | one representation | ☐ |
| B182 | P6 | `vp-list.php:56-74` vs `:56` | the response mixes camelCase entity keys with a snake_case POST contract | unify | ☐ |
| B183 | P6 | `vendor-parts-view.php:60`, `vendor-part-edit-view.php:148` | the URLs are built as `'http://' . BASEURL` → an **http downgrade** on an HTTPS deployment | relative URLs | ☐ |
| B184 | P6 | `vendor-parts-view.js:46-47`, `vendor-part-edit-view.js:99`, `vendors-view.js:55-56`, `producers-view.js:50,53` | the JS hard-codes `/atte_ms_new` while the PHP builds the same URL from `BASEURL` → **two sources of truth** | one | ☐ | ☑ `31de5bc` — P4: adresy z serwera (`data-add-url`/`data-edit-url`/`data-save-url`) + adres endpointu z adresu własnego skryptu |
| B185 | P6 | `edit/vendor-part-edit-view.php:358` vs `vendor-edit-view.php:436` | `<form method="post">` without an `action` → a JS-less submit POSTs to a router URL and the input is silently discarded | add a fallback | ☐ |
| B186 | P6 | `edit/vendor-part-edit-view.php:552` | the pack rows are emitted as **one 700-character line** → unreadable, unmergeable | one row per line | ☐ |
| B187 | P6 | `edit/vendor-part-edit-view.php:552-563` | the pack inputs are `required` while the help text says "leave the list empty if the part is not packed" → an empty-but-present row blocks submit | reconcile | ☐ |
| B188 | P6 | `class-vendorpart.php:7,30` + `:4` | formatting inconsistency + an unused import | tidy | ☐ |
| B189 | P1 | `delivery-page.php:540-544`; `cart-view.php:743-745` | `window.DV_MAGAZINES` / `VENDOR_PARTS_INDEX` — page globals set from an inline `<script>` | a `data-` payload | ☐ |
| B190 | P1 | `receipts-view.js:266-295,1450-1455,1583` | 7 module-level mutable maps of UI state outside the DOM | one state object | ☐ |
| B191 | P1 | `delivery-page.js:43-67` | the `S` object mixes 24 unrelated concerns and is mutated from 13 sections | split | ☐ |
| B192 | P1 | `delivery-page.js:57-65,292,652-655` | 4 independent "is something in flight" flags + a promise chain, with no documented ownership | one writer per flag | ☐ |
| B193 | P2/P3 | the list JS | 19 / ~30 loose module-level `let`s, no single page state object | one state object | ☐ |
| B194 | P2 | `documents-view.js:1204`, `:1225` | the code uses `.dx-toolbar` as a JS hook — **no CSS rule defines it** anywhere | define it or use a stable id | ☐ |
| B195 | P2 | `documents-view.js:382-383` + `documents-ui.css:213` | the "hidden tiles" button is hidden **three** ways (`d-none` + the `hidden` property + `display:none !important`) | one | ☐ |
| B196 | P2 | `documents-view.js:685` vs `:1376` | `setAlert` is used unguarded in one place and guarded in another | guard everywhere | ☐ |
| B197 | P3 | `cart-view.js:1303` | the shop-URL flow opens `about:blank` **before** the AJAX call; if the user cancels, the blank tab stays open | close it on cancel | ☐ |
| B198 | P3 | `cart-view.js:29-35`, `:42-55` + ~15 loose `let`s | 2 competing top-level state objects plus state outside both | one state object | ☐ |
| B199 | P3 | `cart-view.js:58-118` | ~60 DOM refs are `let` but never reassigned → `const` per the project rule | `const` | ☐ |
| B200 | P3 | `cart-view.js:1-24` | the header docblock describes a picker that is now a hidden `<select>` | rewrite | ☐ |
| B201 | P3 | `cart-view.js:402` vs the sibling pages | `formatQty`/`formatPrice`/`escapeHtml` vs `fmtQty`/`fmtPrice`/`esc` elsewhere | one naming family | ☐ |
| B202 | P4 | `vendor-list.php:23-27` | `filterBool()` is a **global** function name in a directly-served file (collision risk) | prefix or privatise | ☐ | ☑ `0c60b92` |
| B203 | P4 | `vendors-view.js:505` | `listXhr` is never nulled after completion → the next `abort()` aborts a finished request | null it | ☐ | ☑ `31de5bc` |
| B204 | P4 | `vendors-view.js:500` | `setAlert('', null)` clears the alert only **by accident** of the `!message` check | use the documented empty-string form | ☐ | ☑ `31de5bc` — `setAlert('')` (udokumentowana forma pustego komunikatu) |
| B205 | P4 | `edit/vendor-edit-view.js:885-889` | the vendor-parts `.fail` handler **drops the server payload** entirely | surface it | ☐ | ☑ `056deed` |
| B206 | P1 | `receipts-view.js:221-224` + `:1660` | an already-escaped message is passed to `showAlert`, which injects it as HTML → correct only by accident | one escaping contract | ☐ |
| B207 | P7 | `email-draft-edit-view.js:312` vs `email-draft-edit-view.php:163` | the JS counts with `String.length` (UTF-16) and the server with `mb_strlen` → they disagree | one rule | ☐ |
| B208 | P7 | `email-draft-edit-view.js:34-35`, `:157-161` | the rationale cites `refreshMailtoHref()`, which **no longer exists** | remove | ☐ |
| B209 | P7 | `email-draft-edit-view.js:5-39` | the docblock numbers "Pięć spraw" as 1, 2, **5**, 3, 4 | renumber | ☐ |
| B210 | P7 | `email-draft-edit-view.php:568-570` + `email-draft-edit-view.js:139` | the sample document number `RFQ/2026/0001` is hard-coded in **two** places | one fixture | ☐ |
| B211 | P7 | `email-draft-edit-view.php:546` vs `items-format.js:315-325` | the editor's preview substitutes an HTML table, but the real mail carries a `<<<ATTE_ITEMS_TABLE>>>` marker — the preview is **not** what lands in the mail | align | ☐ |
| B212 | shared | 12 files | `esc()` implemented 12 times, with 2 different implementations | one shared helper | ☐ |
| B213 | shared | `documents-send-ajax-load.php:165-229` vs `documents-table.php:285-342` | the value-breakdown query is duplicated and the copy **says so in a comment** | one | ☐ |
| B214 | shared | `class-deliverymatcher.php:302` vs `delivery-common.php:133` vs `receipts-queue.php:119` vs `delivery-vendors.php:26` | the "open PO items" query exists **4×** — one is a verbatim copy of the matcher's | one | ☐ |
| B215 | shared | 5 locations | the pack-size `GROUP_CONCAT` query exists **5×** | one | ☐ |
| B216 | shared | 4 locations | the pack-list normalisation exists **4×** | one | ☐ |
| B217 | shared | 19 sites / 6 files | the comma-decimal parse exists 19 times | one helper | ☐ |
| B218 | shared | 4 repositories | `buildSearchWhere()` + `count()` + `search()` are copy-pasted per repository | one base | ☐ |
| B219 | shared | 3 repositories | `normaliseDate()` exists 3× with 3 variants | one | ☐ |
| B220 | shared | 2 repositories | `normaliseVendorReference()` exists 2×, byte-identical | one | ☐ |
| B221 | shared | `class-emaildraftrepository.php:28-30,148-150,195-197,288-290` | the `is_default_rfq/is_default_po` JOIN block is repeated 4× | one | ☐ |
| B222 | shared | `receipt-get.php:28,52`, `receipt-view.php:65,76`, `class-orderreceiptrepository.php:21-33` | the receipt header/item JOIN exists 3× | one | ☐ |
| B223 | shared | `document-item-{add,update,delete,merge}.php` (6 sites / 4 files) | the `$type === 'po' ? … : …` table mapping is repeated | one helper | ☐ |
| B224 | shared | 4 files | the doc-state guard block is repeated | one helper | ☐ |
| B225 | shared | `documents-send.js:1432` vs `email-draft-edit-view.js:115` | the template substitution is implemented twice | one | ☐ |
| B226 | shared | `documents-send.js:2946-2960` vs `email-draft-edit-view.js:186-205` | `insertAtCursor` is implemented twice (the wizard calls the editor's a "bliźniak") | one | ☐ |
| B227 | shared | `cart-view.js:413-416` vs `:2978` | the pack-divisibility rule is implemented twice with **different epsilons** | one | ☐ |
| B228 | shared | 36 files / 3 shapes | the auth+method gate boilerplate is written 36 times in 3 different shapes | one helper | ☐ |
| B229 | shared | P4/P5/P6 list pages | the list-page scaffolding (`triBool`, `gatherFilters`, `renderStats`, `renderPagination`, `skeletonHtml`, …) is copied 3–4× | one base module | ☐ |
| B230 | shared | the module | 3 JSON key conventions coexist (camelCase / snake_case / mixed within one payload) | one, migrated consumer-by-consumer | ☐ |
| B231 | shared | the module | 3 error-code conventions coexist (403/405, 200+`success:false`, bare `{error}`) | one | ☐ |
| B232 | shared | the module | `nosniff` is sent by some endpoints and not others | one | ☐ |
| B233 | shared | `close-po.js:57-60` vs the sibling files | `ROOT_DIR` / `COMPONENTS_PATH` are declared as `const` **shadowing** the same-named globals | one source | ☐ |
| B234 | shared | `close-po.js:57-60`, `receipts-view.js:32`, `delivery-page.js:19-20` | 3 different fallbacks for `COMPONENTS_PATH`, one hard-coding the magic path | one | ☐ |
| B235 | shared | the module | the file names mix `documents-*` / `document-*` / `vendor-supplier-*` / `rfq-convert*` prefixes; `documents-table.php` is an endpoint named like a partial | one naming scheme | ☐ |

### 7.5 Summary

| Severity | Count |
|----------|-------|
| S1 | 21 |
| S2 | 57 |
| S3 | 50 |
| S4 | 109 |
| **Total** | **235** |

Roughly a third of the S3+S4 items are dead code and duplication rather than
user-visible defects — they belong to the structural reformat (§3, §4.4), not to
a separate bug-fix pass.

---

## 8. Progress log

| Date | Page | Change | Files touched | Verified by | Commit |
|------|------|--------|---------------|-------------|--------|
| 2026-11-30 | — | Recon pass over all 7 pages + the shared layer; plan filled in | `docs/procurement/REFORMAT_PLAN.md` | — | `11056ec` |
| 2026-11-30 | — | Bug register added (235 findings, §7) | `docs/procurement/REFORMAT_PLAN.md` | — | this commit |
| 2026-11-30 | P5 | Producers page: shared helper modules, repository + endpoint fixes, list page, edit page split into partials, docs | `Admin/Purchase/_shared/**`, `Admin/Purchase/Producers/**`, `class-producerrepository.php`, `class-producer.php`, `index.php`, `docs/code/**` | `php -l` (12 files), grep checks (0 `var`, 0 inline `style`, 1 `echo`+`exit` per path, 0 SQL), CLI repository smoke test (ROLLBACK), HTTP POST unauth → 403 JSON, CLI render of all three view modes | `7637992` … `1ff50cd` |
| 2026-11-30 | P5 | Fix: `.bind(this)` w handlerach delegowanych listy gasił wszystkie przyciski poza „Odśwież" (regresja z refaktoru) — zweryfikowane w jsdom | `Admin/Purchase/Producers/producers-view.js` | jsdom: kafelek / segment / pager / menu stron / wyszukiwarka / odświeżanie | `19d7944` |
| 2026-11-30 | P4 | Dostawcy: repozytorium szanuje `isActive` (create + update w jednym UPDATE, `false` dla brakującego rekordu), polskie komunikaty wyjątków, martwe metody repozytoriów usunięte | `class-vendorrepository.php`, `class-vendor.php`, `class-vendorsupplier.php`, `class-vendorsupplierrepository.php` | `php tests/p4-smoke.php` (transakcja + ROLLBACK) | `36293ff` |
| 2026-11-30 | P4 | Dostawcy: 7 endpointów zgodne z kontraktem (JSON + nosniff + bramki + walidacja + jeden `echo json_encode` + `exit`), brak wycieku PDO/SQLSTATE, `itemsPerPage` zamiast `per_page` | `vendor-list.php`, `vendor-edit-save.php`, `vendor-parts-modal-list.php`, `supplier-{add,update,toggle-active}.php`, `_shared/purchase-format.php`, `_shared/purchase-helpers.js` | `php tests/p4-smoke.php` — bramki 403, kontrakt JSON, walidacje | `0c60b92` |
| 2026-11-30 | P4 | Dostawcy: lista przepisana na wzorze P5 (namespace `window.VendorsPage`, adresy z serwera, wspólne helpery), martwe pliki usunięte | `Vendors/vendors-view.{php,js}`, `Vendors/vendors-ui.css` | `php -l`, `node --check`, grep (0 `var`, 0 inline `style`), `node tests/jsdom/p4-list.js` (18/18) | `31de5bc` |
| 2026-11-30 | P4 | Dostawcy: karta dostawcy podzielona na shell + partiali + 4 moduły JS; osoby kontaktowe aktualizowane w miejscu (bez przeładowania strony) | `Vendors/edit/**`, `Vendors/supplier-list.php` | `php -l` ×16, `node --check` ×7, `node tests/jsdom/p4-edit.js` (24/24) | `056deed` |
| 2026-11-30 | P4 | Harness weryfikacyjny P4 w repo (`tests/p4-smoke.php`, `tests/p4-render.php`, `tests/jsdom/*.js`) — wyłapał dwa realne defekty (segment filtra nic nie robił; `title=` z `esc()` przerywał się na cudzysłowie) | `tests/**`, `.gitignore` | `node tests/jsdom/p4-list.js`, `node tests/jsdom/p4-edit.js` | `815796f` |
| 2026-11-30 | P4 | Dokumentacja modułu i klas odświeżona (pliki strony, `Vendor`, `VendorRepository`, `VendorSupplierRepository`) | `docs/code/MODULES.md`, `docs/code/CLASSES.md` | — | `c5c592d` |
| 2026-11-30 | P4 | Plan: zaznaczone pozycje P4.2–P4.4, 35 wierszy rejestru §7, hotfixy H4/H5, faza 2 w §5.2, 6 wierszy w §8 | `docs/procurement/REFORMAT_PLAN.md` | — | `e23c2de` |
| 2026-11-30 | P4 | Drobne: usunięty nieużywany `$vrEsc` w widoku; przełącznik statusu osoby kontaktowej nie jest już ignorowany przy zapisie (status idzie razem z danymi, gdy flaga jest podana) | `Vendors/edit/vendor-edit-view.php`, `Vendors/supplier-update.php`, `class-vendorsupplierrepository.php`, `tests/p4-smoke.php` | `php tests/p4-smoke.php` — 3 nowe asercje statusu osoby | `99d96e5`, `39f3825` |
| 2026-11-30 | P4 | Test zgodności podsumowania karty PHP↔JS (`tests/p4-summary-parity.js`) — wyłapał rozjazd: PHP zostawiał znaki nowej linii w wartości, JS je spinał | `tests/p4-summary.php`, `tests/jsdom/p4-summary-parity.js`, `_shared/purchase-format.php` | `node tests/jsdom/p4-summary-parity.js` — 22/22 | `ed9d80c` |
| 2026-11-30 | P4 | Przegląd kodu po zakończeniu P4 wyłapał regresję: moduł listy artykułów stracił pola `seq`/`xhr`/`loadedOnce`/`timer`, więc `++this.seq` dawało NaN, a `NaN !== NaN` odrzucało każdą odpowiedź — lista w modalu nigdy się nie rysowała. Naprawione i objęte testem (test sprawdza wyrenderowane wiersze, nie tylko wysłane żądanie) | `Vendors/edit/vendor-parts-list.js`, `tests/jsdom/p4-edit.js` | `node tests/jsdom/p4-edit.js` — 28/28 | `5acff48` |
| 2026-11-30 | P4 | Drobne: PHP spina teraz U+FEFF tak samo jak JS (różnicę w podsumowaniu karty) | `_shared/purchase-format.php`, `tests/jsdom/p4-summary-parity.js` | `node tests/jsdom/p4-summary-parity.js` — 26/26 | `719cd24` |

---

## 9. Open questions

1.
2.
3.
