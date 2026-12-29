/**
 * Model-Agnostic Intelligent Query Understanding & Intent Normalization (Phase 3 Step 5C).
 *
 * Converts natural-language analytical requests into a structured, metadata-grounded
 * analytical specification before DAX generation.
 *
 * Strict guardrails:
 * - Never hardcodes table names, column names, measure names, KPIs, or filter values.
 * - Never invents metadata or silently picks an ambiguous measure.
 * - Never calls Gemini or executes MCP DAX.
 * - Integrates with Step 5B Clarification Engine rather than replacing it.
 */

const { buildRelationshipGraph, isInternalDateTableName } = require('./relationshipDiscovery.cjs');
const { resolveTargetTables } = require('./dateIntelligence.cjs');

const INTENT_CATEGORIES = [
  'aggregation',
  'trend',
  'comparison',
  'breakdown',
  'ranking',
  'distribution',
  'filtered_analysis',
  'period_comparison',
  'multi_dimensional',
  'detail_retrieval',
  'scalar',
  'unknown'
];

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['"`[\]()]/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getVisibleTables(schema) {
  const tables = Array.isArray(schema && schema.tables) ? schema.tables : [];
  return tables.filter((t) => t && t.name && !isInternalDateTableName(t.name) && !t.isHidden);
}

function getVisibleMeasures(schema) {
  const measures = Array.isArray(schema && schema.measures) ? schema.measures : [];
  return measures.filter((m) => m && m.name && !m.isHidden);
}

function isNumericDataType(dt) {
  const s = String(dt || '').toLowerCase();
  return s === 'int64' || s === 'double' || s === 'decimal' || s === 'currency' || s === 'number' || s === 'whole number';
}

function isDateDataType(dt) {
  return String(dt || '').toLowerCase().includes('date');
}

function detectAggregationVerb(qLower) {
  if (/\b(average|avg|mean)\b/i.test(qLower)) return 'average';
  if (/\b(distinct count|unique count|count distinct)\b/i.test(qLower)) return 'distinct_count';
  if (/\b(how many|count|number of|total count)\b/i.test(qLower)) return 'count';
  if (/\b(minimum|min|lowest|smallest)\b/i.test(qLower)) return 'min';
  if (/\b(maximum|max|highest|largest|peak)\b/i.test(qLower)) return 'max';
  if (/\b(total|sum|overall|aggregate)\b/i.test(qLower)) return 'sum';
  return null;
}

function extractSortingAndLimit(qLower) {
  let limit = null;
  let direction = null;

  const topMatch = qLower.match(/\btop\s+(\d+)\b/i);
  const bottomMatch = qLower.match(/\bbottom\s+(\d+)\b/i);
  const firstMatch = qLower.match(/\bfirst\s+(\d+)\b/i);
  const lastMatch = qLower.match(/\blast\s+(\d+)\s+(?!days?\b|weeks?\b|months?\b|quarters?\b|years?\b)/i);

  if (topMatch) {
    limit = parseInt(topMatch[1], 10);
    direction = 'descending';
  } else if (bottomMatch) {
    limit = parseInt(bottomMatch[1], 10);
    direction = 'ascending';
  } else if (firstMatch) {
    limit = parseInt(firstMatch[1], 10);
  } else if (lastMatch) {
    limit = parseInt(lastMatch[1], 10);
  }

  if (!direction) {
    if (/\b(descending|desc|highest|largest|most|greatest|best)\b/i.test(qLower)) {
      direction = 'descending';
    } else if (/\b(ascending|asc|lowest|smallest|least|worst)\b/i.test(qLower)) {
      direction = 'ascending';
    }
  }

  return {
    limit: Number.isFinite(limit) && limit > 0 ? limit : null,
    sorting: {
      direction,
      by: null
    }
  };
}

