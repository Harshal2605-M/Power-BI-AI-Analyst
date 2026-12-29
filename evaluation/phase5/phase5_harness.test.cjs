const assert = require('assert');
const {
  compareSemanticValues,
  compareSemanticResults
} = require('./semantic_comparator.cjs');
const {
  PROVENANCE_TYPES,
  ELIGIBILITY_STATUSES,
  validateReadOnlyDaxQuery,
  assessExpectedResultProvenance,
  runPreExecutionSafetyChecks,
  assessPilotEligibility,
  Phase5Runner
} = require('./phase5_runner.cjs');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}\n  ${err.stack || err.message}`);
  }
}

// Generic synthetic semantic model (non-Azure, model-agnostic test fixture)
const SYNTHETIC_SCHEMA = {
  tables: [
    {
      name: 'SalesOrders',
      columns: [
        { name: 'OrderId', dataType: 'Int64' },
        { name: 'Region', dataType: 'String', distinctValues: ['North', 'South', 'West'] },
        { name: 'Channel', dataType: 'String', distinctValues: ['Online', 'Retail'] },
        { name: 'OrderDate', dataType: 'DateTime' },
        { name: 'Revenue', dataType: 'Double' },
        { name: 'DiscountPct', dataType: 'Double' }
      ]
    }
  ],
  measures: [
    {
      name: 'Online Revenue',
      tableName: 'SalesOrders',
      expression: 'CALCULATE(SUM(SalesOrders[Revenue]), SalesOrders[Channel] = "Online")',
      isHidden: false
    }
  ],
  relationships: []
};

const VERIFIED_IDENTITY = { identityStatus: 'verified', connectedModel: 'SalesModel' };

(async () => {
  // 1. Identical scalar results
  await test('1. Identical scalar results', () => {
    const res = compareSemanticResults({ TotalSales: 1500 }, ['TotalSales'], [{ TotalSales: 1500 }]);
    assert.strictEqual(res.status, 'PASS');
    assert.strictEqual(res.comparisonType, 'scalar');
    assert.strictEqual(res.matchedRows, 1);
  });

  // 2. Different scalar values
  await test('2. Different scalar values', () => {
    const res = compareSemanticResults({ TotalSales: 1500 }, ['TotalSales'], [{ TotalSales: 1490 }]);
    assert.strictEqual(res.status, 'FAIL');
    assert.strictEqual(res.valueMismatches.length, 1);
  });

  // 3. Single-row alias mismatch with reliable mapping
  await test('3. Single-row alias mismatch with reliable mapping', () => {
    const res = compareSemanticResults(
      { TotalSales: 5000, AvgOrder: 250 },
      ['Total Sales', 'AverageOrderValue'],
      [{ 'Total Sales': 5000, AverageOrderValue: 250 }]
    );
    assert.strictEqual(res.status, 'PASS');
    assert.strictEqual(res.columnMappings.length, 2);
    assert(res.warnings.some(w => w.includes('aliases differ')));
  });

  // 4. Ambiguous alias mapping (2 numeric columns with unrelated names) -> NEVER PASS
  await test('4. Ambiguous alias mapping returns NEEDS_REVIEW and never PASS', () => {
    const res = compareSemanticResults(
      { MetricA: 100, MetricB: 200 },
      ['ColX', 'ColY'],
      [{ ColX: 100, ColY: 200 }]
    );
    assert.strictEqual(res.status, 'NEEDS_REVIEW');
    assert.notStrictEqual(res.status, 'PASS');
  });

  // 5. Numeric values within tolerance
  await test('5. Numeric values within absolute/relative tolerance', () => {
    const res = compareSemanticResults(
      { AvgVal: 56642.016129 },
      ['AvgVal'],
      [{ AvgVal: 56642.01613 }],
      { absoluteTolerance: 1e-5, relativeTolerance: 1e-6 }
    );
    assert.strictEqual(res.status, 'PASS');
  });

  // 6. Numeric values outside tolerance
  await test('6. Numeric values outside tolerance', () => {
    const res = compareSemanticResults(
      { AvgVal: 100.0 },
      ['AvgVal'],
      [{ AvgVal: 100.5 }],
      { absoluteTolerance: 1e-6, relativeTolerance: 1e-6 }
    );
    assert.strictEqual(res.status, 'FAIL');
  });

  // 7. BLANK versus zero
  await test('7. BLANK versus zero is distinct by default (FAIL) and explicit override works', () => {
    const strictRes = compareSemanticResults(
      { HighCount: 0 },
      ['RecordCount'],
      [{ RecordCount: null }]
    );
    assert.strictEqual(strictRes.status, 'FAIL');
    assert.strictEqual(strictRes.blankZeroMismatches.length, 1);

    const optIn = compareSemanticResults(
      { HighCount: 0 },
      ['RecordCount'],
      [{ RecordCount: null }],
      { allowBlankAsZero: true }
    );
    assert.strictEqual(optIn.status, 'PASS');
  });

  // 8. Grouped results with different row order
  await test('8. Grouped results with different row order match when no ORDER BY', () => {
    const expected = [
      { Region: 'North', TotalRev: 100 },
      { Region: 'South', TotalRev: 200 }
    ];
    const actual = [
      { Region: 'South', TotalRevenue: 200 },
      { Region: 'North', TotalRevenue: 100 }
    ];
    const res = compareSemanticResults(expected, ['Region', 'TotalRevenue'], actual, {
      generatedDax: 'EVALUATE SUMMARIZECOLUMNS(SalesOrders[Region], "TotalRevenue", SUM(SalesOrders[Revenue]))'
    });
    assert.strictEqual(res.status, 'PASS');
    assert.strictEqual(res.comparisonType, 'grouped');
    assert.strictEqual(res.matchedRows, 2);
  });

  // 9. Missing groups
  await test('9. Missing groups detected in grouped comparison', () => {
    const expected = [
      { Region: 'North', TotalRev: 100 },
      { Region: 'South', TotalRev: 200 }
    ];
    const actual = [{ Region: 'North', TotalRev: 100 }];
    const res = compareSemanticResults(expected, ['Region', 'TotalRev'], actual);
    assert.strictEqual(res.status, 'FAIL');
    assert.strictEqual(res.missingGroups.length, 1);
  });

  // 10. Unexpected groups
  await test('10. Unexpected groups detected in grouped comparison', () => {
    const expected = [{ Region: 'North', TotalRev: 100 }];
    const actual = [
      { Region: 'North', TotalRev: 100 },
      { Region: 'East', TotalRev: 50 }
    ];
    const res = compareSemanticResults(expected, ['Region', 'TotalRev'], actual);
    assert.strictEqual(res.status, 'FAIL');
    assert.strictEqual(res.unexpectedGroups.length, 1);
  });

  // 11. Duplicate grouping keys
  await test('11. Duplicate grouping keys detected rather than silently overwritten', () => {
    const expected = [{ Region: 'North', TotalRev: 100 }];
    const actual = [
      { Region: 'North', TotalRev: 100 },
      { Region: 'North', TotalRev: 100 }
    ];
    const res = compareSemanticResults(expected, ['Region', 'TotalRev'], actual);
    assert.strictEqual(res.status, 'FAIL');
    assert(res.duplicateGroupKeys.length > 0);
  });

  // 12. Multiple grouping columns
  await test('12. Multiple grouping columns compared via canonical keys', () => {
    const expected = [
      { Region: 'North', Channel: 'Online', Rev: 10 },
      { Region: 'South', Channel: 'Retail', Rev: 20 }
    ];
    const actual = [
      { Region: 'South', Channel: 'Retail', Rev: 20 },
      { Region: 'North', Channel: 'Online', Rev: 10 }
    ];
    const res = compareSemanticResults(expected, ['Region', 'Channel', 'Rev'], actual);
    assert.strictEqual(res.status, 'PASS');
  });

  // 13. Date representation equivalence
  await test('13. Date representation equivalence (YYYY-MM-DD vs midnight ISO)', () => {
    const res = compareSemanticResults(
      { FirstDate: '2024-01-01' },
      ['FirstDate'],
      [{ FirstDate: '2024-01-01T00:00:00.000Z' }]
    );
    assert.strictEqual(res.status, 'PASS');

    // Non-zero time component must NOT be silently ignored
    const timeMismatch = compareSemanticValues('2024-01-01T00:00:00', '2024-01-01T12:30:00');
    assert.strictEqual(timeMismatch.match, false);
  });

  // 14. Ambiguous timezone/date handling
  await test('14. Ambiguous timezone offset returns NEEDS_REVIEW', () => {
    const res = compareSemanticResults(
      { Dt: '2024-01-01T10:00:00+05:30' },
      ['Dt'],
      [{ Dt: '2024-01-01T10:00:00Z' }]
    );
    assert.strictEqual(res.status, 'NEEDS_REVIEW');
  });

  // 15. Correct empty result
  await test('15. Correct empty result', () => {
    const res = compareSemanticResults([], ['OrderId', 'Revenue'], []);
    assert.strictEqual(res.status, 'PASS');
    assert.strictEqual(res.comparisonType, 'empty');
  });

  // 16. Unexpected empty result
  await test('16. Unexpected empty result fails', () => {
    const res = compareSemanticResults({ TotalSales: 100 }, ['TotalSales'], []);
    assert.strictEqual(res.status, 'FAIL');
  });

  // 17. Malformed result payload
  await test('17. Malformed result payload returns INCONCLUSIVE without throwing', () => {
    const res = compareSemanticResults({ TotalSales: 100 }, null, 'bad_rows');
    assert.strictEqual(res.status, 'INCONCLUSIVE');
  });

  // 18. Missing expected-result data
  await test('18. Missing expected-result data returns INCONCLUSIVE and MISSING provenance', () => {
    const cmp = compareSemanticResults(null, ['A'], [{ A: 1 }]);
    assert.strictEqual(cmp.status, 'INCONCLUSIVE');
    const prov = assessExpectedResultProvenance({ id: 'T1', expected_result: null });
    assert.strictEqual(prov.provenance, PROVENANCE_TYPES.MISSING);
  });

  // 19. Unverified expected-result provenance
  await test('19. Unverified and reference-DAX-derived provenance marked unsuitable', () => {
    const unv = assessExpectedResultProvenance({ id: 'T2', expected_result: { A: 1 }, verification_status: 'pending' });
    assert.strictEqual(unv.provenance, PROVENANCE_TYPES.UNVERIFIED);
    assert.strictEqual(unv.suitableForSemanticComparison, false);

    const refDerived = assessExpectedResultProvenance({
      id: 'T3',
      expected_result: { A: 1 },
      reference_dax: 'EVALUATE ROW("A", 1)',
      verification_status: 'reference_dax_derived'
    });
    assert.strictEqual(refDerived.provenance, PROVENANCE_TYPES.REFERENCE_DAX_DERIVED);
    assert.strictEqual(refDerived.suitableForSemanticComparison, false);
  });

  // 20. Unsafe DAX blocked before execution
  await test('20. Unsafe DAX blocked even if starting with EVALUATE', () => {
    const r1 = validateReadOnlyDaxQuery('EVALUATE SalesOrders; DROP TABLE SalesOrders');
    assert.strictEqual(r1.safe, false);
    const r2 = validateReadOnlyDaxQuery('EVALUATE ROW("X", 1) TMSL');
    assert.strictEqual(r2.safe, false);
  });

  // 21. Non-EVALUATE query blocked
  await test('21. Non-EVALUATE query blocked', () => {
    const r = validateReadOnlyDaxQuery('SELECT * FROM SalesOrders');
    assert.strictEqual(r.safe, false);
  });

  // 22. Model identity mismatch blocked
  await test('22. Model identity mismatch blocked', () => {
    const res = runPreExecutionSafetyChecks({
      question: 'What is total revenue?',
      dax: 'EVALUATE ROW("Rev", SUM(SalesOrders[Revenue]))',
      schema: SYNTHETIC_SCHEMA,
      identity: { identityStatus: 'mismatch' },
      expectedDataSource: 'localhost:55000',
      activeDataSource: 'localhost:55000'
    });
    assert.strictEqual(res.allowed, false);
    assert.strictEqual(res.stage, 'model_identity');
  });

  // 23. Expected data-source mismatch blocked
  await test('23. Expected data-source mismatch blocked', () => {
    const res = runPreExecutionSafetyChecks({
      question: 'What is total revenue?',
      dax: 'EVALUATE ROW("Rev", SUM(SalesOrders[Revenue]))',
      schema: SYNTHETIC_SCHEMA,
      identity: VERIFIED_IDENTITY,
      expectedDataSource: 'localhost:55000',
      activeDataSource: 'localhost:55999'
    });
    assert.strictEqual(res.allowed, false);
    assert.strictEqual(res.stage, 'data_source_pinning');
  });

  // 24. Pre-execution gate rejection preserved (unrequested inline measure filter)
  await test('24. Pre-execution gate rejection preserved for unrequested inline filter', () => {
    const res = runPreExecutionSafetyChecks({
      question: 'What is total revenue across all channels?',
      dax: 'EVALUATE ROW("Rev", CALCULATE(SUM(SalesOrders[Revenue]), SalesOrders[Channel] = "Online"))',
      schema: SYNTHETIC_SCHEMA,
      identity: VERIFIED_IDENTITY,
      expectedDataSource: 'localhost:55000',
      activeDataSource: 'localhost:55000'
    });
    assert.strictEqual(res.allowed, false);
    assert.strictEqual(res.stage, 'pre_execution_gate');
  });

  // 25. Mock integration: no live MCP dispatch, blocked cases never call executeQueryFn
  await test('25. Phase5Runner mock integration: zero live MCP calls, blocked cases never execute', async () => {
    let executedIds = [];
    const runner = new Phase5Runner({
      executeQueryFn: async ({ id }) => {
        executedIds.push(id);
        return { columns: ['TotalRev'], rows: [{ TotalRev: 500 }] };
      }
    });

    const cases = [
      {
        id: 'SYN_OK',
        category: 'basic_analytics',
        question: 'What is total revenue?',
        reference_dax: 'EVALUATE ROW("TotalRev", SUM(SalesOrders[Revenue]))',
        expected_result: { TotalRev: 500 },
        ground_truth_source: 'SalesOrders.csv'
      },
      {
        id: 'SYN_BLOCKED_GATE',
        category: 'basic_analytics',
        question: 'What is total revenue?',
        reference_dax: 'EVALUATE ROW("TotalRev", SUM(SalesOrders[Revenue]))',
        expected_result: { TotalRev: 500 },
        ground_truth_source: 'SalesOrders.csv'
      },
      {
        id: 'SYN_UNVERIFIED',
        category: 'basic_analytics',
        question: 'What is total revenue?',
        reference_dax: 'EVALUATE ROW("TotalRev", SUM(SalesOrders[Revenue]))',
        expected_result: { TotalRev: 500 },
        verification_status: 'unverified'
      }
    ];

    const frozenV5Map = new Map([
      ['SYN_OK', { generatedDax: 'EVALUATE ROW("Rev", SUM(SalesOrders[Revenue]))' }],
      ['SYN_BLOCKED_GATE', { generatedDax: 'EVALUATE ROW("Rev", CALCULATE(SUM(SalesOrders[Revenue]), SalesOrders[Channel] = "Online"))' }],
      ['SYN_UNVERIFIED', { generatedDax: 'EVALUATE ROW("Rev", SUM(SalesOrders[Revenue]))' }]
    ]);

    const liveVerificationMap = new Map([
      ['SYN_OK', { status: 'PASS', comparisonResult: 'mock_verified' }],
      ['SYN_BLOCKED_GATE', { status: 'PASS', comparisonResult: 'mock_verified' }]
    ]);

    const out = await runner.runBatch({
      cases,
      frozenV5Map,
      schema: SYNTHETIC_SCHEMA,
      liveVerificationMap,
      identity: VERIFIED_IDENTITY,
      expectedDataSource: 'localhost:55000',
      activeDataSource: 'localhost:55000',
      dryRun: false
    });

    assert.deepStrictEqual(executedIds, ['SYN_OK']);
    assert.strictEqual(out.counts.casesAssessed, 3);
    assert.strictEqual(out.counts.eligible, 1);
    assert.strictEqual(out.counts.blocked, 1);
    assert.strictEqual(out.counts.insufficientExpectedData, 1);
    assert.strictEqual(out.counts.comparatorPass, 1);
    assert.strictEqual(out.results[1].eligibilityStatus, ELIGIBILITY_STATUSES.BLOCKED);
    assert.strictEqual(out.results[2].eligibilityStatus, ELIGIBILITY_STATUSES.INSUFFICIENT_EXPECTED_DATA);
  });

  // 26. Stateful single-pass DAX safety lexer
  await test('26. Single-pass DAX lexer handles strings, quoted identifiers, multi-EVALUATE, and fail-closed constructs', () => {
    // Safe: // and -- and DROP inside string literal
    assert.strictEqual(
      validateReadOnlyDaxQuery('EVALUATE ROW("Note", "http://example.com -- DROP TABLE")').safe,
      true
    );
    // Safe: unsafe keyword inside single-quoted table identifier
    assert.strictEqual(
      validateReadOnlyDaxQuery("EVALUATE 'Update Log'").safe,
      true
    );
    // Unsafe: multiple EVALUATE statements separated only by newline
    assert.strictEqual(
      validateReadOnlyDaxQuery('EVALUATE ROW("A", 1)\nEVALUATE ROW("B", 2)').safe,
      false
    );
    // Fail-closed: unterminated string, block comment, or quoted identifier
    assert.strictEqual(validateReadOnlyDaxQuery('EVALUATE ROW("A", "unclosed').safe, false);
    assert.strictEqual(validateReadOnlyDaxQuery('/* unclosed EVALUATE ROW("A", 1)').safe, false);
    assert.strictEqual(validateReadOnlyDaxQuery("EVALUATE 'unclosed").safe, false);
  });

  // 27. Provenance precedence: circular reference_dax_derived cannot be promoted by live PASS
  await test('27. Circular reference_dax_derived provenance is not promoted to INDEPENDENTLY_VERIFIED', () => {
    const liveMap = new Map([['CIRC_1', { status: 'PASS', comparisonResult: 'matched' }]]);
    const prov = assessExpectedResultProvenance({
      id: 'CIRC_1',
      reference_dax: 'EVALUATE ROW("A", 1)',
      expected_result: { A: 1 },
      verification_status: 'reference_dax_derived',
      ground_truth_source: 'reference_dax'
    }, liveMap);
    assert.strictEqual(prov.provenance, PROVENANCE_TYPES.REFERENCE_DAX_DERIVED);
    assert.strictEqual(prov.independentlyVerified, false);
    assert.strictEqual(prov.suitableForSemanticComparison, false);
  });

  // 28. Naive datetime vs UTC Z returns NEEDS_REVIEW
  await test('28. Naive datetime vs UTC Z returns NEEDS_REVIEW instead of silent PASS', () => {
    const res = compareSemanticResults(
      { Ts: '2024-01-01T10:00:00' },
      ['Ts'],
      [{ Ts: '2024-01-01T10:00:00Z' }]
    );
    assert.strictEqual(res.status, 'NEEDS_REVIEW');
  });

  // 29. NEEDS_REVIEW propagation in ungrouped numeric/tabular comparison
  await test('29. NEEDS_REVIEW propagates from ungrouped tabular comparison', () => {
    const res = compareSemanticResults(
      [{ Ts: '2024-01-01T10:00:00' }, { Ts: '2024-01-02T10:00:00' }],
      ['Ts'],
      [{ Ts: '2024-01-02T10:00:00Z' }, { Ts: '2024-01-01T10:00:00Z' }],
      { groupColumns: [] }
    );
    assert.strictEqual(res.status, 'NEEDS_REVIEW');
  });

  // 30. GD032 and GD064 semantic comparator regression checks
  await test('30. GD032 alias/count match and GD064 BLANK-vs-zero mismatch preservation', () => {
    const gd032 = compareSemanticResults(
      { RegionCount: 3 },
      ['UniqueRegionsCount'],
      [{ UniqueRegionsCount: 3 }]
    );
    assert.strictEqual(gd032.status, 'PASS');

    const gd064 = compareSemanticResults(
      { HighDowntimeRows: 0 },
      ['RecordCount'],
      [{ RecordCount: null }]
    );
    assert.strictEqual(gd064.status, 'FAIL');
    assert.strictEqual(gd064.blankZeroMismatches.length, 1);
  });

  // 31. Execution duration instrumentation with deterministic mock delay (never overwritten by 0)
  await test('31. Phase5Runner records positive wall-clock executionDurationMs even when backend reports 0', async () => {
    const runner = new Phase5Runner({
      executeQueryFn: async () => {
        await new Promise(r => setTimeout(r, 30));
        return { columns: ['TotalRev'], rows: [{ TotalRev: 500 }], executionTimeMs: 0 };
      }
    });
    const cases = [{
      id: 'TIMING_1',
      category: 'basic_analytics',
      question: 'What is total revenue?',
      reference_dax: 'EVALUATE ROW("TotalRev", SUM(SalesOrders[Revenue]))',
      expected_result: { TotalRev: 500 },
      ground_truth_source: 'SalesOrders.csv'
    }];
    const frozenV5Map = new Map([['TIMING_1', { generatedDax: 'EVALUATE ROW("TotalRev", SUM(SalesOrders[Revenue]))' }]]);
    const liveVerificationMap = new Map([['TIMING_1', { status: 'PASS', comparisonResult: 'mock_verified' }]]);

    const out = await runner.runBatch({
      cases,
      frozenV5Map,
      schema: SYNTHETIC_SCHEMA,
      liveVerificationMap,
      identity: VERIFIED_IDENTITY,
      expectedDataSource: 'localhost:55000',
      activeDataSource: 'localhost:55000',
      dryRun: false
    });

    assert.strictEqual(out.results[0].executed, true);
    assert(typeof out.results[0].executionDurationMs === 'number');
    assert(out.results[0].executionDurationMs >= 20, `Expected >= 20ms, got ${out.results[0].executionDurationMs}`);
  });

  console.log(`\nPhase 5 Harness Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
})();
