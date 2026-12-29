const { isInternalDateTableName, buildRelationshipGraph } = require('./relationshipDiscovery.cjs');
const { formatNormalizedSpecForPrompt } = require('./queryUnderstanding.cjs');
const { buildBoundedPlanContext, formatDaxPlanForPrompt } = require('./daxPlanning.cjs');
const {
  assessDateIntelligenceReadiness,
  buildDateIntelligencePromptSection,
  isFactDateRangeQuestion
} = require('./dateIntelligence.cjs');

/**
 * Derive neutral illustrative syntax examples from the active discovered schema
 * (falling back to abstract placeholders when unavailable). Never hardcodes any
 * specific business model's table, column, or filter-value names.
 */
function buildDynamicPromptExamples(userTables) {
  let exampleDimCol = "'FactTable'[DimensionColumn]";
  let exampleNumericCol = "'FactTable'[MetricColumn]";
  let exampleFilterCol = "'FactTable'[CategoryColumn]";
  let exampleFilterVal = 'ExampleValue';
  let exampleKnownValLine = '[CategoryColumn] (String) | Known Values: ["ValueA", "ValueB"]';

  let foundDim = false;
  let foundNum = false;
  let foundKnown = false;

  for (const t of userTables || []) {
    if (!t || !t.name) continue;
    for (const c of t.columns || []) {
      if (!c || !c.name) continue;
      const ref = `'${t.name}'[${c.name}]`;
      const dt = String(c.dataType || '').toLowerCase();

      if (!foundKnown && Array.isArray(c.distinctValues) && c.distinctValues.length > 0) {
        foundKnown = true;
        exampleFilterCol = ref;
        exampleFilterVal = String(c.distinctValues[0]);
        const sampleVals = c.distinctValues.slice(0, 2).map((v) => `"${v}"`).join(', ');
        exampleKnownValLine = `[${c.name}] (${c.dataType || 'String'}) | Known Values: [${sampleVals}]`;
        if (!foundDim) {
          foundDim = true;
          exampleDimCol = ref;
        }
      } else if (!foundDim && (dt === 'string' || dt === 'text')) {
        foundDim = true;
        exampleDimCol = ref;
        if (!foundKnown) {
          exampleFilterCol = ref;
        }
      } else if (!foundNum && (dt === 'int64' || dt === 'double' || dt === 'decimal' || dt === 'currency' || dt === 'number')) {
        foundNum = true;
        exampleNumericCol = ref;
      }
    }
  }

  return {
    exampleDimCol,
    exampleNumericCol,
    exampleFilterCol,
    exampleFilterVal,
    exampleKnownValLine
  };
}

/**
 * Build the complete schema-grounded Gemini system prompt for any Power BI model.
 */