function extractDateContext(qLower, resolvedSlots, dateIntelligence, userTables) {
  let granularity = null;
  if (/\b(daily|by day|per day|each day)\b/i.test(qLower)) granularity = 'day';
  else if (/\b(weekly|by week|per week|each week)\b/i.test(qLower)) granularity = 'week';
  else if (/\b(monthly|by month|per month|each month)\b/i.test(qLower)) granularity = 'month';
  else if (/\b(quarterly|by quarter|per quarter|each quarter)\b/i.test(qLower)) granularity = 'quarter';
  else if (/\b(yearly|annual|annually|by year|per year|each year)\b/i.test(qLower)) granularity = 'year';

  let relativePeriod = null;
  if (/\b(ytd|year[- ]to[- ]date)\b/i.test(qLower)) relativePeriod = 'ytd';
  else if (/\b(qtd|quarter[- ]to[- ]date)\b/i.test(qLower)) relativePeriod = 'qtd';
  else if (/\b(mtd|month[- ]to[- ]date)\b/i.test(qLower)) relativePeriod = 'mtd';
  else {
    const relMatch = qLower.match(/\b(last|past|previous|trailing|rolling)\s+(\d+)\s+(days?|weeks?|months?|quarters?|years?)\b/i);
    if (relMatch) {
      relativePeriod = `${relMatch[1].toLowerCase()}_${relMatch[2]}_${relMatch[3].toLowerCase()}`;
    } else if (/\b(previous month|last month|prior month)\b/i.test(qLower)) {
      relativePeriod = 'previous_month';
    } else if (/\b(previous quarter|last quarter|prior quarter)\b/i.test(qLower)) {
      relativePeriod = 'previous_quarter';
    } else if (/\b(previous year|last year|prior year)\b/i.test(qLower)) {
      relativePeriod = 'previous_year';
    }
  }

  let startDate = null;
  let endDate = null;
  const isoDates = qLower.match(/\b\d{4}-\d{2}-\d{2}\b/g);
  if (isoDates && isoDates.length >= 2) {
    startDate = isoDates[0];
    endDate = isoDates[1];
  } else if (isoDates && isoDates.length === 1) {
    startDate = isoDates[0];
  }

  const explicitYears = qLower.match(/\b(19|20)\d{2}\b/g) || [];
  let dateRole = resolvedSlots.dateRole || null;
  let dateTable = resolvedSlots.calendarTable || null;

  const cands = (dateIntelligence && Array.isArray(dateIntelligence.candidateDateColumns))
    ? dateIntelligence.candidateDateColumns
    : [];
  const calTables = (dateIntelligence && Array.isArray(dateIntelligence.calendarTables))
    ? dateIntelligence.calendarTables
    : [];

  if (!dateRole) {
    const matchedDateCols = [];
    for (const d of cands) {
      if (!d || !d.columnName || d.role === 'dedicated_calendar') continue;
      if (resolvedSlots.table && String(d.tableName || '').toLowerCase() !== String(resolvedSlots.table).toLowerCase()) {
        continue;
      }
      const cLower = d.columnName.toLowerCase();
      const cNorm = normalizeText(d.columnName);
      if (
        new RegExp(`\\b${escapeRegex(cLower)}\\b`, 'i').test(qLower) ||
        (cNorm && new RegExp(`\\b${escapeRegex(cNorm)}\\b`, 'i').test(normalizeText(qLower)))
      ) {
        matchedDateCols.push(d);
      }
    }
    if (matchedDateCols.length === 1) {
      dateRole = matchedDateCols[0].columnName;
    } else if (matchedDateCols.length === 0 && resolvedSlots.table) {
      const tableDates = cands.filter(
        (d) => d.role !== 'dedicated_calendar' && !d.isGranularityBucket &&
          String(d.tableName || '').toLowerCase() === String(resolvedSlots.table).toLowerCase()
      );
      if (tableDates.length === 1) {
        dateRole = tableDates[0].columnName;
      }
    } else if (matchedDateCols.length === 0 && cands.length === 0) {
      // Fallback: inspect userTables directly if dateIntelligence was omitted
      for (const t of userTables) {
        for (const c of t.columns || []) {
          if (isDateDataType(c.dataType) && new RegExp(`\\b${escapeRegex(c.name.toLowerCase())}\\b`, 'i').test(qLower)) {
            dateRole = c.name;
            break;
          }
        }
        if (dateRole) break;
      }
    }
  }

  if (!dateTable && calTables.length === 1) {
    dateTable = calTables[0].tableName;
  }

  const requiredDateRelationships = (dateIntelligence && Array.isArray(dateIntelligence.dateRelationships))
    ? dateIntelligence.dateRelationships.filter((r) => {
        if (!dateRole) return false;
        return String(r.fromColumn || '').toLowerCase() === String(dateRole).toLowerCase() ||
          String(r.toColumn || '').toLowerCase() === String(dateRole).toLowerCase();
      })
    : [];

  return {
    dateRole,
    granularity,
    startDate,
    endDate,
    explicitYears,
    relativePeriod,
    dateTable,
    requiredDateRelationships
  };
}

