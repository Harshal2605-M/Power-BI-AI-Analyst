const assert = require('assert');
const {
  detectUnsupportedConcepts,
  classifyConceptGrounding,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  validateAskGrounding
} = require('../../schemaGrounding.cjs');

const TELECOM_SCHEMA = {
  tables: [
    {
      name: 'Subscribers',
      columns: [
        { name: 'SubID', dataType: 'Int64' },
        { name: 'PlanType', dataType: 'String' },
        { name: 'BillingDate', dataType: 'DateTime' }
      ]
    },
    {
      name: 'Calendar',
      columns: [{ name: 'Date', dataType: 'DateTime' }]
    }
  ],
  measures: [
    { name: 'Customer Churn Rate', tableName: 'Subscribers', expression: "DIVIDE(COUNTROWS(FILTER('Subscribers', ...)), COUNTROWS('Subscribers'), 0)" },
    { name: 'Network Utilization', tableName: 'Subscribers', expression: "AVERAGE('Subscribers'[SubID])" },
    { name: 'Monthly Revenue', tableName: 'Subscribers', expression: "SUM('Subscribers'[SubID])" },
    { name: 'Annual Revenue', tableName: 'Subscribers', expression: "SUM('Subscribers'[SubID])" }
  ],
  synonyms: {
    'attrition': '[Customer Churn Rate]'
  }
};

const FISCAL_SCHEMA = {
  tables: [
    {
      name: 'Ledger',
      columns: [
        { name: 'PostDate', dataType: 'DateTime' },
        { name: 'Amount', dataType: 'Double' }
      ]
    },
    {
      name: 'FiscalCalendar',
      columns: [
        { name: 'Date', dataType: 'DateTime' },
        { name: 'FiscalYear', dataType: 'Int64' },
        { name: 'FiscalQuarter', dataType: 'String' }
      ]
    }
  ],
  measures: [
    { name: 'Operating Profit', tableName: 'Ledger', expression: "SUM('Ledger'[Amount])" }
  ],
  localeMonths: {
    janvier: 1,
    fevrier: 2
  }
};

