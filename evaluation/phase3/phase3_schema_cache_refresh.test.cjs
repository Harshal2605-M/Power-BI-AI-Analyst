const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  discoverMeasuresFromModel,
  parseMcpToolJson,
  extractTableListItems,
  extractColumnListItems
} = require('../../measureDiscovery.cjs');
const { discoverRelationshipsFromModel } = require('../../relationshipDiscovery.cjs');
const { discoverDateIntelligenceMetadata } = require('../../dateIntelligence.cjs');
const { discoverBoundedColumnValues } = require('../../schemaValueDiscovery.cjs');

/**
 * Loads the exact `fetchFullSchema` function from `server.cjs` into an isolated
 * test harness so we test the production implementation verbatim without spawning
 * `powerbi-modeling-mcp.exe` or binding port 3001.
 */
function loadProductionFetchFullSchema({ callToolImpl, executeDaxImpl, initialSource = 'localhost:50001' }) {
  const serverSrc = fs.readFileSync(path.resolve(__dirname, '../../server.cjs'), 'utf8');
  const startIdx = serverSrc.indexOf('async function fetchFullSchema(forceRefresh = false)');
  assert.ok(startIdx !== -1, 'Could not locate fetchFullSchema in server.cjs');
  const endMarker = '// ─── DAX Execution Helper';
  const endIdx = serverSrc.indexOf(endMarker, startIdx);
  assert.ok(endIdx !== -1, 'Could not locate end of fetchFullSchema in server.cjs');
  const fnSource = serverSrc.slice(startIdx, endIdx);

  const schemaCacheBySource = new Map();
  const bridge = {
    connectedDataSource: initialSource,
    callTool: (...args) => callToolImpl(...args)
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    Date,
    Map,
    Set,
    Array,
    Object,
    String,
    Error,
    bridge,
    schemaCacheBySource,
    schemaCache: null,
    schemaCacheTime: 0,
    SCHEMA_CACHE_TTL_MS: 5 * 60 * 1000,
    parseMcpToolJson,
    extractTableListItems,
    extractColumnListItems,
    discoverMeasuresFromModel,
    discoverRelationshipsFromModel,
    discoverDateIntelligenceMetadata,
    discoverBoundedColumnValues,
    executeDax: (...args) => executeDaxImpl(...args)
  };

  vm.runInNewContext(`${fnSource}\nthis.fetchFullSchema = fetchFullSchema;`, sandbox);
  return {
    fetchFullSchema: sandbox.fetchFullSchema,
    bridge,
    schemaCacheBySource
  };
}

function makeModelResponder(tableName, colName) {
  return {
    callTool: async (tool) => {
      if (tool === 'table_operations') {
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: tableName }] }) }] };
      }
      if (tool === 'column_operations') {
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: colName, dataType: 'Int64' }] }] }) }] };
      }
      return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [] }) }] };
    },
    executeDax: async (dax) => {
      if (dax.includes('INFO.TABLES()')) return { rows: [{ ID: 1, Name: tableName }] };
      return { rows: [] };
    }
  };
}