function extractComparison(qLower, resolvedSlots) {
  let baseline = resolvedSlots.comparisonBaseline || null;
  let comparisonPeriod = null;
  let direction = null;

  if (!baseline) {
    if (/\b(yoy|year[- ]over[- ]year|sameperiodlastyear|prior year|previous year|last year)\b/i.test(qLower)) {
      baseline = 'previous_year';
      comparisonPeriod = 'year';
    } else if (/\b(mom|month[- ]over[- ]month|prior month|previous month|last month)\b/i.test(qLower)) {
      baseline = 'previous_month';
      comparisonPeriod = 'month';
    } else if (/\b(qoq|quarter[- ]over[- ]quarter|prior quarter|previous quarter|last quarter)\b/i.test(qLower)) {
      baseline = 'previous_quarter';
      comparisonPeriod = 'quarter';
    } else if (/\b(previous period|prior period)\b/i.test(qLower)) {
      baseline = 'previous_period';
    }
  }

  if (/\b(growth|increase|change|delta|difference|variance|vs|versus)\b/i.test(qLower)) {
    direction = 'difference';
  }

  return {
    target: resolvedSlots.metric || null,
    baseline,
    comparisonPeriod,
    dimension: resolvedSlots.dimension || null,
    direction
  };
}

function resolveMetricFromMetadata(question, qLower, resolvedSlots, visibleMeasures, userTables, aggVerb) {
  const scopedMeasures = resolvedSlots.table
    ? visibleMeasures.filter((m) => String(m.tableName || '').toLowerCase() === String(resolvedSlots.table).toLowerCase())
    : [];
  const measurePool = scopedMeasures.length > 0 ? scopedMeasures : visibleMeasures;

  if (resolvedSlots.metric) {
    const matchedMeasure = measurePool.find(
      (m) => m.name.toLowerCase() === String(resolvedSlots.metric).toLowerCase()
    ) || visibleMeasures.find(
      (m) => m.name.toLowerCase() === String(resolvedSlots.metric).toLowerCase()
    );
    if (matchedMeasure) {
      return {
        metric: {
          name: matchedMeasure.name,
          tableName: matchedMeasure.tableName || resolvedSlots.table || null,
          kind: 'measure',
          aggregation: aggVerb,
          requiresNewAggregation: false,
          grounded: true
        },
        ambiguousMetrics: []
      };
    }
    // Check numeric columns
    for (const t of userTables) {
      for (const c of t.columns || []) {
        const ref = `'${t.name}'[${c.name}]`;
        if (
          c.name.toLowerCase() === String(resolvedSlots.metric).toLowerCase() ||
          ref.toLowerCase() === String(resolvedSlots.metric).toLowerCase()
        ) {
          return {
            metric: {
              name: c.name,
              tableName: t.name,
              kind: 'numeric_column',
              aggregation: aggVerb || 'sum',
              requiresNewAggregation: true,
              grounded: true
            },
            ambiguousMetrics: []
          };
        }
      }
    }
    return {
      metric: {
        name: resolvedSlots.metric,
        tableName: resolvedSlots.table || null,
        kind: 'unresolved_reference',
        aggregation: aggVerb,
        requiresNewAggregation: false,
        grounded: false
      },
      ambiguousMetrics: []
    };
  }

  // Exact match against visible measures (prefer longest non-subsumed matches)
  const rawExactMeasures = measurePool.filter((m) =>
    new RegExp(`\\b${escapeRegex(m.name.toLowerCase())}\\b`, 'i').test(qLower)
  );
  const exactMeasures = rawExactMeasures.length > 1
    ? rawExactMeasures.filter((m) => {
        const mLow = m.name.toLowerCase();
        return !rawExactMeasures.some((other) => other !== m && other.name.toLowerCase().includes(mLow) && other.name.length > m.name.length);
      })
    : rawExactMeasures;
  if (exactMeasures.length === 1) {
    return {
      metric: {
        name: exactMeasures[0].name,
        tableName: exactMeasures[0].tableName || null,
        kind: 'measure',
        aggregation: aggVerb,
        requiresNewAggregation: false,
        grounded: true
      },
      ambiguousMetrics: []
    };
  }
  if (exactMeasures.length > 1) {
    return {
      metric: null,
      ambiguousMetrics: exactMeasures.map((m) => m.name)
    };
  }

  // Detect explicitly named tables in question so column matches can scope to them
  const explicitTableSet = new Set();
  for (const t of userTables) {
    if (new RegExp(`\\b${escapeRegex(t.name.toLowerCase())}\\b`, 'i').test(qLower)) {
      explicitTableSet.add(t.name.toLowerCase());
    }
  }

  // Match numeric columns mentioned in question
  const numericMatches = [];
  for (const t of userTables) {
    if (resolvedSlots.table && t.name.toLowerCase() !== String(resolvedSlots.table).toLowerCase()) continue;
    if (!resolvedSlots.table && explicitTableSet.size > 0 && !explicitTableSet.has(t.name.toLowerCase())) continue;
    for (const c of t.columns || []) {
      if (!isNumericDataType(c.dataType)) continue;
      if (new RegExp(`\\b${escapeRegex(c.name.toLowerCase())}\\b`, 'i').test(qLower)) {
        numericMatches.push({ tableName: t.name, columnName: c.name });
      }
    }
  }
  if (numericMatches.length === 1) {
    return {
      metric: {
        name: numericMatches[0].columnName,
        tableName: numericMatches[0].tableName,
        kind: 'numeric_column',
        aggregation: aggVerb || 'sum',
        requiresNewAggregation: true,
        grounded: true
      },
      ambiguousMetrics: []
    };
  }
  if (numericMatches.length > 1) {
    return {
      metric: null,
      ambiguousMetrics: numericMatches.map((c) => `'${c.tableName}'[${c.columnName}]`)
    };
  }

  if (aggVerb === 'count' || /\b(how many|count of|number of|record count|row count)\b/i.test(qLower)) {
    return {
      metric: {
        name: 'Record Count',
        tableName: resolvedSlots.table || null,
        kind: 'record_count',
        aggregation: 'count',
        requiresNewAggregation: true,
        grounded: true
      },
      ambiguousMetrics: []
    };
  }

  return { metric: null, ambiguousMetrics: [] };
}

