/**
 * Deterministic DAX Planning Layer (Phase 3 Step 5D — Stage B).
 *
 * Converts a Step 5C normalized query specification (`querySpec`) into a
 * structured, metadata-grounded DAX plan and validates every reference
 * against discovered semantic-model metadata before DAX generation.
 *
 * Strict guardrails:
 * - Completely model-agnostic and dataset-agnostic.
 * - Never calls Gemini or executes MCP DAX.
 * - Never mutates input `querySpec` or `schema`.
 * - Reuses existing relationshipDiscovery and dateIntelligence helpers.
 */

const { buildRelationshipGraph, isInternalDateTableName } = require('./relationshipDiscovery.cjs');
const { assessDateIntelligenceReadiness } = require('./dateIntelligence.cjs');

const SUPPORTED_AGGREGATIONS = new Set(['sum', 'average', 'count', 'distinct_count', 'min', 'max']);
const SUPPORTED_FILTER_OPERATORS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in']);
const MAX_RESULT_LIMIT = 10000;

function isNumericDataType(dt) {
  const s = String(dt || '').toLowerCase();
  return s === 'int64' || s === 'double' || s === 'decimal' || s === 'currency' || s === 'number' || s === 'whole number';
}

function isDateDataType(dt) {
  return String(dt || '').toLowerCase().includes('date');
}

function buildMetadataLookup(schema, measureMetadata) {
  const tables = Array.isArray(schema && schema.tables) ? schema.tables : [];
  const tableMap = new Map();

  for (const t of tables) {
    if (!t || !t.name || t.isHidden || isInternalDateTableName(t.name)) continue;
    const colMap = new Map();
    for (const c of t.columns || []) {
      if (!c || !c.name || c.isHidden) continue;
      colMap.set(c.name.toLowerCase(), {
        name: c.name,
        dataType: c.dataType || 'String',
        distinctValues: Array.isArray(c.distinctValues) ? [...c.distinctValues] : null,
        valueDiscoveryStatus: c.valueDiscoveryStatus || null
      });
    }
    tableMap.set(t.name.toLowerCase(), {
      name: t.name,
      columns: colMap
    });
  }

  const rawMeasures = Array.isArray(measureMetadata)
    ? measureMetadata
    : (Array.isArray(schema && schema.measures) ? schema.measures : []);
  const measureMap = new Map();
  for (const m of rawMeasures) {
    if (!m || !m.name || m.isHidden) continue;
    measureMap.set(m.name.toLowerCase(), {
      name: m.name,
      tableName: m.tableName || null,
      expression: m.expression || null
    });
  }

  return { tableMap, measureMap };
}

function inferOutputShape({ intent, metric, dimensions, dateContext, limit }) {
  const hasDateDim = Boolean(
    dateContext && (dateContext.granularity || dateContext.dateRole || dateContext.relativePeriod)
  );
  let kind = 'grouped_table';
  if (intent === 'detail_retrieval') {
    kind = 'detail_table';
  } else if (metric && dimensions.length === 0 && !hasDateDim) {
    kind = 'scalar';
  } else if (hasDateDim && (intent === 'trend' || intent === 'period_comparison')) {
    kind = 'series';
  }

  const columns = [];
  if (hasDateDim) {
    columns.push(dateContext.dateRole || dateContext.granularity || 'Date');
  }
  for (const d of dimensions) {
    columns.push(d.columnName);
  }
  if (metric && metric.name) {
    columns.push(metric.name);
  }

  return {
    kind,
    columns,
    hasDateAxis: hasDateDim,
    isBounded: typeof limit === 'number' && limit > 0
  };
}

function buildSafeExplanation({ status, operation, metric, dimensions, filters, dateContext, comparison, limit, errors }) {
  if (status === 'UNSUPPORTED') {
    return errors.length > 0
      ? `Cannot build a valid DAX plan: ${errors[0].message}`
      : 'The requested analysis cannot be supported by the active semantic model.';
  }
  if (status === 'CLARIFICATION_REQUIRED') {
    return errors.length > 0
      ? `Additional clarification is needed before planning DAX: ${errors[0].message}`
      : 'Additional clarification is required before generating a DAX query.';
  }

  const parts = [];
  if (metric && metric.name) {
    const aggPrefix = metric.sourceType === 'numeric_column' && metric.aggregation
      ? `${metric.aggregation} of `
      : '';
    parts.push(`Calculate ${aggPrefix}${metric.name}`);
  } else if (operation === 'detail_retrieval') {
    parts.push('Retrieve detailed records');
  } else {
    parts.push('Evaluate query');
  }

  if (dimensions.length > 0) {
    parts.push(`grouped by ${dimensions.map((d) => `${d.tableName}[${d.columnName}]`).join(', ')}`);
  }
  if (dateContext && (dateContext.dateRole || dateContext.granularity)) {
    const dDesc = [dateContext.granularity, dateContext.dateRole].filter(Boolean).join(' via ');
    parts.push(`over ${dDesc}`);
  }
  if (filters.length > 0) {
    parts.push(`with ${filters.length} grounded filter${filters.length === 1 ? '' : 's'}`);
  }
  if (comparison && comparison.baseline) {
    parts.push(`compared against ${comparison.baseline}`);
  }
  if (limit) {
    parts.push(`limited to ${limit} row${limit === 1 ? '' : 's'}`);
  }
  return `${parts.join(' ')}.`;
}

/**
 * Deterministically validate a structured DAX plan against discovered semantic-model metadata.
 */
