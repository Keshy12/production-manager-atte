# ATTE Production Manager — Cron Jobs Reference

---

## Lock Pattern

All cron jobs use `src/classes/Utils/class-locker.php` (91 lines) to prevent concurrent execution.

| Class | Namespace | Lock file path |
|---|---|---|
| `Locker` | `Atte\Utils` | `public_html/var/locks/<lock-name>.lock` |

**Mechanism** (lines 27–50 of `class-locker.php`):
1. Creates the lock file if it does not exist (line 30–34).
2. Opens a file handle (line 39).
3. Calls `flock()` — **blocking** (`LOCK_EX`) by default, or **non-blocking** (`LOCK_EX | LOCK_NB`) when `lock(false)` is passed.
4. `isLocked()` (lines 73–89) acquires a non-blocking lock to test; if it succeeds it immediately releases — a classic check-then-act race-condition guard.
5. `unlock()` (lines 60–67) releases the lock and closes the file handle. The file is **not deleted** after release to avoid inode race conditions.
6. The destructor also calls `unlock()` (line 19), so a killed process releases the lock when PHP exits — but a hard `kill -9` leaves the lock file dangling until the next run.

> **Ops note:** If a cron job crashes mid-flight and the lock is not released, the next run will see `isLocked() == true` and exit early with `"Process is already running."`. In that case, manually remove the stale lock file from `public_html/var/locks/` before re-running.

---

## Logs

With the exception of `flowpin-sku-update.php` (which maintains its own daily-log directory), all cron jobs write to:

```
public_html/var/logs/
```

This path is not hard-coded in the scripts — it is resolved via `ROOT_DIRECTORY` / `__DIR__` relative paths. Confirm the directory exists and is writable by the web-server / CLI user.

| Job | Log location |
|---|---|
| `flowpin-sku-update.php` | `src/cron/logs/<YYYY-MM-DD>/flowpin-sku-update-<YYYY-MM-DD>-<HH>h.log` |
| All others | `public_html/var/logs/` (or stdout via `echo`) |

---

## Job 1 — `warehouse-data-gs-upload.php`

**File:** `src/cron/warehouse-data-gs-upload.php` (121 lines)

### Purpose
Aggregates live inventory quantities across **all** magazines (SKU, THT, SMD, parts) from the MSA database and writes the result to a Google Sheet tab named `ds_php_mag`. The sheet serves as a real-time stock overview for operations staff.

### Trigger / Schedule
External cron; see deployment docs. No schedule is defined in the file.

### Inputs
| Source | Table / Query |
|---|---|
| MSA DB | `magazine__list` — active sub-magazines (`isActive = 1`) |
| MSA DB | `list__sku`, `list__tht`, `list__smd`, `list__parts` — device/component name lookups |
| MSA DB | `inventory__sku`, `inventory__tht`, `inventory__smd`, `inventory__parts` — quantity data, joined with `magazine__list` to get `type_id` |
| Timestamp | `ref__timestamp` row `id = 5` — updated on success |

### Outputs
| Target | Details |
|---|---|
| Google Sheet | Spreadsheet `1rV1rbLXDdsOxT49sgJNm1Aicldg8ZvBdQo9yaX314QI`, tab `ds_php_mag` — full grid overwrite |
| MSA DB | `ref__timestamp` — `last_timestamp` updated to current time on success |

### Locks
- **Lock file:** `public_html/var/locks/gs_upload.lock` (line 7)
- Uses `Locker::isLocked()` pre-check (lines 9–11) and `Locker::lock()` / `unlock()` in `try … finally` (lines 14, 120)

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `GoogleSheets` | `Atte\Api` | `writeToSheet()` — writes data to Google Sheets API |
| `MsaDB` | `Atte\DB` | Singleton DB access; `readIdName()`, `query()`, `update()` |
| `Locker` | `Atte\Utils` | Prevents concurrent runs |

Anonymous function `processInventory($type, $list__magazine)` (lines 34–82) does the per-type aggregation.

### Side Effects
- **DB writes:** `ref__timestamp.last_timestamp` updated on success (line 105).
- **DB reads:** All `inventory__*` tables, `magazine__list`, `list__*` tables.
- **Google Sheets API:** Full tab overwrite via `writeToSheet()`.
- **Transaction:** `beginTransaction()` / `commit()` on `$MsaDB->db`; `rollback()` on any exception (lines 20, 111, 115).

### Failure Handling
- Outer `try … finally` (lines 13–121): lock is **always** released in `finally`.
- Inner `try … catch` (lines 22–118): on exception → `rollback()` and echo message.
- `writeToSheet()` failure throws `Exception("Failed to write data to Google Sheets")` (line 107).

---

## Job 2 — `warehouse-comparison-gs-upload.php`

**File:** `src/cron/warehouse-comparison-gs-upload.php` (179 lines)

### Purpose
Produces a **side-by-side stock comparison** between the local MSA warehouse and the external FlowPin ERP. Outputs columns: summed quantities (ATTE + Zagranica), main-magazine totals, per-magazine breakdown, MJ sub-magazine (mag 11), and difference calculations. Written to Google Sheet tab `ds_php_sku_quantity`.

Intended for ops to reconcile FlowPin orders vs. MSA inventory levels.

### Trigger / Schedule
External cron; see deployment docs. No schedule is defined in the file.

### Inputs
| Source | Table / Query |
|---|---|
| MSA DB | `magazine__list` — main magazines (`type_id = 1, isActive = 1`) |
| MSA DB | `list__sku`, `list__tht`, `list__smd` — name lookups |
| MSA DB | `inventory__sku`, `inventory__tht`, `inventory__smd` — quantity data joined with `magazine__list` |
| FlowPin DB | `ProductTypes`, `Products` — FlowPin product symbols and warehouse quantities |

