/**
 * Generic Dynamic Relationship Discovery for Power BI Modeling MCP.
 *
 * Works across any Power BI semantic model (0, 1, or many relationships;
 * active/inactive; one-to-many/many-to-many; single/bidirectional; disconnected
 * tables). Never hardcodes model-specific table or relationship names.
 */

const { parseMcpToolJson, resolveSharedInfoTables } = require('./measureDiscovery.cjs');

function isInternalDateTableName(name) {
  const s = String(name || '');
  return s.startsWith('LocalDateTable_') || s.startsWith('DateTableTemplate_');
}

function normalizeCardinalitySide(val) {
  if (val === 1 || String(val).toLowerCase() === 'one') return 'One';
  if (val === 2 || String(val).toLowerCase() === 'many') return 'Many';
  return null;
}

function formatCardinality(fromSide, toSide) {
  if (fromSide && toSide) return `${fromSide}-to-${toSide}`;
  return 'Unknown';
}

function normalizeCrossFilter(val) {
  if (val === 1 || String(val).toLowerCase() === 'single' || String(val).toLowerCase() === 'onedirection') return 'Single';
  if (val === 2 || String(val).toLowerCase() === 'both' || String(val).toLowerCase() === 'bothdirections') return 'Both';
  return 'Unknown';
}

function normalizeSecurityFilter(val) {
  if (val === 1 || String(val).toLowerCase() === 'onedirection' || String(val).toLowerCase() === 'single') return 'OneDirection';
  if (val === 2 || String(val).toLowerCase() === 'bothdirections' || String(val).toLowerCase() === 'both') return 'BothDirections';
  return 'Unknown';
}

function extractRelationshipListItems(payload, toolName = 'relationship_operations(List)') {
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
  if (payload.relationships !== undefined) {
    if (!Array.isArray(payload.relationships)) {
      throw new Error(`${toolName} returned unexpected response shape: "relationships" must be an array`);
    }
    return payload.relationships;
  }
  throw new Error(`${toolName} returned unexpected response shape: missing "data" or "relationships" array`);
}

/**
 * Dynamically discover relationships and disconnected user tables.
 *
 * @param {object} deps
 * @param {(toolName: string, args: object, timeoutMs?: number) => Promise<object>} deps.callToolFn
 * @param {(dax: string) => Promise<{ rows: object[] }>} [deps.executeDaxFn]
 * @param {Array<{ name: string }>} [deps.tables]
 * @param {object[]|null} [deps.infoTablesRows] Optional pre-fetched INFO.TABLES() rows
 * @param {object|null} [deps.infoTablesState] Explicit shared INFO.TABLES() state
 * @returns {Promise<{ relationships: object[], userRelationships: object[], disconnectedUserTables: string[], disconnectedTablesKnown: boolean, status: string, operationStatus: object, warnings: string[] }>}
 */