function relationshipEdgeKey(r) {
  return [
    String(r.fromTable || '').toLowerCase(),
    String(r.fromColumn || '').toLowerCase(),
    String(r.toTable || '').toLowerCase(),
    String(r.toColumn || '').toLowerCase()
  ].join('|');
}

function formatRelationshipEdge(edge) {
  return {
    fromTable: edge.fromTable,
    fromColumn: edge.fromColumn,
    toTable: edge.toTable,
    toColumn: edge.toColumn,
    cardinality: edge.cardinality || null,
    crossFilterDirection: edge.crossFilterDirection || null,
    isActive: edge.isActive !== false,
    requiresUseRelationship: edge.isActive === false
  };
}

function isInactiveEdgeAuthorized(edge, { explicitUseRelationships = [], relationshipPathSlot = null, dateRole = null } = {}) {
  const fTable = String(edge.fromTable || '').toLowerCase();
  const fCol = String(edge.fromColumn || '').toLowerCase();
  const tTable = String(edge.toTable || '').toLowerCase();
  const tCol = String(edge.toColumn || '').toLowerCase();

  for (const req of explicitUseRelationships || []) {
    if (!req) continue;
    const rt1 = String(req.fromTable || req.t1 || '').toLowerCase();
    const rc1 = String(req.fromColumn || req.c1 || '').toLowerCase();
    const rt2 = String(req.toTable || req.t2 || '').toLowerCase();
    const rc2 = String(req.toColumn || req.c2 || '').toLowerCase();
    if (
      (rt1 === fTable && rc1 === fCol && rt2 === tTable && rc2 === tCol) ||
      (rt1 === tTable && rc1 === tCol && rt2 === fTable && rc2 === fCol)
    ) {
      return true;
    }
  }
  if (relationshipPathSlot) {
    const slotLower = String(relationshipPathSlot).toLowerCase();
    if (slotLower.includes(fCol) || slotLower.includes(`${fTable}[${fCol}]`)) return true;
  }
  if (dateRole) {
    const drLower = String(dateRole).toLowerCase();
    if (drLower === fCol || drLower === tCol) return true;
  }
  return false;
}

function resolveMultiHopRelationshipPlan({
  reqTables = [],
  relGraph,
  explicitUseRelationships = [],
  relationshipPathSlot = null,
  dateRole = null,
  usesVirtualRelationship = false,
  relationshipDiscoveryStatus = 'complete'
}) {
  const errors = [];
  const warnings = [];
  const unresolvedRequirements = [];
  const edgeMap = new Map();
  const intermediateSet = new Set();
  const relationshipPaths = [];

  if (reqTables.length < 2) {
    return {
      requiredRelationships: [],
      intermediateTables: [],
      relationshipPaths: [],
      errors,
      warnings,
      unresolvedRequirements
    };
  }

  if (relationshipDiscoveryStatus === 'failed' || relationshipDiscoveryStatus === 'partial') {
    warnings.push({
      code: 'incomplete_relationship_metadata',
      message: 'Relationship discovery metadata is incomplete; cannot verify multi-table join paths.'
    });
    unresolvedRequirements.push('relationshipPath');
    return {
      requiredRelationships: [],
      intermediateTables: [],
      relationshipPaths: [],
      errors,
      warnings,
      unresolvedRequirements
    };
  }

  const reqLowerSet = new Set(reqTables.map((t) => String(t).toLowerCase()));
  const analysis = relGraph.analyzeTableSet(reqTables);

  for (let i = 0; i < analysis.tables.length; i++) {
    for (let j = i + 1; j < analysis.tables.length; j++) {
      const pair = relGraph.analyzeTablePair(analysis.tables[i], analysis.tables[j]);

      if (!pair.hasPath) {
        if (!usesVirtualRelationship) {
          errors.push({
            code: 'disconnected_tables',
            message: `Tables "${pair.tableA}" and "${pair.tableB}" are disconnected in the semantic model.`
          });
        }
        continue;
      }

      if (pair.hasActivePath && !pair.isAmbiguous && pair.activePaths.length === 1) {
        const chosen = pair.activePaths[0];
        for (const tName of chosen.tables) {
          if (!reqLowerSet.has(String(tName).toLowerCase())) {
            intermediateSet.add(tName);
          }
        }
        for (const edge of chosen.edges) {
          const key = relationshipEdgeKey(edge);
          if (!edgeMap.has(key)) edgeMap.set(key, formatRelationshipEdge(edge));
        }
        relationshipPaths.push({
          fromTable: pair.tableA,
          toTable: pair.tableB,
          tables: [...chosen.tables],
          edges: chosen.edges.map(formatRelationshipEdge),
          usesInactive: false
        });
        continue;
      }

      if (pair.hasActivePath && pair.isAmbiguous) {
        unresolvedRequirements.push('relationshipPath');
        continue;
      }

      if (!pair.hasActivePath && pair.inactiveOnlyPaths.length > 0) {
        const authorizedPaths = pair.inactiveOnlyPaths.filter((p) =>
          p.edges
            .filter((e) => e.isActive === false)
            .every((e) => isInactiveEdgeAuthorized(e, { explicitUseRelationships, relationshipPathSlot, dateRole }))
        );
        if (authorizedPaths.length === 1) {
          const chosen = authorizedPaths[0];
          for (const tName of chosen.tables) {
            if (!reqLowerSet.has(String(tName).toLowerCase())) {
              intermediateSet.add(tName);
            }
          }
          for (const edge of chosen.edges) {
            const key = relationshipEdgeKey(edge);
            if (!edgeMap.has(key)) edgeMap.set(key, formatRelationshipEdge(edge));
          }
          relationshipPaths.push({
            fromTable: pair.tableA,
            toTable: pair.tableB,
            tables: [...chosen.tables],
            edges: chosen.edges.map(formatRelationshipEdge),
            usesInactive: true
          });
        } else {
          warnings.push({
            code: 'inactive_relationship_path',
            message: `Connecting "${pair.tableA}" and "${pair.tableB}" requires an inactive relationship (USERELATIONSHIP).`
          });
          unresolvedRequirements.push('relationshipPath');
        }
      }
    }
  }

  return {
    requiredRelationships: Array.from(edgeMap.values()),
    intermediateTables: Array.from(intermediateSet),
    relationshipPaths,
    errors,
    warnings,
    unresolvedRequirements
  };
}