### Outputs
| Target | Details |
|---|---|
| Google Sheet | Spreadsheet `1dVUCdqrqaMKBEN_ol75SjiFODKelDKX0fqRaO94_ydM`, tab `ds_php_sku_quantity`, range `A2` (second row, preserving headers) |

### Locks
- **Lock file:** `public_html/var/locks/warehouse_comparison_gs_upload.lock` (line 12)
- Same pre-check / try-finally pattern as Job 1.

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `GoogleSheets` | `Atte\Api` | `writeToSheet()` |
| `MsaDB` | `Atte\DB` | MSA database access |
| `FlowpinDB` | `Atte\DB` | FlowPin ERP database access |
| `Locker` | `Atte\Utils` | Concurrent-run guard |

### Side Effects
- **DB reads:** Both MSA and FlowPin databases.
- **Google Sheets API:** Partial overwrite starting at row 2.
- **No DB writes** — read-only job.

### Failure Handling
- `try … catch … finally` (lines 18–179): lock always released in `finally`.
- On Google Sheets write failure → `Exception("Failed to write data to Google Sheets")` (line 172), caught by outer catch → echo message.

---

## Job 3 — `update-part-prices.php`

**File:** `src/cron/update-part-prices.php` (74 lines)

### Purpose
Reads a price list from a Google Sheet (`ceny_tmp` tab), compares each `BuyPrice_PLN` against the current `list__parts.price` in the MSA DB, and updates any part whose price has changed. After updating a price, calls `PriceCalculator::propagatePriceChange()` to recalculate and update all BOMs that reference the changed part.

### Trigger / Schedule
External cron; see deployment docs. No schedule is defined in the file.

### Inputs
| Source | Details |
|---|---|
| Google Sheet | Spreadsheet `1OowYceg8hWtuCmnqPiqCyg5N3rVaAngEvmnGRhjeOew`, tab `ceny_tmp`, columns A:G |
| MSA DB | `list__parts` — current `id`, `name`, `price` for all parts |

### Outputs
| Target | Details |
|---|---|
| MSA DB | `list__parts.price` — updated for any part where `|new - old| > 0.000001` |
| MSA DB | BOM recalculation via `PriceCalculator::propagatePriceChange()` for each changed part |

### Locks
- **No lock file.** This job does **not** use `Locker`. If concurrent runs are possible, add a lock.

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `GoogleSheets` | `Atte\Api` | `readSheet()` — reads price data from Google Sheets |
| `MsaDB` | `Atte\DB` | Singleton DB; `query()`, `update()` |
| `PriceCalculator` | `Atte\Utils\Bom` | `propagatePriceChange()` — recalculates BOM costs downstream |

### Side Effects
- **DB writes:** `list__parts.price` per changed part; downstream BOM cost recalculations.
- **Google Sheets API:** Read-only (no write).
- **stdout:** Polish-language progress messages printed to console.

### Failure Handling
- No `try/catch` at the top level. Early exit with `exit(1)` on:
  - Sheet read failure (`!$values || count($values) < 2`) — line 22
  - Missing required columns (`PartNo`, `BuyPrice_PLN`) — line 33
- Per-row errors are **not** caught individually — a price update or BOM propagation failure will cause the entire script to terminate.

---

## Job 4 — `flowpin-sku-update.php`

**File:** `src/cron/flowpin-sku-update.php` (1025 lines)

### Purpose
The most complex job. It **synchronises SKU inventory movements** from the FlowPin ERP into the MSA database. It processes four categories of events fetched from FlowPin's `ProductQuantityHistoryView`:

1. **Sold** — finalised orders (outbound, reduces MSA stock)
2. **Returned** — customer returns (inbound, increases MSA stock)
3. **Moved** — inter-warehouse transfers (in/out pair)
4. **Produced / Inter** — production output and intermediate transfers

Each event results in an `inventory__sku` row (or a pair of rows for moves) with a `transfer_group_id` linking related operations. The job maintains **crash-recovery checkpoints** per operation type in `ref__flowpin_checkpoints`, and a **progress session** in `ref__flowpin_update_progress` that is updated after every single record.

### Trigger / Schedule
External cron; see deployment docs. No schedule is defined in the file.

### Inputs
| Source | Table / View / Record |
|---|---|
| FlowPin DB | `[report].[ProductQuantityHistoryView]` — sold, returned, moved, produced events |
| MSA DB | `ref__flowpin_checkpoints` — per-operation-type `checkpoint_event_id` |
| MSA DB | `ref__timestamp id=4` — main `params` (last processed EventId) |
| MSA DB | `list__sku` — SKU name lookups |
| MSA DB | `list__parts`, `bom__*` — BOM validation per record |
| MSA DB | `ref__flowpin_update_progress` — session tracking |
| MSA DB | `inventory__transfer_groups` — transfer group creation |

### Outputs
| Target | Details |
|---|---|
| MSA DB | `inventory__sku` — one row per sold/returned/moved/produced event |
| MSA DB | `inventory__tht`, `inventory__smd`, `inventory__parts` — production components (via `SkuProductionProcessor`) |
| MSA DB | `inventory__transfer_groups` — groups linking related inventory movements |
| MSA DB | `ref__flowpin_checkpoints` — updated after each operation type |
| MSA DB | `ref__flowpin_update_progress` — session row updated after every record |
| MSA DB | `ref__timestamp id=4` — `params` updated to highest processed EventId on success |
| Google Sheets | Inventory changes summary written to `src/cron/logs/<date>/flowpin-inventory-changes-<date>-<HH>h.log` (local file, not Sheets) |

