# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Internal staff of ATTE Power Sp. z o.o. (confirmed):

- **Production operators** record SMD (pick-and-place) and THT (manual insertion) production runs against commissions and BOMs.
- **Warehouse staff** check stock, move components between magazines (warehouse locations and sub-magazines), and receive goods.
- **Purchasing / admin** maintain BOMs, components, vendors and producers, run the procurement flow (cart → RFQ → PO → invoice-driven goods receipt), manage prices and users.

Management is not a confirmed primary audience.

Every user is scoped to **exactly one magazine** (`user.sub_magazine_id`); a user without a magazine sees an empty state, not a list. Admins may act across all magazines.

## Product Purpose

An in-house manufacturing inventory and production-tracking system for ATTE's two assembly lines (SMD and THT). It keeps component stock (Parts, SMD, THT, SKU) accurate across magazines, deducts components automatically when production is recorded against a BOM, tracks commissions (production orders) to completion, and runs procurement from cart to goods receipt.

Its job is to **replace the scattered Google Sheets** that ATTE currently uses as parallel ledgers (confirmed): Google Sheets stay only as an export/integration surface, not as a place where product truth lives.

Success means stock numbers the floor and purchasing can trust, and recording work quickly without errors.

## Positioning

A purpose-built internal tool for ATTE Power — built around its two assembly lines, its magazine structure, and its BOM model, rather than a generic ERP. Stock is computed by database triggers; procurement is a first-class module in the same app, not an external system ATTE has to re-key into.

The neighbouring product that could not truthfully copy this: an off-the-shelf ERP would have to be bent around ATTE's magazines, its two assembly lines and its SMD/THT BOM split instead of the reverse.

## Operating Context

- Used on **office desktop browsers** (mouse and keyboard, internal network). Shop-floor terminals and phones are **not** a target (confirmed) — responsiveness is a safety net, not a product goal. Design and optimize for 1440px-class screens; keep 390px usable but do not trade desktop density away for it.
- Two assembly lines: **SMD** (pick-and-place) and **THT** (manual insertion).
- 31 magazines: 7 "Magazyn główny ATTE", 24 "Magazyn u kontrahenta"; 22 active, 9 disabled. Parts move in 18 of them (`inventory__parts` also carries the pseudo id `0`).
- Daily workflows: recording production, stock lookups, inter-magazine transfers, commissions, procurement documents, goods receipt against vendor invoices/WZ, warehouse corrections.
- Admins see an admin/normal view-mode switch (session-scoped); normal users always see the normal view. **The server decides data scope from the session — a client can never widen its own scope.**
- Scheduled cron jobs push warehouse and BOM data to Google Sheets and pull SKU data from FlowPin (MSSQL).
- Local dev is XAMPP (Apache + MariaDB); the Apache doc-root is `public_html/` and `.htaccess` rewrites assume the `/atte_ms_new/` URL prefix. Production is a separate deployment with its own `BASEURL`.
- Software is proprietary to ATTE Power Sp. z o.o. and not intended for public use or distribution.

## Capabilities and Constraints

- **UI language is Polish.** All user-facing copy stays in Polish; do not translate into English.
- **Stack is fixed:** vanilla PHP 8, jQuery 3, Bootstrap 4.3.1, bootstrap-select, Bootstrap Icons, MariaDB 10.4. No frontend framework, no build step, no npm.
- **The database is MariaDB 10.4, not MySQL.** `LIMIT` inside `IN (subquery)` is unsupported (error 1235) — use a derived table plus JOIN.
- **Stock quantities are derived in SQL** (triggers + aggregates). Never recompute stock in PHP; never clamp a negative net to zero.
- **Negative stock is legitimate data.** 271 (part, magazine) pairs in active magazines have a negative net today; across all four component types it is 849. Report them as they are; do not filter them out or round them away.
- **Procurement is core product, not a side module.** Cart → RFQ → PO → goods receipt ships (v1.6) and is the main area to mature. Only `parts` are procured — SMD/THT/SKU are produced in-house from parts.
- **Data scope is server-side.** Every data endpoint derives scope from the session (`Atte\Utils\ViewMode`); a scope sent by the client is never trusted. A user attempting to correct another user's magazine is rejected server-side (403) and nothing is written.
- **No automated tests and no CI.** `composer test` references PHPUnit, which is not installed. Verification is `php -l` on changed PHP files plus manual testing in the browser against a live database.
- **Admin routes** (`/admin/*`) are gated by `requireAdmin()` before any header output.
- Terminology: magazyn (magazine/warehouse location), komisja / commission (production order), BOM, SMD, THT, SKU, Parts, WZ, RFQ, PO.
- Role model: logged-in user vs. admin (`isAdmin`); admin pages under `/admin/*`.

## Brand Commitments

- Existing ATTE logo (`public_html/assets/img/atte2.png`) and favicon set are in use. No further binding brand rules were stated.
- Voice is Polish, plain, and operational — labels read like a form field or a button, not like marketing copy.

## Evidence on Hand

- Product and technical documentation in `docs/` (start at `docs/INDEX.md`), audits in `audits/`.
- Frozen design contracts for the two redesigned surfaces: `docs/design/warehouse-redesign-contract.md` and `docs/design/commissions-contract.md` (both are the authority for those pages' data shapes, DOM and JSON contracts).
- Manual test plan: `docs/testing/warehouse-redesign-manual-test.md` (25 checks, including the 403 scope test).
- Design audit: `audits/2026-11-26-design-audit.md` (11/20 health score; two visual eras in the app; named P1 accessibility and contrast findings).
- No user research, metrics, or usage analytics are on hand; do not invent them.

## Product Principles

1. **Trustworthy numbers first.** Stock, quantities, and document states must be unambiguous; never show a figure the system did not compute.
2. **Fast, low-error data entry.** Operators and warehouse staff record work repeatedly; reduce steps and make mistakes hard to make and easy to correct.
3. **Familiar over novel.** Internal tool for daily use: consistent patterns across modules beat expressive one-offs.
4. **Fit the existing stack.** Improvements land within Bootstrap 4 + jQuery and the current component structure.
5. **One source of truth.** Product truth lives in the app and its database, not in a spreadsheet someone keeps alongside it. Integrations export from here; they do not compete with it.

## Accessibility & Inclusion

WCAG 2.1 AA is the working bar for this app (repository evidence, not a separately stated requirement): the design audit grades against it, and the three P1 findings it raised — keyboard-reachable header controls, sub-4.5:1 body-text contrast, and icon-only controls without accessible names — were treated as release-blocking for the surfaces in scope.

Practical consequences: no interactive control may be mouse-only; body and helper text must clear 4.5:1; every icon-only button needs an accessible name in Polish.