async function runTests() {
  // Test 1 — Valid cache, normal request
  {
    let discoveryCalls = 0;
    const modelA = makeModelResponder('TableA', 'ColA');
    const ctx = loadProductionFetchFullSchema({
      callToolImpl: async (tool, args) => {
        if (tool === 'table_operations') discoveryCalls++;
        return modelA.callTool(tool, args);
      },
      executeDaxImpl: modelA.executeDax
    });

    const first = await ctx.fetchFullSchema(false);
    assert.strictEqual(first.tables[0].name, 'TableA');
    assert.strictEqual(discoveryCalls, 1);

    const second = await ctx.fetchFullSchema(false);
    assert.strictEqual(second.tables[0].name, 'TableA');
    assert.strictEqual(discoveryCalls, 1, 'Normal request within TTL must use cache without re-running discovery');
    console.log('PASS Test 1: Valid cache, normal request returns cached schema without extra discovery');
  }

  // Test 2 — Valid cache, successful forced refresh
  {
    let useModelB = false;
    const modelA = makeModelResponder('SchemaA', 'ColA');
    const modelB = makeModelResponder('SchemaB', 'ColB');
    const ctx = loadProductionFetchFullSchema({
      callToolImpl: (tool, args) => (useModelB ? modelB : modelA).callTool(tool, args),
      executeDaxImpl: (dax) => (useModelB ? modelB : modelA).executeDax(dax)
    });

    const initial = await ctx.fetchFullSchema(false);
    assert.strictEqual(initial.tables[0].name, 'SchemaA');

    useModelB = true;
    const refreshed = await ctx.fetchFullSchema(true);
    assert.strictEqual(refreshed.tables[0].name, 'SchemaB');

    const cachedAfter = await ctx.fetchFullSchema(false);
    assert.strictEqual(cachedAfter.tables[0].name, 'SchemaB', 'Cache must be updated with newly refreshed SchemaB');
    console.log('PASS Test 2: Valid cache, successful forced refresh returns and caches SchemaB');
  }

  // Test 3 & Test 4 — Valid cache, failed forced refresh does NOT return stale SchemaA and preserves previous cache
  {
    let failTableList = false;
    const modelA = makeModelResponder('SchemaA', 'ColA');
    const ctx = loadProductionFetchFullSchema({
      callToolImpl: async (tool, args) => {
        if (tool === 'table_operations' && failTableList) {
          return { isError: true, content: [{ text: JSON.stringify({ success: false, errorMessage: 'MCP connection lost during refresh' }) }] };
        }
        return modelA.callTool(tool, args);
      },
      executeDaxImpl: modelA.executeDax
    });

    const cachedA = await ctx.fetchFullSchema(false);
    assert.strictEqual(cachedA.tables[0].name, 'SchemaA');

    failTableList = true;
    let thrownErr = null;
    try {
      await ctx.fetchFullSchema(true);
    } catch (err) {
      thrownErr = err;
    }
    assert.ok(thrownErr instanceof Error, 'Failed forced refresh must throw an explicit error instead of returning stale cache');
    assert.ok(thrownErr.message.includes('Fresh schema discovery failed'), `Unexpected error message: ${thrownErr.message}`);
    assert.ok(thrownErr.message.includes('MCP connection lost during refresh'), 'Error must include original failure reason');
    console.log('PASS Test 3: Failed forced refresh throws explicit error and does not return stale SchemaA');

    // Test 4 — Subsequent normal cache request still sees SchemaA intact within TTL
    const stillCached = await ctx.fetchFullSchema(false);
    assert.strictEqual(stillCached.tables[0].name, 'SchemaA', 'Failed forced refresh must not overwrite previous valid cache');
    assert.strictEqual(stillCached.tableDiscoveryError, undefined);
    console.log('PASS Test 4: Failed forced refresh preserves previous valid cache intact');
  }

  // Test 5 — Cold-cache failure preserves existing explicit error behaviour
  {
    const ctx = loadProductionFetchFullSchema({
      callToolImpl: async () => ({
        isError: true,
        content: [{ text: JSON.stringify({ success: false, errorMessage: 'Cold start model unavailable' }) }]
      }),
      executeDaxImpl: async () => ({ rows: [] })
    });

    const coldRes = await ctx.fetchFullSchema(false);
    assert.strictEqual(coldRes.tables.length, 0);
    assert.ok(coldRes.tableDiscoveryError.includes('Cold start model unavailable'));
    console.log('PASS Test 5: Cold-cache failure preserves explicit tableDiscoveryError');
  }

  // Test 6 — Source isolation: failed forced refresh on source A leaves source B unaffected
  {
    let failSourceA = false;
    const modelA = makeModelResponder('SourceATable', 'ColA');
    const modelB = makeModelResponder('SourceBTable', 'ColB');
    let current = modelA;
    const ctx = loadProductionFetchFullSchema({
      initialSource: 'localhost:50001',
      callToolImpl: async (tool, args) => {
        if (tool === 'table_operations' && failSourceA) {
          return { isError: true, content: [{ text: JSON.stringify({ success: false, errorMessage: 'Source A disconnected' }) }] };
        }
        return current.callTool(tool, args);
      },
      executeDaxImpl: (dax) => current.executeDax(dax)
    });

    await ctx.fetchFullSchema(false);
    ctx.bridge.connectedDataSource = 'localhost:50002';
    current = modelB;
    await ctx.fetchFullSchema(false);

    // Fail forced refresh on source A
    ctx.bridge.connectedDataSource = 'localhost:50001';
    current = modelA;
    failSourceA = true;
    await assert.rejects(() => ctx.fetchFullSchema(true), /Source A disconnected/);

    // Verify source B cache is completely unaffected
    ctx.bridge.connectedDataSource = 'localhost:50002';
    const bCached = await ctx.fetchFullSchema(false);
    assert.strictEqual(bCached.tables[0].name, 'SourceBTable');
    assert.strictEqual(bCached.tableDiscoveryError, undefined);
    console.log('PASS Test 6: Source isolation preserved when forced refresh fails on Source A');
  }

  console.log('\nALL 6 SCHEMA CACHE & FORCED REFRESH TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
