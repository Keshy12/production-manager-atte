# ATTE Production Manager — Documentation Index

---

## 1. What Is This Project?

ATTE Production Manager is a **manufacturing inventory and production tracking system** built with vanilla PHP, jQuery, and Bootstrap. It manages component stock and production workflows for two assembly lines — SMD (Surface-Mount Device) pick-and-place assembly and THT (Through-Hole Technology) manual insertion — covering the full lifecycle from component inventory through BOM-based production recording to finished device tracking. It also supports Google Sheets export, FlowPin external data import, role-based user management, multi-location warehouse (magazine) tracking, and automated stock-level triggers.

---

## 2. Recommended Reading Order

Read these documents in order to ramp up efficiently:

1. [README.md](../README.md) (project root) — Overview, features, setup instructions
2. [CODEBASE_MAP.md](./system/CODEBASE_MAP.md) — Structural overview; find any file in under a minute
3. [ARCHITECTURE.md](./system/ARCHITECTURE.md) — High-level system design; how the pieces fit together
4. [ROUTING.md](./system/ROUTING.md) — How HTTP requests are routed; adding new pages
5. [DATABASE.md](./data/DATABASE.md) — MySQL schema reference; all tables and relationships
6. [MODULES.md](./code/MODULES.md) — Per-module guide; what's in each of the 20 module directories (19 user/admin + 1 `purchases/` for the procurement UX)
7. [CLASSES.md](./code/CLASSES.md) — Domain class reference; core business logic classes
8. [procurement/PLAN.md](./procurement/PLAN.md) — **Procurement module** status, P1–P6 changelog, and historical design record. Read first if you need to understand the procurement domain.
9. [INTEGRATIONS.md](./operations/INTEGRATIONS.md) — Google Sheets sync and FlowPin integration details
10. [CRON.md](./operations/CRON.md) — Scheduled jobs; what runs automatically and when
11. [WAREHOUSE_INDEX_RUNBOOK.md](./operations/WAREHOUSE_INDEX_RUNBOOK.md) — Runbook: adding the `idx_wh_stock` covering index to `inventory__*` on production (command, expected output, verification, rollback)
12. [STACK.md](./reference/STACK.md) — Technology stack; PHP 8.0+, MySQL 5.7+, dependencies

---

## 3. Documentation Reference Table

| Doc | What It Covers | When to Read |
|-----|----------------|--------------|
| [README.md](../README.md) | Project overview, features, setup | First — before anything else |
| [CODEBASE_MAP.md](./system/CODEBASE_MAP.md) | Directory structure, key file locations | Second — orient yourself in the codebase |
| [ARCHITECTURE.md](./system/ARCHITECTURE.md) | System design, domain model, request lifecycle, where to add features | Third — understand how it all connects |
| [ROUTING.md](./system/ROUTING.md) | HTTP routing (index.php), how URLs map to modules/actions, adding routes | Fourth — before working on pages or API endpoints |
| [DATABASE.md](./data/DATABASE.md) | MySQL schema — tables, columns, indexes, foreign keys, triggers | Fifth — before touching any data layer |
| [MODULES.md](./code/MODULES.md) | Each module's purpose, responsibilities, and key files | Sixth — when working on a specific feature area |
| [CLASSES.md](./code/CLASSES.md) | Domain classes (Api, DB, Utils, etc.) — purpose and usage | Seventh — when writing business logic |
| [procurement/PLAN.md](./procurement/PLAN.md) | **Procurement module** — vendor / producer / RFQ / PO / receipt domain, schema, class structure, P1–P6 changelog (+ P10 invoice-driven reception → see RECEIPT_INVOICE_FLOW_PLAN.md), deferred items | When working on the procurement domain (master data or transaction flow) |
| [procurement/RECEIPT_INVOICE_FLOW_PLAN.md](./procurement/RECEIPT_INVOICE_FLOW_PLAN.md) | Invoice-driven goods reception (`/purchase/receipts/new`) — one vendor invoice / WZ received against many POs; schema, matcher, endpoints, decisions (**implemented 2026-10-31**) | When touching goods reception, `purchase__delivery*`, or PO receive states |
| [procurement/PO_ITEM_DELIVERY_DATE.md](./procurement/PO_ITEM_DELIVERY_DATE.md) | Per-line delivery dates on a PO (`purchase__order_item.expected_delivery_date`) — schema change, migration script, UI behaviour | When touching PO delivery dates / the respond page |
| [INTEGRATIONS.md](./operations/INTEGRATIONS.md) | Google Sheets export/import, FlowPin data ingestion | Eighth — when working on external integrations |
| [CRON.md](./operations/CRON.md) | All scheduled jobs (6 historic scripts) + reference to one-shot procurement tooling (`migrate-to-procurement-schema`, `seed-component-procurement-from-gsheet`); what each does | Ninth — before modifying or adding cron jobs |
| [WAREHOUSE_INDEX_RUNBOOK.md](./operations/WAREHOUSE_INDEX_RUNBOOK.md) | Runbook for the `idx_wh_stock` covering index on `inventory__*` (production command, expected output, verification, rollback, what needs prod access) | Before applying the warehouse stock index on prod |
| [STACK.md](./reference/STACK.md) | PHP 8.0+, MySQL 5.7+, required extensions, tooling | Tenth — environment setup and dependency questions |
| [../PRODUCT.md](../PRODUCT.md) | **Product truth** — users, purpose, positioning, operating context, hard constraints, evidence on hand (root file) | Before changing scope, UX direction, or adding a module |
| [../DESIGN.md](../DESIGN.md) | **Design system** — tokens (`dt-*`, `rx-*`, `wh-*`, `bom-*`), typography, layout, components, do's/don'ts (root file) | Before writing any new UI or touching existing styles |

