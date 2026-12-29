/**
 * Generic Model-Agnostic Date Intelligence Discovery & Readiness Assessment.
 *
 * Works across arbitrary Power BI semantic models (Sales, HR, Inventory, Finance,
 * Forecasting, etc.). Never hardcodes evaluation-PBIX table, column, or measure names.
 */

const { isInternalDateTableName, buildRelationshipGraph } = require('./relationshipDiscovery.cjs');
const { resolveSharedInfoTables } = require('./measureDiscovery.cjs');

function isDateDataType(dataType) {
  const dt = String(dataType || '').toLowerCase();
  return dt.includes('date') || dt.includes('time');
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stemToken(tok) {
  const s = String(tok || '').toLowerCase();
  if (s.length <= 3) return s;
  if (s.endsWith('ping')) return s.slice(0, -4); // shipping -> ship
  if (s.endsWith('ing') && s.length > 5) return s.slice(0, -3); // joining -> join
  if (s.endsWith('ies') && s.length > 4) return s.slice(0, -3) + 'y';
  if (/(ches|shes|xes|zes|sses)$/.test(s) && s.length > 4) return s.slice(0, -2);
  if (s.endsWith('s') && !s.endsWith('ss') && s.length > 3) return s.slice(0, -1);
  return s;
}

function tokenizeAndStem(text) {
  return String(text || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(stemToken);
}

function hasCalendarAttributeColumns(columns) {
  let attrHits = 0;
  for (const c of columns || []) {
    if (!c || !c.name) continue;
    if (/^(year|month|month_?name|month_?num|quarter|week|day|day_?of_?week|date_?key|fiscal_?(year|quarter|month|period|week)|iso_?year|iso_?week|calendar_?(year|quarter|month))$/i.test(String(c.name).trim())) {
      attrHits++;
    }
  }
  return attrHits >= 2;
}

function classifyDateRole(tableName, colName, tableInfo, relationships) {
  const tblLower = String(tableName || '').toLowerCase();
  const colLower = String(colName || '').toLowerCase();

  if (tableInfo && tableInfo.isMarkedDateTable) {
    return 'dedicated_calendar';
  }

  // Dedicated calendar table: on the "One" side of a date relationship or evidence-backed calendar table
  const isOneSideDateRel = (relationships || []).some(
    (r) =>
      !r.isInternalDateRel &&
      r.toTable &&
      r.toTable.toLowerCase() === tblLower &&
      r.toColumn &&
      r.toColumn.toLowerCase() === colLower &&
      (r.toCardinality === 'One' || r.cardinality === 'Many-to-One' || r.cardinality === 'One-to-One')
  );
  if (isOneSideDateRel) {
    return 'dedicated_calendar';
  }

  const calendarNameHint = /(?:^|_|[a-z])(calendar|datetable|dim_?date|date_?dim)(?:$|_|\d)/i.test(tblLower);
  const colCount = tableInfo && typeof tableInfo.columnCount === 'number' ? tableInfo.columnCount : 10;
  const hasCalAttrs = Boolean(tableInfo && tableInfo.hasCalendarAttributes);
  const isSubDaily = Boolean(tableInfo && tableInfo.granularity === 'sub_daily_datetime');
  const looksLikeFactOrEvent = /(fact|txn|transaction|order|sale|event|log|snapshot|inventory|audit)/i.test(tblLower);

  if (!isSubDaily && ((calendarNameHint && (colCount <= 15 || hasCalAttrs)) || (hasCalAttrs && colCount <= 12 && !looksLikeFactOrEvent))) {
    return 'dedicated_calendar';
  }

  if (/(snapshot|balance|inventory|stock|as_?of)/i.test(tblLower) || /(snapshot|as_?of)/i.test(colLower)) {
    return 'snapshot_date';
  }

  if (/(join|hire|birth|ship|deliver|due|cancel|close|modified|created|accessed|expire|exit|terminat)/i.test(colLower)) {
    return 'event_or_lifecycle_date';
  }

  if (/(order|transaction|trans|invoice|sale|posting|entry|forecast|period|weekstart|weekend|monthstart)/i.test(colLower)) {
    return 'transaction_date';
  }

  // A standalone "date" column on a multi-column fact/data table with numeric/metric columns
  if (/^date$/i.test(colLower) && tableInfo && tableInfo.columnCount >= 3) {
    return 'transaction_date';
  }

  return 'unknown';
}

function isGranularityBucketColumn(colName) {
  return /(week_?start|week_?end|month_?start|month_?end|quarter_?start|year_?start|fiscal_?(week|month|quarter|year)|period_?start)/i.test(
    String(colName || '')
  );
}

function inferGranularity(distinctDays, calendarDaysSpan, gapCount, distinctTimestamps = null) {
  if (distinctDays === null || calendarDaysSpan === null) return 'unknown';
  if (distinctTimestamps !== null && distinctTimestamps > distinctDays) {
    return 'sub_daily_datetime';
  }
  if (distinctDays <= 1) return 'single_point';
  if (gapCount === 0) return 'daily';
  const avgStep = calendarDaysSpan / Math.max(1, distinctDays - 1);
  if (avgStep >= 27 && avgStep <= 32) return 'monthly';
  if (avgStep >= 6 && avgStep <= 8) return 'weekly';
  if (avgStep >= 360 && avgStep <= 370) return 'yearly';
  return 'irregular_or_sparse';
}

function computeDateCoverageSpan(minDate, maxDate) {
  if (!minDate || !maxDate) {
    return { yearCount: 0, quarterCount: 0, monthCount: 0 };
  }
  const d1 = new Date(`${minDate}T00:00:00Z`);
  const d2 = new Date(`${maxDate}T00:00:00Z`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime()) || d2 < d1) {
    return { yearCount: 0, quarterCount: 0, monthCount: 0 };
  }
  const y1 = d1.getUTCFullYear();
  const m1 = d1.getUTCMonth() + 1;
  const y2 = d2.getUTCFullYear();
  const m2 = d2.getUTCMonth() + 1;
  const q1 = Math.floor((m1 - 1) / 3) + 1;
  const q2 = Math.floor((m2 - 1) / 3) + 1;

  const yearCount = Math.max(1, y2 - y1 + 1);
  const quarterCount = Math.max(1, (y2 - y1) * 4 + (q2 - q1) + 1);
  const monthCount = Math.max(1, (y2 - y1) * 12 + (m2 - m1) + 1);
  return { yearCount, quarterCount, monthCount };
}

/**
 * Dynamically discover date columns, calendar tables, coverage, gaps, and date relationships.
 */
async function discoverDateIntelligenceMetadata({ tables = [], relationships = [], measures = [], executeDaxFn, infoTablesRows = null, infoTablesState = null }) {
  const warnings = [];
  let hasDiscoveryErrors = false;
  const userTables = (tables || []).filter((t) => t && t.name && !isInternalDateTableName(t.name));
  const userRels = (relationships || []).filter(
    (r) => r && !r.isInternalDateRel && !isInternalDateTableName(r.fromTable) && !isInternalDateTableName(r.toTable)
  );

  // 1. Check INFO.TABLES() for DataCategory ("Time" = marked Date Table), reusing shared state
  const tableMetaByName = new Map();
  const tableNameById = new Map();
  const tblState = await resolveSharedInfoTables({ infoTablesState, infoTablesRows, executeDaxFn });
  if (tblState.status === 'success') {
    for (const row of tblState.rows) {
      if (row && row.Name) {
        const name = String(row.Name);
        if (row.ID !== undefined) {
          tableNameById.set(row.ID, name);
        }
        tableMetaByName.set(name.toLowerCase(), {
          isMarkedDateTable: String(row.DataCategory || '').toLowerCase() === 'time',
          dataCategory: row.DataCategory || null,
          isHidden: Boolean(row.IsHidden)
        });
      }
    }
  } else if (tblState.status === 'failed') {
    hasDiscoveryErrors = true;
    warnings.push(`INFO.TABLES() date-table marking check failed: ${tblState.error}`);
  }

  // Optional bounded check for date hierarchies via INFO.HIERARCHIES() when available
  const hierarchiesByTable = new Map();
  if (typeof executeDaxFn === 'function' && tableNameById.size > 0) {
    try {
      const hRes = await executeDaxFn('EVALUATE INFO.HIERARCHIES()');
      if (hRes && Array.isArray(hRes.rows)) {
        for (const hr of hRes.rows) {
          if (!hr || hr.TableID === undefined || !hr.Name) continue;
          const tName = tableNameById.get(hr.TableID);
          if (!tName) continue;
          const key = tName.toLowerCase();
          const list = hierarchiesByTable.get(key) || [];
          list.push(String(hr.Name));
          hierarchiesByTable.set(key, list);
        }
      }
    } catch {
      // INFO.HIERARCHIES() is optional metadata; ignore silently if unsupported
    }
  }

  // 2. Identify candidate date/datetime columns and profile calendar-day coverage
  const candidateDateColumns = [];
  const dateColumnSet = new Set();

  for (const tbl of userTables) {
    const meta = tableMetaByName.get(tbl.name.toLowerCase()) || { isMarkedDateTable: false, dataCategory: null, isHidden: false };
    const tableInfo = {
      ...meta,
      columnCount: (tbl.columns || []).length,
      hasCalendarAttributes: hasCalendarAttributeColumns(tbl.columns)
    };

    for (const col of tbl.columns || []) {
      if (!col || !col.name || !isDateDataType(col.dataType)) continue;
      const role = classifyDateRole(tbl.name, col.name, tableInfo, userRels);
      const key = `${tbl.name.toLowerCase()}|${col.name.toLowerCase()}`;
      dateColumnSet.add(key);

      let minDate = null;
      let maxDate = null;
      let distinctTimestamps = null;
      let distinctDays = null;
      let rowCount = null;
      let calendarDaysSpan = null;
      let gapCount = null;
      let isContinuous = null;
      let granularity = 'unknown';

      let isEmpty = false;
      let yearCount = 0;
      let quarterCount = 0;
      let monthCount = 0;

      if (typeof executeDaxFn === 'function') {
        try {
          const safeTbl = String(tbl.name).replace(/'/g, "''");
          const safeCol = String(col.name).replace(/\]/g, ']]');
          const q = `EVALUATE ROW("MinDate", MIN('${safeTbl}'[${safeCol}]), "MaxDate", MAX('${safeTbl}'[${safeCol}]), "DistinctTimestamps", DISTINCTCOUNT('${safeTbl}'[${safeCol}]), "DistinctDays", COUNTROWS(DISTINCT(SELECTCOLUMNS(FILTER('${safeTbl}', NOT(ISBLANK('${safeTbl}'[${safeCol}]))), "Day", INT('${safeTbl}'[${safeCol}])))), "RowCount", COUNTROWS('${safeTbl}'))`;
          const res = await executeDaxFn(q);
          const row = res && res.rows && res.rows[0];
          if (row && row.MinDate && row.MaxDate) {
            minDate = String(row.MinDate).slice(0, 10);
            maxDate = String(row.MaxDate).slice(0, 10);
            distinctTimestamps = Number(row.DistinctTimestamps ?? row.DistinctDates ?? 0);
            distinctDays = Number(row.DistinctDays ?? row.DistinctDates ?? distinctTimestamps);
            rowCount = Number(row.RowCount ?? 0);
            isEmpty = rowCount === 0 || distinctDays === 0;
            const d1 = new Date(`${minDate}T00:00:00Z`);
            const d2 = new Date(`${maxDate}T00:00:00Z`);
            if (!Number.isNaN(d1.getTime()) && !Number.isNaN(d2.getTime())) {
              calendarDaysSpan = Math.round((d2 - d1) / 86400000) + 1;
              gapCount = Math.max(0, calendarDaysSpan - distinctDays);
              isContinuous = gapCount === 0;
              granularity = inferGranularity(distinctDays, calendarDaysSpan, gapCount, distinctTimestamps);
              const span = computeDateCoverageSpan(minDate, maxDate);
              yearCount = span.yearCount;
              quarterCount = span.quarterCount;
              monthCount = span.monthCount;
            }
          } else if (row && (row.RowCount === 0 || row.MinDate === null)) {
            rowCount = Number(row.RowCount ?? 0);
            distinctDays = 0;
            distinctTimestamps = 0;
            isEmpty = true;
            granularity = 'empty';
          }
        } catch (err) {
          hasDiscoveryErrors = true;
          warnings.push(`Date profiling failed for '${tbl.name}'[${col.name}]: ${err.message}`);
        }
      }

      candidateDateColumns.push({
        tableName: tbl.name,
        columnName: col.name,
        dataType: col.dataType,
        role,
        isGranularityBucket: isGranularityBucketColumn(col.name),
        isMarkedDateTable: meta.isMarkedDateTable,
        dateTableStatus: role === 'dedicated_calendar'
          ? (meta.isMarkedDateTable ? 'confirmed_marked' : 'inferred_candidate')
          : 'not_date_table',
        minDate,
        maxDate,
        distinctTimestamps,
        distinctDates: distinctDays,
        distinctDays,
        rowCount,
        isEmpty,
        yearCount,
        quarterCount,
        monthCount,
        calendarDaysSpan,
        gapCount,
        isContinuous,
        granularity,
        hierarchies: hierarchiesByTable.get(tbl.name.toLowerCase()) || []
      });
    }
  }

  // 3. Identify dedicated calendar tables and integrate with Relationship Graph
  const relGraph = buildRelationshipGraph(userTables, userRels);
  const calendarTables = [];
  const ambiguousDatePaths = [];
  const seenCal = new Set();
  for (const dc of candidateDateColumns) {
    if (dc.role === 'dedicated_calendar' && !seenCal.has(dc.tableName.toLowerCase())) {
      seenCal.add(dc.tableName.toLowerCase());
      const connectedRels = userRels.filter(
        (r) => r.fromTable.toLowerCase() === dc.tableName.toLowerCase() || r.toTable.toLowerCase() === dc.tableName.toLowerCase()
      );
      const directFacts = connectedRels.map((r) =>
        r.toTable.toLowerCase() === dc.tableName.toLowerCase() ? r.fromTable : r.toTable
      );
      // Check multi-hop / ambiguous paths to non-calendar user tables via relationship graph
      for (const ut of userTables) {
        if (ut.name.toLowerCase() === dc.tableName.toLowerCase()) continue;
        const pair = relGraph.analyzeTablePair(dc.tableName, ut.name);
        if (pair.isAmbiguous) {
          ambiguousDatePaths.push({
            calendarTable: dc.tableName,
            targetTable: ut.name,
            activePathCount: pair.activePaths.length,
            inactivePathCount: pair.inactiveOnlyPaths.length
          });
        }
      }

      calendarTables.push({
        tableName: dc.tableName,
        dateColumn: dc.columnName,
        isMarkedDateTable: dc.isMarkedDateTable,
        dateTableStatus: dc.isMarkedDateTable ? 'confirmed_marked' : 'inferred_candidate',
        isConnected: connectedRels.length > 0,
        activeRelationships: connectedRels.filter((r) => r.isActive !== false).length,
        inactiveRelationships: connectedRels.filter((r) => r.isActive === false).length,
        connectedFactTables: directFacts,
        minDate: dc.minDate,
        maxDate: dc.maxDate,
        isEmpty: dc.isEmpty,
        yearCount: dc.yearCount,
        quarterCount: dc.quarterCount,
        monthCount: dc.monthCount,
        granularity: dc.granularity,
        isContinuous: dc.isContinuous,
        gapCount: dc.gapCount,
        hierarchies: dc.hierarchies || []
      });
    }
  }

  const dateRelationships = userRels.filter((r) => {
    const fromKey = `${String(r.fromTable).toLowerCase()}|${String(r.fromColumn).toLowerCase()}`;
    const toKey = `${String(r.toTable).toLowerCase()}|${String(r.toColumn).toLowerCase()}`;
    return dateColumnSet.has(fromKey) || dateColumnSet.has(toKey);
  });

  // 4. Identify genuinely date-relevant non-hidden measures
  const TIME_INTEL_FN_RE = /\b(SAMEPERIODLASTYEAR|DATEADD|PREVIOUSMONTH|PREVIOUSQUARTER|PREVIOUSYEAR|NEXTDAY|NEXTMONTH|TOTALYTD|TOTALQTD|TOTALMTD|DATESYTD|DATESQTD|DATESMTD|DATESBETWEEN|DATESINPERIOD|PARALLELPERIOD|OPENINGBALANCEMONTH|OPENINGBALANCEQUARTER|OPENINGBALANCEYEAR|CLOSINGBALANCEMONTH|CLOSINGBALANCEQUARTER|CLOSINGBALANCEYEAR|USERELATIONSHIP|CALENDAR|CALENDARAUTO|YEAR|MONTH|QUARTER|DAY|DATE)\b/i;

  const dateRelevantMeasures = (measures || [])
    .filter((m) => {
      if (!m || m.isHidden) return false;
      const expr = String(m.expression || '').trim();
      if (!expr) return false;
      if (TIME_INTEL_FN_RE.test(expr)) return true;
      for (const dc of candidateDateColumns) {
        const ref1 = `'${dc.tableName}'[${dc.columnName}]`.toLowerCase();
        const ref2 = `${dc.tableName}[${dc.columnName}]`.toLowerCase();
        if (expr.toLowerCase().includes(ref1) || expr.toLowerCase().includes(ref2)) {
          return true;
        }
      }
      return false;
    })
    .map((m) => ({ name: m.name, tableName: m.tableName || '' }));

  return {
    status: hasDiscoveryErrors ? 'partial' : 'complete',
    candidateDateColumns,
    calendarTables,
    dateRelationships,
    ambiguousDatePaths,
    dateRelevantMeasures,
    warnings
  };
}

/**
 * Resolve which user tables are targeted by the question using table, column, and measure metadata
 * (including descriptions and singular/plural stems where unambiguous).
 */
function resolveTargetTables({ question = '', tables = [], measures = [], candidateDateColumns = [] }) {
  const qLower = String(question || '').toLowerCase();
  const qStems = new Set(tokenizeAndStem(question));
  const calSet = new Set(
    (candidateDateColumns || [])
      .filter((c) => c.role === 'dedicated_calendar')
      .map((c) => c.tableName.toLowerCase())
  );

  const explicitMatches = new Set();
  const scoreByTable = new Map();
  const GENERIC_TOKENS = new Set(['date', 'region', 'id', 'name', 'type', 'value', 'total', 'count', 'sum', 'avg', 'min', 'max', 'year', 'month', 'day', 'gold', 'final', 'data', 'raw', 'table', 'fact', 'dim', 'actual']);

  for (const t of tables || []) {
    if (!t || !t.name || isInternalDateTableName(t.name)) continue;
    const tName = t.name.toLowerCase();
    if (calSet.has(tName)) continue;

    // 1. Exact table name match
    if (new RegExp(`\\b${escapeRegex(tName)}\\b`, 'i').test(qLower)) {
      explicitMatches.add(tName);
    }

    const matchedStems = new Set();
    let score = 0;
    const tStems = tokenizeAndStem(t.name).filter((x) => x.length > 2 && !GENERIC_TOKENS.has(x));
    for (const st of new Set(tStems)) {
      if (qStems.has(st) && !matchedStems.has(st)) {
        matchedStems.add(st);
        score += 2;
      }
    }

    for (const c of t.columns || []) {
      if (!c || !c.name) continue;
      const cName = c.name.toLowerCase();
      if (new RegExp(`\\b${escapeRegex(cName)}\\b`, 'i').test(qLower) && !GENERIC_TOKENS.has(cName)) {
        score += 3;
      } else {
        const cStems = tokenizeAndStem(`${c.name} ${c.description || ''}`).filter((x) => x.length > 2 && !GENERIC_TOKENS.has(x));
        for (const st of new Set(cStems)) {
          if (qStems.has(st) && !matchedStems.has(st)) {
            matchedStems.add(st);
            score += 1;
          }
        }
      }
    }

    if (score > 0) {
      scoreByTable.set(tName, score);
    }
  }

  for (const m of measures || []) {
    if (!m || !m.name || !m.tableName) continue;
    const mTable = m.tableName.toLowerCase();
    if (calSet.has(mTable)) continue;
    if (new RegExp(`\\b${escapeRegex(m.name.toLowerCase())}\\b`, 'i').test(qLower)) {
      scoreByTable.set(mTable, (scoreByTable.get(mTable) || 0) + 4);
    } else if (m.description) {
      const descStems = tokenizeAndStem(m.description).filter((x) => x.length > 2 && !GENERIC_TOKENS.has(x));
      const hits = new Set(descStems.filter((st) => qStems.has(st))).size;
      if (hits > 0) {
        scoreByTable.set(mTable, (scoreByTable.get(mTable) || 0) + hits);
      }
    }
  }

  if (explicitMatches.size > 0) {
    return explicitMatches;
  }

  if (scoreByTable.size === 0) {
    return new Set();
  }

  const maxScore = Math.max(...scoreByTable.values());
  const topTables = [...scoreByTable.entries()]
    .filter(([, sc]) => sc === maxScore)
    .map(([tbl]) => tbl);
  return new Set(topTables);
}

function isExplicitDateRoleMention(columnName, qLower) {
  const raw = String(columnName || '').trim();
  if (!raw) return false;
  if (new RegExp(`\\b${escapeRegex(raw)}\\b`, 'i').test(qLower)) {
    return true;
  }
  const spaced = raw.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
  if (spaced.toLowerCase() !== raw.toLowerCase() && new RegExp(`\\b${escapeRegex(spaced)}\\b`, 'i').test(qLower)) {
    return true;
  }
  const colStems = tokenizeAndStem(raw).filter((t) => t !== 'date' && t !== 'time' && t.length > 2);
  return colStems.some((st) => (
    new RegExp(`\\b${escapeRegex(st)}[a-z]*\\s+(?:date|time|day|timestamp)\\b`, 'i').test(qLower) ||
    new RegExp(`\\b(?:date|time)\\s+(?:of\\s+)?${escapeRegex(st)}[a-z]*\\b`, 'i').test(qLower)
  ));
}

/**
 * Assess whether the connected model supports a time-intelligence request.
 */
function assessDateIntelligenceReadiness({ question = '', dateMetadata, measures = [], tables = [] }) {
  const qLower = String(question || '').toLowerCase();
  const candidates = (dateMetadata && dateMetadata.candidateDateColumns) || [];
  const calendars = (dateMetadata && dateMetadata.calendarTables) || [];
  const dateRels = (dateMetadata && dateMetadata.dateRelationships) || [];

  const dateStatus = (dateMetadata && dateMetadata.status) || 'complete';
  const dateWarnings = (dateMetadata && Array.isArray(dateMetadata.warnings) && dateMetadata.warnings) || [];

  if (dateStatus === 'failed') {
    const errDetail = (dateMetadata && dateMetadata.error) || dateWarnings.join('; ') || 'unknown error';
    return {
      readinessStatus: 'requires_clarification',
      scenario: 'date_discovery_failed',
      recommendedApproach: `Date intelligence discovery failed (${errDetail}). Cannot confirm whether the model supports this time-intelligence calculation.`,
      clarificationNeeded: true,
      selectedDateColumn: null
    };
  }

  if (candidates.length === 0) {
    if (dateStatus === 'partial') {
      const errDetail = dateWarnings.join('; ') || 'incomplete metadata';
      return {
        readinessStatus: 'requires_clarification',
        scenario: 'date_discovery_incomplete',
        recommendedApproach: `Date intelligence discovery was incomplete (${errDetail}); cannot confirm whether the model contains date columns.`,
        clarificationNeeded: true,
        selectedDateColumn: null
      };
    }
    return {
      readinessStatus: 'unsupported',
      scenario: 'no_date_column',
      recommendedApproach: 'Model contains no date or datetime columns; time-based analysis is unavailable.',
      clarificationNeeded: false,
      selectedDateColumn: null
    };
  }

  const targetTables = resolveTargetTables({ question, tables, measures, candidateDateColumns: candidates });

  // Match explicitly mentioned date columns using exact name, spaced role, or date-context stem
  // (prevents subject nouns like "order amount" from falsely selecting OrderDate)
  const mentionedColumns = candidates.filter((c) => {
    if (c.role === 'dedicated_calendar') return false;
    if (targetTables.size > 0 && !targetTables.has(c.tableName.toLowerCase())) return false;
    return isExplicitDateRoleMention(c.columnName, qLower);
  });

  // Group non-calendar, non-granularity-bucket date roles by table
  const nonCalendarDates = candidates.filter((c) => c.role !== 'dedicated_calendar');
  const primaryRoleDates = nonCalendarDates.filter((c) => !c.isGranularityBucket);
  const datesByTable = new Map();
  for (const dc of primaryRoleDates) {
    const arr = datesByTable.get(dc.tableName.toLowerCase()) || [];
    arr.push(dc);
    datesByTable.set(dc.tableName.toLowerCase(), arr);
  }

  const relevantTableKeys = targetTables.size > 0
    ? [...targetTables]
    : [...datesByTable.keys()];
  const multiRoleTableKey = relevantTableKeys.find((tk) => (datesByTable.get(tk) || []).length > 1);

  const isTimeIntelQuestion = /\b(ytd|year[- ]to[- ]date|qtd|mtd|previous year|last year|prior year|yoy|mom|qoq|previous month|last month|previous quarter|same period|rolling|trailing|moving average|last \d+\s+(?:days?|weeks?|months?|quarters?|years?)|latest\s+(?:period|month|quarter|year|date)|trend|over time|by year|by month|by quarter|monthly|quarterly|yearly|annually|weekly|growth)\b/i.test(qLower);

  // If all non-calendar & calendar date columns are empty (0 rows / null dates), time intelligence is unsupported
  if (candidates.length > 0 && candidates.every((c) => c.isEmpty === true)) {
    return {
      readinessStatus: 'unsupported',
      scenario: 'empty_date_column',
      recommendedApproach: 'All discovered date columns are empty (0 rows or null dates); time-based analysis cannot be computed.',
      clarificationNeeded: false,
      selectedDateColumn: null
    };
  }

  // Multiple candidate/confirmed calendar tables without explicit disambiguation
  if (calendars.length > 1 && isTimeIntelQuestion && mentionedColumns.length === 0) {
    const mentionedCalendars = calendars.filter((cal) =>
      new RegExp(`\\b${escapeRegex(cal.tableName.toLowerCase())}\\b`, 'i').test(qLower)
    );
    if (mentionedCalendars.length === 0) {
      return {
        readinessStatus: 'requires_clarification',
        scenario: 'multiple_calendar_tables',
        recommendedApproach: `Multiple candidate date tables exist (${calendars.map((c) => c.tableName).join(', ')}). Ask the user which date table/calendar to use.`,
        clarificationNeeded: true,
        selectedDateColumn: null
      };
    }
  }

  if (multiRoleTableKey && mentionedColumns.length === 0 && isTimeIntelQuestion) {
    const multiCols = datesByTable.get(multiRoleTableKey);
    return {
      readinessStatus: 'requires_clarification',
      scenario: 'multiple_date_columns',
      recommendedApproach: `Multiple date roles exist on '${multiCols[0].tableName}' (${multiCols.map((d) => d.columnName).join(', ')}). Ask the user which date role to use.`,
      clarificationNeeded: true,
      selectedDateColumn: null
    };
  }

  // Inspect EVERY mentioned date column and its relationship status (active, inactive, or unknown)
  if (mentionedColumns.length >= 1) {
    const roleDetails = mentionedColumns.map((col) => {
      const rel = dateRels.find(
        (r) =>
          (r.fromTable.toLowerCase() === col.tableName.toLowerCase() && r.fromColumn.toLowerCase() === col.columnName.toLowerCase()) ||
          (r.toTable.toLowerCase() === col.tableName.toLowerCase() && r.toColumn.toLowerCase() === col.columnName.toLowerCase())
      ) || null;
      return {
        tableName: col.tableName,
        columnName: col.columnName,
        relationship: rel,
        status: !rel ? 'no_relationship' : (rel.isActive === false ? 'inactive' : 'active')
      };
    });

    const inactiveRoles = roleDetails.filter((r) => r.status === 'inactive');
    if (mentionedColumns.length === 1 && inactiveRoles.length === 1) {
      const r = inactiveRoles[0].relationship;
      return {
        readinessStatus: 'supported_with_alternative',
        scenario: 'inactive_date_relationship',
        recommendedApproach: `Use CALCULATE(..., USERELATIONSHIP('${r.fromTable}'[${r.fromColumn}], '${r.toTable}'[${r.toColumn}])) to activate the relationship for ${inactiveRoles[0].columnName}.`,
        clarificationNeeded: false,
        selectedDateColumn: mentionedColumns[0],
        relevantRelationship: r,
        roleDetails
      };
    }

    if (mentionedColumns.length > 1 && inactiveRoles.length > 0) {
      const hasExplicitCompare = /\b(compare|both|versus|vs\.?|difference|between)\b/i.test(qLower);
      const hasOrBetweenDates = /\b(order|ship|shipping|bill|billing|join|joining|create|created|start|end|event|snapshot|custom)?\s*date\s+or\s+/i.test(qLower) || /\bor\s+(order|ship|shipping|bill|billing|join|joining|create|created|start|end|event|snapshot|custom)?\s*date\b/i.test(qLower);
      const hasAndBetweenDates = /\b(order|ship|shipping|bill|billing|join|joining|create|created|start|end|event|snapshot|custom)?\s*date\s+and\s+(order|ship|shipping|bill|billing|join|joining|create|created|start|end|event|snapshot|custom)?\s*date\b/i.test(qLower);
      const isComparison = !hasOrBetweenDates && (hasExplicitCompare || hasAndBetweenDates);
      const roleSummary = roleDetails.map((rd) => {
        if (rd.status === 'inactive') {
          const r = rd.relationship;
          return `${rd.columnName} (INACTIVE: use USERELATIONSHIP('${r.fromTable}'[${r.fromColumn}], '${r.toTable}'[${r.toColumn}]), ${r.cardinality}, ${r.crossFilterDirection})`;
        }
        if (rd.status === 'active') {
          const r = rd.relationship;
          return `${rd.columnName} (Active, ${r.cardinality}, ${r.crossFilterDirection})`;
        }
        return `${rd.columnName} (no relationship)`;
      }).join('; ');

      if (!isComparison) {
        return {
          readinessStatus: 'requires_clarification',
          scenario: 'multiple_date_roles_ambiguous',
          recommendedApproach: `Multiple date roles mentioned (${roleSummary}). Clarify whether to evaluate each separately, compare them, or use one specific role.`,
          clarificationNeeded: true,
          selectedDateColumn: null,
          roleDetails
        };
      }

      return {
        readinessStatus: 'supported_with_alternative',
        scenario: 'multiple_date_roles_with_inactive',
        recommendedApproach: `Multiple date roles requested (${roleSummary}). Evaluate the active role directly and wrap inactive role calculation(s) in CALCULATE(..., USERELATIONSHIP(...)).`,
        clarificationNeeded: false,
        selectedDateColumn: mentionedColumns[0],
        roleDetails
      };
    }
  }

  const connectedCalendars = calendars.filter((c) => c.isConnected);
  const disconnectedCalendars = calendars.filter((c) => !c.isConnected);

  // Unresolved target table in a multi-table model -> never assume model-wide calendar connectivity
  const nonCalendarFactTables = new Set(nonCalendarDates.map((d) => d.tableName.toLowerCase()));
  if (targetTables.size === 0 && nonCalendarFactTables.size > 1) {
    return {
      readinessStatus: 'requires_clarification',
      scenario: 'unresolved_target_table',
      recommendedApproach: `Could not unambiguously determine which table or metric the question targets (available tables with dates: ${[...nonCalendarFactTables].join(', ')}). Ask the user to clarify the target metric or table.`,
      clarificationNeeded: true,
      selectedDateColumn: null
    };
  }

  // Multiple plausible target tables with mixed calendar connectivity -> clarify instead of guessing
  if (targetTables.size > 1 && connectedCalendars.length > 0) {
    const anyConnectedCal = connectedCalendars.find((c) => c.activeRelationships > 0);
    const connSet = new Set(((anyConnectedCal && anyConnectedCal.connectedFactTables) || []).map((t) => t.toLowerCase()));
    const allMatch = [...targetTables].every((tt) => connSet.has(tt));
    if (!allMatch) {
      return {
        readinessStatus: 'requires_clarification',
        scenario: 'ambiguous_target_table',
        recommendedApproach: `Question matches multiple plausible target tables (${[...targetTables].join(', ')}) with different calendar connectivity. Ask the user to clarify which table/metric to query.`,
        clarificationNeeded: true,
        selectedDateColumn: null
      };
    }
  }

  // Verify calendar connectivity specifically to the resolved target table(s)
  const matchingConnectedCals = connectedCalendars.filter((c) => {
    if (c.activeRelationships <= 0) return false;
    if (targetTables.size === 0) return nonCalendarFactTables.size <= 1;
    const connectedSet = new Set((c.connectedFactTables || []).map((t) => t.toLowerCase()));
    return [...targetTables].every((tt) => connectedSet.has(tt));
  });
  const activeConnectedCal =
    matchingConnectedCals.find((c) =>
      tokenizeAndStem(c.tableName).some((st) => st.length > 2 && st !== 'date' && new RegExp(`\\b${escapeRegex(st)}`, 'i').test(qLower))
    ) || matchingConnectedCals[0];

  if (activeConnectedCal) {
    if (activeConnectedCal.isContinuous === false) {
      return {
        readinessStatus: 'supported_with_alternative',
        scenario: 'incomplete_coverage',
        recommendedApproach: `Calendar '${activeConnectedCal.tableName}' has ${activeConnectedCal.gapCount} date gap(s); prefer explicit date-range filters over assuming gapless calendar continuity.`,
        clarificationNeeded: false,
        selectedDateColumn: candidates.find((c) => c.tableName === activeConnectedCal.tableName) || candidates[0]
      };
    }
    if (dateStatus === 'partial' && activeConnectedCal.isContinuous === null) {
      return {
        readinessStatus: 'supported_with_alternative',
        scenario: 'incomplete_date_profiling',
        recommendedApproach: `Calendar '${activeConnectedCal.tableName}' date coverage could not be fully profiled; prefer explicit date-range filters or verify calendar continuity.`,
        clarificationNeeded: false,
        selectedDateColumn: candidates.find((c) => c.tableName === activeConnectedCal.tableName) || candidates[0]
      };
    }
    return {
      readinessStatus: 'fully_supported',
      scenario: 'dedicated_calendar_active',
      recommendedApproach: `Use '${activeConnectedCal.tableName}'[${activeConnectedCal.dateColumn}] for time-intelligence functions (e.g., TOTALYTD, SAMEPERIODLASTYEAR, DATEADD, PREVIOUSMONTH) along its active relationship.`,
      clarificationNeeded: false,
      selectedDateColumn: candidates.find((c) => c.tableName === activeConnectedCal.tableName) || candidates[0]
    };
  }

  // Target table is known, but is NOT connected to any active calendar
  const targetDateCols = targetTables.size > 0
    ? nonCalendarDates.filter((d) => targetTables.has(d.tableName.toLowerCase()))
    : nonCalendarDates;

  if (connectedCalendars.length > 0 && targetTables.size > 0) {
    const chosen = targetDateCols[0] || nonCalendarDates[0] || candidates[0];
    return {
      readinessStatus: 'supported_with_alternative',
      scenario: 'target_disconnected_from_calendar',
      recommendedApproach: `Target table '${chosen.tableName}' is not connected to '${connectedCalendars[0].tableName}'; do not use '${connectedCalendars[0].tableName}' to filter '${chosen.tableName}'. Filter directly on '${chosen.tableName}'[${chosen.columnName}].`,
      clarificationNeeded: false,
      selectedDateColumn: chosen
    };
  }

  if (disconnectedCalendars.length > 0 && connectedCalendars.length === 0) {
    const chosen = targetDateCols[0] || nonCalendarDates[0] || candidates[0];
    return {
      readinessStatus: 'supported_with_alternative',
      scenario: 'disconnected_calendar',
      recommendedApproach: `Calendar table '${disconnectedCalendars[0].tableName}' is disconnected; do not assume cross-table filter propagation. Filter directly on '${chosen.tableName}'[${chosen.columnName}] or use explicit date-range predicates.`,
      clarificationNeeded: false,
      selectedDateColumn: chosen
    };
  }

  const hasAnyMeasure = Array.isArray(measures) && measures.length > 0;
  const chosen = targetDateCols[0] || candidates[0];
  return {
    readinessStatus: 'supported_with_alternative',
    scenario: hasAnyMeasure ? 'date_column_no_calendar' : 'date_column_and_no_measures',
    recommendedApproach: `No connected dedicated calendar table exists; filter or group directly using '${chosen.tableName}'[${chosen.columnName}] (explicit FILTER/YEAR/DATE predicates).${hasAnyMeasure ? '' : ' Also no pre-built measures exist; aggregate directly from numeric/row counts.'}`,
    clarificationNeeded: false,
    selectedDateColumn: chosen
  };
}

function isFactDateRangeQuestion(question) {
  const q = String(question || '').toLowerCase();
  const asksRange = /\b(date range|first and last date|earliest and latest|min and max date|what dates|cover|coverage|start and end date|span)\b/i.test(q);
  const asksTimeIntel = /\b(ytd|year[- ]to[- ]date|qtd|mtd|previous year|last year|prior year|yoy|mom|qoq|previous month|last month|previous quarter|same period|sameperiodlastyear|dateadd|totalytd)\b/i.test(q);
  return asksRange && !asksTimeIntel;
}

/**
 * Assess whether a date-range filter question (including empty/out-of-span ranges)
 * is valid to query against discovered date columns, vs unsupported due to missing/invalid date metadata.
 */
function assessDateRangeQuerySupport({ question = '', dateMetadata } = {}) {
  const q = String(question || '');
  const candidates = (dateMetadata && dateMetadata.candidateDateColumns) || [];
  if (!dateMetadata || dateMetadata.status === 'failed') {
    return { supported: false, status: 'missing_date_metadata', emptyResultExpected: false };
  }
  if (candidates.length === 0) {
    return { supported: false, status: 'no_date_column', emptyResultExpected: false };
  }

  // Validate explicit ISO dates in question (e.g. 2025-01-01 or invalid 2025-02-30)
  const isoDates = [...q.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)];
  for (const m of isoDates) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
      return { supported: false, status: 'invalid_date_expression', invalidDate: m[0], emptyResultExpected: false };
    }
  }

  const factCols = candidates.filter((c) => c.role !== 'dedicated_calendar' && c.minDate && c.maxDate);
  const spanPool = factCols.length > 0 ? factCols : candidates.filter((c) => c.minDate && c.maxDate);
  if (isoDates.length === 0 || spanPool.length === 0) {
    return { supported: true, status: 'supported_date_query', emptyResultExpected: false };
  }

  const reqDates = isoDates.map((m) => m[0]).sort();
  const minReq = reqDates[0];
  const maxReq = reqDates[reqDates.length - 1];
  const modelMin = spanPool.map((c) => c.minDate).sort()[0];
  const modelMax = spanPool.map((c) => c.maxDate).sort().slice(-1)[0];

  const isAfter = /\b(on or after|after|since|from)\b/i.test(q) && !/\bbefore\b/i.test(q);
  const isBefore = /\b(on or before|before|until|through)\b/i.test(q) && !/\bafter\b/i.test(q);

  if ((isAfter && minReq > modelMax) || (isBefore && maxReq < modelMin) || (reqDates.length >= 2 && (maxReq < modelMin || minReq > modelMax))) {
    return { supported: true, status: 'outside_data_span_empty_expected', emptyResultExpected: true };
  }
  if (minReq < modelMin || maxReq > modelMax) {
    return { supported: true, status: 'partially_outside_data_span', emptyResultExpected: false };
  }
  return { supported: true, status: 'within_data_span', emptyResultExpected: false };
}

