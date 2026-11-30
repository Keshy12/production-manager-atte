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

| File | LOC | Role | Action (☐ keep ☐ refactor ☐ split ☐ merge ☐ delete ☐ rename) | Notes |
|------|-----|------|----------------------------------------------|-------|
| `delivery-page.js` | 2986 | Delivery (invoice/WZ) page logic | | |
| `receipts-ui.css` | 1803 | Page styles | | |
| `receipts-view.js` | 1588 | Receipts list logic | | |
| `delivery-ui.css` | 1067 | Delivery page styles | | |
| `receipt-view.php` | 523 | Receipt detail modal | | |
| `delivery-page.php` | 507 | Delivery page markup | | |
| `close-po.js` | 462 | Close-PO flow | | |
| `receipts-view.php` | 354 | Receipts list markup | | |
| `receipts-queue.php` | 214 | Queue section | | |
| `receipts-history.php` | 191 | History section | | |
| `delivery-common.php` | 166 | Shared helpers | | |
| `close-po-modal.php` | 166 | Close-PO modal markup | | |
| `receipt-close-po.php` | 119 | Close-PO endpoint | | |
| `receipts-helpers.php` | 107 | Shared helpers | | |
| `receipt-get.php` | 102 | Receipt fetch endpoint | | |
| `delivery-part-search.php` | 87 | Part search endpoint | | |
| `delivery-vendors.php` | 54 | Vendors endpoint | | |
| `delivery-line-save.php` | 41 | Line save endpoint | | |
| `delivery-post.php` | 37 | Post endpoint | | |
| `delivery-list.php` | 35 | List endpoint | | |
| `receipt-view.js` | 34 | Receipt modal logic | | |
| `delivery-line-allocate.php` | 34 | Allocation endpoint | | |
| `delivery-post-preview.php` | 28 | Preview endpoint | | |
| `delivery-create.php` | 26 | Create endpoint | | |
| `delivery-cancel.php` | 23 | Cancel endpoint | | |
| `delivery-open-items.php` | 22 | Open items endpoint | | |
| `delivery-header-save.php` | 21 | Header save endpoint | | |
| `delivery-get.php` | 17 | Fetch endpoint | | |
| `delivery-discard.php` | 17 | Discard endpoint | | |
| `delivery-line-delete.php` | 16 | Line delete endpoint | | |

#### P1.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Receipts list (queue + history) | `/purchase/receipts` | | | | | ☐ |
| Receipt detail modal | `/purchase/receipts/view?id=N` | | | | | ☐ |
| Delivery / invoice entry | `/purchase/receipts/new` | | | | | ☐ |
| Close-PO flow | from receipt detail | | | | | ☐ |
| Part search in delivery | modal in delivery page | | | | | ☐ |

#### P1.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1 | | | | | ☐ |
| 2 | | | | | ☐ |

#### P1.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | list each endpoint + expected JSON | | |
| UI smoke | open `/purchase/receipts`, create a delivery, save a line, post | | |
| Regression | existing receipts still listed; close-PO still works | | |

---

### P2 — `/atte_ms_new/purchase/documents` (Zamówienia / zapytania)

**Route(s):** `purchase/documents`
**Entry point:** `public_html/components/purchases/documents/documents-view.php`

#### P2.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `documents-view.js` | 1268 | List logic | | |
| `documents-ui.css` | 511 | Page styles | | |
| `documents-send-ajax-load.php` | 392 | Send-flow loader | | |
| `documents-table.php` | 372 | Table markup | | |
| `documents-view.php` | 367 | Page markup | | |
| `document-po-respond-ajax.php` | 367 | PO respond endpoint | | |
| `document-rfq-respond-ajax.php` | 311 | RFQ respond endpoint | | |
| `rfq-convert.js` | 146 | RFQ→PO conversion | | |
| `document-send-ajax.php` | 146 | Send endpoint | | |
| `vendor-supplier-create-ajax.php` | 123 | Supplier create | | |
| `vendor-supplier-update-ajax.php` | 118 | Supplier update | | |
| `document-confirm-ajax.php` | 105 | Confirm endpoint | | |
| `rfq-convert-modal.php` | 84 | Conversion modal | | |
| `document-cancel-ajax.php` | 74 | Cancel endpoint | | |