function validateDaxPlan({
  plan,
  schema = {},
  relationshipGraph = null,
  dateIntelligence = null,
  measureMetadata = null,
  valueMetadata = null
} = {}) {
  const errors = [];
  const warnings = [];
  const unresolvedRequirements = [];

  if (!plan || typeof plan !== 'object') {
    return {
      passed: false,
      status: 'UNSUPPORTED',
      errors: [{ code: 'invalid_plan', message: 'Plan must be a non-null object.' }],
      warnings: [],
      unresolvedRequirements: []
    };
  }

  const tables = Array.isArray(schema && schema.tables) ? schema.tables : [];
  if (tables.length === 0) {
    return {
      passed: false,
      status: 'CLARIFICATION_REQUIRED',
      errors: [],
      warnings: [{ code: 'missing_schema', message: 'Semantic-model schema metadata is unavailable or empty.' }],
      unresolvedRequirements: ['schema']
    };
  }

  const { tableMap, measureMap } = buildMetadataLookup(schema, measureMetadata);
  const dateMeta = dateIntelligence || (schema && schema.dateIntelligence) || null;
  const userTables = Array.from(tableMap.values()).map((t) => ({
    name: t.name,
    columns: Array.from(t.columns.values())
  }));

  // 1. Validate requiredTables
  for (const tblName of plan.requiredTables || []) {
    if (!tblName || !tableMap.has(String(tblName).toLowerCase())) {
      errors.push({
        code: 'unknown_table',
        message: `Required table "${tblName}" does not exist in the active semantic model.`
      });
    }
  }

  // 2. Validate metric & aggregation
  if (plan.metric && plan.metric.name) {
    const m = plan.metric;
    if (m.sourceType === 'measure') {
      const found = measureMap.get(String(m.name).toLowerCase());
      if (!found) {
        errors.push({
          code: 'unknown_measure',
          message: `Measure "${m.name}" does not exist in the active semantic model.`
        });
      } else if (m.table && found.tableName && m.table.toLowerCase() !== found.tableName.toLowerCase()) {
        errors.push({
          code: 'wrong_measure_table',
          message: `Measure "${m.name}" belongs to "${found.tableName}", not "${m.table}".`
        });
      }
    } else if (m.sourceType === 'numeric_column') {
      const tbl = m.table ? tableMap.get(String(m.table).toLowerCase()) : null;
      const col = tbl ? tbl.columns.get(String(m.name).toLowerCase()) : null;
      if (!tbl || !col) {
        errors.push({
          code: 'unknown_metric_column',
          message: `Metric column "${m.table || '?'}"[${m.name}] does not exist in the semantic model.`
        });
      } else if (!isNumericDataType(col.dataType)) {
        errors.push({
          code: 'non_numeric_metric_column',
          message: `Column '${tbl.name}'[${col.name}] has data type "${col.dataType}" and cannot be numerically aggregated.`
        });
      }
    } else if (m.sourceType !== 'record_count') {
      errors.push({
        code: 'invalid_metric_source_type',
        message: `Metric "${m.name}" has unsupported sourceType "${m.sourceType}".`
      });
    }

    if (m.aggregation && !SUPPORTED_AGGREGATIONS.has(String(m.aggregation).toLowerCase())) {
      errors.push({
        code: 'unsupported_aggregation',
        message: `Aggregation "${m.aggregation}" is not supported for deterministic planning.`
      });
    }
  } else if (plan.intent !== 'detail_retrieval') {
    unresolvedRequirements.push('metric');
  }

  // 3. Validate grouping dimensions
  for (const dim of plan.dimensions || []) {
    const tbl = dim && dim.tableName ? tableMap.get(String(dim.tableName).toLowerCase()) : null;
    const col = tbl && dim.columnName ? tbl.columns.get(String(dim.columnName).toLowerCase()) : null;
    if (!tbl) {
      errors.push({
        code: 'unknown_dimension_table',
        message: `Dimension table "${dim && dim.tableName}" does not exist in the semantic model.`
      });
    } else if (!col) {
      errors.push({
        code: 'unknown_dimension_column',
        message: `Column "${dim && dim.columnName}" does not exist in table "${tbl.name}".`
      });
    }
  }

  // 4. Validate filters
  for (const flt of plan.filters || []) {
    const tbl = flt && flt.tableName ? tableMap.get(String(flt.tableName).toLowerCase()) : null;
    const col = tbl && flt.columnName ? tbl.columns.get(String(flt.columnName).toLowerCase()) : null;
    if (!tbl || !col) {
      errors.push({
        code: 'unknown_filter_target',
        message: `Filter column '${flt && flt.tableName}'[${flt && flt.columnName}] does not exist in the semantic model.`
      });
      continue;
    }
    if (!SUPPORTED_FILTER_OPERATORS.has(String(flt.operator || '').toLowerCase())) {
      errors.push({
        code: 'unsupported_filter_operator',
        message: `Filter operator "${flt.operator}" is not supported.`
      });
      continue;
    }
    if (isNumericDataType(col.dataType) && ['gt', 'gte', 'lt', 'lte'].includes(String(flt.operator).toLowerCase())) {
      if (typeof flt.value !== 'number' || !Number.isFinite(flt.value)) {
        errors.push({
          code: 'invalid_numeric_filter_value',
          message: `Numeric filter on '${tbl.name}'[${col.name}] requires a finite number.`
        });
      }
    } else if (!isNumericDataType(col.dataType) && String(flt.operator).toLowerCase() === 'eq') {
      const knownVals = Array.isArray(col.distinctValues)
        ? col.distinctValues
        : (valueMetadata && valueMetadata[`${tbl.name}.${col.name}`]) || null;
      const discoveryStatus = col.valueDiscoveryStatus || (schema && schema.valueDiscovery && schema.valueDiscovery.status);
      if (Array.isArray(knownVals) && knownVals.length > 0) {
        const valExists = knownVals.some((v) => String(v).toLowerCase() === String(flt.value).toLowerCase());
        if (!valExists) {
          if (discoveryStatus && discoveryStatus !== 'complete') {
            warnings.push({
              code: 'partial_value_discovery',
              message: `Value "${flt.value}" was not found in the partial sample for '${tbl.name}'[${col.name}].`
            });
          } else {
            errors.push({
              code: 'invalid_categorical_filter_value',
              message: `Filter value "${flt.value}" does not exist in discovered values for '${tbl.name}'[${col.name}].`
            });
          }
        }
      } else {
        warnings.push({
          code: 'unverified_filter_value',
          message: `Distinct values for '${tbl.name}'[${col.name}] were not discovered; filter value "${flt.value}" is unverified.`
        });
      }
    }
  }

  // 5. Validate date context & readiness
  const dc = plan.dateContext || {};
  const needsDate = plan.intent === 'trend' || plan.intent === 'period_comparison' || Boolean(dc.granularity || dc.relativePeriod || dc.dateRole);
  if (dc.dateRole) {
    const cands = (dateMeta && Array.isArray(dateMeta.candidateDateColumns)) ? dateMeta.candidateDateColumns : [];
    const matchedInCands = cands.some((c) => String(c.columnName || '').toLowerCase() === String(dc.dateRole).toLowerCase());
    const matchedInTables = userTables.some((t) =>
      t.columns.some((c) => isDateDataType(c.dataType) && c.name.toLowerCase() === String(dc.dateRole).toLowerCase())
    );
    if (!matchedInCands && !matchedInTables) {
      errors.push({
        code: 'unknown_date_role',
        message: `Date column "${dc.dateRole}" does not exist in the semantic model.`
      });
    }
  }
  if (dc.dateTable && !tableMap.has(String(dc.dateTable).toLowerCase())) {
    errors.push({
      code: 'unknown_date_table',
      message: `Calendar table "${dc.dateTable}" does not exist in the semantic model.`
    });
  }
  if (needsDate) {
    if (!dateMeta || dateMeta.status === 'failed' || dateMeta.status === 'partial') {
      warnings.push({
        code: 'incomplete_date_metadata',
        message: 'Date intelligence metadata is incomplete; conservative date validation applies.'
      });
      if (!dc.dateRole && !dc.dateTable) {
        unresolvedRequirements.push('dateRole');
      }
    } else {
      const readiness = assessDateIntelligenceReadiness({
        question: plan.originalQuestion || '',
        dateMetadata: dateMeta,
        measures: Array.from(measureMap.values()),
        tables
      });
      if (readiness.readinessStatus === 'unsupported') {
        errors.push({
          code: readiness.scenario || 'unsupported_date_intelligence',
          message: readiness.recommendedApproach || 'Date intelligence is unsupported for this request.'
        });
      } else if (readiness.readinessStatus === 'requires_clarification' && !dc.dateRole && !dc.dateTable) {
        unresolvedRequirements.push('dateRole');
      }
    }
  }

  // 6. Validate comparison prerequisites
  if (plan.comparison && plan.comparison.baseline) {
    if (!dc.dateRole && !dc.dateTable) {
      unresolvedRequirements.push('dateRole');
    }
  } else if (plan.intent === 'period_comparison') {
    unresolvedRequirements.push('comparisonBaseline');
  }

  // 7. Validate relationships across requiredTables (including multi-hop paths)
  const reqTables = Array.isArray(plan.requiredTables) ? plan.requiredTables.filter(Boolean) : [];
  if (Array.isArray(plan.requiredRelationships) && plan.requiredRelationships.length > 0 && Array.isArray(schema.relationships)) {
    const schemaRelKeys = new Set((schema.relationships || []).map(relationshipEdgeKey));
    for (const rel of plan.requiredRelationships) {
      if (!rel || !schemaRelKeys.has(relationshipEdgeKey(rel))) {
        errors.push({
          code: 'unknown_relationship',
          message: `Planned relationship '${rel && rel.fromTable}'[${rel && rel.fromColumn}] -> '${rel && rel.toTable}'[${rel && rel.toColumn}] does not exist in the semantic model.`
        });
      }
    }
  }
  if (reqTables.length >= 2 && (Array.isArray(schema.relationships) || relationshipGraph)) {
    const relGraph = relationshipGraph || buildRelationshipGraph(userTables, schema.relationships || []);
    const relOutcome = resolveMultiHopRelationshipPlan({
      reqTables,
      relGraph,
      explicitUseRelationships: plan.explicitUseRelationships || [],
      relationshipPathSlot: plan.relationshipPathSlot || null,
      dateRole: dc.dateRole || null,
      usesVirtualRelationship: Boolean(plan.usesVirtualRelationship),
      relationshipDiscoveryStatus: schema.relationshipDiscoveryStatus || 'complete'
    });
    errors.push(...relOutcome.errors);
    warnings.push(...relOutcome.warnings);
    unresolvedRequirements.push(...relOutcome.unresolvedRequirements);
  } else if (reqTables.length >= 2 && (schema.relationshipDiscoveryStatus === 'failed' || schema.relationshipDiscoveryStatus === 'partial')) {
    warnings.push({
      code: 'incomplete_relationship_metadata',
      message: 'Relationship discovery metadata is incomplete; cannot verify multi-table join paths.'
    });
    unresolvedRequirements.push('relationshipPath');
  }

  // 8. Validate sorting & resultLimit
  if (plan.resultLimit !== null && plan.resultLimit !== undefined) {
    if (typeof plan.resultLimit !== 'number' || !Number.isInteger(plan.resultLimit) || plan.resultLimit <= 0 || plan.resultLimit > MAX_RESULT_LIMIT) {
      errors.push({
        code: 'invalid_result_limit',
        message: `Result limit "${plan.resultLimit}" must be an integer between 1 and ${MAX_RESULT_LIMIT}.`
      });
    }
  }
  if (plan.sorting && plan.sorting.direction) {
    const dir = String(plan.sorting.direction).toLowerCase();
    if (dir !== 'ascending' && dir !== 'descending') {
      errors.push({
        code: 'invalid_sort_direction',
        message: `Sort direction "${plan.sorting.direction}" must be ascending or descending.`
      });
    }
    if (plan.sorting.by) {
      const validSortTargets = new Set([
        plan.metric && plan.metric.name ? plan.metric.name.toLowerCase() : null,
        ...(plan.dimensions || []).map((d) => String(d.columnName || '').toLowerCase()),
        dc.dateRole ? String(dc.dateRole).toLowerCase() : null
      ].filter(Boolean));
      if (!validSortTargets.has(String(plan.sorting.by).toLowerCase())) {
        errors.push({
          code: 'invalid_sort_field',
          message: `Sort target "${plan.sorting.by}" is not a grounded metric or dimension in the plan.`
        });
      }
    }
  }

  let status = 'READY';
  if (errors.length > 0) {
    status = 'UNSUPPORTED';
  } else if (unresolvedRequirements.length > 0 || (plan.unresolvedRequirements && plan.unresolvedRequirements.length > 0)) {
    status = 'CLARIFICATION_REQUIRED';
  }

  return {
    passed: status === 'READY',
    status,
    errors,
    warnings,
    unresolvedRequirements: Array.from(new Set([
      ...unresolvedRequirements,
      ...(Array.isArray(plan.unresolvedRequirements) ? plan.unresolvedRequirements : [])
    ]))
  };
}

