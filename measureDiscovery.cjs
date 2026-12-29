/**
 * Generic Dynamic Measure Discovery for Power BI Modeling MCP.
 *
 * Works across any Power BI semantic model (0, 1, or many explicit measures
 * across arbitrary home tables). Never hardcodes model-specific table or
 * measure names.
 */

function parseMcpToolJson(toolResult, toolName) {
  if (!toolResult) {
    throw new Error(`${toolName} returned empty response`);
  }
  const text = toolResult.content && toolResult.content[0] && toolResult.content[0].text;
  if (!text) {
    if (toolResult.isError) {
      throw new Error(`${toolName} failed with empty error payload`);
    }
    throw new Error(`${toolName} returned no text content`);
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch (parseErr) {
    if (toolResult.isError) {
      throw new Error(`${toolName} error: ${text}`, { cause: parseErr });
    }
    throw new Error(`${toolName} returned invalid JSON: ${text.slice(0, 200)}`, { cause: parseErr });
  }

  if (toolResult.isError || (payload && payload.success === false)) {
    const errMsg =
      (payload && (payload.errorMessage || payload.error || payload.message)) ||
      `${toolName} reported failure`;
    throw new Error(errMsg);
  }

  return payload;
}

function extractTableListItems(payload, toolName = 'table_operations(List)') {
  if (!payload || typeof payload !== 'object') {
    throw new Error(`${toolName} returned unexpected response shape: expected object or array`);
  }
  if (Array.isArray(payload)) return payload;
  if (payload.data !== undefined) {
    if (!Array.isArray(payload.data)) {
      throw new Error(`${toolName} returned unexpected response shape: "data" must be an array`);
    }
    return payload.data;
  }
  if (payload.tables !== undefined) {
    if (!Array.isArray(payload.tables)) {
      throw new Error(`${toolName} returned unexpected response shape: "tables" must be an array`);
    }
    return payload.tables;
  }
  throw new Error(`${toolName} returned unexpected response shape: missing "data" or "tables" array`);
}

function extractColumnListItems(payload, toolName = 'column_operations(List)') {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error(`${toolName} returned unexpected response shape: expected object`);
  }
  if (payload.data !== undefined) {
    if (!Array.isArray(payload.data)) {
      throw new Error(`${toolName} returned unexpected response shape: "data" must be an array`);
    }
    if (payload.data.length === 0) {
      throw new Error(`${toolName} returned unexpected response shape: "data" array is empty (missing table object with "columns")`);
    }
    const first = payload.data[0];
    if (!first || typeof first !== 'object' || !Array.isArray(first.columns)) {
      throw new Error(`${toolName} returned unexpected response shape: missing "columns" array in data[0]`);
    }
    return first.columns;
  }
  if (payload.columns !== undefined) {
    if (!Array.isArray(payload.columns)) {
      throw new Error(`${toolName} returned unexpected response shape: "columns" must be an array`);
    }
    return payload.columns;
  }
  throw new Error(`${toolName} returned unexpected response shape: missing "data" or "columns" array`);
}

function extractMeasureListItems(payload, toolName = 'measure_operations(List)') {
  if (!payload || typeof payload !== 'object') {
    throw new Error(`${toolName} returned unexpected response shape: expected object or array`);
  }
  if (Array.isArray(payload)) return payload;
  if (payload.data !== undefined) {
    if (!Array.isArray(payload.data)) {
      throw new Error(`${toolName} returned unexpected response shape: "data" must be an array`);
    }
    if (payload.data.length === 0) return [];
    const first = payload.data[0];
    if (first && first.measures !== undefined) {
      if (!Array.isArray(first.measures)) {
        throw new Error(`${toolName} returned unexpected response shape: "data[0].measures" must be an array`);
      }
      return first.measures;
    }
    if (first && first.items !== undefined) {
      if (!Array.isArray(first.items)) {
        throw new Error(`${toolName} returned unexpected response shape: "data[0].items" must be an array`);
      }
      return first.items;
    }
    return payload.data;
  }
  if (payload.measures !== undefined) {
    if (!Array.isArray(payload.measures)) {
      throw new Error(`${toolName} returned unexpected response shape: "measures" must be an array`);
    }
    return payload.measures;
  }
  if (payload.items !== undefined) {
    if (!Array.isArray(payload.items)) {
      throw new Error(`${toolName} returned unexpected response shape: "items" must be an array`);
    }
    return payload.items;
  }
  throw new Error(`${toolName} returned unexpected response shape: missing "data", "measures", or "items" array`);
}

/**
 * Resolve INFO.TABLES() rows from explicit shared state, legacy array, or standalone DAX call.
 * Distinguishes: not_supplied vs success (with rows or empty) vs failed (no downstream retry).
 */