function resolveDimensionsFromMetadata(qLower, resolvedSlots, userTables, metricObj, dateContext) {
  const dims = [];
  const seen = new Set();
  const qNorm = normalizeText(qLower);

  const addDim = (tableName, columnName, dataType) => {
    const key = `${tableName.toLowerCase()}.${columnName.toLowerCase()}`;
    if (seen.has(key)) return;
    if (metricObj && metricObj.kind === 'numeric_column' &&
        metricObj.tableName && metricObj.tableName.toLowerCase() === tableName.toLowerCase() &&
        metricObj.name.toLowerCase() === columnName.toLowerCase()) {
      return;
    }
    if (dateContext && dateContext.dateRole &&
        dateContext.dateRole.toLowerCase() === columnName.toLowerCase()) {
      return;
    }
    seen.add(key);
    dims.push({ tableName, columnName, dataType: dataType || 'String', grounded: true });
  };

  if (resolvedSlots.dimension) {
    for (const t of userTables) {
      for (const c of t.columns || []) {
        const ref = `'${t.name}'[${c.name}]`;
        if (
          c.name.toLowerCase() === String(resolvedSlots.dimension).toLowerCase() ||
          ref.toLowerCase() === String(resolvedSlots.dimension).toLowerCase()
        ) {
          addDim(t.name, c.name, c.dataType);
        }
      }
    }
  }

  const candidatesByCol = new Map();
  for (const t of userTables) {
    for (const c of t.columns || []) {
      if (!c || !c.name) continue;
      const dt = String(c.dataType || '').toLowerCase();
      if (dt !== 'string' && dt !== 'text' && dt !== 'boolean') continue;
      const cLower = c.name.toLowerCase();
      const cNorm = normalizeText(c.name);
      if (
        new RegExp(`\\b${escapeRegex(cLower)}\\b`, 'i').test(qLower) ||
        (cNorm && cNorm.length >= 2 && new RegExp(`\\b${escapeRegex(cNorm)}\\b`, 'i').test(qNorm))
      ) {
        if (!candidatesByCol.has(cLower)) candidatesByCol.set(cLower, []);
        candidatesByCol.get(cLower).push({ tableName: t.name, columnName: c.name, dataType: c.dataType });
      }
    }
  }

  const preferredTables = new Set();
  if (resolvedSlots.table) preferredTables.add(String(resolvedSlots.table).toLowerCase());
  if (metricObj && metricObj.tableName) preferredTables.add(String(metricObj.tableName).toLowerCase());
  for (const t of userTables) {
    if (new RegExp(`\\b${escapeRegex(t.name.toLowerCase())}\\b`, 'i').test(qLower)) {
      preferredTables.add(t.name.toLowerCase());
    }
  }

  for (const matches of candidatesByCol.values()) {
    if (matches.length === 1) {
      addDim(matches[0].tableName, matches[0].columnName, matches[0].dataType);
    } else {
      const scoped = matches.filter((m) => preferredTables.has(m.tableName.toLowerCase()));
      const chosen = scoped.length > 0 ? scoped : matches;
      for (const m of chosen) {
        addDim(m.tableName, m.columnName, m.dataType);
      }
    }
  }

  return dims;
}

