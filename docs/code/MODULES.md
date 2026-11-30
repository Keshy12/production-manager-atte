# ATTE Production Manager — Module Reference

---

## 1. Admin/ — Master Administration Module (59 PHP files)

**Purpose:** Central administration hub for BOM management, component CRUD, magazine editing, user profile management, and Flowpin/Google Sheets synchronization. Largest module in the codebase.

### Admin Sub-Modules

#### Admin/BOM/ — Bill of Materials Management (22 files)

**Purpose:** Manages BOM (Bill of Materials) for SKU, THT, and SMD devices. Handles CSV upload, dictionary mapping, and BOM row editing.

**Key files:**
- `upload-bom-view.php` — CSV upload interface with side-by-side comparison (MSA DB vs CSV file)
- `edit-bom-view.php` — BOM editor with SKU/THT/SMD type selection, warehouse selector, price calculation
- `edit-dictionary-view.php` — ValuePackage dictionary editor (maps CSV values to components)

**Routes:** `/admin/bom/upload`, `/admin/bom/edit`, `/admin/bom/dictionary`

**Key Utils classes:**
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Renders dropdown selects for BOM components
- `Atte\Utils\UserRepository` — Gets current user's warehouse assignment
- `Atte\DB\MsaDB` — MSA database access

**Database tables:**
- `bom__smd` — SMD BOM definitions
- `bom__tht` — THT BOM definitions
- `bom__sku` — SKU BOM definitions
- `ref__valuepackage` — ValuePackage dictionary (maps CSV names to components)
- `ref__package_exclude` — Package exclusion dictionary
- `magazine__list` — Warehouse list for BOM assignment
- `list__laminate` — Laminate types
- `inventory__smd`, `inventory__tht`, `inventory__sku` — Component inventory

**Notable behaviors:**
- BOM upload (`upload-bom-view.php`) posts to `upload-csv.php` which validates device name/version against the database
- The `edit-bom-view.php` calculates total BOM price using price data from Flowpin
- `$_GET['type']` parameter ('sku', 'tht', 'smd') determines which BOM type is being edited
- Dictionary editor supports auto-pick via URL parameters (`?dictionary=ref__ValuePackage&value=XYZ`)

---

#### Admin/Components/ — Component CRUD (10 files)

**Purpose:** Create, edit, clone, and detect new components. Supports SKU, THT, SMD, Laminates, and generic Parts.

**Key files:**
- `detect-parts-view.php` — Detects new parts from Flowpin sync that don't exist in MSA database
- `edit-component-view.php` — Full component editor with clone functionality, device images, and auto-produce flags

**Routes:** `/admin/components/edit`, `/admin/components/detect-new-parts`

**Key Utils classes:**
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Renders device selects
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `list__sku` — SKU device list
- `list__tht` — THT device list
- `list__smd` — SMD device list
- `list__laminate` — Laminate list
- `part__group` — Part group categories
- `part__type` — Part type classifications
- `part__unit` — Part unit of measure

**Notable behaviors:**
- Detect new parts view highlights new parts in green, changed parts in yellow
- Clicking a yellow "cell-edited" field shows the difference
- Component editor allows cloning an existing device as template for new one
- THT components have marking options (circle, triangle, square) shown as visual images
- `autoProduce` checkbox enables automatic production when component is out of stock

---

#### Admin/Magazines/ — Warehouse Management (3 files)

**Purpose:** CRUD operations for magazines (warehouses). Only type_id=1 (main) magazines cannot be disabled.

**Key files:**
- `edit-magazines-view.php` — Magazine list with add/edit/disable functionality

**Routes:** `/admin/magazines/edit`

**Key Utils classes:**
- `Atte\Utils\MagazineRepository` — Magazine data access
- `Atte\Utils\UserRepository` — User-magazine assignments
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `magazine__list` — Warehouse/sub-magazine definitions
- `user` — User accounts with `sub_magazine_id` foreign key

**Notable behaviors:**
- Admin-only access enforced by `$_SESSION['isAdmin']` check
- Cannot disable type_id=1 magazines (main ATTE warehouse)
- Shows assigned users for each magazine
- Disabled magazines shown with gray background

---

#### Admin/Profiles/ — User Profile Management (6 files)

**Purpose:** Create/edit user profiles, assign warehouses, set admin privileges, manage produced devices (THT/SMD) per user.

**Key files:**
- `edit-profile-view.php` — User profile editor with device assignments
- `device-produced-template.php` — Template for device-produced multi-select

**Routes:** `/admin/profiles/edit`

**Key Utils classes:**
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Renders user/device selects
- `Atte\Utils\UserRepository` — User data access
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `user` — User accounts (login, password, name, surname, email, isAdmin, isActive)
- `magazine__list` — Warehouse assignments
- `used__tht` — User-THT device assignments
- `used__smd` — User-SMD device assignments

**Notable behaviors:**
- Profile editor can create new SUB MAG (type_id=2) warehouses
- Password verification required for admin operations
- THT/SMD device assignments restrict which devices a user can produce
- Creating new profile auto-generates warehouse name as "SUB MAG XX: Name"

---

#### Admin/Synchronization/ — External System Sync (18 files)

**Purpose:** Bidirectional sync with Flowpin ERP and Google Sheets. Handles data import/export and price updates.

**Key files:**

**flowpin/ sub-module (11 files):**
- `flowpin-status-view.php` — Main sync dashboard with two tabs: Update and Sessions
- `flowpin-sku-analyze.php` — Pre-sync analysis of data before Flowpin update
- `sessions/flowpin-sessions-view.php` — Historical session browser

**sheets/ sub-module (7 files):**
- `flowpin-sheets-view.php` — Google Sheets integration hub with 3 tabs: Integration, Update Prices, Import Orders
- `from-orders-view.php` — Import orders from Google Sheets
- `update-prices-view.php` — Sync component prices from Sheets

**Routes:** `/admin/synchronization/flowpin`, `/admin/synchronization/sheets`

**Key Utils classes:**
- `Atte\Utils\Locker` — File-based distributed lock (prevents concurrent sync)
- `Atte\DB\MsaDB` — MSA database
- `Atte\Api\GoogleSheets` — Google Sheets API wrapper
- `Atte\Api\GoogleOAuth` — OAuth token management

**Database tables:**
- `ref__timestamp` — Tracks last sync timestamps
- `ref__flowpin_update_progress` — Session status tracking
- `inventory__sku`, `inventory__tht`, `inventory__smd`, `inventory__parts` — Inventory with `flowpin_update_session_id`
- `inventory__transfer_groups` — Transfer groups created during sync

**Notable behaviors:**
- Lock file mechanism (`flowpin.lock`) prevents concurrent Flowpin sync
- Stale sessions (lock removed but status='running') are auto-detected and marked as error
- Pre-sync analysis identifies issues with users, devices, and warehouses before actual sync
- Sheets sync exports: warehouse data, BOM_FLAT, BOM_FLAT_SKU, warehouse comparison
- Import orders from Sheets creates commissions and transfers

#### Admin/Purchase/ — Procurement Module — Master Data (P1) (62 files)

**Purpose:** Manage vendors (dostawcy), their contact persons, producers (producenci), and the per-(vendor × producer × part) catalog row. This is Phase 1 of the procurement module — RFQ/PO/receipt flows come in later phases (see `docs/procurement/PLAN.md`).

**Key files (Vendors):**
- `Vendors/vendors-view.php` — list page markup: header, stat tiles (filter shortcuts), toolbar, results line, table shell. The URLs it needs (add/edit) are rendered server-side and passed to the JS as `data-add-url` / `data-edit-url`
- `Vendors/vendors-view.js` — list logic (filters, tiles, pagination, rows); one namespace object `window.VendorsPage`
- `Vendors/vendor-list.php` — `POST` endpoint behind the list; returns `{success, rows, total, page, itemsPerPage, stats}`
- `Vendors/vendors-ui.css` — list styles on top of `purchases/receipts/receipts-ui.css`
- `Vendors/edit/vendor-edit-view.php` — dual-mode dedicated edit/create page (rendered on `GET /admin/purchase/vendors/edit`; `?id=N` for EDIT, absent/zero for CREATE). The four form cards and the relations modal live in `Vendors/edit/partials/`
- `Vendors/edit/vendor-edit-save.php` — `POST` endpoint that backs the edit page (create + update, every column in one statement). Returns JSON for AJAX; without JavaScript it answers 303 and redirects back to the edit page
- `Vendors/edit/vendor-parts-modal-list.php` — `POST` endpoint for the read-only vendor-parts list inside the relations modal (filtered, paginated)
- `Vendors/edit/vendor-{edit-view,form,suppliers,parts-list,modal}.js` — the edit page is split into a bootstrap (`window.VendorsEdit`) and four modules: form + collapsed cards + pickers, contact persons, vendor parts in the modal, modal behaviour
- `Vendors/edit/vendor-edit-ui.css` — edit styles (collapsible card system, `vxe-` prefix)
- `Vendors/supplier-{list,add,update,toggle-active}.php` — contact persons: the list is loaded over AJAX and refreshed **in place** after a change, so the vendor form does not lose unsaved edits