/**
 * Convert a Step 5C normalized query specification (`querySpec`) into a
 * validated, deterministic DAX plan.
 */
function buildDaxPlan({
  querySpec,
  schema = {},
  relationshipGraph = null,
  dateIntelligence = null,
  measureMetadata = null,
  valueMetadata = null
} = {}) {
  if (!querySpec || typeof querySpec !== 'object') {
    const invalidValidation = {
      passed: false,
      status: 'UNSUPPORTED',
      errors: [{ code: 'malformed_query_spec', message: 'Normalized query specification is missing or malformed.' }],
      warnings: [],
      unresolvedRequirements: []
    };
    return {
      status: 'UNSUPPORTED',
      originalQuestion: '',
      intent: 'unknown',
      operation: 'unknown',
      metric: null,
      dimensions: [],
      filters: [],
      dateContext: {},
      comparison: {},
      requiredTables: [],
      requiredRelationships: [],
      sorting: { direction: null, by: null },
      resultLimit: null,
      outputShape: { kind: 'grouped_table', columns: [], hasDateAxis: false, isBounded: false },
      validation: invalidValidation,
      unresolvedRequirements: [],
      explanation: invalidValidation.errors[0].message,
      deterministicFields: []
    };
  }

  const intentPrimary = (querySpec.intent && querySpec.intent.primary) || 'unknown';
  const metric = querySpec.metric && typeof querySpec.metric === 'object'
    ? {
        name: querySpec.metric.name || null,
        table: querySpec.metric.tableName || querySpec.metric.table || null,
        sourceType: querySpec.metric.kind === 'unresolved_reference'
          ? 'unresolved_reference'
          : (querySpec.metric.kind || 'none'),
        aggregation: querySpec.metric.aggregation || null
      }
    : null;

  const dimensions = Array.isArray(querySpec.dimensions)
    ? querySpec.dimensions.map((d) => ({
        tableName: d.tableName,
        columnName: d.columnName,
        dataType: d.dataType || 'String'
      }))
    : [];

  const filters = Array.isArray(querySpec.filters)
    ? querySpec.filters.map((f) => ({
        tableName: f.tableName,
        columnName: f.columnName,
        operator: f.operator,
        value: f.value,
        scope: f.scope || 'explicit'
      }))
    : [];

  const dateContext = querySpec.dateContext ? { ...querySpec.dateContext } : {};
  const comparison = querySpec.comparison ? { ...querySpec.comparison } : {};
  const requiredTables = Array.isArray(querySpec.requiredTables) ? [...querySpec.requiredTables] : [];
  const { tableMap } = buildMetadataLookup(schema, measureMetadata);
  const userTablesForGraph = Array.from(tableMap.values()).map((t) => ({
    name: t.name,
    columns: Array.from(t.columns.values())
  }));
  const usesVirtualRelationship = /\btreatas\b/i.test(String(querySpec.originalQuestion || ''));
  const resolvedSlotsFromMeta = (querySpec.metadataEvidence && querySpec.metadataEvidence.resolvedSlots) || {};
  const explicitUseRelationships = Array.isArray(querySpec.explicitUseRelationships) ? querySpec.explicitUseRelationships : [];

  let requiredRelationships = [];
  let intermediateTables = [];
  let relationshipPaths = [];

  if (requiredTables.length >= 2 && (Array.isArray(schema && schema.relationships) || relationshipGraph)) {
    const relGraph = relationshipGraph || buildRelationshipGraph(userTablesForGraph, (schema && schema.relationships) || []);
    const relPlan = resolveMultiHopRelationshipPlan({
      reqTables: requiredTables,
      relGraph,
      explicitUseRelationships,
      relationshipPathSlot: resolvedSlotsFromMeta.relationshipPath || null,
      dateRole: dateContext.dateRole || null,
      usesVirtualRelationship,
      relationshipDiscoveryStatus: (schema && schema.relationshipDiscoveryStatus) || 'complete'
    });
    requiredRelationships = relPlan.requiredRelationships;
    intermediateTables = relPlan.intermediateTables;
    relationshipPaths = relPlan.relationshipPaths;
  } else if (Array.isArray(querySpec.requiredRelationships) && querySpec.requiredRelationships.length > 0) {
    requiredRelationships = querySpec.requiredRelationships.map((r) => ({ ...r }));
  }
  const sorting = querySpec.sorting ? { direction: querySpec.sorting.direction || null, by: querySpec.sorting.by || null } : { direction: null, by: null };
  const resultLimit = querySpec.limit !== undefined ? querySpec.limit : null;
  const unresolvedFromSpec = Array.isArray(querySpec.unresolvedSlots) ? [...querySpec.unresolvedSlots] : [];

  const draftPlan = {
    originalQuestion: querySpec.originalQuestion || '',
    intent: intentPrimary,
    operation: querySpec.analyticalOperation || intentPrimary,
    metric,
    dimensions,
    filters,
    dateContext,
    comparison,
    requiredTables,
    intermediateTables,
    relationshipPaths,
    requiredRelationships,
    explicitUseRelationships,
    relationshipPathSlot: resolvedSlotsFromMeta.relationshipPath || null,
    sorting,
    resultLimit,
    usesVirtualRelationship,
    unresolvedRequirements: unresolvedFromSpec,
    outputShape: inferOutputShape({
      intent: intentPrimary,
      metric,
      dimensions,
      dateContext,
      limit: resultLimit
    })
  };

  // Honor explicit UNSUPPORTED status from Step 5C when disconnected/invalid
  const validation = validateDaxPlan({
    plan: draftPlan,
    schema,
    relationshipGraph,
    dateIntelligence,
    measureMetadata,
    valueMetadata
  });

  let finalStatus = validation.status;
  if (querySpec.status === 'UNSUPPORTED' && finalStatus !== 'UNSUPPORTED') {
    finalStatus = 'UNSUPPORTED';
    validation.passed = false;
    validation.status = 'UNSUPPORTED';
    validation.errors.push({
      code: 'upstream_unsupported',
      message: 'Query understanding marked the request as unsupported by the active semantic model.'
    });
  } else if (querySpec.status === 'CLARIFICATION_REQUIRED' && finalStatus === 'READY') {
    finalStatus = 'CLARIFICATION_REQUIRED';
    validation.passed = false;
    validation.status = 'CLARIFICATION_REQUIRED';
  }

  return {
    status: finalStatus,
    originalQuestion: draftPlan.originalQuestion,
    intent: draftPlan.intent,
    operation: draftPlan.operation,
    metric: draftPlan.metric,
    dimensions: draftPlan.dimensions,
    filters: draftPlan.filters,
    dateContext: draftPlan.dateContext,
    comparison: draftPlan.comparison,
    requiredTables: draftPlan.requiredTables,
    intermediateTables: draftPlan.intermediateTables,
    relationshipPaths: draftPlan.relationshipPaths,
    requiredRelationships: draftPlan.requiredRelationships,
    sorting: draftPlan.sorting,
    resultLimit: draftPlan.resultLimit,
    outputShape: draftPlan.outputShape,
    validation,
    unresolvedRequirements: validation.unresolvedRequirements,
    explanation: buildSafeExplanation({
      status: finalStatus,
      operation: draftPlan.operation,
      metric: draftPlan.metric,
      dimensions: draftPlan.dimensions,
      filters: draftPlan.filters,
      dateContext: draftPlan.dateContext,
      comparison: draftPlan.comparison,
      limit: draftPlan.resultLimit,
      errors: validation.errors
    }),
    deterministicFields: [
      'intent',
      'operation',
      'metric',
      'dimensions',
      'filters',
      'dateContext',
      'comparison',
      'requiredTables',
      'requiredRelationships',
      'sorting',
      'resultLimit',
      'outputShape'
    ]
  };
}

