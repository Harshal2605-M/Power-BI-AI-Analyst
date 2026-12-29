/**
 * Phase 1.1 Automated Unit & Scenario Tests
 *
 * Covers all 10 required cases:
 *  1. Existing supported column request
 *  2. Existing supported measure request
 *  3. Unsupported metric request
 *  4. Unsupported column request
 *  5. Ambiguous business terminology
 *  6. Valid business synonym with documented mapping
 *  7. Gemini attempting to substitute an unrelated column
 *  8. Schema validation failure preventing MCP DAX execution
 *  9. GD024 unordered comparison (TOPN without ORDER BY)
 * 10. Explicit ORDER BY comparison
 */

const assert = require('assert');
const {
  detectUnsupportedConcepts,
  validateDaxAgainstSchema,
  validateAskGrounding,
  executeGroundedAsk
} = require('../../schemaGrounding.cjs');
const {
  compareResults,
  isOrderSensitiveQuery
} = require('./validator.cjs');

const GOLD_SCHEMA = {
  tables: [
    {
      name: 'Gold_final',
      columns: [
        { name: 'date', dataType: 'dateTime' },
        { name: 'region', dataType: 'string' },
        { name: 'service', dataType: 'string' },
        { name: 'usage_units', dataType: 'int64' },
        { name: 'peak_usage_units', dataType: 'int64' },
        { name: 'demand_actual', dataType: 'int64' },
        { name: 'season', dataType: 'string' },
        { name: 'storage_tb', dataType: 'int64' },
        { name: 'vm_count', dataType: 'int64' },
        { name: 'downtime_min', dataType: 'int64' },
        { name: 'competitor_price_index', dataType: 'int64' }
      ]
    }
  ],
  measures: []
};

const MEASURE_SCHEMA = {
  tables: GOLD_SCHEMA.tables,
  measures: [
    { name: 'Total Usage', expression: "SUM('Gold_final'[usage_units])", description: 'Total usage units' },
    { name: 'Total Revenue', expression: '1000', description: 'Total revenue' }
  ]
};

const SYNONYM_SCHEMA = {
  tables: GOLD_SCHEMA.tables,
  measures: [],
  synonyms: {
    turnover: 'demand_actual',
    'cloud demand': 'demand_actual'
  }
};

