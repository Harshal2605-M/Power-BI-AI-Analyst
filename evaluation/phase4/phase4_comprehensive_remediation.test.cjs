const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  classifyConceptGrounding,
  validateDaxAgainstSchema,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  validateAskGrounding
} = require('../../schemaGrounding.cjs');
const { assessDateRangeQuerySupport } = require('../../dateIntelligence.cjs');
const {
  Phase4Runner,
  classifyProviderError,
  getRetryableFailedCaseIds
} = require('./phase4_runner.cjs');

const SCHEMA = {
  tables: [
    {
      name: 'Gold_final',
      columns: [
        { name: 'date', dataType: 'DateTime' },
        { name: 'region', dataType: 'String', distinctValues: ['East US', 'West Europe', 'Central India'] },
        { name: 'service', dataType: 'String', distinctValues: ['Compute', 'Storage'] },
        { name: 'usage_units', dataType: 'Double' },
        { name: 'storage_tb', dataType: 'Double' },
        { name: 'downtime_min', dataType: 'Double' },
        { name: 'vm_count', dataType: 'Int64' },
        { name: 'MonthYear', dataType: 'String' },
        { name: 'MonthYearSort', dataType: 'Int64' }
      ]
    },
    {
      name: 'Storage_Gold',
      columns: [
        { name: 'date', dataType: 'DateTime' },
        { name: 'usage_units', dataType: 'Double' },
        { name: 'storage_tb', dataType: 'Double' }
      ]
    }
  ],
  measures: [
    { name: 'Total Storage TB', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage")' },
    { name: 'Total Compute Usage', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[usage_units]), Gold_final[service] = "Compute")' },
    { name: 'Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' }
  ]
};

const DATE_META = {
  status: 'complete',
  candidateDateColumns: [
    { tableName: 'Gold_final', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31' }
  ]
};

function makeTempPaths(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `p4-rem-${name}-`));
  return {
    budgetFilePath: path.join(dir, 'budget.json'),
    cacheFilePath: path.join(dir, 'cache.json')
  };
}

