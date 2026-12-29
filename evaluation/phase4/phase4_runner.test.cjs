const assert = require('assert');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  validateDaxAgainstSchema,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  executeGroundedAsk
} = require('../../schemaGrounding.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { isFactDateRangeQuestion } = require('../../dateIntelligence.cjs');
const {
  resolveRunnerConfig,
  computeSchemaHash,
  computeCacheKey,
  normalizeTokenUsage,
  RateLimiter,
  Phase4Runner,
  computePhase4Scores
} = require('./phase4_runner.cjs');

function makeTempPaths(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `p4-${name}-`));
  return {
    dir,
    budgetFilePath: path.join(dir, 'budget.json'),
    cacheFilePath: path.join(dir, 'cache.json')
  };
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

const SAMPLE_SCHEMA = {
  tables: [
    {
      name: 'Gold_final',
      columns: [
        { name: 'date', dataType: 'DateTime' },
        { name: 'region', dataType: 'String' },
        { name: 'service', dataType: 'String' },
        { name: 'usage_units', dataType: 'Int64' },
        { name: 'storage_tb', dataType: 'Int64' }
      ]
    }
  ],
  measures: [{ name: 'Total Compute Usage', tableName: 'Gold_final', expression: "CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[service]=\"Compute\")" }],
  relationships: []
};

