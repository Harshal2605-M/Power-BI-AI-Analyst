/**
 * Controlled, Bounded Schema Value Discovery for Power BI Modeling MCP.
 *
 * Replaces unbounded sequential TOPN(26, DISTINCT(...)) probing across all
 * String/Text columns with:
 * - Relevance & cardinality filtering (skips IDs, URLs, emails, free-text, known high-cardinality)
 * - Configurable maxQueries budget and bounded concurrency worker pool
 * - Per-column query timeouts and explicit partial/failed/not_discovered states
 * - Never treats truncated samples (> maxDistinctValues) as exhaustive
 */

const { isInternalDateTableName } = require('./relationshipDiscovery.cjs');

const HIGH_CARDINALITY_NAME_RE = /(^(id|key|uuid|guid)$|(_id|_key|uuid|guid|emails?|phones?|mobile|urls?|uris?|links?|address(es)?|street|zip|postal|descriptions?|comments?|notes?|memo|narrative|hash(es)?|tokens?|payloads?|json|xml|raw)$)/i;

function isStringColumn(col) {
  const dt = String((col && col.dataType) || '').toLowerCase();
  return dt === 'string' || dt === 'text';
}

function shouldProbeStringColumn(col, maxDistinctValues) {
  if (!col || !col.name || !isStringColumn(col)) {
    return { probe: false, reason: 'not_string' };
  }
  if (col.isHidden === true) {
    return { probe: false, reason: 'skipped_hidden' };
  }
  if (typeof col.cardinality === 'number' && col.cardinality > maxDistinctValues) {
    return { probe: false, reason: 'skipped_high_cardinality' };
  }
  if (HIGH_CARDINALITY_NAME_RE.test(String(col.name).trim())) {
    return { probe: false, reason: 'skipped_irrelevant_or_id' };
  }
  return { probe: true, reason: null };
}

function runWithTimeout(promise, timeoutMs, label) {
  if (!timeoutMs || timeoutMs <= 0) return promise;
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms (${label})`)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/**
 * Discover bounded distinct values for relevant low-cardinality string columns.
 */
async function discoverBoundedColumnValues({
  tables = [],
  executeDaxFn,
  maxDistinctValues = 25,
  maxQueries = 15,
  concurrency = 3,
  queryTimeoutMs = 2500
} = {}) {
  const stats = {
    status: 'complete',
    queryCount: 0,
    inspectedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    timedOutCount: 0,
    budgetExceededCount: 0,
    warnings: []
  };

  if (typeof executeDaxFn !== 'function') {
    stats.status = 'not_run';
    return stats;
  }

  const queue = [];
  for (const tbl of tables || []) {
    if (!tbl || !tbl.name || isInternalDateTableName(tbl.name)) continue;
    for (const col of tbl.columns || []) {
      if (!isStringColumn(col)) continue;
      const decision = shouldProbeStringColumn(col, maxDistinctValues);
      if (!decision.probe) {
        col.valueDiscoveryStatus = decision.reason;
        col.distinctValuesExhaustive = false;
        stats.skippedCount++;
        continue;
      }
      queue.push({ tbl, col });
    }
  }

  const toProbe = queue.slice(0, Math.max(0, maxQueries));
  const overflow = queue.slice(Math.max(0, maxQueries));
  for (const item of overflow) {
    item.col.valueDiscoveryStatus = 'not_discovered_budget_exceeded';
    item.col.distinctValuesExhaustive = false;
    stats.skippedCount++;
    stats.budgetExceededCount++;
  }

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), toProbe.length || 1);

  async function worker() {
    while (cursor < toProbe.length) {
      const idx = cursor++;
      const { tbl, col } = toProbe[idx];
      stats.queryCount++;
      stats.inspectedCount++;

      const safeTbl = String(tbl.name).replace(/'/g, "''");
      const safeCol = String(col.name).replace(/\]/g, ']]');
      const dax = `EVALUATE TOPN(${maxDistinctValues + 1}, DISTINCT('${safeTbl}'[${safeCol}]))`;

      try {
        const valRes = await runWithTimeout(
          executeDaxFn(dax),
          queryTimeoutMs,
          `'${tbl.name}'[${col.name}]`
        );
        const rows = valRes && Array.isArray(valRes.rows) ? valRes.rows : [];
        if (rows.length > maxDistinctValues) {
          col.valueDiscoveryStatus = 'skipped_high_cardinality';
          col.distinctValuesExhaustive = false;
        } else {
          const vals = rows
            .map((r) => (r[col.name] !== undefined ? r[col.name] : Object.values(r)[0]))
            .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
            .map((v) => String(v));
          if (vals.length > 0) {
            col.distinctValues = vals;
          }
          col.valueDiscoveryStatus = 'complete';
          col.distinctValuesExhaustive = true;
        }
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (/timeout/i.test(msg)) {
          col.valueDiscoveryStatus = 'timeout';
          stats.timedOutCount++;
        } else {
          col.valueDiscoveryStatus = 'failed';
          stats.failedCount++;
        }
        col.distinctValuesExhaustive = false;
        stats.warnings.push(`Value discovery failed for '${tbl.name}'[${col.name}]: ${msg}`);
      }
    }
  }

  if (toProbe.length > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  if (stats.failedCount > 0 || stats.timedOutCount > 0 || stats.budgetExceededCount > 0) {
    stats.status = 'partial';
  }

  return stats;
}

module.exports = {
  isStringColumn,
  shouldProbeStringColumn,
  discoverBoundedColumnValues
};