**Key files (Producers):**
- `Producers/producers-view.php` — list page markup: header, stat tiles (filter shortcuts), toolbar, results line, table shell. The URLs it needs (add/edit) are rendered server-side and passed to the JS as `data-add-url` / `data-edit-url`
- `Producers/producers-view.js` — list logic (filters, tiles, pagination, rows); one namespace object `window.ProducersPage`
- `Producers/producer-list.php` — `POST` endpoint behind the list; returns `{success, rows, total, page, itemsPerPage, stats}`
- `Producers/producers-ui.css` — list styles on top of `purchases/receipts/receipts-ui.css`
- `Producers/edit/producer-edit-view.php` — dual-mode dedicated edit/create page (rendered on `GET /admin/purchase/producers/edit`; `?id=N` for EDIT, absent/zero for CREATE). The three form cards and the vendor-parts modal live in `Producers/edit/partials/`
- `Producers/edit/producer-edit-save.php` — `POST` endpoint that backs the edit page (create + update). Returns JSON for AJAX; without JavaScript it answers 303 and redirects back to the edit page
- `Producers/edit/producer-edit-view.js` — dirty-form enable, AJAX submit, collapsible cards
- `Producers/edit/producer-edit-ui.css` — edit styles (collapsible card system, `pre-` prefix)

**Shared helpers (all Admin/Purchase pages):**
- `_shared/purchase-helpers.js` — one copy of `esc` / `escAttr` / `fmtQty` / `fmtMoney` / `plural` / `triBool` / the skeleton-row builder / the pager buttons / the card-summary builder, exposed as `window.PurchaseUI`
- `_shared/purchase-format.php` — one copy of the PHP-side helpers: `prx_url()`, `prx_esc()`, `prx_esc_text()`, `prx_fmt_qty()`, `prx_count_label()`, `prx_render_packs()`, `prx_summary_missing()`, `prx_summary_one_line()`, `prx_card_summary()`

`prx_card_summary()` and `PurchaseUI.cardSummary()` build the collapsed-card summary line from the same item list, so the PHP render and the JS refresh cannot drift apart.

**Key files (VendorParts):**
- `VendorParts/vendor-parts-view.php` — list with 4 searchable FK dropdowns (vendor/producer/part/unit); renders rows from `vendor-parts-view.js`
- `VendorParts/edit/vendor-part-edit-view.php` — dual-mode dedicated edit/create page (rendered on `GET /admin/purchase/vendor-parts/edit`; `?id=N` for EDIT, absent/zero for CREATE); pre-populates every VP field including multi-pack sizes and `isActive` in EDIT mode, renders an empty form in CREATE mode
- `VendorParts/edit/vendor-part-edit-save.php` — `POST` endpoint that backs the edit page; updates the VP header + replaces the pack set atomically via `VendorPartRepository::update()`
- `VendorParts/edit/vendor-part-edit-view.js` — multi-pack add/remove row UX
- `VendorParts/vp-{add,list,filter-options}.php`
- `VendorParts/vp-search-{producers,parts,units}.php` — AJAX search endpoints consumed by the Vendors page's add-VP modal (the Vendors page still uses the original modal flow). `vp-search-vendors.php` was removed when the VendorParts edit flow moved to a dedicated page (the edit page pre-renders the full vendor list server-side).
- `VendorParts/table-row-template.php`, `VendorParts/vendor-parts-view.js`

**Key Utils classes (foundation, `Atte\Utils\Purchase\Master`):**
- `Vendor` + `VendorRepository` — CRUD + `search()` / `count()` (filter map) + `countVendorParts`; `create()` and `update()` honour `isActive`, and `update()` writes every column in one statement and returns `false` for a missing row
- `VendorSupplier` + `VendorSupplierRepository` — contact persons per vendor; `create()` honours `isActive`, `update()` returns `false` for a missing row
- `Producer` + `ProducerRepository` — manufacturer catalogue; `ProducerRepository::create()` honours `isActive` and rejects a duplicate name, `update()` writes name + comment + status in one statement and returns `false` for a missing row
- `VendorPart` + `VendorPartRepository` — joined queries against `list__vendor`, `list__producer`, `list__parts`, `part__unit`; `existsForVendorAndPartNo()` for uniqueness

**Database tables:**
- `list__vendor` — vendors (name, address, lead time, is_active)
- `list__vendor_supplier` — vendor contact persons (1-to-many → vendor, cascading)
- `list__producer` — manufacturers
- `list__vendor_part` — catalog row for (vendor × producer × part) triple; unique on `(vendor_id, vendor_part_no)`

**One-time import helper:**
- `src/cron/seed-component-procurement-from-gsheet.php` — CLI seeder that pulls vendor / contact / VendorPart data from the Google Sheets spreadsheet shared with `update-part-prices.php`. Idempotent, supports `--dry-run` and `--step=variants`. Sheet reads go through `Atte\Api\GoogleSheets::readSheet()`; the Api class is CLI-safe (no Hybridauth / `session_start()` load). CLI bootstrap pattern (`require_once config.php`) documented in the script header.

**Schema migration helper:**
- `src/cron/migrate-to-procurement-schema.php` — one-shot CLI that applies the 12 procurement tables (`list__vendor*`, `list__producer`, `purchase__*`) to a fresh DB. Idempotent via `information_schema.TABLES` per-table check; FK-order safe. Replaces the phase-by-phase `apply-p[2-7]-schema.php` scripts.
- `src/cron/migrate-po-item-price-nullable.php` — one-shot CLI that makes `purchase__order_item.unit_price` nullable (P8), so a PO line can carry "cena nieustalona" (NULL) exactly like `purchase__rfq_item.unit_price`. Metadata-only ALTER (NOT NULL → NULL); no backfill — a stored `0` stays `0` (zero is a legal price). Idempotent via `information_schema.COLUMNS.IS_NULLABLE`; refuses to run against a database not named `atte_ms`. Fresh installs get the nullable column from the CREATE TABLE in `migrate-to-procurement-schema.php` / `migrate-production-to-purchase-schema.php` and do not need this script.
- `src/cron/migrate-po-item-expected-delivery-date.php` — one-shot CLI that adds `purchase__order_item.expected_delivery_date` (P9) — the delivery date **per PO line** (the header keeps the order-wide `purchase__order.expected_delivery_date`). Metadata-only ALTER (ADD COLUMN, `date DEFAULT NULL`); no row data touched. Idempotent via `information_schema.COLUMNS`; refuses to run against a database not named `atte_ms`. Optional `--backfill` copies the PO header date onto every line (idempotent — fills only NULLs); off by default. Fresh installs get the column from the CREATE TABLE in `migrate-to-procurement-schema.php` / `migrate-production-to-purchase-schema.php` and do not need this script. Full rationale: `docs/procurement/PO_ITEM_DELIVERY_DATE.md`.

