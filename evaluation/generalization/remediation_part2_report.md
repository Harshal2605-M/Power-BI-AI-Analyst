# Generalization Remediation — Part 2 Report (`GEN-003` & `GEN-004`)

## 1. Root Causes & Design Decisions

### `GEN-003` — Calendar Table Classification (`dateIntelligence.cjs`)
- **Root cause:** `classifyDateRole()` relied on `/\b(calendar|datetable|dim_?date)\b/i`, which failed to match disconnected compound calendar names (`FiscalCalendar`, `AccountingCalendar`, `ReportingCalendar`) when `DataCategory !== "Time"` and no `Many-to-One` date relationship existed.
- **Design decision:** Replaced the narrow word-boundary regex with evidence-based classification combining:
  - `DataCategory === 'Time'` (`isMarkedDateTable`)
  - Relationship cardinality (`One`-side of a non-internal date relationship)
  - Compound calendar naming (`/(?:^|_|[a-z])(calendar|datetable|dim_?date|date_?dim)(?:$|_|\d)/i`) paired with `columnCount <= 15` or `hasCalendarAttributeColumns(columns)` (detecting `Year`, `Month`, `Quarter`, `FiscalYear`, `DateKey`, etc.)
  - Guarding against `sub_daily_datetime` granularity and fact/event/snapshot table names (`fact`, `txn`, `order`, `sale`, `event`, `log`, `snapshot`, `inventory`, `audit`), so arbitrary tables containing `"date"` are not misclassified as calendars.
  - Updated `assessDateIntelligenceReadiness()` so when multiple connected calendars exist (e.g., `Calendar` + `FiscalCalendar`), it prefers the calendar matching the question's tokens (e.g., `"fiscal"` -> `FiscalCalendar`).

### `GEN-004` — Date-Column Intent Matching (`dateIntelligence.cjs`)
- **Root cause:** `assessDateIntelligenceReadiness()` matched date columns using unconstrained stem overlap (`colStems.some(st => qStems.has(st))`) and omitted `"monthly"` / `"quarterly"` / `"yearly"` from `isTimeIntelQuestion`. Thus `"Show monthly order amount"` falsely matched `OrderDate` via `"order"`.
- **Design decision:** Added `isExplicitDateRoleMention(columnName, qLower)` which matches only:
  1. Exact column identifier (`OrderDate`, `InvoiceDate`, `DeliveryDate`),
  2. Spaced identifier (`order date`, `invoice date`, `delivery date`), or
  3. Non-`date` stem paired with explicit date/time context (`\b<stem>[a-z]*\s+(?:date|time|day|timestamp)\b` or `\b(?:date|time)\s+(?:of\s+)?<stem>[a-z]*\b`).
  Expanded `isTimeIntelQuestion` to include `monthly`, `quarterly`, `yearly`, `annually`, `weekly`, `mtd`, `qtd`.

---

## 2. Files Changed

- [dateIntelligence.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/dateIntelligence.cjs) — `hasCalendarAttributeColumns()`, `classifyDateRole()`, `isExplicitDateRoleMention()`, `assessDateIntelligenceReadiness()`.
- [generalization_part2.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/generalization/generalization_part2.test.cjs) — 9 synthetic Part 2 scenarios.

---

## 3. Tests & Results

- `node evaluation/generalization/generalization_part2.test.cjs`: **8 / 8 suites (9 scenarios) PASSED**
  1. Disconnected `FiscalCalendar`, `AccountingCalendar`, `ReportingCalendar` without `DataCategory=Time` -> `dedicated_calendar`; arbitrary `OrderUpdates` -> `transaction_date`.
  2. Connected `DateTable` -> `fully_supported`.
  3. Multiple calendars (`Calendar` + `FiscalCalendar`) -> both discovered; `"fiscal YTD"` selects `FiscalCalendar`.
  4. No calendar table -> `supported_with_alternative` using fact date column.
  5. `"Show monthly order amount"` -> `requires_clarification` (`multiple_date_columns`), does not auto-select `OrderDate`.
  6. `"Show orders by order date"` -> selects `OrderDate`.
  7. `"Show revenue by invoice date"` -> prefers `InvoiceDate` (`USERELATIONSHIP`).
  8. `"Compare shipment volume by delivery date"` -> prefers `DeliveryDate`.
  9. `"Show revenue by OrderDate or ShipDate"` -> `requires_clarification` (`multiple_date_roles_ambiguous`).
- `node evaluation/phase3/phase3_date_discovery.test.cjs`: **15 / 15 PASSED**.
- `node evaluation/phase3/phase3_integrated_discovery.test.cjs`: **8 / 8 PASSED**.

---

## 4. Safety & Budget Confirmation

- **Zero Gemini API calls** and **zero live Power BI MCP calls**.
- **`phase4_budget.json`:** Unchanged at **27 / 30**.