async function discoverRelationshipsFromModel({ callToolFn, executeDaxFn, tables = [], infoTablesRows = null, infoTablesState = null }) {
  const warnings = [];
  let listItems = [];
  let relListStatus = 'failed';

  // 1. Call MCP relationship_operations(List) and inspect MCP error envelopes & response shape
  try {
    const relResult = await callToolFn(
      'relationship_operations',
      { request: { operation: 'List' } },
      4000
    );
    const relPayload = parseMcpToolJson(relResult, 'relationship_operations(List)');
    listItems = extractRelationshipListItems(relPayload, 'relationship_operations(List)');
    relListStatus = 'success';
  } catch (err) {
    warnings.push(`relationship_operations(List) failed: ${err.message}`);
  }

  // If List succeeded and confirmed 0 relationships exist, return cleanly
  if (relListStatus === 'success' && listItems.length === 0) {
    const userTables = (tables || []).filter((t) => t && t.name && !isInternalDateTableName(t.name));
    return {
      relationships: [],
      userRelationships: [],
      disconnectedUserTables: userTables.map((t) => t.name),
      disconnectedTablesKnown: true,
      status: 'complete',
      operationStatus: {
        relationshipOperations: 'success',
        infoRelationships: 'not_needed',
        infoTables: 'not_needed',
        infoColumns: 'not_needed'
      },
      warnings
    };
  }

  // 2. Enrich with INFO.RELATIONSHIPS(), INFO.TABLES(), INFO.COLUMNS() with explicit per-operation tracking
  const infoByKey = new Map();
  const infoList = [];
  let infoRelStatus = 'not_run';
  let infoTablesStatus = 'not_run';
  let infoColumnsStatus = 'not_run';
  let unresolvedEndpointCount = 0;
  let unresolvedColumnCount = 0;

  if (typeof executeDaxFn === 'function') {
    let infoRelRows = [];

    const relOutcome = await executeDaxFn('EVALUATE INFO.RELATIONSHIPS()')
      .then((res) => {
        if (!res || !Array.isArray(res.rows)) {
          return { ok: false, error: 'INFO.RELATIONSHIPS() returned invalid rows' };
        }
        return { ok: true, rows: res.rows };
      })
      .catch((err) => ({ ok: false, error: err && err.message ? err.message : String(err) }));

    if (relOutcome.ok) {
      infoRelStatus = 'success';
      infoRelRows = relOutcome.rows;
    } else {
      infoRelStatus = 'failed';
      warnings.push(`INFO.RELATIONSHIPS() metadata lookup failed: ${relOutcome.error}`);
    }

    if (infoRelStatus === 'success' && infoRelRows.length > 0) {
      let tblRows = [];
      let colRows = [];

      const [tblState, colOutcome] = await Promise.all([
        resolveSharedInfoTables({ infoTablesState, infoTablesRows, executeDaxFn }),
        executeDaxFn('EVALUATE INFO.COLUMNS()')
          .then((res) => {
            if (!res || !Array.isArray(res.rows)) {
              return { ok: false, error: 'INFO.COLUMNS() returned invalid rows' };
            }
            return { ok: true, rows: res.rows };
          })
          .catch((err) => ({ ok: false, error: err && err.message ? err.message : String(err) }))
      ]);

      if (tblState.status === 'success') {
        infoTablesStatus = 'success';
        tblRows = tblState.rows;
      } else if (tblState.status === 'failed') {
        infoTablesStatus = 'failed';
        warnings.push(`INFO.TABLES() metadata lookup failed: ${tblState.error}`);
      }

      if (colOutcome.ok) {
        infoColumnsStatus = 'success';
        colRows = colOutcome.rows;
      } else {
        infoColumnsStatus = 'failed';
        warnings.push(`INFO.COLUMNS() metadata lookup failed: ${colOutcome.error}`);
      }

      const tableById = new Map();
      for (const t of tblRows) {
        if (t && t.ID !== undefined && t.Name) {
          tableById.set(t.ID, String(t.Name));
        }
      }
      const colById = new Map();
      for (const c of colRows) {
        if (c && c.ID !== undefined) {
          colById.set(c.ID, String(c.ExplicitName || c.InferredName || c.ID));
        }
      }

      for (const r of infoRelRows) {
        const fromTable = tableById.get(r.FromTableID) || '';
        const fromColumn = colById.get(r.FromColumnID) || '';
        const toTable = tableById.get(r.ToTableID) || '';
        const toColumn = colById.get(r.ToColumnID) || '';
        if (!fromTable || !toTable) {
          unresolvedEndpointCount++;
          continue;
        }
        if (!fromColumn || !toColumn) {
          unresolvedColumnCount++;
        }

        const fromCard = normalizeCardinalitySide(r.FromCardinality);
        const toCard = normalizeCardinalitySide(r.ToCardinality);
        const entry = {
          name: r.Name || null,
          fromTable,
          fromColumn,
          toTable,
          toColumn,
          fromCardinality: fromCard,
          toCardinality: toCard,
          cardinality: formatCardinality(fromCard, toCard),
          isActive: r.IsActive !== false,
          crossFilterDirection: normalizeCrossFilter(r.CrossFilteringBehavior),
          securityFilteringBehavior: normalizeSecurityFilter(r.SecurityFilteringBehavior),
          isSelfReferencing: fromTable.toLowerCase() === toTable.toLowerCase(),
          isInternalDateRel: isInternalDateTableName(fromTable) || isInternalDateTableName(toTable)
        };
        const key = `${fromTable.toLowerCase()}|${fromColumn.toLowerCase()}|${toTable.toLowerCase()}|${toColumn.toLowerCase()}`;
        infoByKey.set(key, entry);
        infoList.push(entry);
      }

      if (unresolvedEndpointCount > 0) {
        warnings.push(
          `${unresolvedEndpointCount} relationship(s) from INFO.RELATIONSHIPS() could not resolve table endpoints because INFO.TABLES() metadata was unavailable`
        );
      }
      if (unresolvedColumnCount > 0) {
        warnings.push(
          `${unresolvedColumnCount} relationship(s) from INFO.RELATIONSHIPS() had unresolved column names because INFO.COLUMNS() metadata was unavailable`
        );
      }
    }
  }

  const infoUsable = infoRelStatus === 'success' && (infoList.length > 0 || unresolvedEndpointCount === 0);
  if (relListStatus === 'failed' && !infoUsable) {
    throw new Error(warnings.join('; ') || 'Unable to discover relationships');
  }

  // 3. Merge List items with INFO.RELATIONSHIPS() metadata
  const merged = [];
  const seen = new Set();

  for (const r of listItems) {
    if (!r || !r.fromTable || !r.toTable) continue;
    const fromTable = String(r.fromTable);
    const fromColumn = String(r.fromColumn || '');
    const toTable = String(r.toTable);
    const toColumn = String(r.toColumn || '');
    const key = `${fromTable.toLowerCase()}|${fromColumn.toLowerCase()}|${toTable.toLowerCase()}|${toColumn.toLowerCase()}`;
    seen.add(key);

    const info = infoByKey.get(key);
    const fromCard = (info && info.fromCardinality) || normalizeCardinalitySide(r.fromCardinality);
    const toCard = (info && info.toCardinality) || normalizeCardinalitySide(r.toCardinality);
    const crossFilter = (info && info.crossFilterDirection !== 'Unknown')
      ? info.crossFilterDirection
      : normalizeCrossFilter(r.crossFilteringBehavior || r.crossFilterDirection);
    const secFilter = (info && info.securityFilteringBehavior !== 'Unknown')
      ? info.securityFilteringBehavior
      : normalizeSecurityFilter(r.securityFilteringBehavior);

    merged.push({
      name: (info && info.name) || r.name || null,
      fromTable,
      fromColumn,
      toTable,
      toColumn,
      fromCardinality: fromCard,
      toCardinality: toCard,
      cardinality: formatCardinality(fromCard, toCard),
      isActive: info ? info.isActive : (r.isActive !== false),
      crossFilterDirection: crossFilter,
      securityFilteringBehavior: secFilter,
      isSelfReferencing: fromTable.toLowerCase() === toTable.toLowerCase(),
      isInternalDateRel: isInternalDateTableName(fromTable) || isInternalDateTableName(toTable)
    });
  }

  for (const [key, info] of infoByKey.entries()) {
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(info);
    }
  }

  const userRelationships = merged.filter((r) => !r.isInternalDateRel);
  const anyFailure =
    relListStatus === 'failed' ||
    infoRelStatus === 'failed' ||
    infoTablesStatus === 'failed' ||
    infoColumnsStatus === 'failed' ||
    unresolvedEndpointCount > 0 ||
    unresolvedColumnCount > 0;

  const status = anyFailure ? 'partial' : 'complete';
  const disconnectedTablesKnown = !anyFailure;

  let disconnectedUserTables = [];
  if (disconnectedTablesKnown) {
    const connected = new Set();
    for (const r of userRelationships) {
      connected.add(r.fromTable.toLowerCase());
      connected.add(r.toTable.toLowerCase());
    }
    disconnectedUserTables = (tables || [])
      .filter((t) => t && t.name && !isInternalDateTableName(t.name))
      .map((t) => t.name)
      .filter((name) => !connected.has(name.toLowerCase()));
  }

  return {
    relationships: merged,
    userRelationships,
    disconnectedUserTables,
    disconnectedTablesKnown,
    status,
    operationStatus: {
      relationshipOperations: relListStatus,
      infoRelationships: infoRelStatus,
      infoTables: infoTablesStatus,
      infoColumns: infoColumnsStatus
    },
    warnings
  };
}

