const assert = require('assert');
const {
  validateDaxAgainstSchema,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  validateAskGrounding
} = require('../../schemaGrounding.cjs');

const SCHEMA = {
  tables: [
    {
      name: 'Gold_final',
      columns: [
        { name: 'date', dataType: 'DateTime' },
        { name: 'region', dataType: 'String', distinctValues: ['East US', 'West Europe', 'Central India'] },
        { name: 'service', dataType: 'String', distinctValues: ['Compute', 'Storage'] },
        { name: 'usage_units', dataType: 'Double' },
        { name: 'downtime_min', dataType: 'Double' },
        { name: 'MonthYear', dataType: 'String' },
        { name: 'MonthYearSort', dataType: 'Int64' }
      ]
    }
  ],
  measures: [
    {
      name: 'Total Storage Downtime',
      tableName: 'Gold_final',
      expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")'
    }
  ]
};

function runTests() {
  const results = [];
  function test(name, fn) {
    fn();
    results.push({ name, passed: true });
  }

  test('1. GD075 valid SUMMARIZE(ADDCOLUMNS(...), [Year], ...) alias scope passes', () => {
    const dax = 'EVALUATE SUMMARIZE(ADDCOLUMNS(\'Gold_final\', "Year", YEAR(\'Gold_final\'[date])), [Year], "TotalUsage", SUM(\'Gold_final\'[usage_units])) ORDER BY [Year] ASC';
    const res = validateDaxAgainstSchema(dax, SCHEMA);
    assert.strictEqual(res.valid, true, `Expected valid, got: ${res.errors.join('; ')}`);
  });

  test('2. Unknown alias inside SUMMARIZE and fake measure in SUMMARIZE output expr are rejected', () => {
    const unknownGroup = 'EVALUATE SUMMARIZE(ADDCOLUMNS(\'Gold_final\', "Year", YEAR(\'Gold_final\'[date])), [UnknownCol], "TotalUsage", SUM(\'Gold_final\'[usage_units]))';
    const r1 = validateDaxAgainstSchema(unknownGroup, SCHEMA);
    assert.strictEqual(r1.valid, false);
    assert(r1.missingMeasures.includes('[UnknownCol]'));

    const fakeExpr = 'EVALUATE SUMMARIZE(ADDCOLUMNS(\'Gold_final\', "Year", YEAR(\'Gold_final\'[date])), [Year], "Fake", [Fake])';
    const r2 = validateDaxAgainstSchema(fakeExpr, SCHEMA);
    assert.strictEqual(r2.valid, false);
    assert(r2.missingMeasures.includes('[Fake]'));
  });

  test('3. ROW fake-alias rejection preserved', () => {
    const rowFake = 'EVALUATE ROW("Fake", [Fake])';
    const res = validateDaxAgainstSchema(rowFake, SCHEMA);
    assert.strictEqual(res.valid, false);
    assert(res.missingMeasures.includes('[Fake]'));
  });

  test('4. Existing TOPN and ORDER BY protections preserved', () => {
    const validTopn = 'EVALUATE TOPN(3, SUMMARIZECOLUMNS(\'Gold_final\'[region], "TotalUsage", SUM(\'Gold_final\'[usage_units])), [TotalUsage], DESC) ORDER BY [TotalUsage] DESC';
    assert.strictEqual(validateDaxAgainstSchema(validTopn, SCHEMA).valid, true);

    const invalidTopn = 'EVALUATE TOPN(3, SUMMARIZECOLUMNS(\'Gold_final\'[region], "TotalUsage", SUM(\'Gold_final\'[usage_units])), [BogusKey], DESC)';
    assert.strictEqual(validateDaxAgainstSchema(invalidTopn, SCHEMA).valid, false);
  });

  test('5. GD079: "zero" matches 0 in FILTER(...)', () => {
    const q = 'List Storage records where usage_units is greater than zero.';
    const dax = 'EVALUATE FILTER(\'Gold_final\', \'Gold_final\'[service] = "Storage" && \'Gold_final\'[usage_units] > 0)';
    const intent = validateIntentToSchemaGrounding({ question: q, dax, schema: SCHEMA });
    assert.strictEqual(intent.valid, true);
    assert.strictEqual(intent.status, 'valid');
  });

  test('6. Unrequested numeric literals inside FILTER(...) remain rejected/uncertain', () => {
    const q = 'List Storage records.';
    const dax = 'EVALUATE FILTER(\'Gold_final\', \'Gold_final\'[service] = "Storage" && \'Gold_final\'[usage_units] > 99)';
    const intent = validateIntentToSchemaGrounding({ question: q, dax, schema: SCHEMA });
    assert.strictEqual(intent.valid, false);
    assert.strictEqual(intent.status, 'uncertain');
  });

  test('7. GD080: DATE(2025, 1, 1) matches 2025-01-01 in FILTER(...)', () => {
    const q = 'List records on or after 2025-01-01.';
    const dax = 'EVALUATE FILTER(\'Gold_final\', \'Gold_final\'[date] >= DATE(2025, 1, 1))';
    const intent = validateIntentToSchemaGrounding({ question: q, dax, schema: SCHEMA });
    assert.strictEqual(intent.valid, true);
    assert.strictEqual(intent.status, 'valid');
  });

  test('8. Unrequested DATE(...) literals inside FILTER(...) remain rejected/uncertain', () => {
    const q = 'List all records.';
    const dax = 'EVALUATE FILTER(\'Gold_final\', \'Gold_final\'[date] >= DATE(2024, 6, 15))';
    const intent = validateIntentToSchemaGrounding({ question: q, dax, schema: SCHEMA });
    assert.strictEqual(intent.valid, false);
    assert.strictEqual(intent.status, 'uncertain');
  });

  test('9. GD076 remains conservatively blocked as uncertain', () => {
    const q = 'Show total usage for each MonthYear in 2024 ordered chronologically.';
    const dax = 'EVALUATE FILTER(SUMMARIZECOLUMNS(\'Gold_final\'[MonthYear], \'Gold_final\'[MonthYearSort], "TotalUsage", SUM(\'Gold_final\'[usage_units])), \'Gold_final\'[MonthYearSort] >= 202401 && \'Gold_final\'[MonthYearSort] <= 202412) ORDER BY \'Gold_final\'[MonthYearSort] ASC';
    const intent = validateIntentToSchemaGrounding({ question: q, dax, schema: SCHEMA });
    assert.strictEqual(intent.valid, false);
    assert.strictEqual(intent.status, 'uncertain');
    const gate = evaluatePreExecutionGate({
      grounding: validateAskGrounding({ question: q, llmResult: { status: 'supported', dax }, schema: SCHEMA }),
      intentGrounding: intent
    });
    assert.strictEqual(gate.allowed, false);
  });

  test('10. GD008 inherited measure-filter protection remains intact', () => {
    const q = 'What is the total downtime in minutes?';
    const dax = 'EVALUATE ROW("Total Downtime Minutes", CALCULATE(SUM(\'Gold_final\'[downtime_min]), \'Gold_final\'[service] = "Storage"))';
    const intent = validateIntentToSchemaGrounding({ question: q, dax, schema: SCHEMA });
    assert.strictEqual(intent.valid, false);
    assert.strictEqual(intent.status, 'invalid');
    assert(intent.issues.some((i) => i.type === 'inherited_unrequested_measure_filter'));
  });

  console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
}

runTests();