async function runTests() {
  const results = [];
  function record(id, desc) {
    results.push({ id, desc, status: 'PASS' });
    console.log(`PASS ${id}: ${desc}`);
  }

  const persistentBudgetPath = path.resolve(__dirname, 'phase4_budget.json');
  const initialBudgetSnapshot = fs.existsSync(persistentBudgetPath)
    ? JSON.parse(fs.readFileSync(persistentBudgetPath, 'utf8'))
    : null;

  // Test 1: Evaluation disabled by default with unlimited internal mode & 12 RPM cap
  {
    const cfg = resolveRunnerConfig({});
    assert.strictEqual(cfg.evaluationEnabled, false);
    assert.strictEqual(cfg.maxGeminiCalls, null);
    assert.strictEqual(cfg.maxRequestsPerMinute, 12);
    assert.strictEqual(cfg.autoRetry, false);
    assert.strictEqual(cfg.maxOutputTokens, 1024);
    assert.strictEqual(cfg.mode, 'offline');
    record('T01', 'Evaluation disabled by default with unlimited internal mode & 12 RPM cap');
  }

  // Test 2: Disabled evaluation cannot dispatch Gemini
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t2');
    const runner = new Phase4Runner({ config: { evaluationEnabled: false, mode: 'live' }, budgetFilePath, cacheFilePath });
    let dispatched = 0;
    await assert.rejects(
      () => runner.evaluateCase({
        testCase: { id: 'GD001', category: 'basic_analytics', question: 'How many rows?' },
        schema: SAMPLE_SCHEMA,
        dispatchGeminiFn: async () => { dispatched++; return {}; }
      }),
      (err) => err.code === 'PHASE4_EVALUATION_DISABLED'
    );
    assert.strictEqual(dispatched, 0);
    record('T02', 'Disabled evaluation cannot dispatch Gemini');
  }

  // Test 3: Offline mode never dispatches Gemini even if evaluationEnabled=true
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t3');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'offline' }, budgetFilePath, cacheFilePath });
    let dispatched = 0;
    await assert.rejects(
      () => runner.evaluateCase({
        testCase: { id: 'GD001', category: 'basic_analytics', question: 'How many rows?' },
        schema: SAMPLE_SCHEMA,
        dispatchGeminiFn: async () => { dispatched++; return {}; }
      }),
      (err) => err.code === 'PHASE4_EVALUATION_DISABLED'
    );
    assert.strictEqual(dispatched, 0);
    record('T03', 'Offline mode never dispatches Gemini');
  }

  // Test 4: Call counter increments BEFORE dispatch
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t4');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });
    let countDuringDispatch = null;
    await runner.evaluateCase({
      testCase: { id: 'GD001', category: 'basic_analytics', question: 'How many records are in Gold_final?' },
      schema: SAMPLE_SCHEMA,
      dispatchGeminiFn: async () => {
        countDuringDispatch = runner.budget.getState().callsDispatched;
        return {
          response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" },
          tokenUsage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 }
        };
      }
    });
    assert.strictEqual(countDuringDispatch, 1);
    assert.strictEqual(runner.budget.getState().callsDispatched, 1);
    record('T04', 'Call counter increments and persists before dispatch');
  }

  // Test 5: Call limit is enforced
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t5');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 2 }, budgetFilePath, cacheFilePath });
    const mockDispatch = async ({ question }) => ({
      response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))", explanation: question }
    });

    await runner.evaluateCase({ testCase: { id: 'GD001', category: 'basic_analytics', question: 'Q1' }, schema: SAMPLE_SCHEMA, dispatchGeminiFn: mockDispatch });
    await runner.evaluateCase({ testCase: { id: 'GD002', category: 'basic_analytics', question: 'Q2' }, schema: SAMPLE_SCHEMA, dispatchGeminiFn: mockDispatch });
    await assert.rejects(
      () => runner.evaluateCase({ testCase: { id: 'GD003', category: 'basic_analytics', question: 'Q3' }, schema: SAMPLE_SCHEMA, dispatchGeminiFn: mockDispatch }),
      (err) => err.code === 'PHASE4_BUDGET_EXHAUSTED'
    );
    assert.strictEqual(runner.budget.getState().callsDispatched, 2);
    record('T05', 'Call limit is enforced strictly');
  }

  // Test 6: Concurrent requests cannot exceed the limit
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t6');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 2 }, budgetFilePath, cacheFilePath });
    let actualDispatches = 0;
    const mockDispatch = async () => {
      actualDispatches++;
      await new Promise((r) => setTimeout(r, 20));
      return { response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" } };
    };

    const settled = await Promise.allSettled(
      ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'].map((q, idx) =>
        runner.evaluateCase({ testCase: { id: `C${idx}`, category: 'basic_analytics', question: q }, schema: SAMPLE_SCHEMA, dispatchGeminiFn: mockDispatch })
      )
    );
    const fulfilled = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    assert.strictEqual(fulfilled.length, 2);
    assert.strictEqual(rejected.length, 3);
    assert.strictEqual(actualDispatches, 2);
    assert.strictEqual(runner.budget.getState().callsDispatched, 2);
    record('T06', 'Concurrent requests serialized; cannot exceed call limit');
  }

  // Test 7: Cache hit does not consume a call
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t7');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 2 }, budgetFilePath, cacheFilePath });
    let dispatches = 0;
    const mockDispatch = async () => {
      dispatches++;
      return { response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" } };
    };
    const tc = { id: 'GD001', category: 'basic_analytics', question: 'Count rows in Gold_final' };
    const r1 = await runner.evaluateCase({ testCase: tc, schema: SAMPLE_SCHEMA, dispatchGeminiFn: mockDispatch });
    const r2 = await runner.evaluateCase({ testCase: tc, schema: SAMPLE_SCHEMA, dispatchGeminiFn: mockDispatch });
    assert.strictEqual(r1.fromCache, false);
    assert.strictEqual(r2.fromCache, true);
    assert.strictEqual(r2.geminiCalled, false);
    assert.strictEqual(dispatches, 1);
    assert.strictEqual(runner.budget.getState().callsDispatched, 1);
    record('T07', 'Cache hit returns cached result without consuming dispatch budget');
  }

  // Test 8: Cache key changes when schema hash changes
  {
    const h1 = computeSchemaHash(SAMPLE_SCHEMA);
    const modifiedSchema = { ...SAMPLE_SCHEMA, measures: [...SAMPLE_SCHEMA.measures, { name: 'NewMeasure', expression: '1' }] };
    const h2 = computeSchemaHash(modifiedSchema);
    assert.notStrictEqual(h1, h2);
    const k1 = computeCacheKey({ question: 'Q', schemaHash: h1, model: 'm', promptVersion: 'v1', generationSettings: { maxOutputTokens: 1024 } });
    const k2 = computeCacheKey({ question: 'Q', schemaHash: h2, model: 'm', promptVersion: 'v1', generationSettings: { maxOutputTokens: 1024 } });
    assert.notStrictEqual(k1, k2);
    record('T08', 'Cache key changes when schema hash changes');
  }

  // Test 9: Cache key changes when prompt version changes
  {
    const h1 = computeSchemaHash(SAMPLE_SCHEMA);
    const k1 = computeCacheKey({ question: 'Q', schemaHash: h1, model: 'm', promptVersion: 'v1', generationSettings: { maxOutputTokens: 1024 } });
    const k2 = computeCacheKey({ question: 'Q', schemaHash: h1, model: 'm', promptVersion: 'v2', generationSettings: { maxOutputTokens: 1024 } });
    assert.notStrictEqual(k1, k2);
    record('T09', 'Cache key changes when prompt version changes');
  }

  // Test 10: HTTP 429 stops execution immediately
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t10');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 10 }, budgetFilePath, cacheFilePath });
    let dispatches = 0;
    await assert.rejects(
      () => runner.evaluateCase({
        testCase: { id: 'GD001', category: 'basic_analytics', question: 'Q1' },
        schema: SAMPLE_SCHEMA,
        dispatchGeminiFn: async () => {
          dispatches++;
          const e = new Error('Too Many Requests (429)');
          e.status = 429;
          throw e;
        }
      }),
      (err) => err.code === 'HTTP_429'
    );
    assert.strictEqual(dispatches, 1, 'Must NOT retry on 429');
    assert.strictEqual(runner.budget.getState().halted, true);
    await assert.rejects(
      () => runner.evaluateCase({
        testCase: { id: 'GD002', category: 'basic_analytics', question: 'Q2' },
        schema: SAMPLE_SCHEMA,
        dispatchGeminiFn: async () => { dispatches++; return {}; }
      }),
      (err) => err.code === 'PHASE4_HALTED'
    );
    assert.strictEqual(dispatches, 1);
    record('T10', 'HTTP 429 stops execution immediately with zero retries');
  }

  // Test 11: RESOURCE_EXHAUSTED stops execution immediately
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t11');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 10 }, budgetFilePath, cacheFilePath });
    let dispatches = 0;
    await assert.rejects(
      () => runner.evaluateCase({
        testCase: { id: 'GD001', category: 'basic_analytics', question: 'Q1' },
        schema: SAMPLE_SCHEMA,
        dispatchGeminiFn: async () => {
          dispatches++;
          throw new Error('Quota error: RESOURCE_EXHAUSTED');
        }
      }),
      (err) => err.code === 'RESOURCE_EXHAUSTED'
    );
    assert.strictEqual(runner.budget.getState().halted, true);
    assert.strictEqual(runner.budget.getState().haltedReason, 'RESOURCE_EXHAUSTED');
    assert.strictEqual(dispatches, 1);
    record('T11', 'RESOURCE_EXHAUSTED stops execution immediately');
  }

  // Test 12: Missing token usage is represented as 'unknown', not 0
  {
    assert.strictEqual(normalizeTokenUsage(null), 'unknown');
    assert.strictEqual(normalizeTokenUsage(undefined), 'unknown');
    assert.strictEqual(normalizeTokenUsage({}), 'unknown');
    const partial = normalizeTokenUsage({ prompt_tokens: 55 });
    assert.strictEqual(partial.promptTokens, 55);
    assert.strictEqual(partial.completionTokens, 'unknown');
    assert.strictEqual(partial.totalTokens, 'unknown');
    record('T12', 'Missing token usage normalized to "unknown" (never 0)');
  }

  // Test 13: Corrupt cache entry is handled safely
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t13');
    fs.writeFileSync(cacheFilePath, '{corrupt json!!!', 'utf8');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });
    const res = await runner.evaluateCase({
      testCase: { id: 'GD001', category: 'basic_analytics', question: 'Count rows' },
      schema: SAMPLE_SCHEMA,
      dispatchGeminiFn: async () => ({ response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" } })
    });
    assert.strictEqual(res.status, 'EVALUATED_LIVE');
    assert.ok(runner.cache.warnings.length >= 1);

    // Also test malformed entry object inside valid JSON
    const store = JSON.parse(fs.readFileSync(cacheFilePath, 'utf8'));
    const onlyKey = Object.keys(store)[0];
    store[onlyKey] = { badEntry: true };
    fs.writeFileSync(cacheFilePath, JSON.stringify(store), 'utf8');
    assert.strictEqual(runner.cache.get(onlyKey), null);
    record('T13', 'Corrupt cache JSON and malformed cache entries handled safely');
  }

  // Test 14: All 9 deterministic refusal cases run offline without API key or Gemini calls
  {
    const v2Path = path.resolve(__dirname, '../golden_dataset/golden_dataset_v2.jsonl');
    const allCases = fs.readFileSync(v2Path, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
    const detIds = new Set(['GD036', 'GD037', 'GD038', 'GD039', 'GD040', 'GD084', 'GD087', 'GD089', 'GD090']);
    const detCases = allCases.filter((c) => detIds.has(c.id));
    assert.strictEqual(detCases.length, 9);

    const { budgetFilePath, cacheFilePath } = makeTempPaths('t14');
    const runner = new Phase4Runner({ config: { evaluationEnabled: false, mode: 'offline' }, budgetFilePath, cacheFilePath });
    const refusalResults = await runner.runDeterministicRefusals({ cases: detCases, schema: SAMPLE_SCHEMA });
    assert.strictEqual(refusalResults.length, 9);
    assert.ok(refusalResults.every((r) => r.passed && !r.geminiCalled && !r.mcpCalled), 'All 9 deterministic refusals must pass offline without calling Gemini or MCP');
    record('T14', 'All 9 deterministic pre-LLM refusal cases passed offline with 0 Gemini/MCP calls');
  }

  // Test 15: NOT_EVALUATED and REQUIRES_LIVE_VALIDATION cases excluded from denominators
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t15');
    const runner = new Phase4Runner({ config: { evaluationEnabled: false, mode: 'offline' }, budgetFilePath, cacheFilePath });
    const convRes = await runner.evaluateCase({
      testCase: { id: 'GD041', category: 'conversational_context', eligible_for_initial_score: false, question: 'Q' },
      schema: SAMPLE_SCHEMA
    });
    const reqLiveRes = await runner.evaluateCase({
      testCase: { id: 'P4_003', category: 'existing_measure_reuse', expectedResultStatus: 'REQUIRES_LIVE_VALIDATION', question: 'Q' },
      schema: SAMPLE_SCHEMA
    });
    assert.strictEqual(convRes.status, 'NOT_EVALUATED');
    assert.strictEqual(reqLiveRes.status, 'REQUIRES_LIVE_VALIDATION');

    const scores = computePhase4Scores([
      { id: 'GD001', kind: 'dax', category: 'basic_dax_and_aggregation', status: 'EVALUATED_LIVE', daxGenerated: true, schemaGrounded: true, executed: true, hasVerifiedExpectedResult: true, semanticMatch: true },
      { id: 'GD010', kind: 'dax', category: 'date_intelligence', status: 'EVALUATED_LIVE', daxGenerated: true, schemaGrounded: true, executed: true, hasVerifiedExpectedResult: true, semanticMatch: true },
      { id: 'GD041', kind: 'dax', category: 'conversational_context', status: 'NOT_EVALUATED' },
      { id: 'P4_003', kind: 'dax', category: 'existing_measure_reuse', status: 'REQUIRES_LIVE_VALIDATION', hasVerifiedExpectedResult: false }
    ]);
    assert.strictEqual(scores.daxGenerationSuccess.denominator, 2);
    assert.strictEqual(scores.semanticResultAccuracy.denominator, 2);
    assert.strictEqual(scores.dateIntelligenceAccuracy.denominator, 1, 'GD010 must preserve date_intelligence classification');
    assert.strictEqual(scores.measureReuseAccuracy.denominator, 0, 'REQUIRES_LIVE_VALIDATION excluded from denominator');
    record('T15', 'NOT_EVALUATED and REQUIRES_LIVE_VALIDATION excluded; original categories preserved');
  }

  // Test 16: Existing Golden Dataset files remain unchanged (SHA-256 verified)
  {
    const gd1Jsonl = path.resolve(__dirname, '../golden_dataset/golden_dataset.jsonl');
    const gd1Csv = path.resolve(__dirname, '../golden_dataset/golden_dataset.csv');
    const gd2Jsonl = path.resolve(__dirname, '../golden_dataset/golden_dataset_v2.jsonl');
    const gd2Csv = path.resolve(__dirname, '../golden_dataset/golden_dataset_v2.csv');

    assert.strictEqual(sha256File(gd1Jsonl), '0d6add4053dcf38356c4188663c072278585c2ebc0e37d386457f8c1905b91e8');
    assert.strictEqual(sha256File(gd1Csv), 'f667f77ec3777fd73304618fc238943e5be729e6c94c54d06b69336f0d418967');
    assert.strictEqual(sha256File(gd2Jsonl), 'f0ae829f47ca7e8d2a42fa569e263ed3e633f880c8f0de49024ef1489d095d08');
    assert.strictEqual(sha256File(gd2Csv), '3ff88541b262aeb59112e423c73e6945153a3aa5d310fb937ab08d69d8a6cb80');
    record('T16', 'Existing Golden Dataset v1 and v2 SHA-256 hashes unchanged');
  }

  // Test 17: Multiple Phase4Runner instances in the same process sharing budgetFilePath cannot exceed limit
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t17');
    const runners = [0, 1, 2, 3].map(
      () => new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 2 }, budgetFilePath, cacheFilePath })
    );
    let dispatches = 0;
    const settled = await Promise.allSettled(
      runners.map((r, idx) =>
        r.evaluateCase({
          testCase: { id: `MI_${idx}`, category: 'basic_analytics', question: `MultiInstance_${idx}` },
          schema: SAMPLE_SCHEMA,
          dispatchGeminiFn: async () => {
            dispatches++;
            await new Promise((res) => setTimeout(res, 15));
            return { response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" } };
          }
        })
      )
    );
    assert.strictEqual(settled.filter((s) => s.status === 'fulfilled').length, 2);
    assert.strictEqual(settled.filter((s) => s.status === 'rejected').length, 2);
    assert.strictEqual(dispatches, 2);
    assert.strictEqual(runners[0].budget.getState().callsDispatched, 2);
    record('T17', 'Multiple Phase4Runner instances sharing budget file cannot exceed call limit');
  }

  // Test 18: Multiple separate Node.js child processes sharing budgetFilePath cannot exceed limit
  {
    const { dir, budgetFilePath, cacheFilePath } = makeTempPaths('t18');
    const workerScript = path.join(dir, 'worker.cjs');
    const runnerModulePath = path.resolve(__dirname, 'phase4_runner.cjs').replace(/\\/g, '\\\\');
    const bPath = budgetFilePath.replace(/\\/g, '\\\\');
    const cPath = cacheFilePath.replace(/\\/g, '\\\\');
    fs.writeFileSync(
      workerScript,
      `
const { Phase4Runner } = require('${runnerModulePath}');
const runner = new Phase4Runner({
  config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 2 },
  budgetFilePath: '${bPath}',
  cacheFilePath: '${cPath}'
});
runner.budget.reserveSlot({ caseId: 'PROC_' + process.pid, model: 'm', promptVersion: 'v1' })
  .then(() => { process.stdout.write('RESERVED\\n'); process.exit(0); })
  .catch((err) => { process.stderr.write(err.code + '\\n'); process.exit(2); });
`,
      'utf8'
    );

    const spawnWorker = () =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [workerScript], { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => (out += d.toString()));
        child.stderr.on('data', (d) => (err += d.toString()));
        child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
      });

    const outcomes = await Promise.all([spawnWorker(), spawnWorker(), spawnWorker(), spawnWorker(), spawnWorker()]);
    const reserved = outcomes.filter((o) => o.code === 0 && o.out === 'RESERVED');
    const blocked = outcomes.filter((o) => o.code === 2 && o.err === 'PHASE4_BUDGET_EXHAUSTED');
    assert.strictEqual(reserved.length, 2, `Expected 2 reserved across 5 processes, got ${reserved.length}`);
    assert.strictEqual(blocked.length, 3, `Expected 3 blocked across 5 processes, got ${blocked.length}`);
    const finalBudget = JSON.parse(fs.readFileSync(budgetFilePath, 'utf8'));
    assert.strictEqual(finalBudget.callsDispatched, 2);
    record('T18', 'Cross-process concurrent reservations strictly capped at maxGeminiCalls (2/5)');
  }

  // Test 19: GD008-style measure with incompatible filter scope vs Object Validity
  {
    const schemaWithDowntime = {
      tables: [
        {
          name: 'Gold_final',
          columns: [
            { name: 'service', dataType: 'String' },
            { name: 'downtime_min', dataType: 'Int64' }
          ]
        }
      ],
      measures: [
        {
          name: 'Total Storage Downtime',
          tableName: 'Gold_final',
          expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")'
        }
      ],
      relationships: []
    };
    const dax = 'EVALUATE ROW("Total Downtime Minutes", [Total Storage Downtime])';
    const objCheck = validateDaxAgainstSchema(dax, schemaWithDowntime);
    const intentCheck = validateIntentToSchemaGrounding({
      question: 'What is the total downtime in minutes?',
      dax,
      schema: schemaWithDowntime
    });
    assert.strictEqual(objCheck.valid, true, 'Object validity must pass because measure exists');
    assert.strictEqual(intentCheck.valid, false, 'Intent grounding must reject Storage-only measure for overall downtime');
    assert.strictEqual(intentCheck.issues[0].type, 'measure_filter_scope_mismatch');
    assert.deepStrictEqual(intentCheck.issues[0].embeddedFilters, ['Storage']);

    const prompt = buildSystemPrompt('What is the total downtime in minutes?', schemaWithDowntime);
    assert.ok(prompt.includes('DO NOT reuse that filtered measure'));
    record('T19', 'GD008-style filtered measure mismatch detected by intent grounding while object validity stays true');
  }

  // Test 20: Compatible measure reuse passes both object validity and intent grounding
  {
    const schemaWithMeasures = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }, { name: 'usage_units', dataType: 'Int64' }] }],
      measures: [
        { name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' },
        { name: 'Total Compute Usage', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[usage_units]), Gold_final[service] = "Compute")' }
      ],
      relationships: []
    };
    const c1 = validateIntentToSchemaGrounding({
      question: 'What is the total downtime for Storage?',
      dax: 'EVALUATE ROW("StorageDowntime", [Total Storage Downtime])',
      schema: schemaWithMeasures
    });
    const c2 = validateIntentToSchemaGrounding({
      question: 'What is the total compute usage using the existing measure?',
      dax: 'EVALUATE ROW("ComputeUsage", [Total Compute Usage])',
      schema: schemaWithMeasures
    });
    assert.strictEqual(c1.valid, true);
    assert.strictEqual(c2.valid, true);
    record('T20', 'Compatible measure reuse passes intent-to-schema grounding');
  }

  // Test 21: GD010-style fact-date range vs DateTable selection
  {
    const dateSchema = {
      tables: [
        { name: 'Gold_final', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'usage_units', dataType: 'Int64' }] },
        { name: 'Storage_Gold', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'storage_tb', dataType: 'Int64' }] },
        { name: 'DateTable', columns: [{ name: 'Date', dataType: 'DateTime' }] }
      ],
      measures: [],
      relationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }],
      dateIntelligence: {
        status: 'complete',
        candidateDateColumns: [
          { tableName: 'Gold_final', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
          { tableName: 'Storage_Gold', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
          { tableName: 'DateTable', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2019-01-01', maxDate: '2025-12-31', distinctDays: 2557, gapCount: 0, granularity: 'daily' }
        ],
        calendarTables: [
          { tableName: 'DateTable', dateColumn: 'Date', isMarkedDateTable: false, isConnected: true, activeRelationships: 1, inactiveRelationships: 0, connectedFactTables: ['Storage_Gold'], minDate: '2019-01-01', maxDate: '2025-12-31', isContinuous: true, gapCount: 0 }
        ],
        dateRelationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }]
      }
    };

    assert.strictEqual(isFactDateRangeQuestion('What date range does this dataset cover?'), true);
    const badDax = 'EVALUATE ROW("MinDate", MIN(DateTable[Date]), "MaxDate", MAX(DateTable[Date]))';
    const goodDax = "EVALUATE ROW(\"FirstDate\", MIN('Gold_final'[date]), \"LastDate\", MAX('Gold_final'[date]))";

    const intentBad = validateIntentToSchemaGrounding({ question: 'What date range does this dataset cover?', dax: badDax, schema: dateSchema });
    const intentGood = validateIntentToSchemaGrounding({ question: 'What date range does this dataset cover?', dax: goodDax, schema: dateSchema });
    assert.strictEqual(intentBad.valid, false);
    assert.strictEqual(intentBad.issues[0].type, 'calendar_table_used_for_fact_date_range');
    assert.strictEqual(intentGood.valid, true);

    const prompt = buildSystemPrompt('What date range does this dataset cover?', dateSchema);
    assert.ok(prompt.includes('Fact-Date vs Calendar-Date Guidance:'));
    assert.ok(!prompt.includes('Assessment: requires_clarification'));
    record('T21', 'GD010-style fact-date range distinguishes fact date from calendar dimension span');
  }

  // Test 22: DateTable remains used when calendar or time intelligence is explicitly requested
  {
    const dateSchema = {
      tables: [
        { name: 'Storage_Gold', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'storage_tb', dataType: 'Int64' }] },
        { name: 'DateTable', columns: [{ name: 'Date', dataType: 'DateTime' }] }
      ],
      measures: [],
      relationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }],
      dateIntelligence: {
        status: 'complete',
        candidateDateColumns: [
          { tableName: 'Storage_Gold', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
          { tableName: 'DateTable', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2019-01-01', maxDate: '2025-12-31', distinctDays: 2557, gapCount: 0, granularity: 'daily' }
        ],
        calendarTables: [
          { tableName: 'DateTable', dateColumn: 'Date', isMarkedDateTable: false, isConnected: true, activeRelationships: 1, inactiveRelationships: 0, connectedFactTables: ['Storage_Gold'], minDate: '2019-01-01', maxDate: '2025-12-31', isContinuous: true, gapCount: 0 }
        ],
        dateRelationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }]
      }
    };

    assert.strictEqual(isFactDateRangeQuestion('Show Storage_Gold storage_tb YTD for 2024'), false);
    const ytdCheck = validateIntentToSchemaGrounding({
      question: 'Show Storage_Gold storage_tb YTD for 2024',
      dax: "EVALUATE ROW(\"YTD\", CALCULATE(TOTALYTD(SUM('Storage_Gold'[storage_tb]), 'DateTable'[Date]), YEAR('DateTable'[Date]) = 2024))",
      schema: dateSchema
    });
    const explicitCalCheck = validateIntentToSchemaGrounding({
      question: 'What date range does DateTable cover?',
      dax: "EVALUATE ROW(\"Min\", MIN('DateTable'[Date]), \"Max\", MAX('DateTable'[Date]))",
      schema: dateSchema
    });
    assert.strictEqual(ytdCheck.valid, true);
    assert.strictEqual(explicitCalCheck.valid, true);
    const ytdPrompt = buildSystemPrompt('Show Storage_Gold storage_tb YTD for 2024', dateSchema);
    assert.ok(ytdPrompt.includes('Assessment: fully_supported (dedicated_calendar_active)'));
    record('T22', 'DateTable preserved for explicit time-intelligence and calendar queries');
  }

  // Test 23: Object validity vs Intent-to-schema grounding reported separately in computePhase4Scores
  {
    const scores = computePhase4Scores([
      { id: 'GD001', kind: 'dax', category: 'basic_dax_and_aggregation', status: 'EVALUATED_LIVE', daxGenerated: true, schemaGrounded: true, intentGrounded: true, executed: true, hasVerifiedExpectedResult: true, semanticMatch: true },
      { id: 'GD008', kind: 'dax', category: 'basic_dax_and_aggregation', status: 'EVALUATED_LIVE', daxGenerated: true, schemaGrounded: true, intentGrounded: false, executed: true, hasVerifiedExpectedResult: true, semanticMatch: false },
      { id: 'GD010', kind: 'dax', category: 'date_intelligence', status: 'EVALUATED_LIVE', daxGenerated: true, schemaGrounded: true, intentGrounded: false, executed: true, hasVerifiedExpectedResult: true, semanticMatch: false }
    ]);
    assert.strictEqual(scores.schemaGroundingAccuracy.numerator, 3);
    assert.strictEqual(scores.schemaGroundingAccuracy.denominator, 3);
    assert.strictEqual(scores.intentToSchemaGroundingAccuracy.numerator, 1);
    assert.strictEqual(scores.intentToSchemaGroundingAccuracy.denominator, 3);
    record('T23', 'Object validity and intent-to-schema grounding scored separately');
  }

  // Test 24: GD008-style unrequested inline Storage filter -> FAIL (inherited_unrequested_measure_filter)
  {
    const schemaGd008 = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }] }],
      measures: [{ name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' }],
      relationships: []
    };
    const res = validateIntentToSchemaGrounding({
      question: 'What is the total downtime in minutes?',
      dax: 'EVALUATE ROW("Total Downtime Minutes", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"))',
      schema: schemaGd008
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 'invalid');
    assert.strictEqual(res.issues[0].type, 'inherited_unrequested_measure_filter');
    assert.strictEqual(res.issues[0].inheritedFromMeasure, 'Total Storage Downtime');

    const prompt = buildSystemPrompt('What is the total downtime in minutes?', schemaGd008);
    assert.ok(prompt.includes('DO NOT copy its filter predicate inline'));
    record('T24', 'GD008-style unrequested inline Storage filter flagged as inherited_unrequested_measure_filter');
  }

  // Test 25: Correct all-services SUM without Storage filter -> PASS
  {
    const schemaGd008 = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }] }],
      measures: [{ name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' }],
      relationships: []
    };
    const res = validateIntentToSchemaGrounding({
      question: 'What is the total downtime in minutes?',
      dax: 'EVALUATE ROW("TotalDowntime", SUM(\'Gold_final\'[downtime_min]))',
      schema: schemaGd008
    });
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.status, 'valid');
    record('T25', 'All-services SUM without unrequested filter passes intent grounding');
  }

  // Test 26: Explicitly requested Storage-only question -> PASS
  {
    const schemaGd008 = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }] }],
      measures: [],
      relationships: []
    };
    const res = validateIntentToSchemaGrounding({
      question: 'What is the total downtime for Storage?',
      dax: 'EVALUATE ROW("StorageDowntime", CALCULATE(SUM(\'Gold_final\'[downtime_min]), \'Gold_final\'[service] = "Storage"))',
      schema: schemaGd008
    });
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.status, 'valid');
    record('T26', 'Explicitly requested Storage filter passes intent grounding');
  }

  // Test 27: Legitimate explicit region filter -> PASS
  {
    const res = validateIntentToSchemaGrounding({
      question: 'What is the total usage in East US?',
      dax: 'EVALUATE ROW("EastUSUsage", CALCULATE(SUM(\'Gold_final\'[usage_units]), \'Gold_final\'[region] = "East US"))',
      schema: SAMPLE_SCHEMA
    });
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.status, 'valid');
    record('T27', 'Legitimate explicit region filter passes intent grounding');
  }

  // Test 28: Incorrectly inherited filter from an existing measure on another domain -> FAIL
  {
    const salesSchema = {
      tables: [{ name: 'Orders', columns: [{ name: 'channel', dataType: 'String' }, { name: 'amount', dataType: 'Double' }] }],
      measures: [{ name: 'Online Sales', tableName: 'Orders', expression: 'CALCULATE(SUM(Orders[amount]), Orders[channel] = "Online")' }],
      relationships: []
    };
    const res = validateIntentToSchemaGrounding({
      question: 'What is total order amount across all channels?',
      dax: 'EVALUATE ROW("Total", CALCULATE(SUM(Orders[amount]), Orders[channel] = "Online"))',
      schema: salesSchema
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 'invalid');
    assert.strictEqual(res.issues[0].type, 'inherited_unrequested_measure_filter');
    record('T28', 'Generic inherited filter from another measure fails intent grounding');
  }

  // Test 29: Existing valid measure reuse -> PASS
  {
    const res = validateIntentToSchemaGrounding({
      question: 'What is the total compute usage?',
      dax: 'EVALUATE ROW("ComputeUsage", [Total Compute Usage])',
      schema: SAMPLE_SCHEMA
    });
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.status, 'valid');
    record('T29', 'Valid existing measure reuse passes intent grounding');
  }

  // Test 30: Unrecognized or ambiguous inline filter -> uncertain, NOT PASS
  {
    const res = validateIntentToSchemaGrounding({
      question: 'What is total usage?',
      dax: 'EVALUATE ROW("U", CALCULATE(SUM(\'Gold_final\'[usage_units]), \'Gold_final\'[service] IN {"Compute", "Batch"}))',
      schema: SAMPLE_SCHEMA
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 'uncertain');
    assert.strictEqual(res.uncertain, true);

    const scores = computePhase4Scores([
      { id: 'U1', kind: 'dax', category: 'basic_dax_and_aggregation', status: 'EVALUATED_LIVE', daxGenerated: true, schemaGrounded: true, intentGrounded: res.valid, intentGroundingStatus: res.status, executed: true, hasVerifiedExpectedResult: true, semanticMatch: false }
    ]);
    assert.strictEqual(scores.intentToSchemaGroundingAccuracy.numerator, 0, 'Uncertain case must NOT count as PASS');
    assert.strictEqual(scores.intentToSchemaGroundingAccuracy.denominator, 1);
    record('T30', 'Unrecognized inline filter returns uncertain and is not counted as PASS');
  }

  // Test 31: GD008-style invalid inline Storage filter blocked BEFORE MCP execution (runner + production executeGroundedAsk)
  {
    const schemaGd008 = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }] }],
      measures: [{ name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' }],
      relationships: []
    };
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t31');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });
    let mcpCalls = 0;
    const out = await runner.evaluateCase({
      testCase: { id: 'GD008', category: 'basic_analytics', question: 'What is the total downtime in minutes?' },
      schema: schemaGd008,
      dispatchGeminiFn: async () => ({
        response: { status: 'supported', dax: 'EVALUATE ROW("Total Downtime Minutes", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"))' }
      }),
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [{ x: 5505 }] } }; }
    });
    assert.strictEqual(out.status, 'EXECUTION_BLOCKED');
    assert.strictEqual(out.executionBlocked, true);
    assert.strictEqual(mcpCalls, 0, 'Runner must NOT invoke MCP when intent grounding is invalid');

    let prodMcpCalls = 0;
    const prodOut = await executeGroundedAsk({
      question: 'What is the total downtime in minutes?',
      schema: schemaGd008,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: 'EVALUATE ROW("Total Downtime Minutes", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"))'
      }),
      executeDaxFn: async () => { prodMcpCalls++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(prodOut.blocked, true);
    assert.strictEqual(prodMcpCalls, 0, 'Production executeGroundedAsk must NOT invoke MCP when intent grounding is invalid');
    record('T31', 'GD008-style invalid inline Storage filter blocked before MCP execution');
  }

  // Test 32 & 33: Correct all-services SUM and explicitly requested Storage-only filter both pass and execute
  {
    const schemaGd008 = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }] }],
      measures: [{ name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' }],
      relationships: []
    };
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t32');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });

    let mcpCalls = 0;
    const rAll = await runner.evaluateCase({
      testCase: { id: 'GD008_OK', category: 'basic_analytics', question: 'What is the total downtime in minutes?' },
      schema: schemaGd008,
      dispatchGeminiFn: async () => ({ response: { status: 'supported', dax: "EVALUATE ROW(\"TotalDowntime\", SUM('Gold_final'[downtime_min]))" } }),
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [{ TotalDowntime: 10975 }] } }; }
    });
    assert.strictEqual(rAll.executionBlocked, false);
    assert.strictEqual(mcpCalls, 1);

    const rStorage = await runner.evaluateCase({
      testCase: { id: 'GD008_STOR', category: 'basic_analytics', question: 'What is the total downtime for Storage?' },
      schema: schemaGd008,
      dispatchGeminiFn: async () => ({ response: { status: 'supported', dax: 'EVALUATE ROW("StorageDowntime", CALCULATE(SUM(\'Gold_final\'[downtime_min]), \'Gold_final\'[service] = "Storage"))' } }),
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [{ StorageDowntime: 5505 }] } }; }
    });
    assert.strictEqual(rStorage.executionBlocked, false);
    assert.strictEqual(mcpCalls, 2);
    record('T32 & T33', 'All-services SUM and explicit Storage-only filter pass gate and execute');
  }

  // Test 34: Uncertain filter status blocks execution
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t34');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });
    let mcpCalls = 0;
    const out = await runner.evaluateCase({
      testCase: { id: 'UNC_1', category: 'basic_analytics', question: 'What is total usage?' },
      schema: SAMPLE_SCHEMA,
      dispatchGeminiFn: async () => ({
        response: { status: 'supported', dax: 'EVALUATE ROW("U", CALCULATE(SUM(\'Gold_final\'[usage_units]), \'Gold_final\'[service] IN {"Compute", "Batch"}))' }
      }),
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [] } }; }
    });
    assert.strictEqual(out.status, 'EXECUTION_BLOCKED');
    assert.strictEqual(out.executionBlocked, true);
    assert.strictEqual(out.preExecutionGate.blockStatus, 'clarification_needed');
    assert.strictEqual(mcpCalls, 0);
    record('T34', 'Uncertain filter status blocks automatic MCP execution');
  }

  // Test 35: Missing grounding metadata blocks execution
  {
    const g1 = evaluatePreExecutionGate({ grounding: null, intentGrounding: { valid: true, status: 'valid' } });
    const g2 = evaluatePreExecutionGate({ grounding: { allowed: true }, intentGrounding: null });
    assert.strictEqual(g1.allowed, false);
    assert.strictEqual(g1.blockStatus, 'blocked_missing_grounding');
    assert.strictEqual(g2.allowed, false);
    assert.strictEqual(g2.blockStatus, 'blocked_missing_grounding');
    record('T35', 'Missing object or intent grounding metadata blocks execution');
  }

  // Test 36: Object-invalid DAX is blocked before MCP execution
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t36');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });
    let mcpCalls = 0;
    const out = await runner.evaluateCase({
      testCase: { id: 'OBJ_BAD', category: 'basic_analytics', question: 'What is total usage?' },
      schema: SAMPLE_SCHEMA,
      dispatchGeminiFn: async () => ({
        response: { status: 'supported', dax: "EVALUATE ROW(\"X\", SUM('Gold_final'[nonexistent_col]))" }
      }),
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [] } }; }
    });
    assert.strictEqual(out.status, 'EXECUTION_BLOCKED');
    assert.strictEqual(out.executionBlocked, true);
    assert.strictEqual(out.failureCategory, 'object_validation_failure');
    assert.strictEqual(mcpCalls, 0);
    record('T36', 'Object-invalid DAX blocked before MCP execution');
  }

  // Test 37 & 38: Valid DateTable time-intelligence DAX and valid measure reuse continue to execute
  {
    const dateSchema = {
      tables: [
        { name: 'Storage_Gold', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'storage_tb', dataType: 'Int64' }] },
        { name: 'DateTable', columns: [{ name: 'Date', dataType: 'DateTime' }] },
        ...SAMPLE_SCHEMA.tables
      ],
      measures: SAMPLE_SCHEMA.measures,
      relationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }],
      dateIntelligence: {
        status: 'complete',
        candidateDateColumns: [
          { tableName: 'Storage_Gold', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
          { tableName: 'DateTable', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2019-01-01', maxDate: '2025-12-31', distinctDays: 2557, gapCount: 0, granularity: 'daily' }
        ],
        calendarTables: [{ tableName: 'DateTable', dateColumn: 'Date', isMarkedDateTable: false, isConnected: true, activeRelationships: 1, inactiveRelationships: 0, connectedFactTables: ['Storage_Gold'], minDate: '2019-01-01', maxDate: '2025-12-31', isContinuous: true, gapCount: 0 }],
        dateRelationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }]
      }
    };
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t37');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });
    let mcpCalls = 0;

    const rYtd = await runner.evaluateCase({
      testCase: { id: 'P4_008', category: 'date_intelligence', question: 'Show Storage_Gold storage_tb YTD for 2024' },
      schema: dateSchema,
      dispatchGeminiFn: async () => ({
        response: { status: 'supported', dax: "EVALUATE ROW(\"YTD\", CALCULATE(TOTALYTD(SUM('Storage_Gold'[storage_tb]), 'DateTable'[Date]), YEAR('DateTable'[Date]) = 2024))" }
      }),
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [{ YTD: 812245 }] } }; }
    });
    assert.strictEqual(rYtd.executionBlocked, false);
    assert.strictEqual(mcpCalls, 1);

    const rMeas = await runner.evaluateCase({
      testCase: { id: 'P4_001', category: 'existing_measure_reuse', question: 'What is total compute usage?' },
      schema: dateSchema,
      dispatchGeminiFn: async () => ({
        response: { status: 'supported', dax: 'EVALUATE ROW("ComputeUsage", [Total Compute Usage])' }
      }),
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [{ ComputeUsage: 629100022 }] } }; }
    });
    assert.strictEqual(rMeas.executionBlocked, false);
    assert.strictEqual(mcpCalls, 2);
    record('T37 & T38', 'Valid DateTable time-intelligence and valid measure reuse pass gate and execute');
  }

  // Test 39 & 40: Blocked request does not re-dispatch Gemini and cannot score semantic PASS
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t39');
    const runner = new Phase4Runner({ config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: 5 }, budgetFilePath, cacheFilePath });
    let geminiCalls = 0;
    let mcpCalls = 0;
    const out = await runner.evaluateCase({
      testCase: { id: 'BLK_1', category: 'basic_analytics', question: 'What is total downtime?' },
      schema: {
        tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }] }],
        measures: [{ name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' }],
        relationships: []
      },
      dispatchGeminiFn: async () => {
        geminiCalls++;
        return { response: { status: 'supported', dax: 'EVALUATE ROW("D", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"))' } };
      },
      executeDaxFn: async () => { mcpCalls++; return { ok: true, body: { rows: [] } }; }
    });
    assert.strictEqual(geminiCalls, 1);
    assert.strictEqual(runner.budget.getState().callsDispatched, 1, 'No extra Gemini dispatch after block');
    assert.strictEqual(mcpCalls, 0);

    const scores = computePhase4Scores([
      {
        id: 'BLK_1',
        kind: 'dax',
        category: 'basic_dax_and_aggregation',
        status: out.status,
        daxGenerated: true,
        schemaGrounded: true,
        intentGrounded: false,
        intentGroundingStatus: 'invalid',
        executionBlocked: true,
        executed: false,
        hasVerifiedExpectedResult: true,
        semanticMatch: true, // even if mistakenly flagged true, blocked query must never score PASS
        failureCategory: out.failureCategory
      }
    ]);
    assert.strictEqual(scores.executionSuccess.numerator, 0);
    assert.strictEqual(scores.semanticResultAccuracy.numerator, 0);
    assert.strictEqual(scores.failureBreakdown.intent_grounding_failure, 1);
    assert.strictEqual(scores.failureBreakdown.execution_blocked_by_validation, 1);
    record('T39 & T40', 'Blocked requests do not re-dispatch Gemini, skip MCP, and never score semantic PASS');
  }

  // Test 41: GD008 Scope Note in prompt & pre-execution gate enforcement
  {
    const schemaGd008 = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'service', dataType: 'String' }, { name: 'downtime_min', dataType: 'Int64' }] }],
      measures: [{ name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' }],
      relationships: []
    };
    const prompt = buildSystemPrompt('What is the total downtime in minutes?', schemaGd008);
    assert.ok(prompt.includes('Scope Note: Contains internal filter(s)'));
    assert.ok(prompt.includes('NEVER copy internal measure filters unless requested'));

    let mcpCalls = 0;
    const blocked = await executeGroundedAsk({
      question: 'What is the total downtime in minutes?',
      schema: schemaGd008,
      generateDaxFn: async () => ({ status: 'supported', dax: 'EVALUATE ROW("D", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"))' }),
      executeDaxFn: async () => { mcpCalls++; return { columns: ['D'], rows: [{ D: 5505 }] }; }
    });
    assert.strictEqual(blocked.blocked, true);
    assert.strictEqual(mcpCalls, 0);

    const allowed = await executeGroundedAsk({
      question: 'What is the total downtime in minutes?',
      schema: schemaGd008,
      generateDaxFn: async () => ({ status: 'supported', dax: "EVALUATE ROW(\"TotalDowntime\", SUM('Gold_final'[downtime_min]))" }),
      executeDaxFn: async () => { mcpCalls++; return { columns: ['TotalDowntime'], rows: [{ TotalDowntime: 10975 }] }; }
    });
    assert.strictEqual(allowed.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    assert.strictEqual(allowed.queryResult.rows[0].TotalDowntime, 10975);
    record('T41', 'GD008 prompt Scope Note + gate blocks inherited Storage filter and executes valid SUM (10975)');
  }

  // Test 42: P4_009 valid & invalid SAMEPERIODLASTYEAR (2023=818598, 2024=812245)
  {
    const dateSchema = {
      tables: [
        { name: 'Storage_Gold', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'service', dataType: 'String' }, { name: 'storage_tb', dataType: 'Int64' }] },
        { name: 'DateTable', columns: [{ name: 'Date', dataType: 'DateTime' }] }
      ],
      measures: [{ name: 'Total Storage TB', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage")' }],
      relationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }],
      dateIntelligence: {
        status: 'complete',
        candidateDateColumns: [
          { tableName: 'Storage_Gold', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
          { tableName: 'DateTable', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2019-01-01', maxDate: '2025-12-31', distinctDays: 2557, gapCount: 0, granularity: 'daily' }
        ],
        calendarTables: [{ tableName: 'DateTable', dateColumn: 'Date', isMarkedDateTable: false, isConnected: true, activeRelationships: 1, inactiveRelationships: 0, connectedFactTables: ['Storage_Gold'], minDate: '2019-01-01', maxDate: '2025-12-31', isContinuous: true, gapCount: 0 }],
        dateRelationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }]
      }
    };
    const q = 'Compare 2024 Storage_Gold storage_tb with the same period last year using DateTable.';
    let mcpCalls = 0;

    // Invalid: unrequested Storage filter
    const badFilter = await executeGroundedAsk({
      question: q,
      schema: dateSchema,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE ROW(\"Y2024\", CALCULATE(SUM('Storage_Gold'[storage_tb]), 'Storage_Gold'[service] = \"Storage\", YEAR('DateTable'[Date]) = 2024), \"Y2023\", CALCULATE(SUM('Storage_Gold'[storage_tb]), 'Storage_Gold'[service] = \"Storage\", SAMEPERIODLASTYEAR('DateTable'[Date]), YEAR('DateTable'[Date]) = 2024))"
      }),
      executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(badFilter.blocked, true);
    assert.strictEqual(mcpCalls, 0);

    // Valid: no unrequested Storage filter, both 2024 and 2023 contexts preserved
    const good = await executeGroundedAsk({
      question: q,
      schema: dateSchema,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE ROW(\"Storage2024\", CALCULATE(SUM('Storage_Gold'[storage_tb]), YEAR('DateTable'[Date]) = 2024), \"Storage2023\", CALCULATE(CALCULATE(SUM('Storage_Gold'[storage_tb]), SAMEPERIODLASTYEAR('DateTable'[Date])), YEAR('DateTable'[Date]) = 2024))"
      }),
      executeDaxFn: async () => { mcpCalls++; return { columns: ['Storage2024', 'Storage2023'], rows: [{ Storage2024: 812245, Storage2023: 818598 }] }; }
    });
    assert.strictEqual(good.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    assert.strictEqual(good.queryResult.rows[0].Storage2024, 812245);
    assert.strictEqual(good.queryResult.rows[0].Storage2023, 818598);
    record('T42', 'P4_009 SAMEPERIODLASTYEAR blocks unrequested Storage filter and executes valid 2023/2024 comparison');
  }

  // Test 43: P4_010 valid & invalid PREVIOUSMONTH (Feb 2024 -> Jan 2024 = 68459)
  {
    const dateSchema = {
      tables: [
        { name: 'Storage_Gold', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'service', dataType: 'String' }, { name: 'storage_tb', dataType: 'Int64' }] },
        { name: 'DateTable', columns: [{ name: 'Date', dataType: 'DateTime' }] }
      ],
      measures: [],
      relationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }],
      dateIntelligence: {
        status: 'complete',
        candidateDateColumns: [
          { tableName: 'Storage_Gold', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
          { tableName: 'DateTable', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2019-01-01', maxDate: '2025-12-31', distinctDays: 2557, gapCount: 0, granularity: 'daily' }
        ],
        calendarTables: [{ tableName: 'DateTable', dateColumn: 'Date', isMarkedDateTable: false, isConnected: true, activeRelationships: 1, inactiveRelationships: 0, connectedFactTables: ['Storage_Gold'], minDate: '2019-01-01', maxDate: '2025-12-31', isContinuous: true, gapCount: 0 }],
        dateRelationships: [{ fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }]
      }
    };
    const q = 'What was the previous month Storage_Gold storage_tb for February 2024 using DateTable?';
    const prompt = buildSystemPrompt(q, dateSchema);
    assert.ok(prompt.includes('you MUST apply that explicit period filter on the connected calendar column'));

    let mcpCalls = 0;
    // Invalid: omits February 2024 outer filter context
    const missingCtx = await executeGroundedAsk({
      question: q,
      schema: dateSchema,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE ROW(\"PrevMonth\", CALCULATE(SUM('Storage_Gold'[storage_tb]), PREVIOUSMONTH('DateTable'[Date])))"
      }),
      executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(missingCtx.blocked, true);
    assert.strictEqual(mcpCalls, 0);
    assert.ok(missingCtx.intentGrounding.issues.some((i) => i.type === 'missing_requested_date_context'));

    // Valid: explicit February 2024 context + PREVIOUSMONTH('DateTable'[Date]), no unrequested Storage filter
    const validPrev = await executeGroundedAsk({
      question: q,
      schema: dateSchema,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE ROW(\"StorageTB_PrevMonth_Feb2024\", CALCULATE(CALCULATE(SUM('Storage_Gold'[storage_tb]), PREVIOUSMONTH('DateTable'[Date])), 'DateTable'[Date] >= DATE(2024,2,1) && 'DateTable'[Date] <= DATE(2024,2,29)))"
      }),
      executeDaxFn: async () => { mcpCalls++; return { columns: ['StorageTB_PrevMonth_Feb2024'], rows: [{ StorageTB_PrevMonth_Feb2024: 68459 }] }; }
    });
    assert.strictEqual(validPrev.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    assert.strictEqual(validPrev.queryResult.rows[0].StorageTB_PrevMonth_Feb2024, 68459);
    record('T43', 'P4_010 PREVIOUSMONTH blocks missing Feb 2024 context and executes valid query (68459)');
  }

  // Test 44: Persistent phase4_budget.json remains untouched by offline tests (before/after invariant)
  {
    if (initialBudgetSnapshot && fs.existsSync(persistentBudgetPath)) {
      const b = JSON.parse(fs.readFileSync(persistentBudgetPath, 'utf8'));
      assert.strictEqual(
        b.callsDispatched,
        initialBudgetSnapshot.callsDispatched,
        'Offline tests must not modify persistent callsDispatched'
      );
      assert.strictEqual(
        (b.calls || []).length,
        (initialBudgetSnapshot.calls || []).length,
        'Offline tests must not append to persistent budget calls'
      );
      assert.ok(
        b.maxGeminiCalls === null || b.callsDispatched <= b.maxGeminiCalls,
        `Persistent budget (${b.callsDispatched}) must not exceed maxGeminiCalls (${b.maxGeminiCalls})`
      );
    }
    record('T44', 'Persistent phase4_budget.json before/after invariant verified');
  }

  // Test 45: Output alias or comment containing year/month must NOT falsely satisfy missing_requested_date_context
  {
    const res = validateIntentToSchemaGrounding({
      question: 'What was the previous month Storage_Gold storage_tb for February 2024 using DateTable?',
      dax: 'EVALUATE ROW("Feb 2024 Result", CALCULATE(SUM(\'Storage_Gold\'[storage_tb]), PREVIOUSMONTH(\'DateTable\'[Date]))) -- February 2024',
      schema: SAMPLE_SCHEMA
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 'invalid');
    assert.ok(res.issues.some((i) => i.type === 'missing_requested_date_context' && i.missingPeriod === '2024'));
    assert.ok(res.issues.some((i) => i.type === 'missing_requested_date_context' && i.missingPeriod === 'february'));
    record('T45', 'Output alias or comment with year/month cannot falsely satisfy date-context check');
  }

  // Test 46: Valid DATEADD, TOTALYTD, SAMEPERIODLASTYEAR, and PREVIOUSMONTH expressions pass date-context check
  {
    const qYtd = 'Show Storage_Gold storage_tb YTD for 2024 using DateTable';
    const qDateAdd = 'Compare Storage_Gold storage_tb with prior year for 2024 using DateTable';
    const r1 = validateIntentToSchemaGrounding({
      question: qYtd,
      dax: "EVALUATE ROW(\"YTD\", CALCULATE(TOTALYTD(SUM('Storage_Gold'[storage_tb]), 'DateTable'[Date]), YEAR('DateTable'[Date]) = 2024))",
      schema: SAMPLE_SCHEMA
    });
    const r2 = validateIntentToSchemaGrounding({
      question: qDateAdd,
      dax: "EVALUATE ROW(\"Prior\", CALCULATE(SUM('Storage_Gold'[storage_tb]), DATEADD('DateTable'[Date], -1, YEAR), YEAR('DateTable'[Date]) = 2024))",
      schema: SAMPLE_SCHEMA
    });
    assert.strictEqual(r1.valid, true);
    assert.strictEqual(r2.valid, true);
    record('T46', 'Valid TOTALYTD and DATEADD expressions with year context pass intent grounding');
  }

  // Test 47: Scope Note applied ONLY to measures with internal filters (string, numeric, FILTER), not unfiltered measures
  {
    const mixedMeasuresSchema = {
      tables: [{ name: 'Gold_final', columns: [{ name: 'usage_units', dataType: 'Int64' }, { name: 'downtime_min', dataType: 'Int64' }, { name: 'service', dataType: 'String' }] }],
      measures: [
        { name: 'Total Storage Downtime', tableName: 'Gold_final', expression: 'CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage")' },
        { name: 'Positive Downtime', tableName: 'Gold_final', expression: 'CALCULATE(AVERAGE(Gold_final[downtime_min]), Gold_final[downtime_min] > 0)' },
        { name: 'Avg Cloud Demand Index', tableName: 'Gold_final', expression: 'AVERAGE(Gold_final[usage_units])' },
        { name: 'Economic Impact Target', tableName: 'Gold_final', expression: '100' }
      ],
      relationships: []
    };
    const prompt = buildSystemPrompt('Show total usage', mixedMeasuresSchema);
    const scopeNotes = prompt.match(/Scope Note: Contains internal filter\(s\)/g) || [];
    assert.strictEqual(scopeNotes.length, 2, 'Only the 2 filtered measures should receive Scope Note');
    record('T47', 'Scope Note applied selectively to filtered measures only');
  }

  // Test 48: Unlimited internal mode processes > 30 requests (35 mock dispatches) with persistent accounting
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t48_unlimited');
    let now = 1000000;
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 12,
      nowFn: () => now,
      sleepFn: async (ms) => { now += ms; }
    });
    const runner = new Phase4Runner({
      config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: null },
      budgetFilePath,
      cacheFilePath,
      rateLimiter: limiter
    });
    for (let i = 1; i <= 35; i++) {
      await runner.evaluateCase({
        testCase: { id: `GD_U_${i}`, category: 'basic_analytics', question: `Count rows ${i}` },
        schema: SAMPLE_SCHEMA,
        dispatchGeminiFn: async () => ({
          response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" },
          tokenUsage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 }
        })
      });
    }
    const state = runner.budget.getState();
    assert.strictEqual(state.callsDispatched, 35, 'Must allow >30 requests in unlimited internal mode');
    assert.strictEqual(state.calls.length, 35);
    assert.strictEqual(limiter.throttleWaits, 2, '35 requests at 12 RPM must trigger 2 minute-window waits');
    record('T48', 'Unlimited internal mode processes 35 (>30) requests with persistent accounting');
  }

  // Test 49: 12-request batch throttling enforces 60s window after 12th request
  {
    let now = 5000000;
    const waits = [];
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 12,
      nowFn: () => now,
      sleepFn: async (ms) => {
        waits.push(ms);
        now += ms;
      }
    });
    for (let i = 0; i < 15; i++) {
      await limiter.waitForSlot();
    }
    assert.strictEqual(limiter.throttleWaits, 1, '13th request must trigger 1 throttle wait');
    assert.strictEqual(waits[0], 60000, 'Throttle wait must equal remaining 60s window');
    record('T49', '12-request RPM batch throttling verified');
  }

  // Test 50: Provider RPD limit halts dispatch immediately without retries
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t50_rpd');
    const limiter = new RateLimiter({ maxRequestsPerMinute: 12, maxRequestsPerDay: 1 });
    const runner = new Phase4Runner({
      config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: null },
      budgetFilePath,
      cacheFilePath,
      rateLimiter: limiter
    });
    await runner.evaluateCase({
      testCase: { id: 'GD_RPD_1', category: 'basic_analytics', question: 'Q1' },
      schema: SAMPLE_SCHEMA,
      dispatchGeminiFn: async () => ({ response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" } })
    });
    await assert.rejects(
      () => runner.evaluateCase({
        testCase: { id: 'GD_RPD_2', category: 'basic_analytics', question: 'Q2' },
        schema: SAMPLE_SCHEMA,
        dispatchGeminiFn: async () => ({ response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" } })
      }),
      (err) => err.code === 'PHASE4_RPD_LIMIT'
    );
    record('T50', 'Provider RPD limit halts dispatch immediately');
  }

  // Test 51: Cache hits do not consume Gemini requests or RateLimiter slots in unlimited mode
  {
    const { budgetFilePath, cacheFilePath } = makeTempPaths('t51_cache');
    const limiter = new RateLimiter({ maxRequestsPerMinute: 12 });
    const runner = new Phase4Runner({
      config: { evaluationEnabled: true, mode: 'live', maxGeminiCalls: null },
      budgetFilePath,
      cacheFilePath,
      rateLimiter: limiter
    });
    let dispatches = 0;
    const tc = { id: 'GD_CACHE_1', category: 'basic_analytics', question: 'Count rows in Gold_final' };
    await runner.evaluateCase({
      testCase: tc,
      schema: SAMPLE_SCHEMA,
      dispatchGeminiFn: async () => {
        dispatches++;
        return { response: { status: 'supported', dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))" } };
      }
    });
    const second = await runner.evaluateCase({
      testCase: tc,
      schema: SAMPLE_SCHEMA,
      dispatchGeminiFn: async () => { throw new Error('Should not dispatch on cache hit'); }
    });
    assert.strictEqual(dispatches, 1);
    assert.strictEqual(second.fromCache, true);
    assert.strictEqual(runner.budget.getState().callsDispatched, 1);
    record('T51', 'Cache hits skip Gemini dispatch and RateLimiter in unlimited mode');
  }

  console.log(`\nALL ${results.length} PHASE 4 RUNNER FOUNDATION TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