**Notable behaviors:**
- Soft-delete via `is_active` flag — never hard-delete referenced rows
- The vendor card pre-computes the contact-person + VendorPart counts to avoid N+1; the contact-person list is refreshed in place after a change (no full reload, so the vendor form keeps unsaved edits)
- `vendor_part_no` uniqueness check excludes the row being edited (so editing doesn't false-positive against itself)
- VendorJM is auto-created in `part__unit` on first sight (auto-create flow lives in the import script, not the UI yet — that's P2)
- `Admin/` directory is capitalized; case-sensitive on Linux

**Verification harness (P4):**
- `tests/p4-smoke.php` — CLI: endpoint gates, repository behaviour, JSON contracts, server-side render of the list and the vendor card (every DB write ends in `ROLLBACK`)
- `tests/p4-render.php` — renders both views for the jsdom harness
- `tests/jsdom/p4-list.js`, `tests/jsdom/p4-edit.js` — jsdom + real jQuery + the real page scripts with a stubbed `$.ajax`: every button is clicked and the request it produces is asserted. See `tests/jsdom/README.md` for the (uncommitted) `jsdom` + jQuery setup.

#### Admin/Purchase/Rfqs/ — Procurement Module — RFQ Lifecycle (P2) (17 files)

**Purpose:** Create, edit, and send Requests For Quote (zapytania ofertowe) to vendors. State machine: `draft → sent → responded | cancelled | converted`. Conversion to PO ships in P3.

**Key files (List page):**
- `rfqs-view.php` — list of RFQs with state-coloured badges, "Nowe zapytanie" form (vendor selectpicker + date + comment), client-side row filter
- `modals.php` — send/cancel confirm modals
- `rfq-{add,get,send,cancel}.php` — AJAX endpoints; `rfq-add` calls `PurchaseActionHandler::createDocument('rfq', …)` which allocates a `RFQ/{vendor_id:05d}/{seq:05d}` number (e.g. `RFQ/00021/00001`) via `SELECT … FOR UPDATE` keyed on `(type, vendor_id)`
- `table-row-template.php`, `rfqs-view.js`

**Key files (Edit page, `Edit/`):**
- `edit-rfq-view.php` — header card with vendor + number + state + expected_reply_date + sent_at, "Dodaj pozycję" form (hidden when not draft), line-items table with inline edit/delete
- `modals.php` — edit/delete-item modals + reused cancel/send modals
- `rfq-item-{add,update,delete,get}.php` — AJAX endpoints; `quantity_unit_id` is auto-derived from the chosen VendorPart's `vendor_jm_id`
- `search-vendor-parts.php` — LIKE-search over `list__vendor_part` filtered to the current RFQ's vendor
- `edit-rfq-view.js`

**Key Utils classes (foundation, `Atte\Utils\Purchase\Order`):**
- `RFQ` + `RFQRepository` — header CRUD; `getById` / `getAll` join `list__vendor.name`; `setState`, `setSentAt`, `setRfqNumber`, `delete`
- `RFQItem` + `RFQItemRepository` — line items; joined queries pull vendor / producer / part / unit names for the edit-page table
- `PurchaseActionHandler` — orchestrator with `createDocument()`, `allocateDocumentNumber()` (`SELECT … FOR UPDATE` against `purchase__number_counter`, keyed on `(type, vendor_id)`; see §5 / §9), `computeLastKnownPrice()`, `sendRfq()` (state guard + zero-items guard), `cancelRfq()`, `createPoFromRfq()` (RFQ → PO converter; was a stub returning "Implemented in P3" before that phase shipped).

**Database tables:**
- `purchase__number_counter` — per-vendor, per-type auto-number generator (PK `(type, vendor_id)`, ENUM 'rfq'/'po'/'grn'). `vendor_id = 0` holds the single global GRN sequence.
- `purchase__rfq` — RFQ header with state machine
- `purchase__rfq_item` — line items; cascades on RFQ delete

**Notable behaviors:**
- Document-number allocation uses `INSERT … ON DUPLICATE KEY UPDATE … + SELECT … FOR UPDATE` to avoid race conditions between two admins creating RFQs at the same time
- `allocateDocumentNumber` is a "best-effort" transaction participant — joins an outer transaction if one is already open, otherwise opens its own
- `computeLastKnownPrice()` returns null when `purchase__order_item` has no priced history for the given part (the query filters `unit_price IS NOT NULL AND unit_price > 0`, so NULL-priced "cena nieustalona" and zero-priced rows are skipped); gracefully swallowed via try/catch
- Send-guard refuses to send a draft RFQ with zero line items
- Cancel-guard refuses to cancel an RFQ in `converted` state (terminal)

#### Admin/Purchase/Orders/ — Procurement Module — PO Lifecycle (P3) (18 files)

**Purpose:** Create, edit, and manage Purchase Orders (zamówienia). Two creation paths: **direct** ("Nowe zamówienie" form on the orders list page) or **via RFQ** ("Konwertuj na zamówienie" button on the RFQ edit page). State machine: `draft → sent → confirmed → partially_received → received`, plus terminal `cancelled`.

**Key files (List page):**
- `orders-view.php` — list of POs with state-coloured badges, "Nowe zamówienie" form (vendor selectpicker + date + comment), table columns: ID / Numer / Vendor / #Pozycji / Wartość (sum from `PurchaseOrderItemRepository::sumByPo`) / Stan / Data utworzenia / Akcje
- `modals.php` — send / confirm / cancel modals; confirm modal has a `vendor_po_number` input
- `order-{add,get,update,send,confirm,cancel}.php` — AJAX endpoints
- `table-row-template.php`, `orders-view.js`

**Key files (Edit page, `Edit/`):**
- `edit-order-view.php` — header card (vendor, PO number, state badge, vendor PO number, expected_delivery_date, sent_at, confirmed_at, comment) + breadcrumb "← Powiązane zapytanie: {rfq_number}" linking back to the RFQ when `converted_from_rfq_id` is set; Send / Confirm / Cancel buttons per state; line-items table with vendor_part_no, part, producer, JM, qty, unit_price, **Wartość** (qty × unit_price), currency
- `modals.php` — edit/delete-item modals + reused send/confirm/cancel
- `order-item-{add,update,delete,get}.php` — AJAX; item operations only allowed in `draft` state
- `search-vendor-parts.php` — LIKE-search over `list__vendor_part` filtered to the current PO's vendor (mirrors the RFQ edit version)
- `edit-order-view.js`

**Key Utils classes (added in P3, `Atte\Utils\Purchase\Order`):**
- `PurchaseOrder` + `PurchaseOrderRepository` — header CRUD with joined `list__vendor.name` and `purchase__rfq.rfq_number`; `getByRfq()` for the reverse-of-conversion lookup; date normalisation helper
- `PurchaseOrderItem` + `PurchaseOrderItemRepository` — line items with 5-table join; `sumByPo()` (COALESCE for the list page's Wartość column) and `sumQuantityReceivedByPo()` (P4-ready)
- `PurchaseActionHandler` activations:
  - `createDocument('po', $vendorId, $userId)` — allocates `PO/{vendor_id:05d}/{seq:05d}` (e.g. `PO/00021/00001`), creates an empty PO draft, commits
  - `createPoFromRfq($rfqId, $userId)` — loads RFQ, copies items to PO items (carrying `unit_price`; a NULL RFQ price stays NULL on the PO line — "cena nieustalona"), transitions RFQ to `'converted'`, returns the new PO id
  - `computeLastKnownPrice($vendorPartId, ?$currency)` — now queries `purchase__order_item` history (filtering `unit_price IS NOT NULL AND unit_price > 0`, i.e. NULL-priced and zero-priced rows are skipped); PDOException wrapper remains for resilience

**Database tables (added in P3):**
- `purchase__order` — PO header with state machine and `converted_from_rfq_id` FK
- `purchase__order_item` — PO line items; `unit_price` is nullable (NULL = "cena nieustalona", P8) while `0` stays a legal stored value; `quantity_received` stays 0 in P3, written by P4

**Notable behaviors:**
- `createDocument('po')` and `order-add.php` follow the same strict-signature / follow-up-update pattern as P2's RFQ path — date/comment are applied via a separate `update(...)` call rather than atomic inside `createDocument`
- `order-send.php` enforces a non-empty PO before transitioning to `'sent'` (mirrors `sendRfq`)

> **Note (v1.6, 2026-08-22):** the `Admin/Purchase/Rfqs/`, `Admin/Purchase/Orders/`, `Admin/Purchase/Orders/Edit/`, and `Admin/Purchase/Orders/Receive/` subdirectories were **removed** in the file-system restructure. The RFQ/PO creation still happens — but the entry point is now the **Koszyk** (`purchases/cart/`) which groups queued items per vendor and calls `PurchaseActionHandler::createDocument('rfq')` or `createDocument('po')` directly on submit. The per-document edit pages (RFQ edit, PO edit, Receive form) are currently unreachable from the navbar but their data layer (`purchase__rfq*`, `purchase__order*`, `PurchaseActionHandler`) is intact and used by the cart flow. The combined RFQ+PO list with filtration is the future placeholder at `purchases/documents/`. Receive still works via the "Przyjmij towar" button reachable from a PO's edit page; the standalone `/admin/purchase/receipts` page exists for browsing receipts only.
> The file/URL table below documents what **currently exists** in the repo as of v1.6.

#### `purchases/` — Procurement User-Facing UX Surfaces (v1.6) (12 files)

The new lowercase-plural top-level folder under `public_html/components/` holds the pages an admin actually clicks through. Pairs with the master-data CRUD under `Admin/Purchase/`. Endpoints here are called by **real component path** via `COMPONENTS_PATH` (e.g. `COMPONENTS_PATH + '/purchases/cart/cart-action.php'`) — same convention as `Warehouse/`, `Production/`, `Commissions/`. The `index.php` pre-switch translator handles only the legacy single-location admin AJAX fallback for `Admin/`.

**Key files (`purchases/cart/`, 7 files):**
- `cart-view.php` — the Koszyk. Three cascading pickers: Dostawca → Część → Numer u dostawcy (scoped by current pick). "Opak." + "Ilość" + "Cena/Szt." + "Waluta" + "Dodaj" row, per-vendor cart group with per-vendor "Wybierz dostawcę" link (green confirmation pulse) and per-vendor "Usuń" clear button, inline private-comment editor (pen icon → immediate save to `list__vendor_part.comment`), 7-day localStorage persistence.
- `cart-view.js` — picker cascade, scoped variant dropdown grouped by producer, two-way Opak.↔Ilość sync with yellow uneven-pack warning, per-vendor clear/vendor-select buttons, vendor comment save, AJAX submit to `cart-action.php`.
- `cart-action.php` — handles RFQ vs PO submit: validates cart, calls `PurchaseActionHandler::createDocument('rfq' | 'po', $vendorId, $userId)`, then `$itemRepo->create(...)` for each cart line (per-item quantity + unit_price + currency).
- `cart-active-docs.php` — per-VendorPart active-documents lookup (RFQ/PO with `state IN ('draft','sent','responded' | 'confirmed','partially_received')`), drives the yellow warning strip in the cart row.
- `vendor-part-search.php` — LIKE-search over `list__vendor_part` joined with vendor + part + unit; backs the search modal.
- `vendor-part-comment.php` — immediate save of the private comment (`list__vendor_part.comment`).

**Key files (`purchases/receipts/`, 5 files):**
- `receipts-view.php` — list of receipts (one row per delivery note), state badges, "Nowe przyjęcie" form.
- `receipts-view.js` — table filter / sort.
- `receipt-get.php` — per-receipt detail (AJAX; populates the "Szczegóły przyjęcia" modal).
- `modals.php` — receive-goods form modal, lines, sub-magazine picker, document-number (GRN/WZ) field.
- `table-row-template.php` — jQuery row template for the AJAX list.

**Key files (`purchases/documents/`, 1 file):**
- `documents-view.php` — **placeholder** for the future combined RFQ+PO list with filtration (filters: typ dokumentu / dostawca / status / numer / data). The "Shipped v1.6" plan documents the combined table as the next deliverable; until then it just renders an admin-gated "w przygotowaniu" notice with a link back to the Koszyk flow.

**Filter cards (`documents-view.php` + `documents-view.js`)** — the row of status tiles above the list is a set of INDEPENDENT on/off switches (same pattern as `/admin/purchase/vendor-parts`): each tile toggles its own status set in the `states[]` filter, so several tiles can be on at once and the filter is then the union of their states. Clicking a lit tile switches it off; with every tile off the status filter is empty (all statuses). Tile markup: `rx-stat` + `dx-stat--<key>` with `data-stat`, a `.dx-stat-foot` (label + optional `.dx-stat-tag` RFQ/PO chip); the on/off switch is drawn in `::after` (`.dx-stats .rx-stat::after`) and the "on" state also lights the top colour strip (`::before`). `tileActive()` lights a tile when ANY of its states is selected; `toggleTile()` adds the tile's states to the `#states` picker or removes them when all of them are already selected (the "Częściowo przyjęte" tile covers `in_progress` + `partially_received`). `documents-table.php` unions the requested states per document type (`state IN (...)`), so a PO-only state yields 0 RFQ rows and vice versa. The tiles stay in sync with the `#states` multi-picker — both write the same filter.

**Per-row trash button (`documents-view.js → rowHtml()`)** — PO rows in the action cell get a small trash-icon button (`btn-sm btn-outline-danger rx-close-po-btn`) immediately to the LEFT of the main stage-action button — "Potwierdź odpowiedź" (`sent`) or "Przyjmij dostawę" (`confirmed` / `in_progress` / `partially_received`) — wrapped together with it in `.rx-action-cell` (flex row, tight gap). `sent` rows carry `data-action="cancel-po"` (route through `documents/document-cancel-ajax.php` → `cancelPo()`); `confirmed` / `in_progress` / `partially_received` rows carry `data-action="close-po"` (route through `receipts/receipt-close-po.php` → `closePoFromReceive()`). Both use the shared `close-po-modal.php` partial and `close-po.js` controller — the documents page passes `data-back-url="/purchase/documents"` so the post-success redirect lands here, not on the receipts queue. RFQ rows, plus `draft` / `received` / `cancelled` PO rows, get NO trash button.

**PO flow (`sent` → `confirmed` → `partially_received` / `received`)** — driven by `PurchaseActionHandler::confirmPoWithPrices()` (or `confirmPo()`) and, since P10, by invoice-driven reception (`postDelivery()`, see the receipts section below). `in_progress` is no longer produced (`acceptReceiptMetadata()` and its „Akceptuję" step were removed); the label maps still tolerate it for old data. The steps are independently reachable:
- `draft` → "Wyślij dokument" (unchanged)
- `sent` → "Potwierdź odpowiedź" → opens the dedicated respond page `/admin/purchase/documents/respond?id=N&type=po` (prices per line) → `confirmed` — mirrors the RFQ "Oznacz odpowiedź" (`sent` → `responded`)
- `confirmed` / `partially_received` (and legacy `in_progress`) → "Przyjmij dostawę" → link to `/purchase/receipts/new?vendor_id=<vendor id>` (the old labels „Potwierdź odbiór" / „Dokończ przyjęcie" / „Przyjmij towar" were merged into this one)

The "Potwierdź odpowiedź" step for PO now opens a DEDICATED one-step page — the same page the RFQ uses: `/admin/purchase/documents/respond?id=N&type=po` (`Admin/Purchase/Documents/documents-respond.php` + `documents-respond.js`). The operator types the vendor's negotiated price / currency per line (the per-line note is now the article's "Uwagi do artykułu" — `list__vendor_part.comment` — edited in place and saved immediately, and is no longer part of the response); saving calls the new endpoint `purchases/documents/document-po-respond-ajax.php` → `PurchaseActionHandler::confirmPoWithPrices()`, which writes the lines AND moves the PO `sent → confirmed` in ONE transaction (also writing `vendor_po_number` and `confirmed_at`). The old shared confirm modal (`purchases/documents/confirm-po-modal.php` + `.js` + `.css`) was DELETED — there is now a single path for the transition, exactly like RFQ. The endpoint `purchases/documents/document-confirm-ajax.php` → `PurchaseActionHandler::confirmPo()` (state-only confirm, no prices) is KEPT as a standalone JSON endpoint but is no longer mounted in the UI. The three button decision sites were rewired to plain links: `purchases/documents/documents-view.js` → `actionMenuItemsHtml()`, `Admin/Purchase/Documents/documents-edit.php` → the `$sendButton` map + header render branches (new `respond-po` branch), and `purchases/receipts/receipts-view.js` → `queueActionMenuHtml()`. Colour convention (shared `receipts-ui.css`, classes `rx-action-success` / `rx-action-primary`) is UNCHANGED: green = closes a stage ("Potwierdź odpowiedź"), blue = navigates into the receiving flow ("Przyjmij dostawę"). The documents edit page gained a `receive-po` header branch for PO `confirmed`; its secondary "Przyjmij dostawę" link covers `in_progress` + `partially_received` only, and the PO state badge map there now includes `in_progress` ("Częściowo przyjęte"). No DB/schema change — `purchase__order.state` ENUM already contained `sent`, `confirmed`, `in_progress`. The status-tile strip at the top of `/purchase/documents` was re-cut to match: the old single "Czeka na towar" tile (which bundled `confirmed` + `in_progress` + `partially_received`) became two tiles — "Potwierdzone" (`confirmed`) and "Częściowo przyjęte" (`in_progress` + `partially_received`), both carrying the "PO" corner marker. The tile→state mapping lives in `documents-view.js` → `STAT_STATES`. The strip is a **flex row** (`display: flex; flex-wrap: wrap; gap: .5rem` with `flex: 1 1 0` on each tile), not a grid — so hidden tiles leave no empty columns and the remaining ones widen to fill the row. Tile visibility is decided in exactly one place, `documents-view.js` → `tileVisible()`: a tile is hidden when it belongs to a concrete document type that differs from the selected type segment (RFQ / PO), or when it is a finished status and "Ukryj zakończone" is on. A tile's type is *derived* from its state list (`stateType()` / `tileType()`) rather than hand-maintained, so it cannot drift from `STAT_STATES`; `draft`, `sent` and `cancelled` belong to both types and therefore never hide on a type filter. Switching the type segment also drops status filters that do not apply to the new type (`dropTypeMismatchStates()`), and the `#states` picker disables options that are not selectable for the current type + "Ukryj zakończone" combination (`syncStateOptionsUi()`) — so no active filter can point at a tile that is no longer on the strip. The "Ukryj zakończone" switch stays in the bottom filter toolbar (next to "Odśwież"). A dashed **"+N" pill** (`dx-stats-more`) sits at the end of the tile strip whenever some tiles are hidden; its `title` names the count ("Ukryte karty (N) — kliknij, aby dowiedzieć się, co zmienić"). Clicking it does **not** change any filter — it opens the **"Ukryte karty" modal** (`#docsStatsMoreModal`, markup inline in `documents-view.php`, placed *inside* `.dx-page` so the mini cards inherit the strip's styling). The modal shows the hidden cards as **mini versions of the strip cards** — same tone bar, same "RFQ"/"PO" corner marker, same label, plus a real count — and one sentence saying what to change: the type segment ("Wszystkie") and/or the "Ukryj zakończone" switch. The counts come from the same `documents-table.php` endpoint but with the tile's *own* type and `hide_finished=0`, so a hidden card shows exactly the number it would show if it were visible (`loadHiddenStatCounts()`). The modal has two states: **info** (mini cards + the hint sentence) and **confirm** (a list of the exact filter changes, e.g. "Typ dokumentu: Zapytania (RFQ) → Wszystkie", "Ukryj zakończone: włączone → wyłączone"). The footer's right-hand primary button reads "Rozumiem" in the info state — it only closes the modal — and becomes "Zmień filtry" in the confirm state; the left-hand secondary button is "Pokaż wszystkie karty" (info) / "Anuluj" (confirm). No filter changes without an explicit confirmation that spells out what will change — `showAllTiles()` then restores the type segment to "Wszystkie", unchecks "Ukryj zakończone" (persisted via `saveHideDone()`) and reloads the list once.

**Shared respond page (`Admin/Purchase/Documents/documents-respond.php` + `documents-respond.js`)** — ONE page serves both document types, selected by `?type=rfq|po`; the route is `admin/purchase/documents/respond` (see `docs/system/ROUTING.md`). It is the single-step successor of the old multi-step "Wyślij dokument" wizard for the *answer* step, and the only place where a supplier's negotiated numbers are entered by hand. The page shares the edit page's design system — `rx-*` from `purchases/receipts/receipts-ui.css` plus a `dx-respond-*` layer in `Admin/Purchase/Documents/documents-respond-ui.css` (type colour RFQ/PO, changed-row and unpriced-row states, delta chips, the responsive actionbar) — so `/admin/purchase/documents/respond` and `/admin/purchase/documents/edit` read as siblings. The old `.rfq-respond-*` CSS block in `purchases/cart/purchases.css` was removed with it.

- **RFQ** (`?type=rfq`, state `sent` → `responded`): per line the operator may set quantity (two-way bound to the pack count), unit price and currency. The "Dane odpowiedzi" panel (rendered ABOVE the line list): "Numer Oferty u dostawcy" (`purchase__rfq.vendor_reference`) + "Data odpowiedzi" (`responded_at`). Endpoint `purchases/documents/document-rfq-respond-ajax.php` → `PurchaseActionHandler::markRfqRespondedWithPrices()`.
- **PO** (`?type=po`, state `sent` → `confirmed`): same table, plus a **"Dostawa" column with the expected delivery date per line** (`purchase__order_item.expected_delivery_date`, P9) and the "Dane odpowiedzi" panel (rendered ABOVE the line list) with "Numer zamówienia u dostawcy" (`purchase__order.vendor_po_number`) + "Data potwierdzenia" (`confirmed_at`, `datetime-local`). Endpoint `purchases/documents/document-po-respond-ajax.php` → `PurchaseActionHandler::confirmPoWithPrices()`. The per-line date defaults to the line's stored value, else the PO header date (`purchase__order.expected_delivery_date` — the date picked at send time, itself derived from the vendor lead time), else the vendor lead time counted from `sent_at`; an empty field means "brak własnego terminu dla tej pozycji" (column → NULL). The panel-head control "Dostawa dla wszystkich" copies one date into every line. **Quick-date buttons** (the same set as step 3 of the send wizard — `Dziś` / `±1 dzień` / `±1 tydzień`, minus the ±1 month) sit under every line's date field and next to the bulk control. Order: `«` (−1 week) · `‹` (−1 day) · `›` (+1 day) · `»` (+1 week) · 🗓 (today). **Only the glyph is visible** — single chevron = one day, double chevron = one week, left = earlier, right = later; the action name appears **only on hover** (dark tooltip from `data-label`, also the `aria-label`). Colour carries the direction (minus = red, plus = green). A relative hint under the field says where the operator is ("za 3 tygodnie", "dzisiaj", "5 dni temu"), and a date in the past gets an amber **"PO TERMINIE"** flag — same look as the "brak ceny" flag and sitting right next to it, in the part-identity row (computed server-side, toggled by JS on change). Semantics as in the wizard: `Dziś` = today (absolute), `±1 dzień` / `±1 tydzień` = the **current** field value shifted by that much (so repeated clicks accumulate); the date never drops below the PO's send date (`data-eta-min`). See `docs/procurement/PO_ITEM_DELIVERY_DATE.md`. A PO line price is `DECIMAL(30,10) DEFAULT NULL` — nullable (P8), so a line can express "cena nieustalona" (price not set yet) exactly like the RFQ item; `0` remains a legal stored value and is NOT converted to NULL. A BLANK price field still means "keep the existing price". **A PO line with no price ("BRAK CENY") BLOCKS the confirmation** — every line needs a price > 0 (NULL and 0 both fail the check) before the PO can move `sent → confirmed`. **A delivery date in the past ("PO TERMINIE") blocks it too** — the promised delivery cannot be in the past. The rule is checked at the moment of confirmation (lines of an already `confirmed` PO can still be edited on the edit page — `allowedEditStates('po')` includes `confirmed`). Enforced twice: in the browser (`documents-respond.js` — submit is refused; the message appears as a **transient toast** pinned to the top of the viewport that fades out on its own after ~2.5 s, while the **persistent** wording plus a **"Przejdź do wiersza"** link live in the sticky action bar at the bottom; the page deliberately does **not** scroll on its own, so nothing is hidden — the same pattern as the Koszyk) and on the server (`PurchaseActionHandler::assertPoItemsHavePrice()` + `assertPoItemsHaveFutureDeliveryDate()`, called from `confirmPoWithPrices()` and the state-only `confirmPo()`) — the server checks cover EVERY line of the PO, including lines missing from the payload, and report the offending positions (`poz. 3 (ID 12, 4812-B)`).
- Both types: the form exposes `data-respond-type` + `data-respond-id`; the JS picks the endpoint from the type, rewrites the `datetime-local` value to `Y-m-d H:i:s` and redirects to `/admin/purchase/documents/edit?id=N&type=<type>` on success.
- **State guard:** a document that is no longer in `sent` redirects back to the edit page with `&respond_error=<message>`; `documents-edit.php` reads that flag and renders it as a warning alert (the flag was previously written but never read).
- The page title depends on the type: "Oznacz odpowiedź" (RFQ) / "Potwierdź odpowiedź" (PO).
- **Visibility of the negotiated numbers** (the point of the page): lines are a grid-row list (not a table) that never scrolls horizontally. Left zone ("Część"): the vendor part no. as the bold headline, with our part name · producer on the line underneath next to an "Opis" disclosure button (`aria-expanded`), and the article's "Uwagi do artykułu" below that — the standing vendor-part note (`list__vendor_part.comment`), edited in place with a pencil and saved immediately via `purchases/cart/vendor-part-comment.php` (exactly as in the cart), so it is NOT part of the response payload and the per-document-item note is no longer part of this page. The button opens the full part description. Right zone, aligned across all lines: *Ilość* (click-to-edit; Enter/blur commits, Esc reverts), *Cena* (always-editable input with the currency attached as a picker button) and *Wartość* (read-only live qty × price). For PO the zone starts one column earlier — *Dostawa* (always-editable `date` input, the per-line expected delivery date) sits right after "Część", so the numeric block stays contiguous; below 1200px it drops to its own full-width row under the part identity. The "Dane odpowiedzi" panel (document-level answer data) is rendered **above** the line list, so the operator fills it in before the per-line numbers. The named inputs stay in the DOM (hidden via CSS, never `disabled`) so the serialized payload is unchanged. Below 1200px each line stacks. Every row remembers the stored values (`data-orig-price` + the initial field values), so the page shows, live: the previous price under the input ("było: 12,50"), a signed delta chip (+2,50 green / −1,00 red), an accent bar on changed rows (`.is-changed`) and a blue border on changed fields (`.is-dirty`), the document total per currency with its own delta, and a "Zmieniono: N z M pozycji" counter. Unpriced lines are explicit, not blank: an RFQ line with a NULL price is "niewyceniona" (amber bar, dimmed), and a PO line without a price is "brak ceny" (tinted input, "brak ceny — uzupełnij") — a NULL price ("cena nieustalona") as well as a stored 0 — and blocks the confirmation. The bulk buttons ("Przepisz ilości z zapytania" / "Przywróć zamówione ilości", "Wyczyść ceny" for RFQ / "Przywróć ceny z zamówienia" for PO — in PO an empty field means "keep the stored price", so the button restores the document's prices instead of clearing them) sit in the panel head; the document-level fields sit in their own "Dane odpowiedzi" panel below the table.

**Notable behaviors (purchases/ in general):**
- 7-day localStorage cart persistence so a refresh doesn't lose queued items (intentionally short-lived; not a shared cart).
- AJAX endpoints use `COMPONETS_PATH + '/purchases/...'` (real paths), NOT the virtual `/admin/purchase/*.php` URLs — matches the pattern in `Warehouse/`, `Commissions/`, `Production/`.
- `assets/layout/purchases.css` — extracted from the cart's original inline `<style>` (B19 audit cleanup) for the picker-specific rules (chevron rotation, clear-picker-link, select-vendor-link, flashSelected animation, packages-uneven warning).
- `order-confirm.php` requires `vendor_po_number` (non-empty, trimmed) as part of the confirm step
- RFQ→PO conversion requires `window.confirm()` in JS (not a styled modal — keeps the destructive irreversible action explicit)
- `computeLastKnownPrice` filters out zero and NULL prices so "free" and not-yet-priced items don't pollute the price hint

**Cross-cutting change in P3:** the existing RFQ edit page header (`Rfqs/Edit/edit-rfq-view.php`) gained a "Konwertuj na zamówienie" button visible when `state ∈ {draft, sent, responded}`. When the RFQ is already converted, a breadcrumb link to the linked PO edit page appears in the header instead. Wired up by `Rfqs/Edit/edit-rfq-view.js` via the new `Rfqs/rfq-convert-to-po.php` endpoint.

---

#### Admin/Purchase/Receipts/ — Procurement Module — Receiving (P4) (5 files)

**Purpose:** Goods-receiving log. Lists every receipt ever recorded (GRN / WZ documents against POs), with a click-through detail modal showing the per-receipt line items (vendor_part_no, part, producer, JM, ilość). This is the audit trail of what physically arrived against what was ordered.

**Key files:**
- `receipts-view.php` — list of receipts (ID / Numer dokumentu / linked PO number / Dostawca / Pozycje count / Ilość łącznie / Przyjął / Data / Akcje). Loads via `OrderReceiptRepository::getAll(true)` which filters out receipts for cancelled POs.
- `receipts-view.js` — row click / "Zobacz" button opens the info modal.
- `modals.php` — info modal (read-only) showing per-receipt line items.
- `receipt-get.php` — GET `id`. Returns `{success, receipt, items}` JSON for the modal.
- `table-row-template.php` — static `<script type="text/template">` row template.

#### purchases/receipts/ — Invoice-driven Delivery Reception (P10)

**Purpose:** Receiving goods against a vendor document (invoice / WZ) instead of one PO at a time. One delivery can cover many POs of the same vendor; the matcher splits each invoice line over open PO items. Plan and decisions: `docs/procurement/RECEIPT_INVOICE_FLOW_PLAN.md`. The old per-PO receive page (`/purchase/receipts/receive?po_id=N`, `receive-page.php/.js`, `receive-form.php`, `receipt-po-get.php`, `receipt-create.php`, `receipt-accept.php`) was **removed** in Phase 6; the route now only redirects (see `docs/system/ROUTING.md`).

**Pages:**
- `/purchase/receipts` (`receipts-view.php` + `receipts-view.js`) — three tabs: **„Do przyjęcia"** (queue of POs awaiting goods; action „Przyjmij dostawę" → `/purchase/receipts/new?vendor_id=N`; trash button → close/cancel-PO modal), **„Robocze"** (draft deliveries, `delivery-list.php` with `state=draft`) and **„Historia przyjęć"** (posted / cancelled deliveries, `delivery-list.php` with `state=posted`). The legacy panel „Starsze przyjęcia — wg zamówień" (per-PO receipt history from `receipts-history.php`) was **removed on 2026-11-11**: every legacy receipt was migrated into a synthetic `purchase__delivery` (see `docs/data/DATABASE.md` P11), so the whole 2020‑2026 history is now in the deliveries table. `receipts-history.php` and `receipt-view.php` remain on disk for direct URLs, but the page no longer renders or requests them. The endpoint returns the whole list at once (≈3 800 rows, `total` + `deliveries`) because the history filter runs client-side — `DeliveryRepository::listForUi()` reads it in one join pass (~100 ms; the previous two-correlated-subquery shape cost 25 s at this row count).
- `/purchase/receipts/new` (`delivery-page.php` + `delivery-page.js` + `delivery-ui.css`) — one page for the whole cycle. `?vendor_id=N` starts a new reception for that vendor, `?delivery_id=N` resumes a draft or shows a posted/cancelled delivery read-only (with „Anuluj przyjęcie"). The draft lives on the server; every change is a separate AJAX call and the response carries the FULL delivery state, which the JS renders.
- `/purchase/receipts/view?id=N` (`receipt-view.php`) — read-only GRN detail (unchanged).

**Endpoints (14, all JSON, all POST — repo `.htaccess` blocks GET to component files; admin gate + method gate via `delivery-common.php`):**
- Reads: `delivery-vendors.php` (active vendors + open-PO / draft counters), `delivery-list.php` (Robocze / Historia lists), `delivery-get.php` (full state of one delivery), `delivery-open-items.php` (open PO lines of a vendor, matcher order), `delivery-part-search.php` (vendor-part search for adding a line).
- Draft writes: `delivery-create.php`, `delivery-header-save.php`, `delivery-line-save.php` (add or edit a line), `delivery-line-delete.php`, `delivery-line-allocate.php` (manual split over PO items), `delivery-discard.php` (delete a draft).
- Booking: `delivery-post-preview.php` (→ `previewDeliveryPost()`, **bez zapisu** — podgląd przed zatwierdzeniem), `delivery-post.php` (→ `postDelivery()`, księguje + stany zamówień z `po_choices`), `delivery-cancel.php` (→ `cancelPostedDelivery()`).
- Helper (not an endpoint): `delivery-common.php` — guards, int/JSON helpers, `delivery_run()` error mapping.
- Post-summary „Zamknij zamówienie" on the delivery page reuses `receipt-close-po.php` directly (→ `closePoFromReceive()`).

**Behaviour in short:** the operator picks a vendor, types the invoice header (type, number, date, currency, default magazine) and lines (vendor part, qty, price, own currency, optional magazine). `DeliveryMatcher` allocates each line to open PO items (price match first, then due date, same currency only); the operator may override with a manual split. Confirming the reception runs in TWO steps: **preview** (`delivery-post-preview.php`, nothing is written, the delivery is still a draft) → the operator decides per PO whether it stays open or is closed → **booking** (`delivery-post.php` with `po_choices`) writes stock, one `purchase__order_receipt` per touched PO and re-derives PO states **per line** (`received` only when every item is complete). The reception becomes „Zatwierdzone" only after that second step. `in_progress` is no longer produced. Duplicate vendor document numbers are flagged. See `docs/code/CLASSES.md` → Procurement for the handler API.

**Cross-cutting:** the PO edit page header (`Admin/Purchase/Documents/documents-edit.php`) and the documents list menu (`purchases/documents/documents-view.js → actionMenuItemsHtml()`) show a single „Przyjmij dostawę" link for `confirmed` / `partially_received` (and legacy `in_progress`) POs, pointing to `/purchase/receipts/new?vendor_id=<vendor id>`.

**`PurchaseActionHandler::createReceipt()`** (per-PO receipt, historic) stays in the class but has no remaining UI caller.

**Closing the PO** — `close-po-modal.php` + `close-po.js` (loaded by `receipts-view.php`) expose `window.ReceiptClosePo.open()`: a modal that asks for the resulting state, `received` (closed-as-received) or `cancelled` (delivery will not happen). Backend: `receipts/receipt-close-po.php` → `PurchaseActionHandler::closePoFromReceive()`, which accepts PO states `{confirmed, in_progress, partially_received}` and deliberately omits the "at least one receipt row" guard of `closePoAsReceived()`. After a successful close, `receipts-view.js` shows a short alert from the `?closed=` query param. **Both target states are terminal**: `received` makes `OrderReceiptRepository::delete()` refuse further receipt deletion for the PO, and `cancelled` takes the PO out of the queue and active-document lists.

**Closing / cancelling from the queue** — the queue tab on `/purchase/receipts` (`receipts-view.js → queueRowHtml()`) gained a small trash button (`btn-sm btn-outline-danger rx-close-po-btn`) in the action cell, next to the primary action button — "Potwierdź odpowiedź" for `sent`, "Przyjmij dostawę" for the receivable states. Two variants: rows where `canReceive !== false` (states `confirmed` / `in_progress` / `partially_received`) carry `data-action="close-po"` and open `#receiveClosePoModal` (only-aggregates summary, no per-line list because the queue doesn't fetch PO items). Rows where `canReceive === false` (state `sent`) carry `data-action="cancel-po"` and open a simpler modal `#receiveCancelPoModal` rendered by the same `close-po-modal.php` partial with `$withCancel=true` — it confirms the cancel only, because `closePoFromReceive()` rejects `sent`. That cancel goes through `documents/document-cancel-ajax.php` (`type:'po'`) → `PurchaseActionHandler::cancelPo()`. Both paths funnel back through the same `?closed=<state>&po=<po>` redirect, so `receipts-view.js` already picks them up via its existing `closed`-branch alert. Delegated `$(document).on('click', '[data-action="close-po"|"cancel-po"]', …)` survives `loadQueue()` re-renders.

#### Admin/Purchase/Cart/ — Procurement UX — Koszyk (4 files, v1.4)

**Purpose:** Single entry point for creating new RFQ or PO documents. Replaces the inline "Nowe zapytanie" / "Nowe zamówienie" forms on the RFQ and PO list pages. User picks a vendor, adds items (with quantity + optional unit price + currency), then chooses "Utwórz zapytanie" or "Utwórz zamówienie".

**Key files:**
- `cart-view.php` — main page: vendor selectpicker + document type selector + date + comment + "Dodaj artykuł" form + items table + final action buttons
- `cart-action.php` — POST handler that wraps document + item creation in a single transaction. Validates input, calls `PurchaseActionHandler::createDocument('rfq'|'po', vendorId, userId)`, creates the matching line items, redirects to the new document's edit page
- `search-vendor-parts.php` — AJAX LIKE-search over `list__vendor_part` filtered to the selected vendor (mirrors the P2/P3 versions in RFQ/PO edit directories)
- `cart-view.js` — client-side cart state (in-memory; lost on refresh per current spec — DB-backed cart is deferred)

**Notable behaviors:**
- The vendor-part picker is loaded via AJAX once the vendor is selected, then refilled on each keystroke (length ≥ 2)
- Changing the vendor clears the cart (items reference a specific vendor)
- Document-type toggle updates the date field label between "Oczekiwana data odpowiedzi" (RFQ) and "Oczekiwana data dostawy" (PO)
- Currency defaults to PLN; EUR / USD selectable
- The cart is **session-scoped, in-memory only** — refresh discards it. DB-backed persistence is planned for a future phase.
- After successful create, the user is redirected straight to the new document's edit page (`/admin/purchase/rfqs/edit?id=…` or `/admin/purchase/orders/edit?id=…`)

---

## 2. Archive/ — Historical Transfer Records (9 files)

**Purpose:** View and manage historical transfer data. Supports filtering by device type, warehouse, user, operation type, Flowpin session, and date range. Allows cancelling of transferred items.

**Key files:**
- `archive-view.php` — Main archive view with multi-level filtering
- `archive-get-transfers-by-ids.php` — AJAX endpoint for fetching transfers by IDs
- `archive-resolve-selections.php` — AJAX endpoint for resolving group selections

**Routes:** `/archive`

**Key Utils classes:**
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Renders filter dropdowns
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `inventory__sku`, `inventory__tht`, `inventory__smd`, `inventory__parts` — Transfer records
- `inventory__input_type` — Operation type definitions
- `magazine__list` — Warehouse filter
- `user` — User filter
- `ref__flowpin_update_progress` — Session filter

**Notable behaviors:**
- Default view shows last 30 days of data (optimization)
- Grouped view shows hierarchical structure: Group → Device → Detail
- Cancelled transfers shown in red with disabled checkboxes
- Can filter by Flowpin update session to see transfers from specific sync
- "Anuluj zaznaczone" button cancels selected transfers in bulk

---

## 3. Commissions/ — Production Order Management (9 files)

**Purpose:** Zlecenia (commission/production order) CRUD. Create, view, filter, group, and cancel production orders. Orders define what devices should be produced and shipped.

**Key files:**
- `commissions-view.php` — Main commissions view with card-based layout
- `edit-commission.php` — AJAX endpoint for editing commissions
- `commissions-card-template.php` — Card template for commission display
- `get-commission-groups.php` — AJAX endpoint for grouped commission data

**Routes:** `/commissions`

**Key Utils classes:**
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Device dropdowns
- `Atte\Utils\ComponentRenderer\PaginationRenderer` — Pagination
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `commission__list` — Commission orders (id, created_by, warehouse_from_id, warehouse_to_id, device_type, bom_id, qty, qty_produced, qty_returned, priority, state, is_cancelled, cancelled_at, cancelled_by, transfer_group_id, created_at, updated_at)
- `magazine__list` — Warehouse references
- `user` — Assigned user filter

**Notable behaviors:**
- State machine: active → completed/returned/cancelled
- Priority levels: critical, urgent, standard, none
- Group identical commissions option to collapse duplicates
- Filters: warehouse (from/to), device type, user, state, priority, date range
- Statistics bar shows total/active/completed/returned counts

---

## 4. Error/ — Error Page (1 file)

**Purpose:** Catch-all for 404 Not Found errors.

**Key files:**
- `404.php` — Simple "404 Page Not Found" display

**Routes:** All unmatched routes (default case in switch)

**Notable behaviors:**
- No Utils classes, no database access
- Just displays a centered 404 error message
- HTTP response code set to 404 before including

---

## 5. GoogleSheets/ — Google Sheets Integration (2 files)

**Purpose:** OAuth callback handler for Google Sheets API and upload status endpoint.

**Key files:**
- `callback.php` — OAuth 2.0 callback, stores access token in database
- `get-upload-status.php` — AJAX endpoint for checking upload status

**Routes:** Used internally by Google OAuth flow

**Key Utils classes:**
- `Atte\Api\GoogleOAuth` — OAuth token storage

**Database tables:**
- `ref__google_access_token` — Stores OAuth access token (JSON)

**Notable behaviors:**
- callback.php uses hybridauth library adapter
- Tokens stored via `GoogleOAuth::update_access_token()`
- Config loaded from `config/config-google-sheets.php`

---

## 6. Index/ — Dashboard Homepage (6 files)

**Purpose:** Main landing page after login. Shows active commissions and allows quick production entry.

**Key files:**
- `active-commissions-view.php` — Dashboard with commission cards
- `return-production.php` — View for returning production (sending back to warehouse)
- `commission-card-template.php` — Card template for commission display

**Routes:** `/` (root)

**Key Utils classes:** None in PHP (client-side JS only)

**Database tables:**
- `commission__list` — Active commissions query

**Notable behaviors:**
- Requires `$_SESSION["userid"]` to be set (login check)
- Shows grouped commissions by default (toggleable)
- Commission cards link to production entry
- Return production view handles sending finished goods back

---

## 7. Login/ — Authentication (3 files)

**Purpose:** User authentication with login/logout functionality.

**Key files:**
- `login-view.php` — Login form with username/password fields
- `login.php` — POST handler, validates credentials, sets session
- `logout.php` — Destroys session, redirects to login

**Routes:** `/login`, `/logout`

**Key Utils classes:**
- `Atte\DB\MsaDB` — User lookup

**Database tables:**
- `user` — User accounts with hashed passwords

**Notable behaviors:**
- Failed login shows error via `$_SESSION['info']`
- Successful login sets `$_SESSION["userid"]` and `$_SESSION["isAdmin"]`
- Logout destroys entire session

---

## 8. Notification/ — User Alerts & Resolution (3 files)

**Purpose:** Display and resolve system notifications (action needed alerts created during Flowpin sync).

**Key files:**
- `notification-view.php` — Single notification detail with resolution button
- `resolve-notification.php` — AJAX endpoint for attempting notification resolution
- `count-affected-queries.php` — AJAX endpoint for affected query count

**Routes:** `/notification`

**Key Utils classes:**
- `Atte\Utils\NotificationRepository` — Notification data access
- `Atte\DB\MsaDB` — MSA database
- `Atte\DB\FlowpinDB` — Flowpin ERP (for fetching missing SKU data)

**Database tables:**
- `notification__list` — Notification records
- `notification__action_needed` — Action type definitions
- `notification__queries_affected` — Queries affected by this notification
- `list__sku` — SKU list (may be fetched from Flowpin if missing)

**Notable behaviors:**
- Notifications created during Flowpin sync when issues found
- Resolution attempts may fetch missing data from Flowpin ERP
- Progress bar shows resolution completion percentage
- actionNeededId=1 is BOM notification (SKU not found)

---

## 9. Production/ — Production Entry (6 files)

**Purpose:** SMD and THT production entry. Records production quantities and consumes components from warehouse.

**Key files:**
- `production-view.php` — Main production entry form (handles both SMD and THT via `$_GET['type']`)
- `production-handler.php` — POST handler, creates transfer records
- `rollback-production.php` — Rollback/cancel production with confirmation modal

**Routes:** `/production/tht`, `/production/smd`

**Key Utils classes:**
- `Atte\Utils\UserRepository` — Current user info
- `Atte\Utils\BomRepository` — BOM data for devices
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Device selects
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `inventory__smd`, `inventory__tht` — Production transfer records
- `bom__smd`, `bom__tht` — BOM definitions for device selection
- `user` — Current user reference
- `magazine__list` — User's warehouse

**Notable behaviors:**
- Single `production-view.php` handles both types via `$_GET['type']` parameter
- SMD requires laminate + version selection; THT only requires version
- Negative quantity triggers correction modal (requires comment)
- Production redirects preserve `device_id` via POST/GET
- Rollback shows grouped view of all transfers to undo
- Last production display at bottom of page

---

## 10. Profile/ — User Profile Management (11 files)

**Purpose:** Personal user profile view, password change, warehouse view, and devices-produced management.

**Key files:**
- `profile-view.php` — Main profile with password change form
- `warehouse-view.php` — User's warehouse stock view
- `devices-produced-view.php` — Devices user can produce

**Routes:** `/profile`, `/profile/warehouse`, `/profile/devices-produced`

**Key Utils classes:**
- `Atte\Utils\UserRepository` — User data access
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Device selects
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `user` — User info (name, surname, email, login)
- `magazine__list` — User's assigned warehouse
- `used__tht`, `used__smd` — User's producible devices

**Notable behaviors:**
- Password change requires old password verification
- Warehouse view shows user's assigned warehouse stock
- Devices-produced shows which THT/SMD devices the user is allowed to produce

---

## 11. Transfer/ — Inter-Magazine Transfers (7 files)

**Purpose:** Create and execute transfers of components between magazines (warehouses). Can optionally create commissions.

**Key files:**
- `transfer-view.php` — Main transfer workflow UI
- `transfer-components.php` — AJAX endpoint for component transfer
- `transfer-confirmation-template.php` — Transfer confirmation modal template
- `get-components-for-commissions.php` — AJAX for commission component lookup

**Routes:** `/transfer`

**Key Utils classes:**
- `Atte\Utils\UserRepository` — Current user and admin check
- `Atte\Utils\MagazineRepository` — Warehouse data
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Component selects
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `magazine__list` — Source and destination warehouses
- `commission__list` — Optional commissions created during transfer
- `inventory__sku`, `inventory__tht`, `inventory__smd`, `inventory__parts` — Transfer records
- `inventory__input_type` — Transfer operation type

**Notable behaviors:**
- Admin can transfer from any warehouse; regular users limited to their assigned warehouse
- Transfer table shows: component name, source stock, destination stock, needed for commissions, transfer qty
- "Różnica wszystkie" button auto-fills transfer as difference between warehouses
- Can optionally create commissions during transfer workflow
- Checkbox "Uwzględnij aktywne zlecenia" subtracts committed quantities from available stock

---

## 12. Warehouse/ — Stock Views (4 files)

**Purpose:** View current stock levels across all warehouses. Supports correction of stock quantities.

**Key files:**
- `warehouse-view.php` — Main warehouse stock table
- `correct-warehouse.php` — AJAX endpoint for stock correction
- `warehouse-table-item-template.php` — Table row template

**Routes:** `/warehouse`

**Key Utils classes:**
- `Atte\Utils\ComponentRenderer\SelectRenderer` — Component selects
- `Atte\DB\MsaDB` — MSA database

**Database tables:**
- `list__sku`, `list__tht`, `list__smd`, `list__parts` — Device/component definitions
- `inventory__sku`, `inventory__tht`, `inventory__smd`, `inventory__parts` — Stock quantities
- `magazine__list` — Warehouse definitions (main vs external)

**Notable behaviors:**
- Shows stock split by: main warehouses, external warehouses, total
- Correct warehouse modal allows manual stock adjustment
- Pagination support for large component lists
- Default view shows Parts type

---

## 13. tests/ — Development Test Pages (1 file)

**Purpose:** Developer test harness for debugging and testing.

**Key files:**
- `test1.php` — Basic test page calling `phpinfo()`

**Routes:** `/test`, `/flowpin/test`

**Key Utils classes:**
- Various depending on test needs

**Notable behaviors:**
- `/test` is a basic phpinfo() dump
- `/flowpin/test` includes `warehouse_state_view.php` (not listed in main file count)
- Not for production use

---

## Quick Reference: Routes → Modules

| Route | Module |
|-------|--------|
| `/` | Index/ |
| `/production/tht` | Production/ (type=tht) |
| `/production/smd` | Production/ (type=smd) |
| `/transfer` | Transfer/ |

| `/archive` | Archive/ |
| `/warehouse` | Warehouse/ |
| `/commissions` | Commissions/ |
| `/notification` | Notification/ |
| `/profile` | Profile/ |
| `/profile/warehouse` | Profile/ |
| `/profile/devices-produced` | Profile/ |
| `/admin/bom/upload` | Admin/BOM/Upload/ |
| `/admin/bom/edit` | Admin/BOM/Edit/ |
| `/admin/bom/dictionary` | Admin/BOM/Dictionary/ |
| `/admin/profiles/edit` | Admin/Profiles/Edit/ |
| `/admin/components/edit` | Admin/Components/Edit/ |
| `/admin/components/detect-new-parts` | Admin/Components/DetectNewParts/ |
| `/admin/magazines/edit` | Admin/Magazines/Edit/ |
| `/admin/synchronization/flowpin` | Admin/Synchronization/flowpin/ |
| `/admin/synchronization/sheets` | Admin/Synchronization/sheets/ |
| `/login` | Login/ |
| `/logout` | Login/ |
| `/*` | Error/ |

---

## Quick Reference: Utils Classes by Domain

| Domain | Classes |
|--------|---------|
| BOM | `BomRepository`, `PriceCalculator` (`Atte\Utils\Bom`) |
| Commission | `CommissionRepository` |
| ComponentRenderer | `SelectRenderer`, `PaginationRenderer` |
| Magazine | `MagazineRepository`, `MagazineActionHandler` |
| Notification | `NotificationRepository` |
| Production | `ProductionManager`, `SkuProductionProcessor` (`Atte\Utils\Production`) |
| TransferGroup | `TransferGroupManager` |
| User | `UserRepository` |

---

## Quick Reference: Database Classes

| Class | Purpose |
|-------|---------|
| `MsaDB` | Primary MSA application database (most modules use this) |
| `FlowpinDB` | Flowpin ERP external database |
| `IbiznesDB` | iBiznes external system database |
| `BaseDB` | Base class with common query methods |

---

*Generated for ATTE Production Manager. For schema details, see [DATABASE.md](../data/DATABASE.md).*

---

**Next up:** [CLASSES.md](./CLASSES.md) — Domain class reference; core business logic classes.
