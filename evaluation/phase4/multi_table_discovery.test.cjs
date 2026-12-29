const assert = require('assert');
const {
  executeGroundedAsk,
  validateIntentToSchemaGrounding
} = require('../../schemaGrounding.cjs');
const {
  detectAmbiguousRecordCountRequest,
  discoverQueryableUserTables
} = require('../../multiTableDiscovery.cjs');

async function runTests() {
  const results = [];
  async function test(name, fn) {
    await fn();
    results.push({ name, passed: true });
  }

  await test('1. Multiple fact tables + hidden/system tables excluded transparently', async () => {
    const schema = {
      tables: [
        { name: 'SalesFact', isHidden: false, columns: [{ name: 'Amount', dataType: 'Double' }] },
        { name: 'InventoryFact', isHidden: false, columns: [{ name: 'Qty', dataType: 'Int64' }] },
        { name: 'HiddenStaging', isHidden: true, columns: [{ name: 'Raw', dataType: 'String' }] },
        { name: 'LocalDateTable_abc', isHidden: true, columns: [{ name: 'Date', dataType: 'DateTime' }] }
      ],
      measures: []
    };
    const counts = { SalesFact: 1500, InventoryFact: 4200 };
    const executed = [];
    const out = await executeGroundedAsk({
      question: 'How many records are in the main table?',
      schema,
      generateDaxFn: async () => { throw new Error('Gemini should not be called for multi-table discovery'); },
      executeDaxFn: async (dax) => {
        executed.push(dax);
        if (dax.includes("'SalesFact'")) return { columns: ['RecordCount'], rows: [{ RecordCount: counts.SalesFact }] };
        if (dax.includes("'InventoryFact'")) return { columns: ['RecordCount'], rows: [{ RecordCount: counts.InventoryFact }] };
        throw new Error(`Unexpected table query: ${dax}`);
      }
    });
    assert.strictEqual(out.blocked, false);
    assert.strictEqual(executed.length, 2);
    assert.deepStrictEqual(out.queryResult.columns, ['TableName', 'RecordCount', 'ExecutionStatus', 'Error']);
    assert.strictEqual(out.queryResult.rows.length, 2);
    assert.strictEqual(out.queryResult.rows[0].RecordCount, 1500);
    assert.strictEqual(out.queryResult.rows[1].RecordCount, 4200);
    assert(out.response.explanation.includes('HiddenStaging'));
    assert(out.response.explanation.includes('do not by themselves establish which table is the primary business table'));
  });

  await test('2 & 3. Fact, dimension, and disconnected tables all counted separately without combining totals', async () => {
    const schema = {
      tables: [
        { name: 'Orders', columns: [{ name: 'OrderID', dataType: 'Int64' }] },
        { name: 'Customers', columns: [{ name: 'CustomerID', dataType: 'Int64' }] },
        { name: 'AuditLog', columns: [{ name: 'LogID', dataType: 'Int64' }] }
      ],
      measures: [],
      disconnectedTables: ['AuditLog']
    };
    const out = await executeGroundedAsk({
      question: 'What is the row count of the primary table?',
      schema,
      generateDaxFn: async () => { throw new Error('Should not call Gemini'); },
      executeDaxFn: async (dax) => {
        if (dax.includes("'Orders'")) return { rows: [{ RecordCount: 500 }] };
        if (dax.includes("'Customers'")) return { rows: [{ RecordCount: 100 }] };
        return { rows: [{ RecordCount: 25 }] };
      }
    });
    assert.strictEqual(out.queryResult.rows.length, 3);
    assert(!out.queryResult.rows.some((r) => r.TableName === 'Total'));
  });

  await test('4. Empty table returns 0 cleanly without error', async () => {
    const schema = {
      tables: [
        { name: 'EmptyTable', columns: [{ name: 'ID', dataType: 'Int64' }] },
        { name: 'ActiveTable', columns: [{ name: 'ID', dataType: 'Int64' }] }
      ],
      measures: []
    };
    const out = await executeGroundedAsk({
      question: 'How many records are in the main table?',
      schema,
      generateDaxFn: async () => { throw new Error('Should not call Gemini'); },
      executeDaxFn: async (dax) => {
        if (dax.includes("'EmptyTable'")) return { rows: [{ RecordCount: null }] };
        return { rows: [{ RecordCount: 42 }] };
      }
    });
    assert.strictEqual(out.queryResult.rows[0].RecordCount, 0);
    assert.strictEqual(out.queryResult.rows[0].ExecutionStatus, 'success');
    assert.strictEqual(out.queryResult.rows[1].RecordCount, 42);
  });

  await test('5. Model with only one visible table works cleanly', async () => {
    const schema = {
      tables: [{ name: 'SingleTable', columns: [{ name: 'ID', dataType: 'Int64' }] }],
      measures: []
    };
    const out = await executeGroundedAsk({
      question: 'How many rows are in the main table?',
      schema,
      generateDaxFn: async () => { throw new Error('Should not call Gemini'); },
      executeDaxFn: async () => ({ rows: [{ RecordCount: 77 }] })
    });
    assert.strictEqual(out.queryResult.rows.length, 1);
    assert.strictEqual(out.queryResult.rows[0].TableName, 'SingleTable');
    assert.strictEqual(out.queryResult.rows[0].RecordCount, 77);
  });

  await test('6. Model with no queryable tables returns blocked unsupported with excluded list', async () => {
    const schema = {
      tables: [
        { name: 'HiddenOnly', isHidden: true, columns: [{ name: 'ID', dataType: 'Int64' }] },
        { name: 'DateTableTemplate_1', isHidden: true, columns: [{ name: 'Date', dataType: 'DateTime' }] }
      ],
      measures: []
    };
    const disc = discoverQueryableUserTables(schema);
    assert.strictEqual(disc.queryableTables.length, 0);
    assert.strictEqual(disc.excludedTables.length, 2);

    const out = await executeGroundedAsk({
      question: 'How many records are in the main table?',
      schema,
      generateDaxFn: async () => { throw new Error('Should not call Gemini'); },
      executeDaxFn: async () => { throw new Error('Should not execute DAX'); }
    });
    assert.strictEqual(out.blocked, true);
    assert.strictEqual(out.response.reason, 'no_queryable_tables');
    assert(out.response.message.includes('HiddenOnly'));
  });

  await test('7. Tables with special characters (apostrophe, hyphen) escaped properly', async () => {
    const schema = {
      tables: [
        { name: "O'Reilly Sales", columns: [{ name: 'Amount', dataType: 'Double' }] },
        { name: 'Q1-2024 Summary', columns: [{ name: 'Total', dataType: 'Double' }] }
      ],
      measures: []
    };
    const executed = [];
    const out = await executeGroundedAsk({
      question: 'How many records are in the main table?',
      schema,
      generateDaxFn: async () => { throw new Error('Should not call Gemini'); },
      executeDaxFn: async (dax) => {
        executed.push(dax);
        return { rows: [{ RecordCount: 10 }] };
      }
    });
    assert.strictEqual(out.blocked, false);
    assert(executed.includes("EVALUATE ROW(\"RecordCount\", COUNTROWS('O''Reilly Sales'))"));
    assert(executed.includes("EVALUATE ROW(\"RecordCount\", COUNTROWS('Q1-2024 Summary'))"));
  });

  await test('8. Individual table failure does not invalidate other successful results', async () => {
    const schema = {
      tables: [
        { name: 'GoodTable', columns: [{ name: 'ID', dataType: 'Int64' }] },
        { name: 'BrokenTable', columns: [{ name: 'ID', dataType: 'Int64' }] }
      ],
      measures: []
    };
    const out = await executeGroundedAsk({
      question: 'How many records are in the main table?',
      schema,
      generateDaxFn: async () => { throw new Error('Should not call Gemini'); },
      executeDaxFn: async (dax) => {
        if (dax.includes("'BrokenTable'")) throw new Error('Permission denied on BrokenTable');
        return { rows: [{ RecordCount: 250 }] };
      }
    });
    assert.strictEqual(out.blocked, false);
    assert.strictEqual(out.daxFailed, false);
    assert.strictEqual(out.queryResult.rows[0].ExecutionStatus, 'success');
    assert.strictEqual(out.queryResult.rows[0].RecordCount, 250);
    assert.strictEqual(out.queryResult.rows[1].ExecutionStatus, 'failed');
    assert.strictEqual(out.queryResult.rows[1].RecordCount, null);
    assert(out.queryResult.rows[1].Error.includes('Permission denied'));
  });

  await test('9. Regression: explicit table record count & GD008 inherited filter protection intact', async () => {
    const schema = {
      tables: [
        { name: 'Orders', columns: [{ name: 'ID', dataType: 'Int64' }, { name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Double' }] },
        { name: 'Customers', columns: [{ name: 'ID', dataType: 'Int64' }] }
      ],
      measures: [
        { name: 'Total Storage Downtime', tableName: 'Orders', expression: 'CALCULATE(SUM(Orders[downtime_min]), Orders[service] = "Storage")' }
      ]
    };
    const det = detectAmbiguousRecordCountRequest('How many records are in Orders?', schema);
    assert.strictEqual(det.matched, false);
    const det2 = detectAmbiguousRecordCountRequest('How many records are in the main table Orders?', schema);
    assert.strictEqual(det2.matched, false);
    assert.strictEqual(det2.explicitTable, 'Orders');

    const gd008 = validateIntentToSchemaGrounding({
      question: 'What is the total downtime in minutes?',
      dax: 'EVALUATE ROW("Total", CALCULATE(SUM(\'Orders\'[downtime_min]), \'Orders\'[service] = "Storage"))',
      schema
    });
    assert.strictEqual(gd008.valid, false);
    assert.strictEqual(gd008.status, 'invalid');
  });

  console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
}

runTests();