function extractGroundedFilters(qLower, resolvedSlots, userTables) {
  const filters = [];
  const seen = new Set();

  if (resolvedSlots.filterValue) {
    const raw = String(resolvedSlots.filterValue);
    for (const t of userTables) {
      for (const c of t.columns || []) {
        if (Array.isArray(c.distinctValues) && c.distinctValues.some((v) => String(v).toLowerCase() === raw.toLowerCase())) {
          const key = `${t.name}.${c.name}.${raw.toLowerCase()}`;
          if (!seen.has(key)) {
            seen.add(key);
            filters.push({
              tableName: t.name,
              columnName: c.name,
              operator: 'eq',
              value: raw,
              scope: 'explicit_slot',
              grounded: true
            });
          }
        }
      }
    }
  }

  // Match known categorical distinctValues mentioned in question
  for (const t of userTables) {
    for (const c of t.columns || []) {
      if (!Array.isArray(c.distinctValues) || c.distinctValues.length === 0) continue;
      for (const val of c.distinctValues) {
        const vStr = String(val || '').trim();
        if (!vStr || vStr.length < 2) continue;
        if (new RegExp(`\\b${escapeRegex(vStr.toLowerCase())}\\b`, 'i').test(qLower)) {
          const key = `${t.name}.${c.name}.${vStr.toLowerCase()}`;
          if (!seen.has(key)) {
            seen.add(key);
            filters.push({
              tableName: t.name,
              columnName: c.name,
              operator: 'eq',
              value: vStr,
              scope: 'categorical_value',
              grounded: true
            });
          }
        }
      }
    }
  }

  // Match explicit numeric comparison filters: "<column> > 100", "<column> >= 50", etc.
  for (const t of userTables) {
    for (const c of t.columns || []) {
      if (!isNumericDataType(c.dataType)) continue;
      const re = new RegExp(`\\b${escapeRegex(c.name.toLowerCase())}\\s*(>=|<=|!=|=|>|<)\\s*(-?\\d+(?:\\.\\d+)?)\\b`, 'i');
      const m = qLower.match(re);
      if (m) {
        const opMap = { '=': 'eq', '!=': 'neq', '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' };
        filters.push({
          tableName: t.name,
          columnName: c.name,
          operator: opMap[m[1]] || m[1],
          value: Number(m[2]),
          scope: 'numeric_comparison',
          grounded: true
        });
      }
    }
  }

  return filters;
}