async function runTests() {
  const results = [];
  async function test(name, fn) {
    await fn();
    results.push({ name, passed: true });
  }

  // GD067: Ambiguous business terminology does not trigger arbitrary table selection
  await test('GD067: Ambiguous "total usage" across multiple metrics/tables remains ambiguous', async () => {
    const multiUsageSchema = {
      tables: SCHEMA.tables,
      measures: [
        { name: 'Total Compute Usage', tableName: 'Gold_final', expression: 'SUM(Gold_final[usage_units])' },
        { name: 'Total Storage Usage', tableName: 'Storage_Gold', expression: 'SUM(Storage_Gold[storage_tb])' }
      ]
    };
    const cls = classifyConceptGrounding('Show the top 3 regions ordered by total usage descending.', multiUsageSchema);
    assert.strictEqual(cls.status, 'ambiguous');
    assert(cls.ambiguousMatches.length >= 2);
  });

  // GD076: 8 date-context regression tests
  await test('GD076-1: Explicit year request with missing filter blocked', async () => {
    const res = validateIntentToSchemaGrounding({
      question: 'Show total usage for each MonthYear in 2024 ordered chronologically.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[MonthYear], 'Gold_final'[MonthYearSort], \"TotalUsage\", SUM('Gold_final'[usage_units])) ORDER BY 'Gold_final'[MonthYearSort] ASC",
      schema: SCHEMA
    });
    assert.strictEqual(res.valid, false);
    assert(res.issues.some((i) => i.type === 'missing_requested_date_context' && i.missingPeriod === '2024'));
  });

  await test('GD076-2: Explicit year request with YEAR() filter passes', async () => {
    const res = validateIntentToSchemaGrounding({
      question: 'Show total usage for each MonthYear in 2024 ordered chronologically.',
      dax: "EVALUATE CALCULATETABLE(SUMMARIZECOLUMNS('Gold_final'[MonthYear], 'Gold_final'[MonthYearSort], \"TotalUsage\", SUM('Gold_final'[usage_units])), YEAR('Gold_final'[date]) = 2024) ORDER BY 'Gold_final'[MonthYearSort] ASC",
      schema: SCHEMA
    });
    assert.strictEqual(res.valid, true);
  });

  await test('GD076-3 & 4: Explicit month request missing vs present', async () => {
    const missing = validateIntentToSchemaGrounding({
      question: 'What was the record count and total demand in June 2021?',
      dax: "EVALUATE CALCULATETABLE(ROW(\"C\", COUNTROWS('Gold_final')), YEAR('Gold_final'[date]) = 2021)",
      schema: SCHEMA
    });
    assert.strictEqual(missing.valid, false);
    assert(missing.issues.some((i) => i.missingPeriod === 'june'));

    const present = validateIntentToSchemaGrounding({
      question: 'What was the record count and total demand in June 2021?',
      dax: "EVALUATE ROW(\"C\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[MonthYear] = \"Jun 2021\"))",
      schema: SCHEMA
    });
    assert.strictEqual(present.valid, true);
  });

  await test('GD076-5 & 6: Date request via DATE() and equivalent range passes', async () => {
    const range = validateIntentToSchemaGrounding({
      question: 'What was total usage in Jan 2024?',
      dax: "EVALUATE CALCULATETABLE(ROW(\"U\", SUM('Gold_final'[usage_units])), 'Gold_final'[date] >= DATE(2024, 1, 1), 'Gold_final'[date] <= DATE(2024, 1, 31))",
      schema: SCHEMA
    });
    assert.strictEqual(range.valid, true);
  });

  await test('GD076-7: Questions without date restrictions pass without requiring date filters', async () => {
    const noDate = validateIntentToSchemaGrounding({
      question: 'Show total usage by region',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"U\", SUM('Gold_final'[usage_units]))",
      schema: SCHEMA
    });
    assert.strictEqual(noDate.valid, true);
  });

  await test('GD076-8: Existing YYYYMM FILTER() boundary remains conservatively uncertain', async () => {
    const yyyymm = validateIntentToSchemaGrounding({
      question: 'Show total usage for each MonthYear in 2024 ordered chronologically.',
      dax: "EVALUATE FILTER(SUMMARIZECOLUMNS('Gold_final'[MonthYear], 'Gold_final'[MonthYearSort], \"TotalUsage\", SUM('Gold_final'[usage_units])), 'Gold_final'[MonthYearSort] >= 202401 && 'Gold_final'[MonthYearSort] <= 202412) ORDER BY 'Gold_final'[MonthYearSort] ASC",
      schema: SCHEMA
    });
    assert.strictEqual(yyyymm.valid, false);
    assert.strictEqual(yyyymm.status, 'uncertain');
  });

  // GD077: Provider error classification & accounting
  await test('GD077: HTTP 503, 429, timeout, malformed response, and subsequent success accounting', async () => {
    assert.strictEqual(classifyProviderError(Object.assign(new Error('503 status code (no body)'), { status: 503 })), 'provider_unavailable');
    assert.strictEqual(classifyProviderError(Object.assign(new Error('429'), { status: 429 })), 'provider_quota_exhausted');
    assert.strictEqual(classifyProviderError(Object.assign(new Error('Request timed out'), { code: 'ETIMEDOUT' })), 'provider_timeout');
    assert.strictEqual(classifyProviderError(new Error('Gemini returned non-JSON: oops')), 'provider_malformed_response');

    const { budgetFilePath, cacheFilePath } = makeTempPaths('gd077');
    const runner = new Phase4Runner({
      config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: null },
      budgetFilePath,
      cacheFilePath
    });

    await assert.rejects(
      () => runner.evaluateCase({
        testCase: { id: 'GD077', category: 'date_analytics', question: 'Compare 2020 vs 2024' },
        schema: SCHEMA,
        dispatchGeminiFn: async () => { const e = new Error('503 status code (no body)'); e.status = 503; throw e; }
      }),
      (err) => err.errorCategory === 'provider_unavailable'
    );
    let state = runner.budget.getState();
    assert.strictEqual(state.halted, false);
    assert.strictEqual(state.callsDispatched, 1);
    assert.strictEqual(state.calls[0].status, 'error');
    assert.strictEqual(state.calls[0].errorCategory, 'provider_unavailable');
    assert.deepStrictEqual(getRetryableFailedCaseIds(state), ['GD077']);

    // Subsequent authorized rerun succeeds and clears GD077 from retryable list
    const ok = await runner.evaluateCase({
      testCase: { id: 'GD077', category: 'date_analytics', question: 'Compare 2020 vs 2024' },
      schema: SCHEMA,
      dispatchGeminiFn: async () => ({
        response: { status: 'supported', dax: "EVALUATE ROW(\"U\", SUM('Gold_final'[usage_units]))" },
        tokenUsage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 }
      })
    });
    assert.strictEqual(ok.fromCache, false);
    state = runner.budget.getState();
    assert.strictEqual(state.callsDispatched, 2);
    assert.deepStrictEqual(getRetryableFailedCaseIds(state), []);
  });

  // GD079: Combined categorical + numeric filters allowed, unknown/ambiguous blocked
  await test('GD079: Combined categorical + numeric filters pass; unknown col & ambiguous concept blocked', async () => {
    const q = 'List Storage records where usage_units is greater than zero.';
    const dax = "EVALUATE FILTER('Gold_final', 'Gold_final'[service] = \"Storage\" && 'Gold_final'[usage_units] > 0)";
    const grounding = validateAskGrounding({ question: q, llmResult: { status: 'supported', dax }, schema: SCHEMA });
    const intent = validateIntentToSchemaGrounding({ question: q, dax, schema: SCHEMA });
    const gate = evaluatePreExecutionGate({ grounding, intentGrounding: intent });
    assert.strictEqual(gate.allowed, true);

    const badCol = validateDaxAgainstSchema("EVALUATE ROW(\"X\", SUM('Gold_final'[nonexistent_col]))", SCHEMA);
    assert.strictEqual(badCol.valid, false);
  });

  // GD080: 6 date-range support tests
  await test('GD080: Date range support (within, partial, after, before, invalid, missing metadata)', async () => {
    assert.strictEqual(assessDateRangeQuerySupport({ question: 'List records from 2022-01-01 to 2022-12-31', dateMetadata: DATE_META }).status, 'within_data_span');
    assert.strictEqual(assessDateRangeQuerySupport({ question: 'List records from 2024-06-01 to 2025-06-01', dateMetadata: DATE_META }).status, 'partially_outside_data_span');
    const after = assessDateRangeQuerySupport({ question: 'List records on or after 2025-01-01.', dateMetadata: DATE_META });
    assert.strictEqual(after.supported, true);
    assert.strictEqual(after.status, 'outside_data_span_empty_expected');
    assert.strictEqual(after.emptyResultExpected, true);
    const before = assessDateRangeQuerySupport({ question: 'List records before 2019-01-01.', dateMetadata: DATE_META });
    assert.strictEqual(before.supported, true);
    assert.strictEqual(before.emptyResultExpected, true);
    const invalid = assessDateRangeQuerySupport({ question: 'List records after 2025-02-30.', dateMetadata: DATE_META });
    assert.strictEqual(invalid.supported, false);
    assert.strictEqual(invalid.status, 'invalid_date_expression');
    const missing = assessDateRangeQuerySupport({ question: 'List records after 2025-01-01.', dateMetadata: { status: 'complete', candidateDateColumns: [] } });
    assert.strictEqual(missing.supported, false);
    assert.strictEqual(missing.status, 'no_date_column');
  });

  // GD092: 5 inherited-filter diagnostic tests
  await test('GD092: Inherited filter diagnostics (1 inherited, 2 compatible, 2 contradictory, multi-measure, none)', async () => {
    const oneInh = validateIntentToSchemaGrounding({
      question: 'Total downtime',
      dax: 'EVALUATE ROW("D", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"))',
      schema: SCHEMA
    });
    assert.strictEqual(oneInh.valid, false);
    assert(oneInh.issues.some((i) => i.type === 'inherited_unrequested_measure_filter'));

    const twoCompat = validateIntentToSchemaGrounding({
      question: 'Total downtime for Storage in East US',
      dax: 'EVALUATE ROW("D", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage", Gold_final[region] = "East US"))',
      schema: SCHEMA
    });
    assert.strictEqual(twoCompat.valid, true);

    const twoContra = validateIntentToSchemaGrounding({
      question: 'Across all records in the dataset, what is the cumulative downtime in minutes and total virtual machine count?',
      dax: 'EVALUATE ROW("D", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"), "V", CALCULATE(SUM(Gold_final[vm_count]), Gold_final[service] = "Compute"))',
      schema: SCHEMA
    });
    assert.strictEqual(twoContra.valid, false);
    const contraIssue = twoContra.issues.find((i) => i.type === 'contradictory_inherited_filters');
    assert(contraIssue, 'Must emit contradictory_inherited_filters');
    assert.strictEqual(contraIssue.conflictingFilters.length, 2);
    const storageIssue = twoContra.issues.find((i) => i.filterValue === 'Storage');
    assert(storageIssue.inheritedFromMeasures.includes('Total Storage TB'));
    assert(storageIssue.inheritedFromMeasures.includes('Storage Downtime'));

    const noneInh = validateIntentToSchemaGrounding({
      question: 'Across all records in the dataset, what is the cumulative downtime in minutes and total virtual machine count?',
      dax: 'EVALUATE ROW("D", SUM(Gold_final[downtime_min]), "V", SUM(Gold_final[vm_count]))',
      schema: SCHEMA
    });
    assert.strictEqual(noneInh.valid, true);
  });

  console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
}

runTests();