#### P2.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Document list (RFQ + PO) | `/purchase/documents` | | | | | ☐ |
| RFQ respond | modal | | | | | ☐ |
| PO respond | modal | | | | | ☐ |
| RFQ → PO convert | modal | | | | | ☐ |
| Send document | modal | | | | | ☐ |
| Confirm / cancel | row action | | | | | ☐ |
| Vendor supplier add/edit | modal | | | | | ☐ |

#### P2.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1 | | | | | ☐ |

#### P2.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | list each endpoint + expected JSON | | |
| UI smoke | list → respond → convert → send | | |
| Regression | document states still correct after confirm/cancel | | |

---

### P3 — `/atte_ms_new/purchase/cart` (Koszyk)

**Route(s):** `purchase/cart`
**Entry point:** `public_html/components/purchases/cart/cart-view.php`

#### P3.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `cart-view.js` | 3261 | Cart logic (largest file in the module) | | |
| `cart-ui.css` | 951 | Page styles | | |
| `cart-view.php` | 707 | Page markup | | |
| `cart-create-document.php` | 164 | Creates RFQ/PO from cart | | |
| `cart-active-docs.php` | 121 | Active documents list | | |
| `vendor-part-search.php` | 107 | Part search endpoint | | |
| `purchases.css` | 70 | Shared styles | | |
| `vendor-part-pack-add.php` | 67 | Pack add endpoint | | |
| `cart-vendors-refresh.php` | 66 | Vendors refresh endpoint | | |
| `vendor-shop-url.php` | 46 | Shop URL endpoint | | |
| `vendor-part-comment.php` | 32 | Comment endpoint | | |

#### P3.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Cart page | `/purchase/cart` | | | | | ☐ |
| Part search | modal | | | | | ☐ |
| Vendor grouping | inline | | | | | ☐ |
| Pack size / comment | inline | | | | | ☐ |
| Submit → document | action | | | | | ☐ |

#### P3.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1 | | | | | ☐ |

> Note: `cart-view.js` at 3261 LOC is the single biggest file here — decide
> explicitly whether it gets split (by concern: state, rendering, network,
> validation) and record the decision here:
> **Decision:** ☐ split ☐ keep as one file — rationale: …

#### P3.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | list each endpoint + expected JSON | | |
| UI smoke | add part → set qty/pack → comment → submit | | |
| Regression | submitted cart still creates correct document | | |

---

### P4 — `/atte_ms_new/admin/purchase/vendors` (Dostawcy)

**Route(s):** `admin/purchase/vendors`, `admin/purchase/vendors/edit`
**Entry point:** `public_html/components/Admin/Purchase/Vendors/vendors-view.php`

#### P4.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `edit/vendor-edit-view.php` | 1065 | Edit markup | | |
| `edit/vendor-edit-view.js` | 915 | Edit logic | | |
| `edit/vendor-edit-ui.css` | 792 | Edit styles | | |
| `vendors-view.js` | 553 | List logic | | |
| `vendors-ui.css` | 275 | List styles | | |
| `vendors-view.php` | 191 | List markup | | |
| `edit/vendor-edit-save.php` | 189 | Save endpoint | | |
| `edit/vendor-parts-modal-list.php` | 151 | Vendor-parts modal list | | |
| `vendor-list.php` | 82 | List partial | | |
| `supplier-update.php` | 40 | Supplier update endpoint | | |
| `supplier-add.php` | 36 | Supplier add endpoint | | |
| `edit/table-row-template.php` | 36 | Row template | | |
| `vendor-part-toggle-active.php` | 31 | Toggle endpoint | | |
| `supplier-toggle-active.php` | 31 | Toggle endpoint | | |

#### P4.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Vendors list | `/admin/purchase/vendors` | | | | | ☐ |
| Vendor edit | `/admin/purchase/vendors/edit?id=N` | | | | | ☐ |
| Contact persons (suppliers) | inside edit | | | | | ☐ |
| Vendor-parts modal | inside edit | | | | | ☐ |