function classifyAnalyticalIntents(qLower, { metric, dimensions, filters, dateContext, comparison, sorting, limit }) {
  const categories = [];
  const addCat = (c) => {
    if (!categories.includes(c)) categories.push(c);
  };

  if (limit !== null || /\b(top|bottom|rank|ranking|highest|lowest)\b/i.test(qLower)) {
    addCat('ranking');
  }
  if (comparison.baseline || /\b(yoy|mom|qoq|previous period|prior period|sameperiodlastyear|period comparison|compare.*period)\b/i.test(qLower)) {
    addCat('period_comparison');
  }
  if (dateContext.granularity || dateContext.relativePeriod || /\b(trend|trends|over time|timeline|trajectory|time series)\b/i.test(qLower)) {
    addCat('trend');
  }
  if (/\b(compare|comparison|vs|versus|against|difference between)\b/i.test(qLower)) {
    addCat('comparison');
  }
  if (/\b(distribution|histogram|spread|frequency|bucket|bins)\b/i.test(qLower)) {
    addCat('distribution');
  }
  if (/\b(list|records|rows|details|detailed|transactions|raw data|show all)\b/i.test(qLower) && !metric) {
    addCat('detail_retrieval');
  }
  if (filters.length > 0) {
    addCat('filtered_analysis');
  }
  if (dimensions.length >= 2) {
    addCat('multi_dimensional');
  } else if (dimensions.length === 1) {
    addCat('breakdown');
  }
  if (metric && dimensions.length === 0 && !dateContext.granularity && !dateContext.dateRole) {
    addCat(metric.aggregation ? 'aggregation' : 'scalar');
  } else if (metric && metric.aggregation) {
    addCat('aggregation');
  }

  if (categories.length === 0) {
    if (/\b(performance|metrics?|kpis?|overview|summary|results?|numbers?|figures?|status)\b/i.test(qLower)) {
      addCat('aggregation');
    } else {
      addCat('unknown');
    }
  }

  return {
    primary: categories[0],
    categories
  };
}

/**
 * Deterministically normalize a natural-language analytical request into a
 * structured, metadata-grounded analytical specification.
 */
