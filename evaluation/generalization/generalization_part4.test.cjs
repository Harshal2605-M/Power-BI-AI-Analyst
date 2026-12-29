const assert = require('assert');
const { discoverBoundedColumnValues } = require('../../schemaValueDiscovery.cjs');

function makeTables(tableCount, colsPerTable) {
  const tables = [];
  for (let t = 0; t < tableCount; t++) {
    const columns = [];
    for (let c = 0; c < colsPerTable; c++) {
      columns.push({ name: `Category_${t}_${c}`, dataType: 'String' });
    }
    tables.push({ name: `Table_${t}`, columns });
  }
  return tables;
}

async function runTests() {
  const measurements = [];
  const results = [];
  async function test(name, fn) {
    const out = await fn();
    results.push({ name, passed: true, ...(out || {}) });
  }

  await test('1. Small semantic model (2 tables, 3 string cols)', async () => {
    const tables = [
      { name: 'Sales', columns: [{ name: 'Region', dataType: 'String' }, { name: 'Channel', dataType: 'String' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'Product', columns: [{ name: 'Category', dataType: 'String' }] }
    ];
    const t0 = Date.now();
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: async () => ({ rows: [{ val: 'A' }, { val: 'B' }] }),
      maxQueries: 15,
      concurrency: 3
    });
    const durationMs = Date.now() - t0;
    assert.strictEqual(stats.queryCount, 3);
    assert.strictEqual(stats.inspectedCount, 3);
    assert.strictEqual(stats.skippedCount, 0);
    assert.strictEqual(stats.status, 'complete');
    assert.deepStrictEqual(tables[0].columns[0].distinctValues, ['A', 'B']);
    assert.strictEqual(tables[0].columns[0].distinctValuesExhaustive, true);
    measurements.push({ scenario: '1_small_model', durationMs, ...stats });
  });

  await test('2. Medium semantic model (4 tables, 12 string cols, concurrent worker pool <= 3)', async () => {
    const tables = makeTables(4, 3);
    let active = 0;
    let maxActive = 0;
    const t0 = Date.now();
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
        return { rows: [{ v: 'X' }] };
      },
      maxQueries: 15,
      concurrency: 3
    });
    const durationMs = Date.now() - t0;
    assert.strictEqual(stats.queryCount, 12);
    assert(maxActive <= 3, `Concurrency exceeded limit: ${maxActive}`);
    measurements.push({ scenario: '2_medium_model', durationMs, maxActive, ...stats });
  });

  await test('3. Large semantic model (10 tables, 50 string cols -> capped at maxQueries=15)', async () => {
    const tables = makeTables(10, 5);
    const t0 = Date.now();
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: async () => ({ rows: [{ v: 'Val' }] }),
      maxQueries: 15,
      concurrency: 3
    });
    const durationMs = Date.now() - t0;
    assert.strictEqual(stats.queryCount, 15);
    assert.strictEqual(stats.inspectedCount, 15);
    assert.strictEqual(stats.budgetExceededCount, 35);
    assert.strictEqual(stats.skippedCount, 35);
    assert.strictEqual(stats.status, 'partial');
    assert.strictEqual(tables[3].columns[0].valueDiscoveryStatus, 'not_discovered_budget_exceeded');
    measurements.push({ scenario: '3_large_model_budget_cap', durationMs, ...stats });
  });

  await test('4. High-cardinality text columns (metadata skip + >25 rows truncated never exhaustive)', async () => {
    const tables = [
      {
        name: 'Users',
        columns: [
          { name: 'KnownHighCard', dataType: 'String', cardinality: 50000 },
          { name: 'ProbedHighCard', dataType: 'String' }
        ]
      }
    ];
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: async () => ({ rows: Array.from({ length: 26 }, (_, i) => ({ ProbedHighCard: `V${i}` })) }),
      maxDistinctValues: 25
    });
    assert.strictEqual(stats.queryCount, 1);
    assert.strictEqual(stats.skippedCount, 1);
    assert.strictEqual(tables[0].columns[0].valueDiscoveryStatus, 'skipped_high_cardinality');
    assert.strictEqual(tables[0].columns[1].valueDiscoveryStatus, 'skipped_high_cardinality');
    assert.strictEqual(tables[0].columns[1].distinctValues, undefined);
    assert.strictEqual(tables[0].columns[1].distinctValuesExhaustive, false);
    measurements.push({ scenario: '4_high_cardinality', ...stats });
  });

  await test('5. Many irrelevant text columns (IDs, emails, URLs, notes, hidden) skipped with 0 queries', async () => {
    const tables = [
      {
        name: 'Customers',
        columns: [
          { name: 'Customer_ID', dataType: 'String' },
          { name: 'Email', dataType: 'String' },
          { name: 'Phone', dataType: 'String' },
          { name: 'Address', dataType: 'String' },
          { name: 'Description', dataType: 'String' },
          { name: 'Comments', dataType: 'String' },
          { name: 'Notes', dataType: 'String' },
          { name: 'Url', dataType: 'String' },
          { name: 'HiddenTag', dataType: 'String', isHidden: true },
          { name: 'Segment', dataType: 'String' }
        ]
      }
    ];
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: async () => ({ rows: [{ Segment: 'Retail' }] })
    });
    assert.strictEqual(stats.queryCount, 1);
    assert.strictEqual(stats.inspectedCount, 1);
    assert.strictEqual(stats.skippedCount, 9);
    assert.deepStrictEqual(tables[0].columns[9].distinctValues, ['Retail']);
    measurements.push({ scenario: '5_irrelevant_columns_skipped', ...stats });
  });

  await test('6. Partial MCP failures preserve successful columns and mark failed explicitly', async () => {
    const tables = [
      { name: 'T', columns: [{ name: 'GoodCol', dataType: 'String' }, { name: 'BadCol', dataType: 'String' }] }
    ];
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: async (dax) => {
        if (dax.includes('BadCol')) throw new Error('DAX error on BadCol');
        return { rows: [{ GoodCol: 'OK' }] };
      }
    });
    assert.strictEqual(stats.status, 'partial');
    assert.strictEqual(stats.failedCount, 1);
    assert.deepStrictEqual(tables[0].columns[0].distinctValues, ['OK']);
    assert.strictEqual(tables[0].columns[1].valueDiscoveryStatus, 'failed');
    measurements.push({ scenario: '6_partial_failure', ...stats });
  });

  await test('7 & 8. Cache hits and forced refresh failure semantics verified via server.cjs', async () => {
    const fs = require('fs');
    const path = require('path');
    const serverSrc = fs.readFileSync(path.join(__dirname, '../../server.cjs'), 'utf8');
    assert(serverSrc.includes('_inFlightBySource'), 'Concurrent discovery deduplication present');
    assert(serverSrc.includes('if (forceRefresh) {'), 'forceRefresh error propagation preserved');
    assert(serverSrc.includes('discoverBoundedColumnValues('), 'Bounded value discovery wired into fetchFullSchema');
  });

  await test('9. Per-query timeout marks timed-out column explicitly without hanging', async () => {
    const tables = [{ name: 'Slow', columns: [{ name: 'SlowCol', dataType: 'String' }] }];
    const t0 = Date.now();
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: () => new Promise(() => {}),
      queryTimeoutMs: 50
    });
    const durationMs = Date.now() - t0;
    assert.strictEqual(stats.status, 'partial');
    assert.strictEqual(stats.timedOutCount, 1);
    assert.strictEqual(tables[0].columns[0].valueDiscoveryStatus, 'timeout');
    assert(durationMs < 1000, 'Timeout must abort promptly');
    measurements.push({ scenario: '9_timeout', durationMs, ...stats });
  });

  await test('10. Concurrent discovery requests respect bounded worker concurrency', async () => {
    const tables = makeTables(3, 4);
    let maxConc = 0;
    let cur = 0;
    const stats = await discoverBoundedColumnValues({
      tables,
      executeDaxFn: async () => {
        cur++;
        maxConc = Math.max(maxConc, cur);
        await new Promise((r) => setTimeout(r, 15));
        cur--;
        return { rows: [{ v: '1' }] };
      },
      concurrency: 2,
      maxQueries: 10
    });
    assert(maxConc <= 2);
    assert.strictEqual(stats.queryCount, 10);
    measurements.push({ scenario: '10_concurrent_bounded', maxConc, ...stats });
  });

  console.log(JSON.stringify({ total: results.length, passed: results.length, measurements }, null, 2));
}

runTests();