#### P4.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1 | | | | | ☐ |

#### P4.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | list each endpoint + expected JSON | | |
| UI smoke | list → edit → add contact → toggle active | | |
| Regression | vendor data unchanged after save | | |

---

### P5 — `/atte_ms_new/admin/purchase/producers` (Producenci)

**Route(s):** `admin/purchase/producers`, `admin/purchase/producers/edit`
**Entry point:** `public_html/components/Admin/Purchase/Producers/producers-view.php`

#### P5.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `edit/producer-edit-ui.css` | 620 | Edit styles | | |
| `producers-view.js` | 518 | List logic | | |
| `edit/producer-edit-view.php` | 513 | Edit markup | | |
| `edit/producer-edit-view.js` | 260 | Edit logic | | |
| `producers-ui.css` | 246 | List styles | | |
| `producers-view.php` | 175 | List markup | | |
| `edit/producer-edit-save.php` | 110 | Save endpoint | | |
| `producer-list.php` | 77 | List partial | | |
| `edit/table-row-template.php` | 27 | Row template | | |

#### P5.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Producers list | `/admin/purchase/producers` | | | | | ☐ |
| Producer edit | `/admin/purchase/producers/edit?id=N` | | | | | ☐ |

#### P5.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1 | | | | | ☐ |

#### P5.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | list each endpoint + expected JSON | | |
| UI smoke | list → edit → save → toggle | | |
| Regression | producer data unchanged after save | | |

---

### P6 — `/atte_ms_new/admin/purchase/vendor-parts` (Artykuły u dostawcy)

**Route(s):** `admin/purchase/vendor-parts`, `admin/purchase/vendor-parts/edit`
**Entry point:** `public_html/components/Admin/Purchase/VendorParts/vendor-parts-view.php`

#### P6.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `vendor-parts-view.js` | 662 | List logic | | |
| `edit/vendor-part-edit-view.php` | 623 | Edit markup | | |
| `edit/vendor-part-edit-ui.css` | 544 | Edit styles | | |
| `edit/vendor-part-edit-view.js` | 433 | Edit logic | | |
| `vendor-parts-ui.css` | 302 | List styles | | |
| `vendor-parts-view.php` | 253 | List markup | | |
| `edit/vendor-part-edit-save.php` | 209 | Save endpoint | | |
| `vp-add.php` | 113 | Add endpoint | | |
| `vp-list.php` | 89 | List partial | | |
| `vp-filter-options.php` | 46 | Filter options endpoint | | |
| `table-row-template.php` | 35 | Row template | | |
| `vp-search-units.php` | 34 | Units search endpoint | | |
| `vp-search-producers.php` | 34 | Producers search endpoint | | |
| `vp-search-parts.php` | 34 | Parts search endpoint | | |

#### P6.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Vendor-parts list + filters | `/admin/purchase/vendor-parts` | | | | | ☐ |
| Vendor-part edit | `/admin/purchase/vendor-parts/edit?id=N` | | | | | ☐ |
| Part / producer / unit lookups | modals in edit | | | | | ☐ |

#### P6.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1 | | | | | ☐ |

#### P6.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | list each endpoint + expected JSON | | |
| UI smoke | filter list → edit → change pack size → save | | |
| Regression | `picked_pack_size` / pack fallback behaviour unchanged | | |

---

### P7 — `/atte_ms_new/admin/purchase/email-drafts` (Szkice e-maili)

**Route(s):** `admin/purchase/email-drafts`, `admin/purchase/email-drafts/edit`
**Entry point:** `public_html/components/Admin/Purchase/EmailDrafts/email-drafts-view.php`

#### P7.1 Current inventory (pre-filled)

| File | LOC | Role | Action | Notes |
|------|-----|------|--------|-------|
| `edit/email-draft-edit-view.php` | 641 | Edit markup | | |
| `email-drafts-view.php` | 455 | List markup | | |
| `edit/email-draft-edit-view.js` | 401 | Edit logic | | |
| `edit/email-draft-edit-save.php` | 180 | Save endpoint | | |

