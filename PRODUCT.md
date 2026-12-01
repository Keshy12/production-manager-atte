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

## Product Purpose

An in-house manufacturing inventory and production-tracking system. It keeps component stock (Parts, SMD, THT, SKU) accurate across magazines, deducts components automatically when production is recorded against a BOM, tracks commissions (production orders) to completion, and supports procurement. Success means stock numbers the floor and purchasing can trust, and recording work quickly without errors.

## Positioning

(Inferred from the repository, not user-confirmed.) Built specifically around ATTE's two assembly lines, its magazine structure, and its BOM model, rather than a generic ERP. Stock is computed by database triggers, and it integrates with ATTE's existing tools: Google Sheets exports and FlowPin (MSSQL) import.

## Operating Context

- Used mainly on **office desktop browsers** (mouse and keyboard, internal network). Mobile and shop-floor terminal use is not a confirmed target.
- Daily workflows: recording production, stock lookups, inter-magazine transfers, commissions, procurement documents, goods receipt against vendor invoices/WZ.
- Admins see an admin/normal view-mode switch (session-scoped); normal users always see the normal view.
- Scheduled cron jobs push warehouse and BOM data to Google Sheets and pull SKU data from FlowPin.

## Capabilities and Constraints

- **UI language is Polish.** All user-facing copy stays in Polish; do not translate into English.
- **Stack is fixed:** vanilla PHP 8, jQuery 3, Bootstrap 4.3.1, bootstrap-select, Bootstrap Icons, MySQL/MariaDB. No frontend framework, no build step.
- Stock quantities are derived by MySQL triggers; UI never recomputes stock.
- Terminology: magazyn (magazine/warehouse location), komisja / commission (production order), BOM, SMD, THT, SKU, Parts, WZ, RFQ, PO.
- Role model: logged-in user vs. admin (`isAdmin`); admin pages under `/admin/*`.

## Brand Commitments

- Existing ATTE logo (`public_html/assets/img/atte2.png`) and favicon set are in use. No further binding brand rules were stated.

## Evidence on Hand

- Product and technical documentation in `docs/` (start at `docs/INDEX.md`), audits in `audits/`.
- No user research, metrics, or usage analytics are on hand; do not invent them.

## Product Principles

1. **Trustworthy numbers first.** Stock, quantities, and document states must be unambiguous; never show a figure the system did not compute.
2. **Fast, low-error data entry.** Operators and warehouse staff record work repeatedly; reduce steps and make mistakes hard to make and easy to correct.
3. **Familiar over novel.** Internal tool for daily use: consistent patterns across modules beat expressive one-offs.
4. **Fit the existing stack.** Improvements land within Bootstrap 4 + jQuery and the current component structure.