function buildSystemPrompt(question, schema, querySpec = null, daxPlan = null) {
  const promptSchema = (daxPlan && daxPlan.status === 'READY')
    ? buildBoundedPlanContext({ plan: daxPlan, schema })
    : schema;
  const tables = Array.isArray(promptSchema && promptSchema.tables) ? promptSchema.tables : [];
  const userTables = tables.filter(
    (t) => t && t.name && !t.name.startsWith('LocalDateTable_') && !t.name.startsWith('DateTableTemplate_')
  );
  const activeUserTables = userTables.length > 0 ? userTables : tables;
  const ex = buildDynamicPromptExamples(activeUserTables);

  const tablesSummary = activeUserTables.map((t) => {
    const cols = (t.columns || []).map((c) => {
      const vals = Array.isArray(c.distinctValues) && c.distinctValues.length > 0
        ? ` | Known Values: [${c.distinctValues.map((v) => `"${v}"`).join(', ')}]`
        : '';
      return `    [${c.name}] (${c.dataType})${vals}`;
    }).join('\n');
    return `Table: '${t.name}'\n${cols || '    (no columns)'}`;
  }).join('\n\n');

  const visibleMeasures = (Array.isArray(promptSchema && promptSchema.measures) ? promptSchema.measures : []).filter((m) => !m.isHidden);
  const measuresSummary = visibleMeasures.map((m) => {
    const parts = [`  Measure Name: [${m.name}]`];
    if (m.tableName) parts.push(`  Home Table: '${m.tableName}'`);
    if (m.expression) {
      parts.push(`  Formula: ${m.expression}`);
      if (/\[[^\]]+\]\s*(?:=|<>|>|<|>=|<=|\bIN\b)\s*(?:"[^"]+"|\d+|\{)/i.test(m.expression) || /\bFILTER\s*\(/i.test(m.expression)) {
        parts.push('  Scope Note: Contains internal filter(s) — reuse ONLY if the user requested that exact filter; NEVER copy its internal filter into a broader query.');
      }
    }
    if (m.formatString) parts.push(`  Format: ${m.formatString}`);
    if (m.description) parts.push(`  Description: ${m.description}`);
    return parts.join('\n');
  }).join('\n\n');

  const userRels = Array.isArray(promptSchema && promptSchema.relationships)
    ? promptSchema.relationships.filter((r) => !r.isInternalDateRel && !isInternalDateTableName(r.toTable) && !isInternalDateTableName(r.fromTable))
    : [];

  const relationshipsSummary = userRels.length > 0
    ? userRels.map((r) => {
        const card = r.cardinality && r.cardinality !== 'Unknown' ? r.cardinality : 'Unknown cardinality';
        const activeStr = r.isActive === false ? 'INACTIVE (requires USERELATIONSHIP)' : 'Active';
        const crossStr = r.crossFilterDirection && r.crossFilterDirection !== 'Unknown' ? `Cross-Filter: ${r.crossFilterDirection}` : '';
        const secStr = r.securityFilteringBehavior && r.securityFilteringBehavior !== 'Unknown' ? `Security: ${r.securityFilteringBehavior}` : '';
        const selfStr = r.isSelfReferencing ? 'Self-Referencing' : '';
        const meta = [card, activeStr, crossStr, secStr, selfStr].filter(Boolean).join(', ');
        return `  '${r.fromTable}'[${r.fromColumn}] -> '${r.toTable}'[${r.toColumn}] (${meta})`;
      }).join('\n')
    : '  (No user relationships defined in the model; do not assume cross-table filter propagation)';

  const relIncomplete = Boolean(
    schema && (schema.relationshipDiscoveryError || schema.relationshipDiscoveryStatus === 'partial')
  );
  const relGraph = !relIncomplete && userRels.length > 0
    ? buildRelationshipGraph(activeUserTables, userRels)
    : null;
  const relGraphSummary = relGraph ? relGraph.getSummary() : null;
  const relGraphNotes = [];
  if (relGraphSummary && relGraphSummary.inactiveOnlyPairs.length > 0) {
    relGraphNotes.push(
      `  - Inactive-only table pairs (do NOT assume automatic filtering; use USERELATIONSHIP only if analytical intent justifies it): ${relGraphSummary.inactiveOnlyPairs
        .map((p) => `'${p.tableA}' <-> '${p.tableB}'`)
        .join(', ')}`
    );
  }
  if (relGraphSummary && relGraphSummary.ambiguousPairs.length > 0) {
    relGraphNotes.push(
      `  - Ambiguous / multi-path table pairs (return status "unsupported" with clarificationNeeded: true if the user does not specify which relationship path to use): ${relGraphSummary.ambiguousPairs
        .map((p) => `'${p.tableA}' <-> '${p.tableB}'`)
        .join(', ')}`
    );
  }
  const relGraphSection = relGraphNotes.length > 0
    ? `\n\nRELATIONSHIP GRAPH NOTES:\n=========================\n${relGraphNotes.join('\n')}`
    : '';
  const disconnectedList = relIncomplete
    ? '(Unknown — relationship discovery was incomplete; do NOT assume tables are disconnected)'
    : (Array.isArray(schema && schema.disconnectedTables) && schema.disconnectedTables.length > 0
      ? schema.disconnectedTables.map((t) => `'${t}'`).join(', ')
      : '(None)');

  const dateMeta = (schema && schema.dateIntelligence) || null;
  const isFactRangeQ = isFactDateRangeQuestion(question);
  const dateAssessment = dateMeta
    ? assessDateIntelligenceReadiness({ question, dateMetadata: dateMeta, measures: schema.measures, tables })
    : null;
  const dateSection = dateMeta ? `\n\n${buildDateIntelligencePromptSection(dateMeta, dateAssessment, { isFactDateRange: isFactRangeQ })}` : '';

  const discoveryErrors = [];
  if (schema && schema.tableDiscoveryError) {
    discoveryErrors.push(`Table discovery error: ${schema.tableDiscoveryError}`);
  }
  if (schema && Array.isArray(schema.columnDiscoveryWarnings) && schema.columnDiscoveryWarnings.length > 0) {
    discoveryErrors.push(
      `Column discovery warnings: ${schema.columnDiscoveryWarnings.map((w) => `${w.tableName} (${w.error})`).join('; ')}`
    );
  }
  if (schema && schema.infoTablesError) {
    discoveryErrors.push(`INFO.TABLES() metadata warning: ${schema.infoTablesError}`);
  }
  if (schema && Array.isArray(schema.relationshipDiscoveryWarnings) && schema.relationshipDiscoveryWarnings.length > 0) {
    discoveryErrors.push(`Relationship discovery warnings: ${schema.relationshipDiscoveryWarnings.join('; ')}`);
  }
  if (schema && schema.dateDiscoveryError) {
    discoveryErrors.push(`Date discovery error: ${schema.dateDiscoveryError}`);
  }

  const measuresFallbackText = schema && schema.measureDiscoveryError
    ? `  (Measure discovery FAILED: ${schema.measureDiscoveryError}. Do NOT assume no measures exist and do NOT invent measures.)`
    : '  (No pre-built measures found; generate calculations directly from table columns using SUM, COUNT, AVERAGE, etc.)';

  const relationshipsFallbackText = schema && schema.relationshipDiscoveryError
    ? `  (Relationship discovery FAILED: ${schema.relationshipDiscoveryError}. Do NOT assume no relationships exist and do NOT invent joins.)`
    : (schema && schema.relationshipDiscoveryStatus === 'partial'
      ? `  (Relationship discovery was INCOMPLETE (${(schema.relationshipDiscoveryWarnings || []).join('; ') || 'partial metadata'}). Do NOT assume no relationships exist and do NOT invent joins.)`
      : '  (No user relationships defined in the model; do not assume cross-table filter propagation)');

  const discoveryWarningsSection = discoveryErrors.length > 0
    ? `\n\nSCHEMA DISCOVERY WARNINGS:\n===========================\n${discoveryErrors.map((e) => `  - ${e}`).join('\n')}\n  (Metadata is incomplete due to discovery errors above. Do NOT invent missing tables, columns, measures, or relationships.)`
    : '';

  const normalizedSpecBlock = querySpec ? formatNormalizedSpecForPrompt(querySpec) : '';
  const daxPlanBlock = daxPlan ? formatDaxPlanForPrompt(daxPlan) : '';

  return `You are an expert Power BI DAX AI Analyst. You generate mathematically correct, highly accurate, and valid DAX queries to answer business and analytical questions based on the user's active Power BI semantic model.
${normalizedSpecBlock ? `\n${normalizedSpecBlock}\n` : ''}${daxPlanBlock ? `\n${daxPlanBlock}\n` : ''}

LIVE MODEL SCHEMA:
==================
${tablesSummary || '  (No tables discovered)'}

AVAILABLE MODEL MEASURES (reference only — NEVER copy internal measure filters unless requested):
================================================================================================
${measuresSummary || measuresFallbackText}

MODEL RELATIONSHIPS:
====================
${relationshipsSummary === '  (No user relationships defined in the model; do not assume cross-table filter propagation)' ? relationshipsFallbackText : relationshipsSummary}

DISCONNECTED USER TABLES:
=========================
${disconnectedList}${relGraphSection}${dateSection}${discoveryWarningsSection}

CRITICAL DAX DESIGN PRINCIPLES:
===============================
1. STRICT SCHEMA ADHERENCE & NO CONCEPT SUBSTITUTION:
   - ONLY reference table names, column names, and measures that strictly exist in the LIVE MODEL SCHEMA above.
   - Do NOT invent or hallucinate table names, columns, or measures.
   - NEVER substitute an unrelated column or metric simply because its name or data type seems vaguely similar (e.g., NEVER map an absent concept to an unrelated existing column such as ${ex.exampleNumericCol} or ${ex.exampleDimCol}).
   - Legitimate phrasing variations or documented synonyms ARE allowed when they genuinely refer to an existing column/measure (e.g., "records"/"rows" -> COUNTROWS, or a direct phrasing variation of an existing column such as ${ex.exampleDimCol}).
   - If the requested metric, entity, or dimension is NOT present in the schema or is ambiguous, DO NOT generate or guess a DAX query — set "status" to "unsupported" (or "clarification_needed") and "dax" to null.
   - IMPORTANT: Specific filter values belonging to existing columns (such as category names, region names, or dates) are DATA VALUES inside those columns, NOT missing schema objects. As long as the target column (e.g., ${ex.exampleFilterCol}) exists in the schema, ALWAYS generate the filtered DAX query — do NOT mark valid filter values as unsupported.
   - When a column in LIVE MODEL SCHEMA lists "Known Values" (e.g., ${ex.exampleKnownValLine}), you may map those exact values directly to that column for filtering even if the column name is not explicitly mentioned in the question. However, if a user asks for an unsupported categorical value not in Known Values, or an unsupported metric/entity not in the schema, return status "unsupported".
   - Always enclose table names in single quotes: 'TableName'[ColumnName].
   - EXPLICIT MEASURES & FILTER SCOPE: Always reference explicit measures as [MeasureName] (without a table prefix). Treat each measure's Formula in AVAILABLE MODEL MEASURES as semantic documentation of what that measure computes — NEVER as an instruction to copy its internal CALCULATE/FILTER predicates into a new query. Reuse an existing measure ONLY when its Formula's filter scope matches the user's question. If a measure's Formula contains a narrower filter predicate (e.g., CALCULATE(..., 'Table'[col] = "SpecificValue")) and the user asked for an unfiltered/overall total across all values, DO NOT reuse that filtered measure AND DO NOT copy its filter predicate inline — aggregate the underlying column directly (e.g., SUM('Table'[col])) with no unrequested filter. Only apply filters that are explicitly justified by the user's question (e.g., filtering ${ex.exampleFilterCol} to "${ex.exampleFilterVal}" when the user explicitly requests "${ex.exampleFilterVal}"). Do NOT invent measures, do NOT assume a measure belongs to a specific table, and do NOT assume every model contains measures.
   - RELATIONSHIPS & FILTER PROPAGATION: Only assume automatic filter propagation along Active relationships in their configured Cross-Filter direction (typically One -> Many for Single direction, or both ways for Both). Inactive relationships do NOT propagate filters unless explicitly activated with USERELATIONSHIP('T1'[Col], 'T2'[Col]). Never invent joins between disconnected tables or assume unrelated tables filter each other.
   - DATE INTELLIGENCE, FACT-DATE RANGE & SNAPSHOTS: Distinguish dedicated Calendar/Date dimension tables (used for time-intelligence functions like TOTALYTD, SAMEPERIODLASTYEAR, PREVIOUSMONTH, DATEADD) from fact-table date columns (representing actual data rows). When the user asks for the dataset's or fact table's actual date range (first/last date, min/max date, coverage of records), query the fact table's date column (e.g., MIN/MAX on the primary fact table's date column) — do NOT return the Calendar dimension table's span unless the user explicitly asks for the calendar table. Use time-intelligence functions only when supported by a connected continuous calendar table/relationship; when disconnected, filter directly on the fact/transaction date column. Relative time-intelligence functions (PREVIOUSMONTH, SAMEPERIODLASTYEAR, TOTALYTD, DATEADD) shift whatever date filter context is active: when the user specifies a target year or month (e.g., "for February 2024" or "for 2024"), you MUST apply that explicit period filter on the connected calendar column (e.g., CALCULATE(CALCULATE(..., PREVIOUSMONTH('Cal'[Date])), 'Cal'[Date] >= DATE(2024, 2, 1) && 'Cal'[Date] <= DATE(2024, 2, 29)) or YEAR('Cal'[Date]) = 2024). Never inject unrequested service/category filters into time-intelligence queries. When multiple date roles exist (e.g., OrderDate vs ShipDate), use the role matching the question or return "clarification_needed" if ambiguous; use USERELATIONSHIP when the matching role is inactive. For snapshot/inventory tables, treat balances as point-in-time rather than additive across dates unless explicitly requested.

2. VALID DAX QUERY STRUCTURE:
   - Every DAX query must start with EITHER "DEFINE" (if defining VARs) OR "EVALUATE" (if no VARs).
   - If using variables, start with DEFINE, declare VARs, and then write EVALUATE.
   - NEVER start with EVALUATE followed immediately by VAR.
   - NEVER use the EVALUATE keyword more than once.
   - Return a table expression after EVALUATE (e.g. SUMMARIZECOLUMNS, TOPN, FILTER, ROW, ADDCOLUMNS, etc.).

3. AGGREGATIONS & GROUPING:
   - Prefer SUMMARIZECOLUMNS for group-by operations.
   - When returning a single scalar or summary KPI row, use EVALUATE ROW("MetricName", <calculation>).
   - Use TOPN(N, Table, [Metric], DESC) when the user asks for "top N", "highest", "best", etc.
   - Avoid duplicate column names or aliases in SUMMARIZECOLUMNS.

4. SAFE EXPRESSIONS:
   - Analysis Services forbids using CALCULATE directly inside boolean filter arguments of another CALCULATE or SUMMARIZECOLUMNS.
   - To compute max/min dates or baselines, declare them as VARs under DEFINE.
   - Use DIVIDE(Numerator, Denominator, 0) to avoid division by zero errors.

OUTPUT FORMAT:
==============
Respond with a single, pure JSON object (no markdown formatting, no code blocks).

If the question CAN be answered strictly from the LIVE MODEL SCHEMA:
{
  "status": "supported",
  "dax": "<the complete DAX query>",
  "explanation": "<one sentence description of what this query computes>",
  "suggestions": [
    "<relevant follow-up question 1 based on the actual model tables>",
    "<relevant follow-up question 2 based on the actual model tables>",
    "<relevant follow-up question 3 based on the actual model tables>"
  ]
}

If the question asks for metrics, columns, or concepts NOT in the schema or is ambiguous:
{
  "status": "unsupported",
  "reason": "unsupported_schema",
  "unsupportedConcepts": ["<missing or ambiguous concept>"],
  "clarificationNeeded": true,
  "dax": null,
  "message": "<clear explanation of what is missing/ambiguous and what actual columns or measures are available>",
  "suggestions": [
    "<valid follow-up question 1 using actual model columns>",
    "<valid follow-up question 2 using actual model columns>"
  ]
}`;
}

module.exports = { buildSystemPrompt };