/**
 * Format discovered date intelligence metadata into a prompt section for Gemini.
 */
function buildDateIntelligencePromptSection(dateMetadata, assessment, options = {}) {
  const dateStatus = (dateMetadata && dateMetadata.status) || 'complete';
  const dateWarnings = (dateMetadata && Array.isArray(dateMetadata.warnings) && dateMetadata.warnings) || [];
  const candidates = (dateMetadata && dateMetadata.candidateDateColumns) || [];
  const calendars = (dateMetadata && dateMetadata.calendarTables) || [];
  const dateRels = (dateMetadata && dateMetadata.dateRelationships) || [];

  if (dateStatus === 'failed') {
    const errDetail = (dateMetadata && dateMetadata.error) || dateWarnings.join('; ') || 'unknown error';
    return [
      'DATE INTELLIGENCE METADATA:',
      '===========================',
      `  (Date discovery FAILED: ${errDetail}. Do NOT assume the model has no date columns and do NOT invent date tables or time-intelligence logic.)`
    ].join('\n');
  }

  if (candidates.length === 0) {
    if (dateStatus === 'partial') {
      return [
        'DATE INTELLIGENCE METADATA:',
        '===========================',
        `  (Date discovery was INCOMPLETE (${dateWarnings.join('; ') || 'partial metadata'}). Cannot confirm whether date columns exist; do NOT invent date tables.)`
      ].join('\n');
    }
    return [
      'DATE INTELLIGENCE METADATA:',
      '===========================',
      '  (No Date/DateTime columns detected in this model. Do not generate time-intelligence DAX.)'
    ].join('\n');
  }

  const calLines = calendars.length > 0
    ? calendars.map((c) => {
        const markStr = c.isMarkedDateTable
          ? 'Confirmed Date Table (DataCategory=Time)'
          : 'Inferred Candidate Date Table (not marked DataCategory=Time)';
        const connStr = c.isConnected ? `Connected (Active: ${c.activeRelationships}, Inactive: ${c.inactiveRelationships})` : 'DISCONNECTED';
        const covStr = c.isEmpty
          ? 'EMPTY (0 rows / null dates)'
          : (c.minDate && c.maxDate
              ? `${c.minDate} to ${c.maxDate} (${c.yearCount || 1}y/${c.quarterCount || 1}q/${c.monthCount || 1}m, continuous=${c.isContinuous})`
              : 'coverage unknown');
        const hierStr = Array.isArray(c.hierarchies) && c.hierarchies.length > 0
          ? `; Hierarchies: ${c.hierarchies.join(', ')}`
          : '';
        return `  Calendar Table: '${c.tableName}'[${c.dateColumn}] (${markStr}; ${connStr}; ${covStr}${hierStr})`;
      })
    : ['  (No dedicated calendar table detected)'];

  const colLines = candidates.map((c) => {
    const cov = c.isEmpty
      ? 'EMPTY (0 rows / null dates)'
      : (c.minDate && c.maxDate
          ? `${c.minDate}..${c.maxDate}, years=${c.yearCount || 1}, days=${c.distinctDays}, gaps=${c.gapCount}, granularity=${c.granularity}`
          : 'coverage unknown');
    return `  '${c.tableName}'[${c.columnName}] (${c.dataType}) | Role: ${c.role} | ${cov}`;
  });

  const relLines = dateRels.length > 0
    ? dateRels.map((r) => `  '${r.fromTable}'[${r.fromColumn}] -> '${r.toTable}'[${r.toColumn}] (${r.cardinality}, ${r.isActive === false ? 'INACTIVE - requires USERELATIONSHIP' : 'Active'}, Cross-Filter: ${r.crossFilterDirection})`)
    : ['  (No user date relationships)'];

  const ambigDatePaths = (dateMetadata && Array.isArray(dateMetadata.ambiguousDatePaths) && dateMetadata.ambiguousDatePaths) || [];
  const ambigLines = ambigDatePaths.length > 0
    ? [`Ambiguous Date Paths: ${ambigDatePaths.map((p) => `'${p.calendarTable}' <-> '${p.targetTable}' (${p.activePathCount} active paths)`).join('; ')}`]
    : [];

  const isFactRange = Boolean(options && options.isFactDateRange);
  const factRangeNote = isFactRange
    ? '  Fact-Date vs Calendar-Date Guidance: Question asks for actual data date range; use a fact-table date column (MIN/MAX on fact data rows) rather than a dedicated Calendar dimension table span unless the calendar table was explicitly requested.'
    : '';

  const guidance = assessment && !isFactRange
    ? `  Assessment: ${assessment.readinessStatus} (${assessment.scenario}) — ${assessment.recommendedApproach}`
    : '';

  const warnLines = dateWarnings.length > 0
    ? [`Date Discovery Warnings: ${dateWarnings.join('; ')}`]
    : [];

  return [
    'DATE INTELLIGENCE METADATA:',
    '===========================',
    ...calLines,
    'Candidate Date Columns:',
    ...colLines,
    'Date Relationships:',
    ...relLines,
    ...ambigLines,
    ...warnLines,
    ...(factRangeNote ? [factRangeNote] : []),
    ...(guidance ? [guidance] : [])
  ].join('\n');
}

module.exports = {
  isDateDataType,
  isFactDateRangeQuestion,
  assessDateRangeQuerySupport,
  classifyDateRole,
  isGranularityBucketColumn,
  inferGranularity,
  resolveTargetTables,
  discoverDateIntelligenceMetadata,
  assessDateIntelligenceReadiness,
  buildDateIntelligencePromptSection
};
