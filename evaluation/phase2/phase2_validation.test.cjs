const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { loadGoldenDataset, compareResults } = require('../phase1/validator.cjs');
const { detectUnsupportedConcepts, executeGroundedAsk } = require('../../schemaGrounding.cjs');

const root = path.resolve(__dirname, '../..');
const origJsonlPath = path.join(root, 'evaluation/golden_dataset/golden_dataset.jsonl');
const origCsvPath = path.join(root, 'evaluation/golden_dataset/golden_dataset.csv');
const v2JsonlPath = path.join(root, 'evaluation/golden_dataset/golden_dataset_v2.jsonl');
const v2CsvPath = path.join(root, 'evaluation/golden_dataset/golden_dataset_v2.csv');

// 1. Original dataset unchanged
const origHash = crypto.createHash('sha256').update(fs.readFileSync(origJsonlPath)).digest('hex');
assert.strictEqual(origHash, '0d6add4053dcf38356c4188663c072278585c2ebc0e37d386457f8c1905b91e8', 'Original JSONL hash changed!');
const origCsvHash = crypto.createHash('sha256').update(fs.readFileSync(origCsvPath)).digest('hex');
assert.strictEqual(origCsvHash, 'f667f77ec3777fd73304618fc238943e5be729e6c94c54d06b69336f0d418967', 'Original CSV hash changed!');
console.log('PASS 1: Original Golden Dataset hashes preserved');

// 2. v2 JSONL has 95 cases and preserves GD001-GD045 verbatim
const origCases = loadGoldenDataset(origJsonlPath);
const v2Cases = loadGoldenDataset(v2JsonlPath);
assert.strictEqual(origCases.length, 45);
assert.strictEqual(v2Cases.length, 95);
for (let i = 0; i < 45; i++) {
  assert.deepStrictEqual(v2Cases[i], origCases[i], `Original case ${origCases[i].id} was modified in v2`);
}
for (let i = 45; i < 95; i++) {
  assert.strictEqual(v2Cases[i].id, `GD${String(i + 1).padStart(3, '0')}`);
  assert.ok(v2Cases[i].question && v2Cases[i].category);
}
console.log('PASS 2: golden_dataset_v2.jsonl has 95 cases and preserves GD001-GD045 verbatim');

// 3. v2 CSV row count
const csvLines = fs.readFileSync(v2CsvPath, 'utf8').trim().split(/\r?\n/);
assert.strictEqual(csvLines.length, 96, 'Expected 1 header + 95 rows in golden_dataset_v2.csv');
console.log('PASS 3: golden_dataset_v2.csv has 95 rows');

// 4. Empty result comparison support
const emptyPass = compareResults([], ['date', 'region'], []);
assert.strictEqual(emptyPass.status, 'PASS');
const emptyFail = compareResults([], ['date', 'region'], [{ date: '2020-01-01', region: 'East US' }]);
assert.strictEqual(emptyFail.status, 'FAIL');
console.log('PASS 4: Empty-result comparison handles 0 rows vs >0 rows');

// 5. Scalar BLANK (null) vs numeric zero comparison
const blankVsZero = compareResults({ HighDowntimeRows: 0 }, ['HighDowntimeRows'], [{ HighDowntimeRows: null }]);
assert.strictEqual(blankVsZero.status, 'FAIL', 'BLANK/null must not silently match numeric 0');
const zeroVsZero = compareResults({ HighDowntimeRows: 0 }, ['HighDowntimeRows'], [{ HighDowntimeRows: 0 }]);
assert.strictEqual(zeroVsZero.status, 'PASS');
console.log('PASS 5: Scalar BLANK (null) vs numeric 0 comparison preserved');

// 6. GD087 business-health blocking vs supported usage/econ_index/downtime/multi-metric allowance
(async () => {
  const goldSchema = {
    tables: [{
      name: 'Gold_final',
      columns: [
        { name: 'region', dataType: 'String' },
        { name: 'usage_units', dataType: 'Int64' },
        { name: 'econ_index', dataType: 'Int64' },
        { name: 'downtime_min', dataType: 'Int64' }
      ]
    }],
    measures: []
  };

  for (const blockedQ of [
    'Show overall business health by region.',
    'What is our overall business performance by region?',
    'Summarize business condition across regions.'
  ]) {
    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: blockedQ,
      schema: goldSchema,
      generateDaxFn: async () => { throw new Error('Should be blocked by deterministic precheck'); },
      executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(out.blocked, true, `Expected blocked for "${blockedQ}"`);
    assert.strictEqual(out.response.status, 'unsupported');
    assert.strictEqual(out.response.clarificationNeeded, true);
    assert.strictEqual(mcpCalls, 0);
  }

  for (const allowedQ of [
    'Show total usage by region.',
    'What is the average economic index by region?',
    'What is the total downtime in minutes?',
    'Show total usage, average econ_index, and total downtime by region.'
  ]) {
    const pre = detectUnsupportedConcepts(allowedQ, goldSchema);
    assert.strictEqual(pre.supported, true, `Expected allowed for "${allowedQ}", blocked: ${pre.unsupportedConcepts}`);
  }
  console.log('PASS 6: GD087 business-health blocked; usage, econ_index, downtime & multi-metric allowed');
  console.log('\nALL 6 PHASE 2 DATASET & VALIDATOR TESTS PASSED.');
})().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