function buildBoundedPlanContext({ plan, schema } = {}) {
  if (!schema || typeof schema !== 'object') return schema;
  if (!plan || plan.status !== 'READY') return schema;
  if (!Array.isArray(plan.requiredTables) || plan.requiredTables.length === 0) return schema;
  if (schema.tableDiscoveryError || schema.relationshipDiscoveryStatus === 'failed') return schema;

  const allTables = Array.isArray(schema.tables) ? schema.tables : [];
  if (allTables.length === 0) return schema;

  const keepTableNames = new Set();
  const addName = (n) => {
    if (n) keepTableNames.add(String(n).toLowerCase());
  };

  for (const t of plan.requiredTables || []) addName(t);
  for (const t of plan.intermediateTables || []) addName(t);
  if (plan.metric && plan.metric.table) addName(plan.metric.table);
  for (const d of plan.dimensions || []) addName(d && d.tableName);
  for (const f of plan.filters || []) addName(f && f.tableName);
  if (plan.dateContext && plan.dateContext.dateTable) addName(plan.dateContext.dateTable);
  for (const r of plan.requiredRelationships || []) {
    addName(r && r.fromTable);
    addName(r && r.toTable);
  }
  // Include connected calendar tables from dateIntelligence if dateContext is active
  if (plan.dateContext && (plan.dateContext.granularity || plan.dateContext.relativePeriod || plan.dateContext.dateRole)) {
    const cals = (schema.dateIntelligence && Array.isArray(schema.dateIntelligence.calendarTables))
      ? schema.dateIntelligence.calendarTables
      : [];
    for (const cal of cals) {
      if (cal && cal.isConnected) addName(cal.tableName);
    }
  }

  const boundedTables = allTables.filter((t) => t && t.name && keepTableNames.has(t.name.toLowerCase()));
  if (boundedTables.length === 0) return schema;

  const allMeasures = Array.isArray(schema.measures) ? schema.measures : [];
  const metricNameLower = plan.metric && plan.metric.name ? plan.metric.name.toLowerCase() : null;
  const boundedMeasures = allMeasures.filter((m) => {
    if (!m || !m.name) return false;
    if (metricNameLower && m.name.toLowerCase() === metricNameLower) return true;
    return m.tableName && keepTableNames.has(String(m.tableName).toLowerCase());
  });

  const allRels = Array.isArray(schema.relationships) ? schema.relationships : [];
  const boundedRels = allRels.filter(
    (r) => r && keepTableNames.has(String(r.fromTable || '').toLowerCase()) && keepTableNames.has(String(r.toTable || '').toLowerCase())
  );

  return {
    ...schema,
    tables: boundedTables,
    measures: boundedMeasures,
    relationships: boundedRels
  };
}

