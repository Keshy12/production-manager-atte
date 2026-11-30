# Handoff — P4 (Dostawcy) is the next page

> **STATUS 2026-11-30: P4 jest zrobione.** Branch `chore/purchase-modules-reformat`
> ma 11 commitów P4 (`36293ff` … `18746dd`); plan (`REFORMAT_PLAN.md` §3 → P4,
> §7, §8) jest zaktualizowany, a harness weryfikacyjny leży w `tests/`
> (`php tests/p4-smoke.php`, `node tests/jsdom/p4-list.js`,
> `p4-edit.js`, `p4-summary-parity.js`). **Kolejna strona: P7 (E-mail-drafts).**
> Poniższa treść jest zachowana jako opis stanu sprzed P4 — nie wykonuj jej
> ponownie, tylko odczytaj sekcję „Traps" (pułapka `.bind(this)` nadal obowiązuje
> na każdej stronie) i wiedzę o `tests/`.

Copy-paste prompt for the next chat session. Everything it needs is in the
repo; nothing below is a secret, it is the state of the branch.

---

## Prompt

Work on **one page only**: P4, the Vendors page (`/admin/purchase/vendors`)
in the purchase module. P5 (Producers) is done — this is page 2 of 7.

### Read first

1. **`docs/procurement/REFORMAT_PLAN.md`** — the authoritative plan:
   - `§2` — ground rules for the whole reformat (naming, JS style, endpoint
     contract, no inline styles, dedup policy, Definition of Done).
   - `§3 → P4` — the per-page work items: **P4.1** inventory, **P4.2** views,
     **P4.3** the work items (4.1 … 4.2x), **P4.4** the verification
     checklist. Do these.
   - `§4.6` — systemic defects (shared layer, fix once).
   - `§5.2` — phase order (P4 = phase 2, the next one).
   - `§7` — the bug register (235 findings). Every bug for P4 has an ID
     (B05, B10, B13, B58, B100, B101, B105, B107, B134, B135, B151, …).
     Fix the ones in scope and **tick the ☐** in the register.
   - `§8` — progress log (add a row when done).
2. **`AGENTS.md`** — project rules: Polish UI strings stay Polish; never
   `var`; AJAX endpoints need JSON content type + auth gate + POST method
   gate + validation + exactly one `echo json_encode(...)` then `exit`;
   `X-Content-Type-Options: nosniff`; SQL only in the repository; stock is
   computed by triggers, never in PHP.
3. `docs/code/MODULES.md`, `docs/code/CLASSES.md` — update if the file map
   or class surface changes.

### State of the branch

- Branch: **`chore/purchase-modules-reformat`** (checked out).
- P5 is finished: `7637992` (shared helpers) → `c95e24c` (repo + save
  endpoint fixes) → `8d8ad21` (list endpoint) → `a22899f` (list page) →
  `ec55648` (edit view split into partials) → `25a32da` (edit JS) →
  `1ff50cd` (docs) → `813ac34` (plan) → `19d7944` (delegated-handler fix) →
  `24e1a20` + `d41ae4b` (toolbar filters moved into the cards) →
  `58b61e5` + `ab622ab` (docs).
- **Shared helpers already exist — reuse them, do not copy them again:**
  - `public_html/components/Admin/Purchase/_shared/purchase-helpers.js`
    → `window.PurchaseUI`: `esc`, `escAttr`, `fmtQty`, `fmtMoney`, `plural`,
    `pluralGen`, `triBool`, `emptyHtml`, `skeletonRows`, `pagerBtn`,
    `pagerMenu`.
  - `public_html/components/Admin/Purchase/_shared/purchase-format.php`
    → `prx_url()`, `prx_esc()`, `prx_fmt_qty()`, `prx_count_label()`,
    `prx_render_packs()`, `prx_summary_missing()`, `prx_summary_one_line()`.
- Conventions established in P5 — follow them:
  - one namespace object per page (`window.VendorsPage`), no loose globals;
  - URLs come from the server (`data-*` attributes) or from the script's own
    `document.currentScript.src` — **never hard-code `/atte_ms_new`**;
  - `escAttr()` for anything inside an attribute (`esc()` does not escape
    `"` → attribute breakout);
  - edit view = shell + `edit/partials/*.php`; the 3+ global helper
    functions live in `_shared/purchase-format.php`;
  - every endpoint: JSON content type → auth gate → POST gate → validation
    → exactly one `echo json_encode(...)` + `exit`; no PDO/SQLSTATE in the
    payload (log server-side, return a generic Polish message);
  - no `style="…"` in markup or generated HTML;
  - no dead code left behind (unused repo methods, unused imports, unused
    CSS modifier classes).

### Traps found in P5 — do not repeat them