async function runTests() {
  // 1. Existing supported column request
  {
    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: 'What is the total usage across all records?',
      schema: GOLD_SCHEMA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE ROW(\"TotalUsage\", SUM('Gold_final'[usage_units]))",
        explanation: 'Sums usage_units.'
      }),
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: ['TotalUsage'], rows: [{ TotalUsage: 629100022 }], executionTimeMs: 12 };
      }
    });
    assert.strictEqual(out.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    assert.strictEqual(out.queryResult.rows[0].TotalUsage, 629100022);
    console.log('PASS 1: Existing supported column request');
  }

  // 2. Existing supported measure request
  {
    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: 'What is Total Usage?',
      schema: MEASURE_SCHEMA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: 'EVALUATE ROW("TotalUsage", [Total Usage])',
        explanation: 'Evaluates [Total Usage] measure.'
      }),
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: ['TotalUsage'], rows: [{ TotalUsage: 629100022 }], executionTimeMs: 10 };
      }
    });
    assert.strictEqual(out.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    console.log('PASS 2: Existing supported measure request');
  }

  // 3. Unsupported metric request (e.g. revenue, profit margin)
  {
    let mcpCalls = 0;
    let llmCalls = 0;
    const out = await executeGroundedAsk({
      question: 'What was the total revenue?',
      schema: GOLD_SCHEMA,
      generateDaxFn: async () => {
        llmCalls++;
        return { status: 'supported', dax: "EVALUATE ROW(\"Rev\", SUM('Gold_final'[usage_units]))" };
      },
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: [], rows: [] };
      }
    });
    assert.strictEqual(out.blocked, true);
    assert.strictEqual(out.response.status, 'unsupported');
    assert.strictEqual(out.response.clarificationNeeded, true);
    assert.ok(out.response.unsupportedConcepts.includes('revenue'));
    assert.strictEqual(out.response.dax, '');
    assert.strictEqual(mcpCalls, 0);
    assert.strictEqual(llmCalls, 0);
    console.log('PASS 3: Unsupported metric request blocked without MCP execution');
  }

  // 4. Unsupported column request (e.g. customer churn, employees, product categories)
  {
    for (const q of [
      'Calculate customer churn by region.',
      'How many employees are assigned to each region?',
      'Compare product categories by sales.'
    ]) {
      let mcpCalls = 0;
      const out = await executeGroundedAsk({
        question: q,
        schema: GOLD_SCHEMA,
        generateDaxFn: async () => {
          throw new Error('Should not reach LLM when deterministic concept check blocks');
        },
        executeDaxFn: async () => {
          mcpCalls++;
          return { columns: [], rows: [] };
        }
      });
      assert.strictEqual(out.blocked, true, `Expected blocked for "${q}"`);
      assert.strictEqual(out.response.status, 'unsupported');
      assert.strictEqual(out.response.clarificationNeeded, true);
      assert.ok(out.response.unsupportedConcepts.length > 0);
      assert.strictEqual(mcpCalls, 0);
    }
    console.log('PASS 4: Unsupported column requests blocked without MCP execution');
  }

  // 5. Ambiguous business terminology (LLM asks for clarification)
  {
    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: 'Show overall performance by region.',
      schema: GOLD_SCHEMA,
      generateDaxFn: async () => ({
        status: 'clarification_needed',
        reason: 'ambiguous_request',
        unsupportedConcepts: ['performance'],
        clarificationNeeded: true,
        dax: '',
        message: 'Please clarify whether "performance" refers to usage_units, demand_actual, or downtime_min.'
      }),
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: [], rows: [] };
      }
    });
    assert.strictEqual(out.blocked, true);
    assert.strictEqual(out.response.status, 'clarification_needed');
    assert.strictEqual(out.response.clarificationNeeded, true);
    assert.strictEqual(mcpCalls, 0);
    console.log('PASS 5: Ambiguous business terminology returns clarification_needed without MCP execution');
  }

  // 6. Valid business synonym with documented mapping
  {
    // Without documented synonym, "revenue" is unsupported
    const withoutSyn = detectUnsupportedConcepts('What is the total revenue across regions?', GOLD_SCHEMA);
    assert.strictEqual(withoutSyn.supported, false);

    // With documented synonym mapping "revenue" -> "demand_actual", it is allowed
    const schemaWithSyn = {
      tables: GOLD_SCHEMA.tables,
      measures: [],
      synonyms: { revenue: 'demand_actual' }
    };
    const withSyn = detectUnsupportedConcepts('What is the total revenue across regions?', schemaWithSyn);
    assert.strictEqual(withSyn.supported, true);

    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: 'What is the total revenue across regions?',
      schema: schemaWithSyn,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"TotalRevenue\", SUM('Gold_final'[demand_actual]))",
        explanation: 'Sums demand_actual using documented revenue synonym.'
      }),
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: ['region', 'TotalRevenue'], rows: [{ region: 'East US', TotalRevenue: 209847261 }], executionTimeMs: 15 };
      }
    });
    assert.strictEqual(out.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    console.log('PASS 6: Valid business synonym with documented mapping');
  }

  // 7. Gemini attempting to substitute an unrelated column (bypassing precheck via validateAskGrounding)
  {
    const grounding = validateAskGrounding({
      question: 'What was the total revenue?',
      llmResult: {
        status: 'supported',
        dax: "EVALUATE ROW(\"TotalRevenue\", SUM('Gold_final'[usage_units]))",
        explanation: 'Substituted usage_units for revenue.'
      },
      schema: GOLD_SCHEMA
    });
    assert.strictEqual(grounding.allowed, false);
    assert.strictEqual(grounding.status, 'unsupported');
    assert.ok(grounding.unsupportedConcepts.includes('revenue'));
    console.log('PASS 7: Gemini attempting to substitute an unrelated column blocked');
  }

  // 8. Schema validation failure preventing MCP DAX execution (hallucinated column/table/measure)
  {
    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: 'Show total widgets by zone.',
      schema: GOLD_SCHEMA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[zone], \"Widgets\", SUM('Gold_final'[widgets]))",
        explanation: 'Hallucinated columns.'
      }),
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: [], rows: [] };
      }
    });
    assert.strictEqual(out.blocked, true);
    assert.strictEqual(out.response.reason, 'schema_validation_failed');
    assert.strictEqual(mcpCalls, 0);

    const daxCheck = validateDaxAgainstSchema("EVALUATE ROW(\"X\", [MissingMeasure])", GOLD_SCHEMA);
    assert.strictEqual(daxCheck.valid, false);
    assert.ok(daxCheck.missingMeasures.includes('[MissingMeasure]'));

    // Regression test (FN_MOCK_6): alias cannot disguise an invalid self-referenced measure
    const aliasDisguiseCheck = validateDaxAgainstSchema('EVALUATE ROW("FakeMeasure", [FakeMeasure])', GOLD_SCHEMA);
    assert.strictEqual(aliasDisguiseCheck.valid, false);
    assert.ok(aliasDisguiseCheck.missingMeasures.includes('[FakeMeasure]'));
    console.log('PASS 8: Schema validation failure prevents MCP DAX execution');
  }

  // 9. GD024 unordered comparison (TOPN without ORDER BY)
  {
    const gd024Dax = "EVALUATE TOPN(2, SUMMARIZECOLUMNS('Gold_final'[region], \"TotalDemand\", SUM('Gold_final'[demand_actual])), [TotalDemand], DESC)";
    assert.strictEqual(isOrderSensitiveQuery(gd024Dax), false, 'TOPN without ORDER BY must not enforce row order');

    const cmp = compareResults(
      [
        { region: 'East US', TotalDemand: 209847261 },
        { region: 'West Europe', TotalDemand: 209783526 }
      ],
      ['region', 'TotalDemand'],
      [
        { region: 'West Europe', TotalDemand: 209783526 },
        { region: 'East US', TotalDemand: 209847261 }
      ],
      { ordered: isOrderSensitiveQuery(gd024Dax) }
    );
    assert.strictEqual(cmp.status, 'PASS');
    console.log('PASS 9: GD024 unordered TOPN comparison passes while validating all values');
  }

  // 10. Explicit ORDER BY comparison
  {
    const orderedDax = "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"TotalUsage\", SUM('Gold_final'[usage_units])) ORDER BY [TotalUsage] DESC";
    assert.strictEqual(isOrderSensitiveQuery(orderedDax), true, 'Explicit ORDER BY must enforce row order');

    const cmpFail = compareResults(
      [
        { region: 'East US', TotalUsage: 209847261 },
        { region: 'West Europe', TotalUsage: 209783526 }
      ],
      ['region', 'TotalUsage'],
      [
        { region: 'West Europe', TotalUsage: 209783526 },
        { region: 'East US', TotalUsage: 209847261 }
      ],
      { ordered: isOrderSensitiveQuery(orderedDax) }
    );
    assert.strictEqual(cmpFail.status, 'FAIL');

    // Regression test (FP_F2): ORDER BY [Alias] must not parse "BY" as a table name
    const orderByCheck = validateDaxAgainstSchema(orderedDax, GOLD_SCHEMA);
    assert.strictEqual(orderByCheck.valid, true, `Expected ORDER BY [Alias] to pass schema check, got: ${orderByCheck.errors.join('; ')}`);
    console.log('PASS 10: Explicit ORDER BY preserves strict row-order validation');
  }

  // 11. Multi-key TOPN sort alias validation (FP_F4)
  {
    const topn1 = "EVALUATE TOPN(1, SUMMARIZECOLUMNS('Gold_final'[region], \"TotalUsage\", SUM('Gold_final'[usage_units])), [TotalUsage], DESC)";
    assert.strictEqual(validateDaxAgainstSchema(topn1, GOLD_SCHEMA).valid, true, '1-key TOPN should pass');

    const topn2 = "EVALUATE TOPN(1, SUMMARIZECOLUMNS('Gold_final'[region], \"TotalVMCount\", SUM('Gold_final'[vm_count]), \"TotalStorageTB\", SUM('Gold_final'[storage_tb])), [TotalVMCount], DESC, [TotalStorageTB], DESC)";
    assert.strictEqual(validateDaxAgainstSchema(topn2, GOLD_SCHEMA).valid, true, '2-key TOPN (FP_F4) should pass');

    const topn3 = "EVALUATE TOPN(1, SUMMARIZECOLUMNS('Gold_final'[region], \"K1\", SUM('Gold_final'[vm_count]), \"K2\", SUM('Gold_final'[storage_tb]), \"K3\", SUM('Gold_final'[usage_units])), [K1], DESC, [K2], ASC, [K3], DESC)";
    assert.strictEqual(validateDaxAgainstSchema(topn3, GOLD_SCHEMA).valid, true, '3-key TOPN should pass');

    const invalid2nd = "EVALUATE TOPN(1, SUMMARIZECOLUMNS('Gold_final'[region], \"TotalVMCount\", SUM('Gold_final'[vm_count])), [TotalVMCount], DESC, [InvalidSecondAlias], DESC)";
    const res2 = validateDaxAgainstSchema(invalid2nd, GOLD_SCHEMA);
    assert.strictEqual(res2.valid, false, 'Invalid 2nd TOPN sort alias must fail');
    assert.ok(res2.missingMeasures.includes('[InvalidSecondAlias]'));

    const invalid3rd = "EVALUATE TOPN(1, SUMMARIZECOLUMNS('Gold_final'[region], \"K1\", SUM('Gold_final'[vm_count]), \"K2\", SUM('Gold_final'[storage_tb])), [K1], DESC, [K2], ASC, [InvalidThirdAlias], DESC)";
    const res3 = validateDaxAgainstSchema(invalid3rd, GOLD_SCHEMA);
    assert.strictEqual(res3.valid, false, 'Invalid 3rd TOPN sort alias must fail');
    assert.ok(res3.missingMeasures.includes('[InvalidThirdAlias]'));

    const fakeOutsideSort = "EVALUATE TOPN(1, SUMMARIZECOLUMNS('Gold_final'[region], \"TotalVMCount\", [FakeMeasure]), [TotalVMCount], DESC)";
    const resFake = validateDaxAgainstSchema(fakeOutsideSort, GOLD_SCHEMA);
    assert.strictEqual(resFake.valid, false, 'Fake measure inside TOPN table expression must fail');
    assert.ok(resFake.missingMeasures.includes('[FakeMeasure]'));

    // String literal inside filter must NOT be treated as an output alias
    const filterLiteralAsAlias = "EVALUATE TOPN(1, CALCULATETABLE(SUMMARIZECOLUMNS('Gold_final'[region], \"TotalUsage\", SUM('Gold_final'[usage_units])), 'Gold_final'[region] = \"East US\"), [East US], DESC)";
    assert.strictEqual(validateDaxAgainstSchema(filterLiteralAsAlias, GOLD_SCHEMA).valid, false, 'Filter string literal must not be treated as sort alias');

    // Valid normal column and measure query still passes
    assert.strictEqual(validateDaxAgainstSchema('EVALUATE ROW("M", [Total Usage])', MEASURE_SCHEMA).valid, true);
    console.log('PASS 11: Multi-key TOPN sort aliases (1/2/3 keys), invalid 2nd/3rd keys, and fake-measure rejection');
  }

  console.log('\nALL 11 PHASE 1.1 SCHEMA-GROUNDING & ORDERING TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
