/**
 * Multi-Table Record-Count Discovery for Ambiguous Table References.
 *
 * Handles questions like "How many records are in the main table?" when a
 * semantic model has multiple visible user tables and no unique primary table
 * is established. Never hardcodes model-specific table names, never assumes
 * the largest table is primary, and never combines unrelated table counts.
 */

const { isInternalDateTableName } = require('./relationshipDiscovery.cjs');

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeDaxTableName(name) {
  return String(name || '').replace(/'/g, "''");
}

function isRecordCountIntent(question) {
  const q = String(question || '').toLowerCase();
  return /\b(how many (?:records|rows)|(?:record|row)\s+count|number of (?:records|rows)|total (?:records|rows)|count of (?:records|rows))\b/i.test(q);
}

function hasAmbiguousTableReference(question) {
  const q = String(question || '').toLowerCase();
  return /\b(main\s+table|primary\s+table|core\s+table|fact\s+table|default\s+table|the\s+table|the\s+dataset|this\s+model)\b/i.test(q);
}

/**
 * Determine whether the question is an ambiguous multi-table record-count request
 * (i.e., asks for record count with an ambiguous table phrase and does NOT name
 * a specific table or column).
 */
function detectAmbiguousRecordCountRequest(question, schema) {
  if (!isRecordCountIntent(question) || !hasAmbiguousTableReference(question)) {
    return { matched: false };
  }

  const qLower = String(question || '').toLowerCase();
  const tables = Array.isArray(schema && schema.tables) ? schema.tables : [];

  for (const t of tables) {
    if (!t || !t.name || isInternalDateTableName(t.name)) continue;
    if (new RegExp(`\\b${escapeRegex(t.name.toLowerCase())}\\b`, 'i').test(qLower)) {
      return { matched: false, explicitTable: t.name };
    }
    for (const c of t.columns || []) {
      if (!c || !c.name) continue;
      if (new RegExp(`\\b${escapeRegex(c.name.toLowerCase())}\\b`, 'i').test(qLower)) {
        return { matched: false, explicitColumn: `'${t.name}'[${c.name}]` };
      }
    }
  }

  return { matched: true };
}

/**
 * Discover all visible, queryable user tables and transparently list excluded hidden/system tables.
 */
function discoverQueryableUserTables(schema) {
  const tables = Array.isArray(schema && schema.tables) ? schema.tables : [];
  const queryableTables = [];
  const excludedTables = [];

  for (const t of tables) {
    if (!t || !t.name) continue;
    if (isInternalDateTableName(t.name)) {
      excludedTables.push({ name: t.name, reason: 'internal_date_table' });
      continue;
    }
    if (t.isHidden === true) {
      excludedTables.push({ name: t.name, reason: 'hidden_table' });
      continue;
    }
    queryableTables.push(t);
  }

  return { queryableTables, excludedTables };
}

/**
 * Generate, validate through the pre-execution gate, and execute per-table
 * COUNTROWS queries without combining unrelated table counts.
 */
async function executeMultiTableRecordCounts({
  question,
  schema,
  executeDaxFn,
  validators: { validateAskGrounding, validateIntentToSchemaGrounding, evaluatePreExecutionGate }
}) {
  const { queryableTables, excludedTables } = discoverQueryableUserTables(schema);

  if (queryableTables.length === 0) {
    const excludedNote = excludedTables.length > 0
      ? ` Excluded hidden/system tables: ${excludedTables.map((e) => `${e.name} (${e.reason})`).join(', ')}.`
      : '';
    return {
      blocked: true,
      response: {
        allowed: false,
        status: 'unsupported',
        reason: 'no_queryable_tables',
        unsupportedConcepts: [],
        clarificationNeeded: true,
        message: `No visible, queryable user tables were found in the active semantic model.${excludedNote}`,
        explanation: `No visible, queryable user tables were found in the active semantic model.${excludedNote}`,
        suggestions: [],
        dax: ''
      },
      queryResult: null,
      multiTableDiscovery: { queryableTables: [], excludedTables, results: [] }
    };
  }

  const startMs = Date.now();
  const tableResults = [];
  const executedDaxQueries = [];

  for (const tbl of queryableTables) {
    const safeTbl = escapeDaxTableName(tbl.name);
    const dax = `EVALUATE ROW("RecordCount", COUNTROWS('${safeTbl}'))`;

    const tableScopedQuestion = `Count rows in ${tbl.name}`;
    const grounding = validateAskGrounding({
      question: tableScopedQuestion,
      llmResult: { status: 'supported', dax },
      schema
    });
    const intentGrounding = grounding.allowed
      ? validateIntentToSchemaGrounding({ question: tableScopedQuestion, dax, schema })
      : null;
    const gate = evaluatePreExecutionGate({ grounding, intentGrounding });

    if (!gate.allowed) {
      tableResults.push({
        TableName: tbl.name,
        RecordCount: null,
        ExecutionStatus: 'blocked',
        Error: gate.reason || 'Blocked by pre-execution gate'
      });
      continue;
    }

    executedDaxQueries.push(dax);
    try {
      const res = await executeDaxFn(dax);
      const firstRow = res && Array.isArray(res.rows) && res.rows[0] ? res.rows[0] : null;
      const rawVal = firstRow
        ? (firstRow.RecordCount !== undefined ? firstRow.RecordCount : Object.values(firstRow)[0])
        : 0;
      const recordCount = rawVal === null || rawVal === undefined ? 0 : Number(rawVal);

      tableResults.push({
        TableName: tbl.name,
        RecordCount: Number.isFinite(recordCount) ? recordCount : 0,
        ExecutionStatus: 'success',
        Error: null
      });
    } catch (err) {
      tableResults.push({
        TableName: tbl.name,
        RecordCount: null,
        ExecutionStatus: 'failed',
        Error: err && err.message ? err.message : String(err)
      });
    }
  }

  const excludedNote = excludedTables.length > 0
    ? ` Excluded ${excludedTables.length} hidden/system table(s): ${excludedTables.map((e) => e.name).join(', ')}.`
    : '';

  const explanation =
    `No single table is designated as the "main table" for "${question}". ` +
    `Discovered ${queryableTables.length} visible user table(s) and executed individual COUNTROWS queries for each.` +
    excludedNote +
    ' Note: Record counts reflect row volume per table and do not by themselves establish which table is the primary business table.';

  const anySuccess = tableResults.some((r) => r.ExecutionStatus === 'success');

  return {
    blocked: false,
    daxFailed: !anySuccess,
    ...(anySuccess ? {} : { error: 'All per-table COUNTROWS queries failed or were blocked.' }),
    response: {
      allowed: true,
      status: 'supported',
      reason: null,
      unsupportedConcepts: [],
      clarificationNeeded: false,
      dax: executedDaxQueries.join('\n\n'),
      explanation,
      suggestions: queryableTables.slice(0, 3).map((t) => `Show summary metrics for '${t.name}'`)
    },
    queryResult: {
      columns: ['TableName', 'RecordCount', 'ExecutionStatus', 'Error'],
      rows: tableResults,
      executionTimeMs: Date.now() - startMs
    },
    multiTableDiscovery: {
      queryableTables: queryableTables.map((t) => t.name),
      excludedTables,
      results: tableResults
    }
  };
}

module.exports = {
  isRecordCountIntent,
  hasAmbiguousTableReference,
  detectAmbiguousRecordCountRequest,
  discoverQueryableUserTables,
  executeMultiTableRecordCounts
};
