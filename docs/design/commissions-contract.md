# Contract — `/commissions` filters like `/warehouse` + Historia fix

Branch: `feature/commissions-scoped-filters` (shared palette commit 1b93122 is
already on it: `dt-badge dt--sku|tht|smd`, `dt-dot`, `--dt-*` vars in
`public_html/assets/layout/header.css`, rule in AGENTS.md).

Reference implementation (on ANOTHER branch — read with git, do not checkout):
`git show feature/warehouse-redesign:public_html/components/Warehouse/warehouse-view.php`
(same for `warehouse-view.js`, `warehouse-ui.css`, `warehouse-table.php`).
Copy the *pattern* (type cards with counts, multi-select toggle, "Wszystkie"
clears; grouped component picker with dt-dot per type; search as secondary;
rx-pager pagination), not the code verbatim.

Data facts: commissions exist only for `sku|tht|smd` (no Parts). Live DB today:
33 active THT, 248 returned THT, 11 cancelled THT. `commission__list.device_type`
+ `bom_id` → `bom__<type>.<type>_id` is the device.

## 1. Endpoint `get-commissions.php` (Lane B)

New POST params (both panes use this endpoint):
- `device_types[]` — subset of `sku|tht|smd`; empty/missing = all types.
- `devices[]` — strings `"type:id"` (e.g. `"tht:42"`); empty = no device filter.
  Invalid entries ignored. Max 500.
- Legacy `device_type` + `device_id` still accepted: map them into the two
  params above (so nothing else breaks).
- Match rule: `(device_types empty OR cl.device_type IN device_types)
  AND (devices empty OR (cl.device_type, bom device id) IN devices)`.
- `version` / `laminate_id`: apply ONLY when `devices[]` has exactly one entry
  (they describe a single device). Otherwise ignore.
- Response gains `type_counts: {"sku":N,"tht":N,"smd":N}` = number of
  commissions matching ALL current filters EXCEPT `device_types`
  (so the cards show what each type would give). Same scope rules
  (view mode / restricted) as the main result. Present in every successful
  response, incl. count-only requests if any.
- No change to existing response fields. Everything else unchanged.
- Use quoted/int-cast values only; no raw interpolation.

## 2. Frontend (Lane A)

Both panes ("Do wykonania" and "Historia"):
1. **Type cards** row above the toolbar: `Wszystkie · SKU · THT · SMD`, each
   with its count from `type_counts` (Wszystkie = sum). Multi-select toggles;
   "Wszystkie" clears the selection. Card colours from the shared palette
   (`.dt--sku` etc. + `var(--dt)`, `var(--dt-soft)`…). Replaces `#workTypeSeg`
   and `#typeSeg`.
2. **Toolbar**: "Wszystkie komponenty" multi selectpicker is the PRIMARY
   control (wide, first) — options for all three types grouped by type with a
   coloured dot, values `"type:id"`, limited to the types selected on the
   cards; built from the existing hidden `#list__sku/#list__tht/#list__smd`.
   Search box NEXT to it as SECONDARY (narrower). Other existing filters stay
   (receiver, priority, dates, range, group-together, user, from/to, …).
3. Send `device_types[]` + `devices[]` instead of `device_type`/`device_id`.
4. Version / laminate pickers: show only when exactly one device is selected
   (otherwise hidden), never disabled-and-empty.
5. Rows: type shown with `dt-badge` (work pane already shows a type badge —
   switch it to the palette if it is not).

Historia fixes (visible defects found in browser at 1440px):
- Status tiles (`#histStats`, Zwrócone/Anulowane) sit as two tall boxes under
  the filters and BOTH look selected; summary line and pager float apart.
  Make the history header coherent: tiles in the same visual system as the
  type cards (clearly on/off), summary + top pager on one line.
- "Urządzenie / Wersja / Laminat" precise-filter row with disabled pickers →
  replaced by point 2/4.
- Pagination uses a different (Bootstrap outline-primary) style and a tiny
  "Wyświetlanie …" line above it → use the rx-pager style used on
  /warehouse (compact top, full bottom with "Wyświetlanie X–Y z N zleceń").
- Check: no JS errors, state/date/receiver filters still work, tab badge counts
  still update, view-mode switch (`viewmode:change`) still reloads.

Rules: Polish UI strings, `let`/`const` only (never `var`), jQuery `$.ajax`
`.done/.fail`, `setAlert` for errors, bootstrap-select rules from AGENTS.md
(`data-width="100%"` + `data-container` + `min-width:0`).