function understandQuery({
  question = '',
  schema = {},
  relationshipGraph = null,
  dateIntelligence = null,
  clarificationContext = null,
  resolvedSlots = null
} = {}) {
  const effectiveOriginalQuestion =
    (clarificationContext && clarificationContext.originalQuestion)
      ? String(clarificationContext.originalQuestion).trim()
      : String(question || '').trim();

  const mergedSlots = {
    ...(clarificationContext && clarificationContext.resolvedSlots ? clarificationContext.resolvedSlots : {}),
    ...(resolvedSlots || {})
  };

  const qLower = effectiveOriginalQuestion.toLowerCase();
  const userTables = getVisibleTables(schema);
  const visibleMeasures = getVisibleMeasures(schema);
  const dateMeta = dateIntelligence || (schema && schema.dateIntelligence) || null;
  const relGraph = relationshipGraph || (
    Array.isArray(schema && schema.relationships)
      ? buildRelationshipGraph(userTables, schema.relationships)
      : null
  );

  const aggVerb = detectAggregationVerb(qLower);
  const { limit, sorting } = extractSortingAndLimit(qLower);
  const dateContext = extractDateContext(qLower, mergedSlots, dateMeta, userTables);
  const comparison = extractComparison(qLower, mergedSlots);
  const { metric, ambiguousMetrics } = resolveMetricFromMetadata(
    effectiveOriginalQuestion,
    qLower,
    mergedSlots,
    visibleMeasures,
    userTables,
    aggVerb
  );
  if (metric && sorting.direction) {
    sorting.by = metric.name;
  }

  const dimensions = resolveDimensionsFromMetadata(qLower, mergedSlots, userTables, metric, dateContext);
  const filters = extractGroundedFilters(qLower, mergedSlots, userTables);
  const intent = classifyAnalyticalIntents(qLower, {
    metric,
    dimensions,
    filters,
    dateContext,
    comparison,
    sorting,
    limit
  });

  // Collect required tables
  const requiredTablesSet = new Set();
  if (mergedSlots.table) requiredTablesSet.add(mergedSlots.table);
  if (metric && metric.tableName) requiredTablesSet.add(metric.tableName);
  for (const d of dimensions) requiredTablesSet.add(d.tableName);
  for (const f of filters) requiredTablesSet.add(f.tableName);
  if (dateContext.dateTable && (dateContext.granularity || dateContext.relativePeriod || intent.primary === 'trend' || intent.primary === 'period_comparison')) {
    requiredTablesSet.add(dateContext.dateTable);
  }
  if (requiredTablesSet.size === 0) {
    for (const tName of resolveTargetTables({
      question: effectiveOriginalQuestion,
      tables: userTables,
      measures: visibleMeasures,
      candidateDateColumns: (dateMeta && dateMeta.candidateDateColumns) || []
    })) {
      const matched = userTables.find((t) => t.name.toLowerCase() === String(tName).toLowerCase());
      if (matched) requiredTablesSet.add(matched.name);
    }
  }
  const requiredTables = Array.from(requiredTablesSet);

  // Relationship validation
  let requiredRelationships = [];
  let relAnalysis = null;
  if (relGraph && requiredTables.length >= 2 && schema.relationshipDiscoveryStatus !== 'failed' && schema.relationshipDiscoveryStatus !== 'partial') {
    relAnalysis = relGraph.analyzeTableSet(requiredTables);
    requiredRelationships = (relAnalysis.usedRelationships || relAnalysis.activeRelationships || []).map((r) => ({
      fromTable: r.fromTable,
      fromColumn: r.fromColumn,
      toTable: r.toTable,
      toColumn: r.toColumn,
      isActive: r.isActive
    }));
  }

  // Determine unresolved slots & status
  const unresolvedSlots = [];
  if (ambiguousMetrics.length > 1 || (!metric && intent.primary !== 'detail_retrieval')) {
    unresolvedSlots.push('metric');
  }
  if ((intent.primary === 'trend' || intent.primary === 'period_comparison') && !dateContext.dateRole && !dateContext.dateTable) {
    unresolvedSlots.push('dateRole');
  }
  if (intent.primary === 'period_comparison' && !comparison.baseline) {
    unresolvedSlots.push('comparisonBaseline');
  }
  if (relAnalysis && relAnalysis.ambiguousPairs && relAnalysis.ambiguousPairs.length > 0 && !mergedSlots.relationshipPath) {
    unresolvedSlots.push('relationshipPath');
  }

  let status = 'READY';
  const hasTreatas = /\btreatas\b/i.test(qLower);
  if (metric && metric.grounded === false) {
    status = 'UNSUPPORTED';
  } else if (relAnalysis && relAnalysis.missingPathPairs && relAnalysis.missingPathPairs.length > 0 && !hasTreatas) {
    status = 'UNSUPPORTED';
  } else if (unresolvedSlots.length > 0 || intent.primary === 'unknown') {
    status = 'CLARIFICATION_REQUIRED';
  }

  return {
    originalQuestion: effectiveOriginalQuestion,
    intent,
    analyticalOperation: metric ? (metric.aggregation || 'evaluate') : intent.primary,
    metric,
    dimensions,
    filters,
    dateContext,
    comparison,
    sorting,
    limit,
    requiredTables,
    requiredRelationships,
    unresolvedSlots,
    grounding: {
      metricGrounded: Boolean(metric && metric.grounded),
      dimensionsGrounded: dimensions.every((d) => d.grounded),
      filtersGrounded: filters.every((f) => f.grounded),
      relationshipsValid: !(relAnalysis && relAnalysis.missingPathPairs && relAnalysis.missingPathPairs.length > 0 && !hasTreatas)
    },
    deterministicFields: [
      'intent',
      'metric',
      'dimensions',
      'filters',
      'dateContext',
      'comparison',
      'sorting',
      'limit',
      'requiredTables'
    ],
    llmRequired: status === 'READY',
    metadataEvidence: {
      ambiguousMetrics,
      disconnectedPairs: relAnalysis ? relAnalysis.missingPathPairs || [] : [],
      ambiguousRelationshipPairs: relAnalysis ? relAnalysis.ambiguousPairs || [] : [],
      resolvedSlots: mergedSlots
    },
    status
  };
}