#### P7.2 Views to reformat (fill in)

| View | URL / trigger | Files involved | Problems seen | Wanted result | Priority | Status |
|------|---------------|----------------|---------------|---------------|----------|--------|
| Draft list | `/admin/purchase/email-drafts` | | | | | ☐ |
| Draft edit | `/admin/purchase/email-drafts/edit?id=N` | | | | | ☐ |

#### P7.3 Work items (fill in)

| # | Area | Task | Est. | Depends on | Status |
|---|------|------|-----|-------------|--------|
| 1 | | | | | ☐ |

#### P7.4 Verification (fill in)

| Check | Command / manual step | Result | Date |
|-------|------------------------|--------|------|
| Syntax | `php -l` on each touched file | | |
| Endpoints | list each endpoint + expected JSON | | |
| UI smoke | create/edit/save a draft | | |
| Regression | saved drafts render the same in the send flow | | |

---

## 4. Cross-cutting work (not tied to one page)

| # | Area | Task | Est. | Status |
|---|------|------|-----|--------|
| C1 | Shared | Decide on one canonical endpoint naming scheme and apply it everywhere | | ☐ |
| C2 | Shared | Decide on one canonical JSON response/error shape and apply it everywhere | | ☐ |
| C3 | Shared | Extract duplicated lookups (parts, producers, units, vendors) into one helper | | ☐ |
| C4 | Shared | Extract duplicated list-row templates into one shared template | | ☐ |
| C5 | Shared | Consolidate `*-ui.css` files that duplicate the same rules | | ☐ |
| C6 | Shared | Move shared page logic into `src/classes/Utils/Purchase/` where it is domain logic, not view logic | | ☐ |
| C7 | Shared | Align `purchases/**` and `Admin/Purchase/**` folder/file naming | | ☐ |
| C8 | Shared | Verify every hard-coded URL in JS/PHP against `index.php` after any move | | ☐ |
| C9 | Docs | Update `docs/code/MODULES.md`, `docs/code/CLASSES.md`, `docs/system/ROUTING.md` | | ☐ |

---

## 5. Order of work

| Phase | Pages | Rationale | Status |
|-------|-------|-----------|--------|
| 0 | — | Fill in this document (plans for every page) | ☐ |
| 1 | P5 (producers) | Smallest surface; validates the conventions on a low-risk page | ☐ |
| 2 | P4 (vendors) | Same shape as P5; reuses the conventions | ☐ |
| 3 | P7 (email-drafts) | Small, isolated | ☐ |
| 4 | P6 (vendor-parts) | Medium; depends on producers/vendors being settled | ☐ |
| 5 | P2 (documents) | Medium; shared domain with Admin/Purchase/Documents | ☐ |
| 6 | P3 (cart) | Large JS file; do after conventions are proven | ☐ |
| 7 | P1 (receipts) | Largest and most complex; last | ☐ |

> Alternative order is acceptable — record the reason here:
> **Decision:** …

---

## 6. Risk register

| # | Risk | Impact | Mitigation | Owner | Status |
|---|------|--------|------------|-------|--------|
| R1 | Broken hard-coded URLs after file moves | High | Grep all `$.ajax`/redirect targets before and after each move | | ☐ |
| R2 | Silent behaviour change in a large JS file (cart, receipts) | High | Behaviour-preserving commits; manual smoke path per page | | ☐ |
| R3 | No automated tests in this repo | High | Manual smoke checklist per page (see each page's §Verification) | | ☐ |
| R4 | Scope creep into feature work | Medium | Keep business-logic changes out; separate commits | | ☐ |
| R5 | Polish UI text accidentally translated | Medium | Never touch visible strings in this pass | | ☐ |
| R6 | Admin/Purchase vs purchases/ divergence | Medium | Cross-cutting task C7 | | ☐ |

---

## 7. Progress log

| Date | Page | Change | Files touched | Verified by | Commit |
|------|------|--------|---------------|-------------|--------|
| | | | | | |

---

## 8. Open questions

1.
2.
3.