/**
 * Check whether a relationship edge can propagate a filter from `sourceKey` to `neighborKey`.
 */
function edgePropagatesFilter(edge, sourceKey, neighborKey) {
  const fromKey = edge.fromTable.toLowerCase();
  const toKey = edge.toTable.toLowerCase();
  const cross = String(edge.crossFilterDirection || 'Single').toLowerCase();
  if (cross === 'both') return true;
  if (edge.cardinality === 'One-to-One') return true;
  // Standard Power BI propagation: One-side filters Many-side (To -> From when Many-to-One)
  if (edge.fromCardinality === 'Many' && edge.toCardinality === 'One') {
    return sourceKey === toKey && neighborKey === fromKey;
  }
  if (edge.fromCardinality === 'One' && edge.toCardinality === 'Many') {
    return sourceKey === fromKey && neighborKey === toKey;
  }
  // When cardinality is unknown, allow structural traversal unless explicitly blocked
  return true;
}

/**
 * Build a deterministic, model-agnostic relationship graph from discovered tables and relationships.
 *
 * Supports:
 * - Table connectivity & connected components (active-only and all-edges)
 * - Direct relationship lookup (active, inactive, self-referencing)
 * - Multi-hop path discovery
 * - Multiple / ambiguous path detection
 * - Disconnected table & component detection
 */