async function resolveSharedInfoTables({ infoTablesState = null, infoTablesRows = null, executeDaxFn } = {}) {
  if (infoTablesState && typeof infoTablesState === 'object') {
    if (infoTablesState.status === 'failed') {
      return {
        status: 'failed',
        rows: [],
        error: infoTablesState.error || 'Shared INFO.TABLES() lookup failed'
      };
    }
    if (infoTablesState.status === 'success') {
      if (!Array.isArray(infoTablesState.rows)) {
        return { status: 'failed', rows: [], error: 'Shared INFO.TABLES() state marked success without rows array' };
      }
      return { status: 'success', rows: infoTablesState.rows, error: null };
    }
    // status === 'not_supplied' falls through to standalone lookup
  } else if (Array.isArray(infoTablesRows)) {
    return { status: 'success', rows: infoTablesRows, error: null };
  }

  if (typeof executeDaxFn !== 'function') {
    return { status: 'not_supplied', rows: [], error: null };
  }

  try {
    const res = await executeDaxFn('EVALUATE INFO.TABLES()');
    if (!res || !Array.isArray(res.rows)) {
      return { status: 'failed', rows: [], error: 'INFO.TABLES() returned invalid rows' };
    }
    return { status: 'success', rows: res.rows, error: null };
  } catch (err) {
    return { status: 'failed', rows: [], error: err && err.message ? err.message : String(err) };
  }
}

/**
 * Dynamically discover explicit measures and their metadata from a live Power BI model.
 *
 * @param {object} deps
 * @param {(toolName: string, args: object) => Promise<object>} deps.callToolFn
 * @param {(dax: string) => Promise<{ rows: object[] }>} deps.executeDaxFn
 * @param {object[]|null} [deps.infoTablesRows] Optional pre-fetched INFO.TABLES() rows
 * @returns {Promise<{ measures: object[], warnings: string[] }>}
 */
async function discoverMeasuresFromModel({ callToolFn, executeDaxFn, infoTablesRows = null, infoTablesState = null }) {
  const warnings = [];
  let listItems = [];
  let listSucceeded = false;

  // 1. List all measures via MCP measure_operations without tableName
  try {
    const measResult = await callToolFn('measure_operations', {
      request: { operation: 'List' }
    });
    const measPayload = parseMcpToolJson(measResult, 'measure_operations(List)');
    listItems = extractMeasureListItems(measPayload);
    listSucceeded = true;
  } catch (err) {
    warnings.push(`measure_operations(List) failed: ${err.message}`);
  }

  // If List succeeded and confirmed 0 measures exist, return empty immediately
  if (listSucceeded && listItems.length === 0) {
    return { measures: [], warnings };
  }

  // 2. Retrieve full measure metadata via read-only INFO.MEASURES() + INFO.TABLES() (reusing shared infoTablesRows if provided)
  const infoByName = new Map();
  let infoSucceeded = false;
  if (typeof executeDaxFn === 'function') {
    try {
      const [measDaxRes, tblState] = await Promise.all([
        executeDaxFn('EVALUATE INFO.MEASURES()'),
        resolveSharedInfoTables({ infoTablesState, infoTablesRows, executeDaxFn })
      ]);

      if (tblState.status === 'failed') {
        warnings.push(`INFO.TABLES() lookup failed during measure discovery: ${tblState.error}`);
      }

      const tableNameById = new Map();
      for (const t of tblState.rows || []) {
        if (t && t.ID !== undefined && t.Name) {
          tableNameById.set(t.ID, String(t.Name));
        }
      }

      for (const m of (measDaxRes && measDaxRes.rows) || []) {
        const name = m && (m.Name || m.name);
        if (!name) continue;
        infoByName.set(String(name).toLowerCase(), {
          name: String(name),
          tableName: tableNameById.get(m.TableID) || (m.tableName ? String(m.tableName) : ''),
          expression: m.Expression ? String(m.Expression).trim() : '',
          formatString: m.FormatString ? String(m.FormatString) : null,
          description: m.Description ? String(m.Description) : '',
          isHidden: Boolean(m.IsHidden)
        });
      }
      infoSucceeded = true;
    } catch (infoErr) {
      warnings.push(`INFO.MEASURES() metadata lookup failed: ${infoErr.message}`);
    }
  }

  if (!listSucceeded && !infoSucceeded) {
    throw new Error(warnings.join('; ') || 'Unable to discover measures');
  }

  // 3. Merge List results with INFO.MEASURES() metadata (preserving all discovered measures)
  const merged = [];
  const seen = new Set();

  for (const item of listItems) {
    const rawName = item && (item.name || item.Name);
    if (!rawName) continue;
    const key = String(rawName).toLowerCase();
    seen.add(key);
    const info = infoByName.get(key);
    merged.push({
      name: info ? info.name : String(rawName),
      tableName: (info && info.tableName) || item.tableName || '',
      expression: (info && info.expression) || (item.expression ? String(item.expression).trim() : ''),
      formatString: (info && info.formatString) || item.formatString || null,
      description: (info && info.description) || item.description || '',
      isHidden: info ? info.isHidden : Boolean(item.isHidden)
    });
  }

  // Include any measures from INFO.MEASURES() if List failed or returned partial results
  for (const [key, info] of infoByName.entries()) {
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(info);
    }
  }

  return { measures: merged, warnings };
}

module.exports = {
  parseMcpToolJson,
  extractTableListItems,
  extractColumnListItems,
  extractMeasureListItems,
  resolveSharedInfoTables,
  discoverMeasuresFromModel
};