/**
 * Format a compact, grounded specification block for the DAX generation prompt.
 */
function formatNormalizedSpecForPrompt(spec) {
  if (!spec || spec.status !== 'READY') return '';
  const lines = ['NORMALIZED ANALYTICAL SPECIFICATION (METADATA-GROUNDED):'];
  if (spec.intent && spec.intent.primary) {
    lines.push(`- Primary Intent: ${spec.intent.primary}${spec.intent.categories.length > 1 ? ` (${spec.intent.categories.join(', ')})` : ''}`);
  }
  if (spec.metric) {
    lines.push(`- Target Metric: ${spec.metric.name}${spec.metric.tableName ? ` [${spec.metric.tableName}]` : ''} (${spec.metric.kind}${spec.metric.aggregation ? `, aggregation: ${spec.metric.aggregation}` : ''})`);
  }
  if (Array.isArray(spec.dimensions) && spec.dimensions.length > 0) {
    lines.push(`- Grouping Dimensions: ${spec.dimensions.map((d) => `'${d.tableName}'[${d.columnName}]`).join(', ')}`);
  }
  if (Array.isArray(spec.filters) && spec.filters.length > 0) {
    lines.push(`- Grounded Filters: ${spec.filters.map((f) => `'${f.tableName}'[${f.columnName}] ${f.operator} ${JSON.stringify(f.value)}`).join('; ')}`);
  }
  if (spec.dateContext && (spec.dateContext.dateRole || spec.dateContext.granularity || spec.dateContext.relativePeriod)) {
    const dcParts = [];
    if (spec.dateContext.dateRole) dcParts.push(`dateRole=${spec.dateContext.dateRole}`);
    if (spec.dateContext.granularity) dcParts.push(`granularity=${spec.dateContext.granularity}`);
    if (spec.dateContext.relativePeriod) dcParts.push(`period=${spec.dateContext.relativePeriod}`);
    if (spec.dateContext.dateTable) dcParts.push(`dateTable=${spec.dateContext.dateTable}`);
    lines.push(`- Date Context: ${dcParts.join(', ')}`);
  }
  if (spec.comparison && spec.comparison.baseline) {
    lines.push(`- Comparison Baseline: ${spec.comparison.baseline}`);
  }
  if (spec.limit) {
    lines.push(`- Result Limit: ${spec.limit}${spec.sorting && spec.sorting.direction ? ` (${spec.sorting.direction})` : ''}`);
  }
  return lines.join('\n');
}

/**
 * Summarize only grounded, resolved fields for safe UI display.
 */
function summarizeQueryUnderstandingForUi(spec) {
  if (!spec || spec.status !== 'READY') return null;
  return {
    intent: spec.intent ? spec.intent.primary : null,
    metric: spec.metric ? spec.metric.name : null,
    dimensions: Array.isArray(spec.dimensions) ? spec.dimensions.map((d) => `${d.tableName}[${d.columnName}]`) : [],
    filters: Array.isArray(spec.filters) ? spec.filters.map((f) => `${f.columnName} ${f.operator} ${f.value}`) : [],
    dateContext: spec.dateContext
      ? {
          dateRole: spec.dateContext.dateRole || null,
          granularity: spec.dateContext.granularity || null,
          relativePeriod: spec.dateContext.relativePeriod || null
        }
      : null,
    comparisonBaseline: spec.comparison ? spec.comparison.baseline || null : null
  };
}

module.exports = {
  INTENT_CATEGORIES,
  understandQuery,
  formatNormalizedSpecForPrompt,
  summarizeQueryUnderstandingForUi
};