function formatDaxPlanForPrompt(plan) {
  if (!plan || plan.status !== 'READY') return '';
  const lines = [
    'VALIDATED DETERMINISTIC DAX PLAN (FOLLOW STRICTLY):',
    `- Analytical Operation: ${plan.operation || plan.intent}`,
    `- Output Shape: ${plan.outputShape ? plan.outputShape.kind : 'table'}`
  ];
  if (plan.metric && plan.metric.name) {
    lines.push(
      `- Metric: ${plan.metric.name} (sourceType=${plan.metric.sourceType}${plan.metric.table ? `, table=${plan.metric.table}` : ''}${plan.metric.aggregation ? `, aggregation=${plan.metric.aggregation}` : ''})`
    );
  }
  if (Array.isArray(plan.dimensions) && plan.dimensions.length > 0) {
    lines.push(`- Grouping Dimensions: ${plan.dimensions.map((d) => `'${d.tableName}'[${d.columnName}]`).join(', ')}`);
  }
  if (Array.isArray(plan.filters) && plan.filters.length > 0) {
    lines.push(`- Required Filters: ${plan.filters.map((f) => `'${f.tableName}'[${f.columnName}] ${f.operator} ${JSON.stringify(f.value)}`).join('; ')}`);
  }
  if (plan.dateContext && (plan.dateContext.dateRole || plan.dateContext.granularity || plan.dateContext.relativePeriod || plan.dateContext.dateTable)) {
    lines.push(`- Date Context: ${JSON.stringify({
      dateRole: plan.dateContext.dateRole || null,
      granularity: plan.dateContext.granularity || null,
      relativePeriod: plan.dateContext.relativePeriod || null,
      dateTable: plan.dateContext.dateTable || null
    })}`);
  }
  if (Array.isArray(plan.requiredRelationships) && plan.requiredRelationships.length > 0) {
    lines.push(
      `- Required Relationships: ${plan.requiredRelationships.map((r) => `'${r.fromTable}'[${r.fromColumn}] -> '${r.toTable}'[${r.toColumn}] (${r.isActive ? 'active' : 'INACTIVE: use USERELATIONSHIP'})`).join('; ')}`
    );
  }
  if (plan.sorting && plan.sorting.direction) {
    lines.push(`- Sorting: ${plan.sorting.direction}${plan.sorting.by ? ` by ${plan.sorting.by}` : ''}`);
  }
  if (plan.resultLimit) {
    lines.push(`- Result Limit: ${plan.resultLimit}`);
  }
  lines.push(
    '- Rules: Use ONLY supplied model objects. Do NOT invent measures, tables, columns, filters, or relationships. Do NOT silently change aggregation semantics. Return executable DAX in the required JSON format without prose in the DAX field.'
  );
  return lines.join('\n');
}