---

## 4. Folder Structure

```
docs/
├── INDEX.md                  ← you are here
├── TODO.md                   ← current work status and open items (PL)
├── design/                   ← frozen design contracts (/warehouse, /commissions)
├── testing/                  ← manual test plans
├── system/
│   ├── ARCHITECTURE.md
│   ├── CODEBASE_MAP.md
│   └── ROUTING.md
├── data/
│   └── DATABASE.md
├── code/
│   ├── MODULES.md
│   └── CLASSES.md
├── operations/
│   ├── CRON.md
│   └── INTEGRATIONS.md
├── reference/
│   └── STACK.md
└── security/
    └── *(reserved for future security/audit docs)*
```

---

## 5. Practical FAQ for New Devs

**Q: How do I add a new page/route?**
→ See [ROUTING.md](./system/ROUTING.md) §"Adding Routes" and [ARCHITECTURE.md](./system/ARCHITECTURE.md) §"Where to Add New Features".

**Q: Where is the database schema?**
→ See [DATABASE.md](./data/DATABASE.md) — full MySQL schema with tables, columns, indexes, and triggers.

**Q: How does Google Sheets sync work?**
→ See [INTEGRATIONS.md](./operations/INTEGRATIONS.md) §"Google Sheets Integration" — covers export, import, and FlowPin ingestion.

**Q: What runs on the cron?**
→ See [CRON.md](./operations/CRON.md) — lists all 6 scheduled job scripts, their intervals, and what each one does.

**Q: What's the class layout?**
→ See [CLASSES.md](./code/CLASSES.md) — domain class map with purpose and key methods for each class under `src/classes/`.

**Q: Where do I find module X?**
→ See [MODULES.md](./code/MODULES.md) — directory listing of all 20 module folders under `public_html/components/`.

**Q: How do I work on the procurement module?**
→ Read [procurement/PLAN.md](./procurement/PLAN.md) first — it has the v1.6 status, the domain model, the `Master\` / `Order\` substructure, and the P1–P6 changelog. Then [docs/code/CLASSES.md](./code/CLASSES.md) § Procurement for the 9 entities + 8 repositories + `PurchaseActionHandler`, [docs/code/MODULES.md](./code/MODULES.md) for the file map (Admin/Purchase/{Vendors,Producers,VendorParts} for master data, `purchases/{cart,receipts,documents}` for user-facing UX), and [docs/system/ARCHITECTURE.md](./system/ARCHITECTURE.md) §3a for the layered substructure. To add data → [DATABASE.md](./data/DATABASE.md) §4j (`purchase__*`) and §4b (`list__vendor*`). To apply the schema to a fresh DB → `php src/cron/migrate-to-procurement-schema.php`. To seed master data from Google Sheets → `php src/cron/seed-component-procurement-from-gsheet.php` (the reference template for the Sheets-via-CLI pattern; documented in the script header).

---

## 6. Keeping These Docs in Sync

These docs are maintained manually alongside the code. When you make a structural or architectural change:

- **Routing change** → update [ROUTING.md](./system/ROUTING.md)
- **New module or rename** → update [MODULES.md](./code/MODULES.md) and [CODEBASE_MAP.md](./system/CODEBASE_MAP.md)
- **Schema/DDL change** → update [DATABASE.md](./data/DATABASE.md)
- **New cron job** → add to [CRON.md](./operations/CRON.md)
- **New integration** → add section to [INTEGRATIONS.md](./operations/INTEGRATIONS.md)
- **New class or significant refactor** → update [CLASSES.md](./code/CLASSES.md) and [ARCHITECTURE.md](./system/ARCHITECTURE.md)

For team-level coordination, announce doc updates in the project channel so everyone knows to re-read the relevant section.