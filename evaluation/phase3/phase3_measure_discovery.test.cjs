const assert = require('assert');
const { discoverMeasuresFromModel } = require('../../measureDiscovery.cjs');
const { validateDaxAgainstSchema, detectUnsupportedConcepts } = require('../../schemaGrounding.cjs');

const MODEL_A_SCHEMA_BASE = {
  tables: [
    { name: 'Orders', columns: [{ name: 'OrderID', dataType: 'Int64' }, { name: 'Amount', dataType: 'Double' }, { name: 'Qty', dataType: 'Int64' }] },
    { name: 'Customers', columns: [{ name: 'CustomerID', dataType: 'Int64' }, { name: 'Region', dataType: 'String' }] }
  ]
};

const MODEL_B_SCHEMA_BASE = {
  tables: [
    { name: 'Ledger', columns: [{ name: 'TxID', dataType: 'Int64' }, { name: 'NetAmt', dataType: 'Double' }] },
    { name: 'Warehouse', columns: [{ name: 'SkuID', dataType: 'Int64' }, { name: 'OnHand', dataType: 'Int64' }] }
  ]
};

const MODEL_C_SCHEMA_BASE = {
  tables: [
    { name: 'Events', columns: [{ name: 'EventID', dataType: 'Int64' }, { name: 'EventType', dataType: 'String' }] }
  ]
};

async function runTests() {
  // 1. Measure List without tableName + 3. Full measure metadata + 5. Multiple home tables (Model A)
  {
    let seenArgs = null;
    const out = await discoverMeasuresFromModel({
      callToolFn: async (tool, args) => {
        seenArgs = args;
        return {
          isError: false,
          content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Sales Amount' }, { name: 'Total Orders' }] }) }]
        };
      },
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) {
          return { rows: [{ ID: 10, Name: 'Orders' }, { ID: 20, Name: 'Customers' }] };
        }
        return {
          rows: [
            { Name: 'Sales Amount', TableID: 10, Expression: 'SUM(Orders[Amount])', FormatString: '$#,##0', Description: 'Total sales', IsHidden: false },
            { Name: 'Total Orders', TableID: 20, Expression: 'COUNTROWS(Orders)', FormatString: '#,##0', Description: null, IsHidden: false }
          ]
        };
      }
    });
    assert.strictEqual(seenArgs.request.operation, 'List');
    assert.strictEqual('tableName' in seenArgs.request, false, 'Must NOT pass tableName');
    assert.strictEqual(out.measures.length, 2);
    assert.strictEqual(out.measures[0].tableName, 'Orders');
    assert.strictEqual(out.measures[1].tableName, 'Customers');
    assert.strictEqual(out.measures[0].expression, 'SUM(Orders[Amount])');
    assert.strictEqual(out.measures[0].formatString, '$#,##0');
    console.log('PASS 1, 3, 5: Measure List without tableName, full metadata, and multiple home tables (Model A)');
  }

  // 2. MCP error envelope handling (must not silently swallow total failure)
  {
    let threw = false;
    try {
      await discoverMeasuresFromModel({
        callToolFn: async () => ({
          isError: true,
          content: [{ text: JSON.stringify({ success: false, errorMessage: 'Connection lost' }) }]
        }),
        executeDaxFn: async () => {
          throw new Error('DAX offline');
        }
      });
    } catch (e) {
      threw = e.message.includes('Connection lost');
    }
    assert.strictEqual(threw, true, 'Must surface MCP error envelope when discovery fails');
    console.log('PASS 2: MCP error envelope handled explicitly');
  }

  // 4. Zero-measure model (Model C)
  {
    let daxCalled = false;
    const out = await discoverMeasuresFromModel({
      callToolFn: async () => ({
        isError: false,
        content: [{ text: JSON.stringify({ success: true, data: [] }) }]
      }),
      executeDaxFn: async () => {
        daxCalled = true;
        return { rows: [] };
      }
    });
    assert.strictEqual(out.measures.length, 0);
    assert.strictEqual(daxCalled, false);
    const modelC = { ...MODEL_C_SCHEMA_BASE, measures: out.measures };
    assert.strictEqual(detectUnsupportedConcepts('What is Net Revenue?', modelC).supported, false);
    console.log('PASS 4: Zero-measure model (Model C) handled cleanly');
  }

  // 6, 7, 8. Valid measure grounding, unknown measure rejection, spaces & special chars (Model B)
  {
    const modelB = {
      ...MODEL_B_SCHEMA_BASE,
      measures: [
        { name: 'Net Revenue', tableName: 'Ledger', expression: 'SUM(Ledger[NetAmt])', formatString: '$#,##0', description: '', isHidden: false },
        { name: 'Average Inventory', tableName: 'Warehouse', expression: 'AVERAGE(Warehouse[OnHand])', formatString: null, description: '', isHidden: false },
        { name: 'Gross Margin % (FY24)', tableName: 'Ledger', expression: '0.25', formatString: '0.0%', description: '', isHidden: false }
      ]
    };
    assert.strictEqual(detectUnsupportedConcepts('What is Net Revenue?', modelB).supported, true);
    assert.strictEqual(validateDaxAgainstSchema('EVALUATE ROW("NR", [Net Revenue])', modelB).valid, true);
    assert.strictEqual(validateDaxAgainstSchema('EVALUATE ROW("GM", [Gross Margin % (FY24)])', modelB).valid, true);
    const bad = validateDaxAgainstSchema('EVALUATE ROW("X", [Unknown Metric])', modelB);
    assert.strictEqual(bad.valid, false);
    assert.ok(bad.missingMeasures.includes('[Unknown Metric]'));
    console.log('PASS 6, 7, 8: Valid measures, special chars, and unknown measure rejection (Model B)');
  }

  // 9. Missing optional metadata + 10. Partial MCP metadata failure
  {
    const out = await discoverMeasuresFromModel({
      callToolFn: async () => ({
        isError: false,
        content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Sales Amount' }] }) }]
      }),
      executeDaxFn: async () => {
        throw new Error('INFO.MEASURES() unsupported on legacy server');
      }
    });
    assert.strictEqual(out.measures.length, 1);
    assert.strictEqual(out.measures[0].name, 'Sales Amount');
    assert.strictEqual(out.measures[0].expression, '');
    assert.strictEqual(out.measures[0].formatString, null);
    assert.ok(out.warnings.length === 1);
    console.log('PASS 9, 10: Missing optional metadata & partial MCP failure handled gracefully');
  }

  // 11, 12, 13. Fake measure regression, TOPN multi-key aliases, and supported column queries
  {
    const modelA = {
      ...MODEL_A_SCHEMA_BASE,
      measures: [{ name: 'Sales Amount', tableName: 'Orders', expression: 'SUM(Orders[Amount])' }]
    };
    assert.strictEqual(validateDaxAgainstSchema('EVALUATE ROW("Fake", [Fake])', modelA).valid, false);
    assert.strictEqual(
      validateDaxAgainstSchema(
        'EVALUATE TOPN(2, SUMMARIZECOLUMNS(\'Customers\'[Region], "TotalSales", [Sales Amount], "TotalQty", SUM(\'Orders\'[Qty])), [TotalSales], DESC, [TotalQty], DESC)',
        modelA
      ).valid,
      true
    );
    assert.strictEqual(validateDaxAgainstSchema("EVALUATE ROW(\"Q\", SUM('Orders'[Qty]))", modelA).valid, true);
    console.log('PASS 11, 12, 13: Fake measure, TOPN multi-key aliases, and valid column query');
  }

  console.log('\nALL 13 PHASE 3 GENERIC MEASURE DISCOVERY TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