function buildRelationshipGraph(tables = [], relationships = []) {
  const nodeMap = new Map(); // lower -> canonical table name
  for (const t of tables || []) {
    if (!t || !t.name || isInternalDateTableName(t.name)) continue;
    const key = String(t.name).toLowerCase();
    if (!nodeMap.has(key)) nodeMap.set(key, String(t.name));
  }

  const userEdges = [];
  for (const r of relationships || []) {
    if (!r || !r.fromTable || !r.toTable) continue;
    if (r.isInternalDateRel || isInternalDateTableName(r.fromTable) || isInternalDateTableName(r.toTable)) {
      continue;
    }
    const fromTable = String(r.fromTable);
    const toTable = String(r.toTable);
    const fromKey = fromTable.toLowerCase();
    const toKey = toTable.toLowerCase();
    if (!nodeMap.has(fromKey)) nodeMap.set(fromKey, fromTable);
    if (!nodeMap.has(toKey)) nodeMap.set(toKey, toTable);

    userEdges.push({
      id: `${fromKey}|${String(r.fromColumn || '').toLowerCase()}|${toKey}|${String(r.toColumn || '').toLowerCase()}`,
      name: r.name || null,
      fromTable: nodeMap.get(fromKey),
      fromColumn: String(r.fromColumn || ''),
      toTable: nodeMap.get(toKey),
      toColumn: String(r.toColumn || ''),
      fromCardinality: r.fromCardinality || null,
      toCardinality: r.toCardinality || null,
      cardinality: r.cardinality || 'Unknown',
      crossFilterDirection: r.crossFilterDirection || 'Unknown',
      securityFilteringBehavior: r.securityFilteringBehavior || 'Unknown',
      isActive: r.isActive !== false,
      isSelfReferencing: fromKey === toKey
    });
  }

  const adjacency = new Map(); // lower -> Array<{ neighborKey, edge }>
  for (const key of nodeMap.keys()) {
    adjacency.set(key, []);
  }
  for (const edge of userEdges) {
    const fKey = edge.fromTable.toLowerCase();
    const tKey = edge.toTable.toLowerCase();
    adjacency.get(fKey).push({ neighborKey: tKey, edge });
    if (fKey !== tKey) {
      adjacency.get(tKey).push({ neighborKey: fKey, edge });
    }
  }
  for (const list of adjacency.values()) {
    list.sort((a, b) => a.neighborKey.localeCompare(b.neighborKey) || a.edge.id.localeCompare(b.edge.id));
  }

  function computeComponents(activeOnly) {
    const visited = new Set();
    const components = [];
    const sortedKeys = Array.from(nodeMap.keys()).sort();
    for (const startKey of sortedKeys) {
      if (visited.has(startKey)) continue;
      const comp = [];
      const queue = [startKey];
      visited.add(startKey);
      while (queue.length > 0) {
        const cur = queue.shift();
        comp.push(nodeMap.get(cur));
        for (const { neighborKey, edge } of adjacency.get(cur) || []) {
          if (activeOnly && !edge.isActive) continue;
          if (!visited.has(neighborKey)) {
            visited.add(neighborKey);
            queue.push(neighborKey);
          }
        }
      }
      components.push(comp);
    }
    return components;
  }

  const allComponents = computeComponents(false);
  const activeComponents = computeComponents(true);

  const disconnectedTables = Array.from(nodeMap.entries())
    .filter(([key]) => (adjacency.get(key) || []).length === 0)
    .map(([, name]) => name);

  function getDirectRelationships(tableA, tableB) {
    const aKey = String(tableA || '').toLowerCase();
    const bKey = String(tableB || '').toLowerCase();
    return userEdges.filter((e) => {
      const f = e.fromTable.toLowerCase();
      const t = e.toTable.toLowerCase();
      return (f === aKey && t === bKey) || (f === bKey && t === aKey);
    });
  }

  function findPaths(tableA, tableB, { includeInactive = false, respectDirection = false, maxHops = 6, maxPaths = 10 } = {}) {
    const startKey = String(tableA || '').toLowerCase();
    const targetKey = String(tableB || '').toLowerCase();
    if (!nodeMap.has(startKey) || !nodeMap.has(targetKey)) return [];
    if (startKey === targetKey) {
      return [];
    }

    const paths = [];
    const visited = new Set([startKey]);
    const currentEdges = [];

    function dfs(curKey) {
      if (paths.length >= maxPaths) return;
      if (curKey === targetKey) {
        paths.push({
          tables: [nodeMap.get(startKey), ...currentEdges.map((step) => step.toName)],
          edges: currentEdges.map((step) => step.edge),
          usesInactive: currentEdges.some((step) => !step.edge.isActive)
        });
        return;
      }
      if (currentEdges.length >= maxHops) return;

      for (const { neighborKey, edge } of adjacency.get(curKey) || []) {
        if (neighborKey === curKey) continue; // skip self-loop in multi-table pathing
        if (!includeInactive && !edge.isActive) continue;
        if (respectDirection && !edgePropagatesFilter(edge, curKey, neighborKey)) continue;
        if (visited.has(neighborKey)) continue;

        visited.add(neighborKey);
        currentEdges.push({ edge, toName: nodeMap.get(neighborKey) });
        dfs(neighborKey);
        currentEdges.pop();
        visited.delete(neighborKey);
      }
    }

    dfs(startKey);
    return paths;
  }

  function analyzeTablePair(tableA, tableB) {
    const activePaths = findPaths(tableA, tableB, { includeInactive: false });
    const allPaths = findPaths(tableA, tableB, { includeInactive: true });
    const inactiveOnlyPaths = activePaths.length === 0 ? allPaths.filter((p) => p.usesInactive) : [];
    const hasPath = allPaths.length > 0;
    const isAmbiguous = activePaths.length > 1 || (activePaths.length === 0 && inactiveOnlyPaths.length > 1);

    return {
      tableA: nodeMap.get(String(tableA || '').toLowerCase()) || tableA,
      tableB: nodeMap.get(String(tableB || '').toLowerCase()) || tableB,
      hasPath,
      hasActivePath: activePaths.length > 0,
      activePaths,
      inactiveOnlyPaths,
      allPaths,
      isAmbiguous
    };
  }

  function analyzeTableSet(tableNames = []) {
    const uniqueCanonical = [];
    const seen = new Set();
    for (const raw of tableNames || []) {
      const k = String(raw || '').toLowerCase();
      if (!k || seen.has(k) || !nodeMap.has(k)) continue;
      seen.add(k);
      uniqueCanonical.push(nodeMap.get(k));
    }

    const missingPathPairs = [];
    const inactiveOnlyPairs = [];
    const ambiguousPairs = [];

    for (let i = 0; i < uniqueCanonical.length; i++) {
      for (let j = i + 1; j < uniqueCanonical.length; j++) {
        const pair = analyzeTablePair(uniqueCanonical[i], uniqueCanonical[j]);
        if (!pair.hasPath) {
          missingPathPairs.push(pair);
        } else if (!pair.hasActivePath && pair.inactiveOnlyPaths.length > 0) {
          inactiveOnlyPairs.push(pair);
        }
        if (pair.isAmbiguous) {
          ambiguousPairs.push(pair);
        }
      }
    }

    return {
      tables: uniqueCanonical,
      connected: missingPathPairs.length === 0,
      hasActiveConnectivity: missingPathPairs.length === 0 && inactiveOnlyPairs.length === 0,
      missingPathPairs,
      inactiveOnlyPairs,
      ambiguousPairs
    };
  }

  function getSummary() {
    const allNames = Array.from(nodeMap.values());
    const analysis = analyzeTableSet(allNames);
    return {
      tableCount: allNames.length,
      relationshipCount: userEdges.length,
      activeRelationshipCount: userEdges.filter((e) => e.isActive).length,
      inactiveRelationshipCount: userEdges.filter((e) => !e.isActive).length,
      selfReferencingRelationships: userEdges.filter((e) => e.isSelfReferencing),
      connectedComponents: allComponents,
      activeComponents,
      disconnectedTables,
      ambiguousPairs: analysis.ambiguousPairs.map((p) => ({
        tableA: p.tableA,
        tableB: p.tableB,
        activePathCount: p.activePaths.length,
        inactivePathCount: p.inactiveOnlyPaths.length
      })),
      inactiveOnlyPairs: analysis.inactiveOnlyPairs.map((p) => ({
        tableA: p.tableA,
        tableB: p.tableB,
        inactivePaths: p.inactiveOnlyPaths.map((path) =>
          path.edges.map((e) => `'${e.fromTable}'[${e.fromColumn}] -> '${e.toTable}'[${e.toColumn}]`)
        )
      }))
    };
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges: userEdges,
    adjacency,
    allComponents,
    activeComponents,
    disconnectedTables,
    getDirectRelationships,
    findPaths,
    analyzeTablePair,
    analyzeTableSet,
    getSummary
  };
}

module.exports = {
  isInternalDateTableName,
  extractRelationshipListItems,
  discoverRelationshipsFromModel,
  buildRelationshipGraph
};