### Locks
- **Lock file:** `public_html/var/locks/flowpin.lock` (line 410)
- Uses `Locker::lock(FALSE)` — **non-blocking** (line 411). If lock cannot be acquired, logs a warning and exits with code `1`.
- **Crash-recovery cleanup** (lines 420–450): on startup, any session still marked `running` in `ref__flowpin_update_progress` is marked `error` — this is safe because the lock guarantees no two runs overlap.

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `MsaDB` | `Atte\DB` | MSA database singleton |
| `FlowpinDB` | `Atte\DB` | FlowPin ERP database |
| `NotificationRepository` | `Atte\Utils` | Creates admin notifications on per-record errors |
| `UserRepository` | `Atte\Utils` | Resolves `ByUserEmail` → user record |
| `TransferGroupManager` | `Atte\Utils` | Creates/links transfer groups |
| `BomRepository` | `Atte\Utils` | BOM lookup for production processing |
| `SkuProductionProcessor` | `Atte\Utils\Production` | Handles BOM-explosion for production events |
| `GoogleSheets` | `Atte\Api` | (imported but not used in this file) |
| `Locker` | `Atte\Utils` | Non-blocking concurrent-run guard |

### Side Effects
- **DB writes:** Every event creates 1–N `inventory__sku` rows and a `transfer_group`; production events additionally write to `inventory__tht/smd/parts`.
- **DB reads:** Large join queries on both MSA and FlowPin databases per record.
- **Notifications:** `NotificationRepository::createNotificationFromException()` called for every record that fails validation — surfaces in the admin panel.
- **Checkpoints:** Updated **after every individual record** (not batched) for fine-grained crash recovery.
- **Progress session:** Updated after every record; tracks `session_id`, `total_records`, `processed_records`, `starting_event_id`, `finishing_event_id`, `created_transfer_count`, `created_group_count`, `status`.
- **Log files:** Three local files per hour in `src/cron/logs/<YYYY-MM-DD>/`:
  - `flowpin-sku-update-<date>-<HH>h.log` — main log
  - `flowpin-sku-update-errors-<date>-<HH>h.log` — errors/warnings only
  - `flowpin-inventory-changes-<date>-<HH>h.log` — per-SKU change summary
- **Shutdown handler** (lines 325–408): if the process is killed or crashes, the shutdown function marks the session `error` with counts of transfers/groups already created before releasing the lock.

### Failure Handling
- **Per-record transactions:** Each record is wrapped in `beginTransaction() / commit()` (or `rollback()` on error) — one bad record does not kill the whole run.
- **Per-record errors:** Increment `$errorCount`, log, create admin notification, and continue.
- **Critical errors** (caught in top-level `catch (\Throwable $exception)`, lines 970–1017): transaction rollback, session marked `error`, counts preserved.
- **`$scriptCompletedNormally` flag:** Set to `true` at line 968 only when the main `try` block completes without throwing. The shutdown handler (lines 325–408) uses this to distinguish a clean exit from a crash — if the flag is `false` and the session is still `running`, it is marked `error`.
- **Zero records:** Early exit at line 584–594 — marks session `completed` with `processed_records = 0`.

---

## Job 5 — `bom-flat-tht-gs-upload.php`

**File:** `src/cron/bom-flat-tht-gs-upload.php` (162 lines)

### Purpose
Flattens the Bill of Materials for every **active THT device** to its base `parts` and writes the result to Google Sheet tab `ds_php_bom_flat_tht`. The output lists each THT device with its version, then each component part, its description, quantity (accounting for nested sub-assemblies), source sub-assembly, laminate/version info, and a warning flag if the device lacks a default BOM assignment.

### Trigger / Schedule
External cron; see deployment docs. No schedule is defined in the file.

### Inputs
| Source | Table / Query |
|---|---|
| MSA DB | `list__parts` — `id`, `name`, `description` |
| MSA DB | `list__smd` — `id`, `name`, `description`, `default_bom_id` |
| MSA DB | `list__tht` — `id`, `name`, `description`, `default_bom_id` |
| MSA DB | `list__sku` — `id`, `name`, `description` |
| MSA DB | `list__laminate` — laminate name lookup |
| MSA DB | `bom__tht`, `bom__smd`, `bom__sku` — BOM version/layer info |
| MSA DB | `bom__flat` — BOM component rows (`parts_id`, `smd_id`, `tht_id`, `sku_id`, `quantity`) |

### Outputs
| Target | Details |
|---|---|
| Google Sheet | Spreadsheet `1dVUCdqrqaMKBEN_ol75SjiFODKelDKX0fqRaO94_ydM`, tab `ds_php_bom_flat_tht` — full grid overwrite |

### Locks
- **Lock file:** `public_html/var/locks/bom_flat_tht_gs_upload.lock` (line 7)
- Standard pre-check / try-finally pattern (lines 9–11, 14, 161).

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `GoogleSheets` | `Atte\Api` | `writeToSheet()` |
| `MsaDB` | `Atte\DB` | All DB queries |
| `Locker` | `Atte\Utils` | Concurrent-run guard |

Anonymous function `$flattenBom` (lines 40–94) — recursive closure that walks the BOM tree.

### Side Effects
- **DB reads only** — no writes to MSA tables.
- **Google Sheets API:** Full tab overwrite.
- **Transaction:** `beginTransaction() / commit()` (lines 21, 151); `rollback()` on exception (line 154).

### Failure Handling
- `try … catch … finally` with `Locker` in `finally`.
- `writeToSheet()` failure → `Exception` (line 148) → outer catch echoes message.
- Any DB exception during the inner transaction → `rollback()` and re-throw.

---

## Job 6 — `bom-flat-sku-gs-upload.php`