function runTests() {
  const results = [];
  function test(name, fn) {
    fn();
    results.push({ name, passed: true });
  }

  test('1. Known business concept supported by a measure (churn -> [Customer Churn Rate])', () => {
    const det = detectUnsupportedConcepts('What is our customer churn rate?', TELECOM_SCHEMA);
    assert.strictEqual(det.supported, true);
    const cls = classifyConceptGrounding('What is our customer churn rate?', TELECOM_SCHEMA);
    assert.strictEqual(cls.status, 'supported');
  });

  test('2. Unfamiliar but discoverable business concept (utilization -> [Network Utilization]; synonym attrition)', () => {
    const det = detectUnsupportedConcepts('Show network utilization by plan', TELECOM_SCHEMA);
    assert.strictEqual(det.supported, true);
    const synCls = classifyConceptGrounding('What is our attrition?', TELECOM_SCHEMA);
    assert.strictEqual(synCls.status, 'mapped_by_synonym');
    assert.strictEqual(synCls.mappedViaSynonyms[0].target, '[Customer Churn Rate]');
  });

  test('3. Unsupported business concept (loan delinquency / claims / manufacturing yield not in Telecom schema)', () => {
    const det = detectUnsupportedConcepts('Show loan delinquency rate and claims', TELECOM_SCHEMA);
    assert.strictEqual(det.supported, false);
    assert(det.unsupportedConcepts.includes('loan delinquency'));
    assert(det.unsupportedConcepts.includes('claims'));
  });

  test('4. Ambiguous concept requiring clarification (multiple revenue measures)', () => {
    const cls = classifyConceptGrounding('Show revenue by plan', TELECOM_SCHEMA);
    assert.strictEqual(cls.status, 'ambiguous');
    assert(cls.ambiguousMatches.includes('Monthly Revenue'));
    assert(cls.ambiguousMatches.includes('Annual Revenue'));
  });

  test('5. Full month name (January 2024)', () => {
    const ok = validateIntentToSchemaGrounding({
      question: 'Previous month profit for January 2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date]), 'FiscalCalendar'[Date] >= DATE(2024, 1, 1) && 'FiscalCalendar'[Date] <= DATE(2024, 1, 31)))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(ok.valid, true);
  });

  test('6. Month abbreviation (Jan 2024, Feb 2024, Sept 2024)', () => {
    const ok = validateIntentToSchemaGrounding({
      question: 'Previous month profit for Jan 2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date]), 'FiscalCalendar'[Date] >= DATE(2024, 1, 1) && 'FiscalCalendar'[Date] <= DATE(2024, 1, 31)))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(ok.valid, true);

    const missing = validateIntentToSchemaGrounding({
      question: 'Previous month profit for Sept 2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date]), YEAR('FiscalCalendar'[Date]) = 2024))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(missing.valid, false);
    assert(missing.issues.some((i) => i.type === 'missing_requested_date_context' && i.missingPeriod === 'september'));
  });

  test('7. YYYYMM format (202401)', () => {
    const ok = validateIntentToSchemaGrounding({
      question: 'Previous month profit for 202401',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date]), 'FiscalCalendar'[Date] >= DATE(2024, 1, 1) && 'FiscalCalendar'[Date] <= DATE(2024, 1, 31)))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(ok.valid, true);

    const missing = validateIntentToSchemaGrounding({
      question: 'Previous month profit for 202401',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date])))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(missing.valid, false);
    assert(missing.issues.some((i) => i.type === 'missing_requested_date_context' && i.missingPeriod === '202401'));
  });

  test('8. Numeric month/year (2024-01 and 01/2024)', () => {
    const okIso = validateIntentToSchemaGrounding({
      question: 'Previous month profit for 2024-01',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date]), DATE(2024, 1, 1) <= 'FiscalCalendar'[Date]))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(okIso.valid, true);

    const missingSlash = validateIntentToSchemaGrounding({
      question: 'Previous month profit for 01/2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date])))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(missingSlash.valid, false);
    assert(missingSlash.issues.some((i) => i.type === 'missing_requested_date_context' && i.missingPeriod === '01/2024'));
  });

  test('9. Fiscal year (FY2024) — supported when fiscal metadata present, uncertain when absent', () => {
    const ok = validateIntentToSchemaGrounding({
      question: 'Compare FY2024 profit with previous year',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], SAMEPERIODLASTYEAR('FiscalCalendar'[Date]), 'FiscalCalendar'[FiscalYear] = 2024))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(ok.valid, true);

    const missingFy = validateIntentToSchemaGrounding({
      question: 'Compare FY2024 profit with previous year',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], SAMEPERIODLASTYEAR('FiscalCalendar'[Date])))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(missingFy.valid, false);
    assert(missingFy.issues.some((i) => i.missingPeriod === 'FY2024'));

    // Model without fiscal metadata -> uncertain (clarification_needed)
    const noFiscal = validateIntentToSchemaGrounding({
      question: 'Compare FY2024 revenue with previous year',
      dax: "EVALUATE ROW(\"R\", CALCULATE([Monthly Revenue], SAMEPERIODLASTYEAR('Calendar'[Date]), YEAR('Calendar'[Date]) = 2024))",
      schema: TELECOM_SCHEMA
    });
    assert.strictEqual(noFiscal.status, 'uncertain');
    const gate = evaluatePreExecutionGate({
      grounding: validateAskGrounding({
        question: 'Compare FY2024 revenue with previous year',
        llmResult: { status: 'supported', dax: "EVALUATE ROW(\"R\", CALCULATE([Monthly Revenue], SAMEPERIODLASTYEAR('Calendar'[Date]), YEAR('Calendar'[Date]) = 2024))" },
        schema: TELECOM_SCHEMA
      }),
      intentGrounding: noFiscal
    });
    assert.strictEqual(gate.allowed, false);
    assert.strictEqual(gate.blockStatus, 'clarification_needed');
  });

  test('10. Fiscal quarter (Fiscal Q1 2024)', () => {
    const ok = validateIntentToSchemaGrounding({
      question: 'Previous quarter profit for Fiscal Q1 2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSQUARTER('FiscalCalendar'[Date]), 'FiscalCalendar'[FiscalYear] = 2024, 'FiscalCalendar'[FiscalQuarter] = \"Q1\"))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(ok.valid, true);

    const missingQ = validateIntentToSchemaGrounding({
      question: 'Previous quarter profit for Fiscal Q1 2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSQUARTER('FiscalCalendar'[Date]), 'FiscalCalendar'[FiscalYear] = 2024))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(missingQ.valid, false);
    assert(missingQ.issues.some((i) => i.type === 'missing_requested_date_context' && i.missingPeriod === 'Fiscal Q1 2024'));
  });

  test('11 & 12. Date expression in output string literal or comment does not satisfy date check', () => {
    const bad = validateIntentToSchemaGrounding({
      question: 'Previous month profit for Jan 2024',
      dax: 'EVALUATE ROW("Jan 2024 Profit", CALCULATE([Operating Profit], PREVIOUSMONTH(\'FiscalCalendar\'[Date]))) -- January 2024',
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(bad.valid, false);
    assert(bad.issues.some((i) => i.type === 'missing_requested_date_context'));
  });

  test('13 & 14. Incorrect date period blocked; correct date period + locale month allowed', () => {
    const wrongYear = validateIntentToSchemaGrounding({
      question: 'Previous month profit for February 2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date]), DATE(2023, 2, 1) <= 'FiscalCalendar'[Date]))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(wrongYear.valid, false);

    const localeOk = validateIntentToSchemaGrounding({
      question: 'Previous month profit for janvier 2024',
      dax: "EVALUATE ROW(\"P\", CALCULATE([Operating Profit], PREVIOUSMONTH('FiscalCalendar'[Date]), 'FiscalCalendar'[Date] >= DATE(2024, 1, 1) && 'FiscalCalendar'[Date] <= DATE(2024, 1, 31)))",
      schema: FISCAL_SCHEMA
    });
    assert.strictEqual(localeOk.valid, true);
  });

  console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
}

runTests();