function validateDaxAgainstPlan({ dax, plan } = {}) {
  const issues = [];
  const src = String(dax || '').trim();
  if (!src) {
    return {
      valid: false,
      status: 'misaligned',
      issues: [{ code: 'empty_dax', message: 'Generated DAX query is empty.' }],
      parserScope: 'structural_reference_and_plan_alignment'
    };
  }
  if (!plan || plan.status !== 'READY') {
    return {
      valid: false,
      status: 'misaligned',
      issues: [{ code: 'unready_plan', message: 'Cannot validate DAX against an unready or invalid plan.' }],
      parserScope: 'structural_reference_and_plan_alignment'
    };
  }

  // Strip DAX comments for structural checks
  const noComments = src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/\/\/[^\r\n]*/g, ' ');
  const daxLower = noComments.toLowerCase();

  if (!/^\s*(define|evaluate)\b/i.test(noComments)) {
    issues.push({
      code: 'missing_evaluate_or_define',
      message: 'Generated DAX must begin with DEFINE or EVALUATE.'
    });
  }

  // 1. Check planned metric & aggregation
  if (plan.metric && plan.metric.name) {
    const mName = String(plan.metric.name);
    const mLower = mName.toLowerCase();
    if (plan.metric.sourceType === 'measure') {
      if (!daxLower.includes(`[${mLower}]`)) {
        issues.push({
          code: 'missing_planned_measure',
          message: `Generated DAX does not reference planned measure [${mName}].`
        });
      }
    } else if (plan.metric.sourceType === 'numeric_column') {
      if (!daxLower.includes(`[${mLower}]`)) {
        issues.push({
          code: 'missing_planned_metric_column',
          message: `Generated DAX does not reference planned numeric column [${mName}].`
        });
      }
      if (plan.metric.aggregation) {
        const aggPatterns = {
          sum: /\b(sum|sumx)\s*\(/i,
          average: /\b(average|averagex)\s*\(/i,
          count: /\b(count|counta|countrows|countx)\s*\(/i,
          distinct_count: /\b(distinctcount|distinctcountnoblank)\s*\(/i,
          min: /\b(min|minx)\s*\(/i,
          max: /\b(max|maxx)\s*\(/i
        };
        const pat = aggPatterns[String(plan.metric.aggregation).toLowerCase()];
        if (pat && !pat.test(noComments)) {
          issues.push({
            code: 'aggregation_mismatch',
            message: `Generated DAX does not appear to use the planned "${plan.metric.aggregation}" aggregation.`
          });
        }
      }
    } else if (plan.metric.sourceType === 'record_count') {
      if (!/\b(countrows|count|counta|distinctcount)\s*\(/i.test(noComments)) {
        issues.push({
          code: 'missing_record_count_aggregation',
          message: 'Generated DAX does not include a row/record count expression.'
        });
      }
    }
  }

  // 2. Check planned dimensions
  for (const dim of plan.dimensions || []) {
    if (!dim || !dim.columnName) continue;
    const colLower = String(dim.columnName).toLowerCase();
    if (!daxLower.includes(`[${colLower}]`)) {
      issues.push({
        code: 'missing_planned_dimension',
        message: `Generated DAX omits planned grouping dimension [${dim.columnName}].`
      });
    }
  }

  // 3. Check planned filters
  for (const flt of plan.filters || []) {
    if (!flt || !flt.columnName) continue;
    const colLower = String(flt.columnName).toLowerCase();
    if (!daxLower.includes(`[${colLower}]`)) {
      issues.push({
        code: 'missing_planned_filter_column',
        message: `Generated DAX omits planned filter column [${flt.columnName}].`
      });
    }
  }

  // 4. Check inactive relationship authorization
  const requiresInactiveUseRel = (plan.requiredRelationships || []).some((r) => r && r.requiresUseRelationship);
  if (requiresInactiveUseRel && !/\buserelationship\s*\(/i.test(noComments)) {
    issues.push({
      code: 'missing_userelationship',
      message: 'Plan requires an inactive relationship, but generated DAX does not invoke USERELATIONSHIP().'
    });
  }

  // 5. Check explicit resultLimit when TOPN/SAMPLE is expected
  if (typeof plan.resultLimit === 'number' && plan.resultLimit > 0) {
    const topnRe = new RegExp(`\\b(?:TOPN|SAMPLE)\\s*\\(\\s*${plan.resultLimit}\\b`, 'i');
    if (!topnRe.test(noComments)) {
      issues.push({
        code: 'limit_mismatch',
        message: `Generated DAX does not enforce the planned result limit of ${plan.resultLimit}.`
      });
    }
  }

  return {
    valid: issues.length === 0,
    status: issues.length === 0 ? 'valid' : 'misaligned',
    issues,
    parserScope: 'structural_reference_and_plan_alignment'
  };
}

function summarizeDaxPlanForUi(plan) {
  if (!plan || plan.status !== 'READY') return null;
  return {
    operation: plan.operation || plan.intent || null,
    metric: plan.metric ? plan.metric.name : null,
    aggregation: plan.metric ? plan.metric.aggregation || null : null,
    dimensions: Array.isArray(plan.dimensions) ? plan.dimensions.map((d) => `${d.tableName}[${d.columnName}]`) : [],
    filters: Array.isArray(plan.filters) ? plan.filters.map((f) => `${f.columnName} ${f.operator} ${f.value}`) : [],
    dateContext: plan.dateContext
      ? {
          dateRole: plan.dateContext.dateRole || null,
          granularity: plan.dateContext.granularity || null,
          relativePeriod: plan.dateContext.relativePeriod || null
        }
      : null,
    comparisonBaseline: plan.comparison ? plan.comparison.baseline || null : null,
    outputShape: plan.outputShape ? plan.outputShape.kind : null,
    explanation: plan.explanation || null
  };
}

module.exports = {
  SUPPORTED_AGGREGATIONS,
  SUPPORTED_FILTER_OPERATORS,
  MAX_RESULT_LIMIT,
  buildDaxPlan,
  validateDaxPlan,
  validateDaxAgainstPlan,
  buildBoundedPlanContext,
  formatDaxPlanForPrompt,
  summarizeDaxPlanForUi
};