1. **`.bind(this)` inside a jQuery *delegated* handler breaks `$(this)`.**
   jQuery sets `this` to the clicked element; `.bind(this)` overwrites it
   with the page object, so `$(this).attr('data-status-flag')` returns
   `undefined` and every button silently does nothing. In P5 this killed
   all list buttons except "Odśwież" and it passed `php -l`, `node --check`
   and every grep. Write handlers as
   `$(...).on('click', '.sel', function () { Page.method($(this).attr(...)); })`
   — element from `$(this)`, logic from the page object.
2. **`.htaccess` blocks GETs of component files**, so the PHP 405 gate is
   unreachable (R13): a GET on any `components/**.php` returns the app's
   404 page, not your JSON. Test endpoints with POST only.
3. **`BaseDB::update()` returns `$query->execute()`** → `true` even when 0
   rows matched, so saving a deleted row reports success (B13). In P5 the
   producer repository was fixed locally (check the row first, return
   `false`); do the same for the vendor repository instead of changing
   `BaseDB` (shared, out of scope).
4. **`isActive` is hard-coded to 1 in `VendorRepository::create()`** (B10) —
   same bug as producers; the endpoint also ignores the flag.
5. **`.htaccess` POST rule**: POSTs to a real file under `public_html/components/`
   are served directly (that is how the AJAX endpoints work); POSTs to
   router URLs are dropped.
6. **A jsdom harness caught trap 1** (jQuery 3.6 + the real rendered page
   + simulated clicks). The repo has no test infrastructure; the harness
   used for P5 lives outside the repo. Consider committing it first
   (`package.json` + `tests/jsdom/`) so P4/P6 can use it — it is the only
   check that caught a real regression.

### Scope

**In scope:** the P4 files listed in `§3 → P4.1` (15 files under
`public_html/components/Admin/Purchase/Vendors/**`),
`src/classes/Utils/Purchase/Master/class-vendorrepository.php` (+ the
`Vendor` DTO), the `_shared/` modules (extend, don't fork), the P4 rows in
the plan and in the §7 register, and `docs/code/MODULES.md` /
`docs/code/CLASSES.md`.

**Out of scope — do not touch:** `Admin/Purchase/Producers/**` (done),
`Admin/Purchase/VendorParts/**`, `Admin/Purchase/EmailDrafts/**`,
`public_html/components/purchases/**`, `src/classes/Utils/Purchase/Order/**`
(especially `class-purchaseactionhandler.php`, 3,099 LOC — frozen), the
database schema.

### Constraints

- **Behaviour-preserving.** A bug fix may change behaviour; a reformat must
  not. Label the two kinds of change in the commit messages.
- Polish UI strings stay Polish — do not translate anything.
- Never `var` in JS — `let`/`const` only.
- Keep the JSON contract of the vendor endpoints stable
  (`vendor-list.php`: `{success, rows, total, page, itemsPerPage, stats}` —
  `stats.all` is unused and may go). Check every consumer before renaming a
  key (R8).
- One page namespace object; no new loose globals.
- The repo has **no automated tests, no linter, no CI** — verification is
  manual plus whatever you can script; **say so in your report instead of
  claiming a UI check you did not perform**.

### Verification you can actually run

```bash
php -l <each touched PHP file>
node --check <each touched JS file>
grep -rn "\bvar\s" public_html/components/Admin/Purchase/Vendors/     # must be 0
grep -rn 'style="' public_html/components/Admin/Purchase/Vendors/     # must be 0 after the refactor
grep -rn "echo json_encode" public_html/components/Admin/Purchase/Vendors/   # exactly 1 per response path
grep -rn "SELECT\|INSERT\|UPDATE\|DELETE" public_html/components/Admin/Purchase/Vendors/   # must be 0
grep -rn "atte_ms_new" public_html/components/Admin/Purchase/Vendors/ public_html/components/Admin/Purchase/_shared/   # must be 0 in JS
```

Plus, if you reuse the P5 harness: simulate clicks on the tiles, the toolbar
segments, the pager and the search field, and assert that each one produces
the expected request payload. Re-read `vendors-view.js` and
`edit/vendor-edit-view.js` after every file move — the JS builds its URLs
from hard-coded relative paths, so a moved file silently 404s.

### Deliverable

1. The code changes, committed on `chore/purchase-modules-reformat`, one
   focused commit per logical change (reference the bug IDs in the body).
2. The plan updated: tick the P4.3 work items that are done, tick the
   corresponding ☐ in the §7 register (note the commit), fill the P4.4
   verification table, add a row to §8.
3. A report stating: what changed per commit; which bugs are fixed and
   which are not (and why); the exact verification commands you ran **with
   their output and exit status**; and the manual browser checks a human
   still has to do (the P5.4/P4.4 checklist) — do not claim to have done
   them.

---