**File:** `src/cron/bom-flat-sku-gs-upload.php` (158 lines)

### Purpose
Flattens the Bill of Materials for every **active SKU** (excluding those ending in `_INTER`) to its base `parts` and writes the result to Google Sheet tab `ds_php_bom_flat_sku`. Unlike the THT job, this one tracks the **full source path** (up to 3 levels deep) — showing which sub-assemblies contributed each part and at what quantity — plus a "missing default BOM" warning per source node.

### Trigger / Schedule
External cron; see deployment docs. No schedule is defined in the file.

### Inputs
| Source | Table / Query |
|---|---|
| MSA DB | `list__parts`, `list__smd`, `list__tht`, `list__sku` — name/description lookups |
| MSA DB | `bom__sku`, `bom__smd`, `bom__tht` — BOM existence check |
| MSA DB | `bom__flat` — component rows |

### Outputs
| Target | Details |
|---|---|
| Google Sheet | Spreadsheet `1dVUCdqrqaMKBEN_ol75SjiFODKelDKX0fqRaO94_ydM`, tab `ds_php_bom_flat_sku` — full grid overwrite |

### Locks
- **Lock file:** `public_html/var/locks/bom_flat_sku_gs_upload.lock` (line 7)
- Standard pre-check / try-finally pattern (lines 9–11, 14, 157).

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `GoogleSheets` | `Atte\Api` | `writeToSheet()` |
| `MsaDB` | `Atte\DB` | All DB queries |
| `Locker` | `Atte\Utils` | Concurrent-run guard |

Anonymous function `$flattenBom` (lines 40–93) — recursive closure with path tracking.

### Side Effects
- **DB reads only** — no writes.
- **Google Sheets API:** Full tab overwrite.
- **Transaction:** `beginTransaction() / commit()` (lines 21, 147); `rollback()` on exception (line 150).

### Failure Handling
- Same pattern as Job 5.
- `writeToSheet()` failure → `Exception` (line 144) → caught by outer catch.

---

## Job 6b — `bom-count-smd-gs-upload.php`

**File:** `src/cron/bom-count-smd-gs-upload.php`

### Purpose
Counts, for every **active SKU** (excluding names ending in `_INTER`), which SMD boards it needs and how many components they carry. Writes one row per SKU to Google Sheet tab `ds_php_bom_count_smd`:

| Column | Meaning |
|---|---|
| `SKU` | SKU name |
| `Opis` | SKU description (`list__sku.description`) |
| `Liczba Typów` | Number of distinct SMD types used |
| `Typy SMD` | One line per SMD type: `SMD_NAME (qty) — komponenty: OUT_SMD`, sorted by quantity desc. `OUT_SMD` is the number of components that SMD itself is built of (sum of quantities in that SMD's BOM); `n/d` when the SMD has no BOM |
| `Suma komponentów` | Total components per one piece of the SKU — `sum over SMD types of (qty × OUT_SMD)` |

The tab is written with `valueInputOption = 'RAW'` so the `\n` separators stay as in-cell line breaks.

**Formatting** (re-applied on every run via `GoogleSheets::batchUpdate()`):
- grey, bold, centered header; header row and `SKU` column frozen; filter buttons on the header
- fixed column widths; all cells top-aligned; `Opis` clipped, `Typy SMD` wrapped
- thin grey line between SKU rows; every other SKU row shaded light grey
- shading is a conditional format rule (`=($A2<>"")*ISEVEN(ROW())`, no argument separators so it works in the Polish locale). Existing rules on the tab are deleted first (`GoogleSheets::getConditionalFormatCount()`), so rules never stack up between runs. **Note:** any rule added by hand on this tab is removed by the next run.

SKUs without any SMD are skipped (no row written).

SKU BOMs contain no direct SMD rows — SMD live inside THT BOMs. The job therefore expands the BOM tree recursively (`SKU → THT → SMD` and `SKU → SKU → …`), multiplying quantities at every level, so the value is the total number of SMD boards per one piece of the SKU.

### Trigger / Schedule
Manual — the **BOM_COUNT_SMD** button in `/admin/synchronization/sheets` (BOM card) posts to this script.

### Inputs
| Source | Table / Query |
|---|---|
| MSA DB | `list__tht` — `default_bom_id` per THT |
| MSA DB | `bom__tht` — lowest active BOM per THT (fallback when no default) |
| MSA DB | `bom__sku` — lowest active BOM per SKU |
| MSA DB | `bom__flat` — all component rows, grouped in memory by owning BOM |
| MSA DB | `list__sku` — active SKUs (name + description) |
| MSA DB | `list__smd` — SMD name + `default_bom_id`; `bom__smd` — lowest active BOM as fallback |

### Outputs
| Target | Details |
|---|---|
| Google Sheet | Spreadsheet `1dVUCdqrqaMKBEN_ol75SjiFODKelDKX0fqRaO94_ydM`, tab `ds_php_bom_count_smd` — full grid overwrite + formatting |

### Locks
- **Lock file:** `public_html/var/locks/bom_count_smd_gs_upload.lock`
- Standard pre-check / try-finally pattern.

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `GoogleSheets` | `Atte\Api` | `writeToSheet()` |
| `MsaDB` | `Atte\DB` | All DB queries |
| `Locker` | `Atte\Utils` | Concurrent-run guard |

Anonymous function `$countSmd` — recursive closure with a visited-set cycle guard.

### Side Effects
- **DB reads only** — no writes.
- **Google Sheets API:** Full tab overwrite.

### Failure Handling
- `try … catch … finally` with `Locker` released in `finally`.
- `writeToSheet()` failure → `Exception` → outer catch echoes the message.

---

## Job 7 — `import-procurement-history-from-gsheet.php`

**File:** `src/cron/import-procurement-history-from-gsheet.php`

### Purpose
One-shot CLI importer that seeds the procurement documents (`purchase__rfq`, `purchase__order`, `purchase__order_receipt` + items) from three Google Sheets into the MSA database. It is a **migration tool**, not a recurring job — meant to be run once (and re-run safely) when history needs to be brought in.

> ⚠️ **Do not re-run this job on a live database.** It re-adds the received quantity to `purchase__order_item.quantity_received` on top of the value the PO step already set, so the counter ends up double-counted — see [Job 10](#job-10---fix-order-item-quantity-receivedphp).

### Inputs
| Source | Details |
|---|---|
| Google Sheet — `Lista RFQ` (spreadsheet `19eiRJEs6yvy7r6ZpB74HjS-VwkCVJ5oHE9voCjUOO5U`, tab `RFQ_list`, A:T) | RFQs. Header row 1. Creation date format `yyyy-mm-dd HH:MM:SS`. |
| Google Sheet — `Otwarte Zamowienia PO` (spreadsheet `1ELkiaSIUjDfY1wSHG5Pl5Y1MQ1-gJU9Sory1T7RRDwA`, tab `purchase_order_list`, A:W) | POs. Header row 1, data lives in rows ~5855–9159. |
| Google Sheet — `Lista przyjętych zamówień` (spreadsheet `1F-uzgUWxYfUYaFNPhfcMyGpd8qrkMyXVBb6V_TlYnKA`, tab `to_warehouse`, A:Y) | GRNs. Header row 1; column 13 (PartNo) is intentionally **unlabeled** — script asserts it is empty before proceeding. |
| MSA DB | `list__vendor`, `list__vendor_part`, `list__currency`, `user`, `magazine__list` — lookups for vendor / vendor-part / currency / user / magazine validation. |

### Outputs (writes only in LIVE mode)
| Target | Details |
|---|---|
| `purchase__rfq` + `purchase__rfq_item` | One row per RFQ sheet document; one line item per resolved line. State = `converted` if any PO references the RFQ ID, else `responded` (when priced lines exist, `responded_at = created_at`), else `sent`. |
| `purchase__order` + `purchase__order_item` | One row per PO ID from the union of sheet B (authoritative) and sheet C (positions only present in sheet C → `qty_ordered = SUM(C qty)`). `state` follows `received` > `partially_received` > `confirmed` > `sent`. |
| `purchase__order_receipt` + `purchase__order_receipt_item` | One receipt per `(PO ID, GRN date)` group; `document_number` = lowest GRN ID in the group; `comment` = `"Import z arkusza. GRN: <ids>"`. |
| `list__vendor.default_currency` | For each vendor whose most recent priced line (across all sheets, GRN > PO > RFQ) is in a currency different from the current default. |
| `purchase__number_counter` | `INSERT ... ON DUPLICATE KEY UPDATE last_value = GREATEST(last_value, VALUES(last_value))` — RFQ/PO per-vendor seq, GRN `vendor_id=0` seq. |

### Re-run safety
Documents are matched by their sheet number (`rfq_number` / `po_number` / receipt `document_number`) and **skipped** if already present in the DB — fully idempotent.

A receipt is imported only when its PO was imported **by this run**. Receipts whose PO already exists in `purchase__order` from a previous run are skipped, because we cannot reliably map sheet `(PO, position)` to existing `purchase__order_item.id` without a stable ordinal column. Run `--step=all` once on a clean DB to get receipts in.

### CLI flags
- `--dry-run` — zero writes (no inserts, no counter updates, no vendor currency changes); still reads Sheets + DB.
- `--step=all|rfq|po|grn` — run a single step.
- `--user=ID` — explicit admin user for `created_by` / `received_by`; default = lowest `user_id` with `isAdmin=1 AND isActive=1`.
- `--magazine=ID` — explicit sub-magazine for receipt items; default = `user.sub_magazine_id`. Aborts with a clear message if neither resolves to a real magazine.

### Counter-table guard
Refuses to run in LIVE mode if `purchase__number_counter` is in the OLD shape (`PK = (year, type)`, `enum('rfq','po','pz')`). In `--dry-run`, prints a WARNING and skips the counter step. Run `php src/cron/migrate-to-procurement-schema.php` first.

### Locks
- **Lock file:** `public_html/var/locks/procurement_history_import.lock`.
- Standard `Locker::isLocked()` pre-check + shutdown-function unlock pattern (mirrored from `seed-component-procurement-from-gsheet.php`).

### Skip report
A CSV is appended to `public_html/var/logs/procurement-history-skipped-YYYY-MM-DD.csv` (LIVE only — never written in `--dry-run`) with one row per skipped line: `sheet, row, doc_id, position, vendor_id, vendor_part_no, part_no, reason`.

### Side Effects
- **DB writes (LIVE only):** All `purchase__*` header + item tables, `list__vendor.default_currency`, `purchase__number_counter`.
- **No stock writes:** Never touches `inventory__parts`, never creates transfer groups.
- **Google Sheets API:** Read-only (three `spreadsheets_values.get` calls, with 401-retry via the stored refresh token in the `google_oauth` MSA table).
- **Per-document transactions:** `beginTransaction()` / `commit()` per document; `rollback()` on error with logged reason; continues with the next document.
- **Daily log:** `public_html/var/logs/procurement-history-import-YYYY-MM-DD.log`.

### Failure Handling
- Sheet read errors: abort with a clear message (the auth path mirrors `seed-component-procurement-from-gsheet.php`; refresh token is persisted back into `google_oauth` after a 401).
- Header-layout drift (sheet A/B/C text changes): abort with a per-column diff.
- Per-document errors: rollback + log, continue with the next document.
- Counter-table in OLD shape: warn-and-skip in `--dry-run`, abort in LIVE.

---

## Job 8 — `deactivate-empty-vendors.php`

**File:** `src/cron/deactivate-empty-vendors.php` (125 lines)

### Purpose
One-shot CLI maintenance tool that deactivates vendors left empty in the catalogue — a vendor with **0 contact persons** (`list__vendor_supplier`) and **0 vendor articles** (`list__vendor_part`). Such a vendor cannot be ordered from, so it is switched to `isActive = 0` and — only when it has no comment yet — tagged with a Polish reason, so operators can read *why* a vendor is inactive directly in the `/admin/purchase/vendors` list (the comment is rendered as muted text next to the `bi-journal-text` icon).

### Trigger / Schedule
Manual — no schedule is defined in the file. Run it from the CLI when the catalogue needs a clean-up pass.

### Inputs
| Source | Table / Query |
|---|---|
| MSA DB | `list__vendor` — candidates selected with `NOT EXISTS` on both child tables |
| MSA DB | `list__vendor_supplier` — contact persons (`vendor_id`) |
| MSA DB | `list__vendor_part` — vendor articles (`vendor_id`) |

Child rows are counted **regardless of their own `isActive` flag** — the same semantics as the catalogue filters in `VendorRepository::buildSearchWhere()` (`src/classes/Utils/Purchase/Master/class-vendorrepository.php`), which count rows, not active rows.

### Outputs
| Target | Details |
|---|---|
| MSA DB | `list__vendor.isActive` → `0` for every **active** candidate |
| MSA DB | `list__vendor.comment` → `Automatycznie wyłączony: brak osób kontaktowych i artykułów` — **only** when the comment is NULL/empty. An existing comment is never appended to and never overwritten; the run reports `comment preserved` instead. |
| stdout | One line per matched vendor (id, name, action taken) plus a summary: `matched`, `deactivated`, `skipped`, `comments written` |

### CLI flags
- *(none)* — dry run is the default.
- `php src/cron/deactivate-empty-vendors.php` — dry run: the transaction is rolled back before exit, nothing changes.
- `php src/cron/deactivate-empty-vendors.php --execute` — applies the changes and commits.

### Locks
- **No lock file.** The script does **not** use `Locker`. The selection is re-evaluated on every run and the whole run is a single transaction, so an overlapping run cannot double-apply anything.

### Re-run safety
Idempotent. Vendors that are already inactive are reported as `skipped (already inactive, untouched)` and are not updated at all, so a second run changes nothing.

### Key Classes / Functions Used
| Class | Namespace | Role |
|---|---|---|
| `MsaDB` | `Atte\DB` | Singleton DB access (`$MsaDB->db` → PDO) |

### Side Effects
- **DB writes:** `list__vendor.isActive` and, conditionally, `list__vendor.comment` — only in `--execute` mode.
- **No stock writes:** never touches `inventory__*`.
- **stdout only:** no log file, no lock file, no new classes (so no `composer dump-autoload` is needed).

### Failure Handling
- CLI guard: the script refuses to run outside the CLI SAPI (`http_response_code(403)`).
- One transaction wraps the whole run; on any exception → `rollBack()`, error message, `exit(1)`.
- In dry-run mode the transaction is always rolled back before exiting.

---

## Job 9 — `migrate-purchase-delivery-schema.php`

**File:** `src/cron/migrate-purchase-delivery-schema.php`

### Purpose
One-shot, idempotent CLI migration for the invoice-driven goods reception (`docs/procurement/RECEIPT_INVOICE_FLOW_PLAN.md`, Phase 1). Not a recurring job — run once per environment after deploying the new code.

### Usage
- `php src/cron/migrate-purchase-delivery-schema.php` — apply.
- `php src/cron/migrate-purchase-delivery-schema.php --dry-run` — print every step that would run, write nothing.
- Pre-flight: refuses to run unless the connected DB is `atte_ms`. Does not require `config-google-sheets.php` (no session in CLI). No lock file.

### What it does
1. Creates `purchase__delivery`, `purchase__delivery_line`, `purchase__delivery_allocation` (strict FK order).
2. Adds `purchase__order_receipt.delivery_id` and `purchase__order_receipt_item.delivery_allocation_id` (column + index + FK `ON DELETE SET NULL`), each probed via `information_schema` first.
3. Seeds `ref__transfer_group_types` slug `purchase_delivery` (template `Przyjęcie dostawy {grn} — {vendor}`).
4. **Legacy cleanup** in ONE transaction, counts printed: (a) deletes "draft" receipts (`purchase__order_receipt` rows with zero items, left by the retired `acceptReceiptMetadata()` step); (b) re-derives POs stuck in `in_progress` — with receipt items → `received` when `SUM(quantity_received) >= SUM(quantity)` else `partially_received`; without receipt items → `confirmed`. The `in_progress` ENUM value is kept.
5. Prints a verification summary (tables, FKs, columns, seed row).

### Re-run safety
Every object is probed before creation; a second run changes nothing (the cleanup finds no rows). Schema details: `docs/data/DATABASE.md` §4j.

---

## Job 10 - `fix-order-item-quantity-received.php`

**File:** `src/cron/fix-order-item-quantity-received.php`

### Purpose
One-shot CLI repair for a **data corruption** in `purchase__order_item.quantity_received`.

`import-procurement-history-from-gsheet.php` sets the counter from the sheet in its PO step and then **adds the same quantity again** in its GRN step (`UPDATE purchase__order_item SET quantity_received = quantity_received + ?`), so the counter ended up at exactly **2×** the true received sum on 8504 of 8515 items. 8282 items claimed more received than ordered (≈82.9 M units of phantom surplus).

The truth is the sum of the receipt lines — `SUM(purchase__order_receipt_item.quantity_received)` per PO item. That invariant holds for **both** reception mechanisms: `postDelivery()` bumps the counter and inserts one receipt item per allocation, 1:1.

### Trigger / Schedule
Manual — one-shot. **Dry-run by default**, `--execute` applies the fix.

### Behaviour
- Recomputes `purchase__order_item.quantity_received` for every item whose value differs from the receipt-line sum (single idempotent UPDATE inside a transaction).
- Leaves `purchase__order.state` untouched on purpose — the stored PO state is a business fact (a closed PO stays closed) and the "Do przyjęcia" queue filters on it.
- Touches **only** `purchase__order_item.quantity_received`. No receipt, delivery, inventory or counter rows are modified.
- Dry-run prints the divergence table, the affected-item counts per PO state, and how many `partially_received` POs become closable after the fix.

### Locks
- **Lock file:** `public_html/var/locks/fix_order_item_quantity_received.lock`.

### Side Effects
- **DB writes (LIVE only):** `purchase__order_item.quantity_received`.
- **Daily log:** `public_html/var/logs/fix-order-item-quantity-received-YYYY-MM-DD.log`.

---

## Job 11 - `migrate-legacy-receipts-to-deliveries.php`

**File:** `src/cron/migrate-legacy-receipts-to-deliveries.php`

### Purpose
One-shot CLI migration that gives every **legacy** reception (`purchase__order_receipt.delivery_id IS NULL`) a synthetic `purchase__delivery` document, so the whole reception history appears in the new "Dostawy wg faktur / WZ" list and the legacy panel can be retired.

The receipt tables are **not** dropped — they stay the per-PO projection of the new flow (`postDelivery()` writes one `purchase__order_receipt` per touched PO plus one `purchase__order_receipt_item` per allocation). This script only fills in the missing document layer and back-links the two bridge columns.

### Trigger / Schedule
Manual — one-shot. **Dry-run by default**, `--execute` applies the migration.

### Behaviour
- Groups legacy receipts by `(vendor_id, document_number)` → one `purchase__delivery` per group (`state='posted'`, `document_type='invoice'` unless `--document-type=` says otherwise).
- One `purchase__delivery_line` per `purchase__order_receipt_item`, one `purchase__delivery_allocation` per item.
- Back-links `purchase__order_receipt.delivery_id` and `purchase__order_receipt_item.delivery_allocation_id`.
- Commits in chunks of 500 deliveries; **idempotent** — it only touches receipts with `delivery_id IS NULL`, so a second run (or a resume after a crash) is a no-op for finished work.
- Known limitations of migrated rows: `vendor_document_number` holds the legacy **GRN** number (the old data has no invoice/WZ number), and `transfer_group_id` / `inventory_parts_id` are NULL (the legacy receipts created no transfer group and no matching `inventory__parts` row) → a migrated delivery cannot be cancelled/reversed.

### Locks
- **Lock file:** `public_html/var/locks/migrate_legacy_receipts_to_deliveries.lock`.

### Side Effects
- **DB writes (LIVE only):** `purchase__delivery`, `purchase__delivery_line`, `purchase__delivery_allocation`, plus the two bridge columns on `purchase__order_receipt(_item)`.
- **Does not touch:** `purchase__order_item` (Job 10 owns that), `purchase__order.state`, `inventory__*`, `purchase__number_counter` (the `grn` sequence is shared with the new flow).
- **Daily log:** `public_html/var/logs/migrate-legacy-receipts-to-deliveries-YYYY-MM-DD.log`.

---

## Job 12 - `migrate-production-to-delivery-layer.php`

**File:** `src/cron/migrate-production-to-delivery-layer.php`

### Purpose
**The production cut-over script.** One command that brings a pre-P10 production database up to the current schema and data model, by running the individually tested scripts in the order that was rehearsed on a dev copy of production, with a backup before and a verification after.

| Step | Script | Effect |
|---|---|---|
| S1 | `migrate-po-item-price-nullable.php` | `purchase__order_item.unit_price` → NULLABLE (rows keep their values) |
| S2 | `migrate-po-item-expected-delivery-date.php` | add `purchase__order_item.expected_delivery_date` (no `--backfill`) |
| S3 | `migrate-purchase-delivery-schema.php` | delivery tables, bridge columns, FKs, `purchase_delivery` seed; deletes empty draft receipts, re-derives `in_progress` POs |
| S4 | `migrate-delivery-line-currency.php` | `purchase__delivery_line.currency` (no-op when S3 already created it) |
| S5 | `fix-order-item-quantity-received.php --execute` | repair the 2× counter (Job 10) |
| S6 | `migrate-legacy-receipts-to-deliveries.php --execute` | legacy receipts → `document_type='invoice'` deliveries (Job 11) |

It does **not** re-run the Sheets importer, wipe data, or touch `inventory__*`, `purchase__number_counter` or `purchase__order.state` (beyond S3's `in_progress` cleanup).

### Trigger / Schedule
Manual, once per environment. Idempotent — a second run changes nothing.

### Modes
- *(default)* **dry-run** — prints the current state, a plan (S3/S5 run their own dry-run), and a size estimate of the receipt migration. Writes nothing.
- `--execute` — backup → type-`MIGRATE` confirmation → S1…S6 → verification. Stops at the first failing step (earlier steps stay applied; re-run after fixing the cause).
- `--verify-only` — only the read-only verification block (exit 1 if a check fails).
- Options: `--yes` (non-interactive confirm), `--skip-backup`, `--backup-dir=PATH` (default `<system temp>/atte_ms_backups`; keep it **outside** `public_html/`), `--mysqldump=PATH`, `--php=PATH`, `--verbose`.

### Production run-book
1. Freeze writes (nobody posts receipts / creates POs).
2. Deploy the new code, then `composer dump-autoload` (classmap — the new `Delivery*` classes do not load without it).
3. `php src/cron/migrate-production-to-delivery-layer.php` — read the dry-run.
4. `php src/cron/migrate-production-to-delivery-layer.php --execute` — expect `RESULT: all checks passed`.
5. Smoke-test `/purchase/receipts#historia`, post one test reception, delete the backup once accepted.

Rehearsed on a dev copy of production (3772 receipts / 8939 items / 2690 POs): ~36 s end to end, 3770 deliveries + 8939 lines + 8939 allocations, 8291 counters repaired, final schema identical to `atte_ms_struct.sql`.

### Locks
- **Lock file:** `public_html/var/locks/migrate_production_to_delivery_layer.lock` (each child script also takes its own lock).

### Side Effects
- **DB writes (`--execute` only):** everything listed in S1–S6.
- **Backup file:** full `mysqldump` of `atte_ms` (`atte_ms-pre-delivery-migration-<ts>.sql`) — the rollback: `mysql -u <user> -p atte_ms < <file>`.
- **Daily log:** `public_html/var/logs/migrate-production-to-delivery-layer-YYYY-MM-DD.log` (plus each child script's own log).

---

## Quick Reference Table

| Job | Lock file | DB writes | Google Sheets | Unique behaviour |
|---|---|---|---|---|
| `warehouse-data-gs-upload` | `gs_upload.lock` | `ref__timestamp` | `ds_php_mag` (spreadsheet 1) | Aggregates all 4 inventory types |
| `warehouse-comparison-gs-upload` | `warehouse_comparison_gs_upload.lock` | — | `ds_php_sku_quantity` (spreadsheet 2) | Cross-db MSA vs. FlowPin |
| `update-part-prices` | *(none)* | `list__parts`, BOM recalc | — (read-only) | Price diff + BOM propagation |
| `flowpin-sku-update` | `flowpin.lock` (non-blocking) | `inventory__*`, checkpoints, progress | — (local logs) | Full ERP sync; per-record transactions + checkpoints |
| `bom-flat-tht-gs-upload` | `bom_flat_tht_gs_upload.lock` | — | `ds_php_bom_flat_tht` (spreadsheet 2) | Recursive BOM flatten, single-level source |
| `bom-flat-sku-gs-upload` | `bom_flat_sku_gs_upload.lock` | — | `ds_php_bom_flat_sku` (spreadsheet 2) | Recursive BOM flatten, 3-level source path |
| `bom-count-smd-gs-upload` | `bom_count_smd_gs_upload.lock` | — | `ds_php_bom_count_smd` (spreadsheet 2) | Recursive SKU→THT→SMD expansion; SMD types + OUT_SMD + components sum per SKU |
| `import-procurement-history-from-gsheet` | `procurement_history_import.lock` | `purchase__*`, `list__vendor.default_currency`, `purchase__number_counter` | — (read-only) | One-shot historical migration; safe re-run |
| `deactivate-empty-vendors` | *(none)* | `list__vendor.isActive`, `list__vendor.comment` | — | One-shot catalogue clean-up; dry-run by default; never overwrites a comment |
| `migrate-purchase-delivery-schema` | *(none)* | `purchase__delivery*`, `purchase__order_receipt(_item)`, `ref__transfer_group_types`, `purchase__order.state` (legacy cleanup) | — | One-shot, idempotent, `--dry-run`; schema for invoice-driven reception + legacy `in_progress` cleanup |
| `fix-order-item-quantity-received` | `fix_order_item_quantity_received.lock` | `purchase__order_item.quantity_received` | — | One-shot counter repair (2× bug from the Sheets importer); dry-run by default; PO state untouched |
| `migrate-legacy-receipts-to-deliveries` | `migrate_legacy_receipts_to_deliveries.lock` | `purchase__delivery*`, `purchase__order_receipt.delivery_id`, `purchase__order_receipt_item.delivery_allocation_id` | — | One-shot, idempotent, dry-run by default; back-links legacy receipts to synthetic deliveries |
| `migrate-production-to-delivery-layer` | `migrate_production_to_delivery_layer.lock` | everything in Jobs 9–11 (+ `unit_price` NULL, `expected_delivery_date`) | — | **Production cut-over**: backup → S1…S6 → verify; dry-run by default, `--execute`, `--verify-only` |

**Spreadsheet IDs:**
- (1) `1rV1rbLXDdsOxT49sgJNm1Aicldg8ZvBdQo9yaX314QI` — used by `warehouse-data-gs-upload`
- (2) `1dVUCdqrqaMKBEN_ol75SjiFODKelDKX0fqRaO94_ydM` — shared by `warehouse-comparison`, `bom-flat-tht`, `bom-flat-sku`, `bom-count-smd`

---

## Adding a New Cron Job

1. **Use `Locker`** unless the job is provably idempotent and safe to overlap. Place `Locker::isLocked()` pre-check before `lock()`.
2. **Always release the lock** in a `finally` block or destructor.
3. **Wrap DB writes in transactions** for atomicity.
4. **Log errors** — at minimum `echo` a message; prefer a structured logger.
5. **Update `ref__timestamp`** if the job modifies any data that other jobs depend on (as `warehouse-data-gs-upload` does for row `id=5`).
6. **Place the file** in `src/cron/` and register the schedule in the deployment/cron documentation.

---

**Next up:** [STACK.md](../reference/STACK.md) — Technology stack; PHP 8.0+, MySQL 5.7+, dependencies.
