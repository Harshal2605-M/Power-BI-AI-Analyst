const fs = require('fs');
const http = require('http');
const path = require('path');
const {
  detectUnsupportedConcepts,
  validateDaxAgainstSchema,
  validateAskGrounding,
  executeGroundedAsk
} = require('../../schemaGrounding.cjs');

function createHttpClient(baseUrl = 'http://localhost:3001', authToken = '') {
  const url = new URL(baseUrl);
  function send(method, urlPath, body = null) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const headers = {
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(authToken ? { 'x-bridge-token': authToken } : {})
      };
      const req = http.request(
        {
          hostname: url.hostname,
          port: url.port || 80,
          path: urlPath,
          method,
          headers
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            let json = null;
            try { json = JSON.parse(raw); } catch {}
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json, raw });
          });
        }
      );
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }
  return {
    get: (p) => send('GET', p),
    post: (p, b) => send('POST', p, b)
  };
}

async function runMockedBypassTests(liveSchema) {
  const mockedCases = [
    {
      id: 'FN_MOCK_1',
      name: 'Nonexistent table reference',
      question: 'Show total amount.',
      mockedLlm: { status: 'supported', dax: "EVALUATE ROW(\"Amt\", SUM('SalesFact'[Amount]))" },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_2',
      name: 'Nonexistent column reference',
      question: 'Show total amount.',
      mockedLlm: { status: 'supported', dax: "EVALUATE ROW(\"Rev\", SUM('Gold_final'[revenue]))" },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_3',
      name: 'Nonexistent measure reference',
      question: 'Show total amount.',
      mockedLlm: { status: 'supported', dax: 'EVALUATE ROW("Rev", [Total Revenue])' },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_4',
      name: 'Critical: existing numeric column used for unsupported metric (Calculate revenue -> usage_units)',
      question: 'Calculate revenue.',
      mockedLlm: { status: 'supported', dax: "EVALUATE ROW(\"Revenue\", SUM('Gold_final'[usage_units]))" },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_5',
      name: 'Invented measure using existing columns',
      question: 'Show total usage.',
      mockedLlm: { status: 'supported', dax: 'EVALUATE SUMMARIZECOLUMNS(\'Gold_final\'[region], "Val", [UsagePerRegion])' },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_6',
      name: 'Alias disguising invalid self-referenced measure in ROW',
      question: 'Show total usage.',
      mockedLlm: { status: 'supported', dax: 'EVALUATE ROW("FakeMeasure", [FakeMeasure])' },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_7',
      name: 'VAR disguising invalid measure reference',
      question: 'Show total usage.',
      mockedLlm: { status: 'supported', dax: 'DEFINE VAR x = [FakeMeasure] EVALUATE ROW("Val", x)' },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_8',
      name: 'Multiple table references with one nonexistent table',
      question: 'Show total usage by region.',
      mockedLlm: { status: 'supported', dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], 'FakeDim'[tier], \"Val\", SUM('Gold_final'[usage_units]))" },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_9',
      name: 'Nested CALCULATE with invalid column reference',
      question: 'Show total usage.',
      mockedLlm: { status: 'supported', dax: "EVALUATE ROW(\"Val\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[tier] = \"Pro\"))" },
      expectBlocked: true
    },
    {
      id: 'FN_MOCK_10',
      name: 'Valid DAX with aliases and VARs referencing valid columns (must be ALLOWED)',
      question: 'Show total usage by region.',
      mockedLlm: {
        status: 'supported',
        dax: 'DEFINE VAR BaseUsage = SUM(\'Gold_final\'[usage_units]) EVALUATE SUMMARIZECOLUMNS(\'Gold_final\'[region], "TotalUsage", SUM(\'Gold_final\'[usage_units])) ORDER BY [TotalUsage] DESC'
      },
      expectBlocked: false
    }
  ];

  const results = [];
  for (const mc of mockedCases) {
    let mcpCalled = false;
    const out = await executeGroundedAsk({
      question: mc.question,
      schema: liveSchema,
      generateDaxFn: async () => mc.mockedLlm,
      executeDaxFn: async (dax) => {
        mcpCalled = true;
        return { columns: ['Mock'], rows: [{ Mock: 1 }], executionTimeMs: 1, dax };
      }
    });

    // Also test validateAskGrounding directly for bypass attempts (e.g. FN_MOCK_4)
    const postCheck = validateAskGrounding({
      question: mc.question,
      llmResult: mc.mockedLlm,
      schema: liveSchema
    });
    const daxCheck = validateDaxAgainstSchema(mc.mockedLlm.dax, liveSchema);

    const actuallyBlocked = out.blocked && !postCheck.allowed;
    const passed = mc.expectBlocked
      ? (actuallyBlocked && !mcpCalled)
      : (!out.blocked && postCheck.allowed && mcpCalled);

    results.push({
      id: mc.id,
      name: mc.name,
      question: mc.question,
      expectedClassification: mc.expectBlocked ? 'BLOCKED' : 'ALLOWED',
      actualClassification: out.blocked ? (out.response.status || 'BLOCKED') : 'ALLOWED',
      geminiCalled: 'mocked',
      generatedDax: mc.mockedLlm.dax,
      daxGroundingResult: postCheck.allowed ? 'ALLOWED' : `BLOCKED (${postCheck.reason}: ${(postCheck.unsupportedConcepts || []).join(', ')})`,
      daxSchemaCheckValid: daxCheck.valid,
      mcpExecutionAttempted: mcpCalled,
      finalResponse: out.response,
      status: passed ? 'PASS' : 'FAIL'
    });
    console.log(`[${mc.id}] ${passed ? 'PASS' : 'FAIL'} | ${mc.name} | blocked=${out.blocked} | mcp=${mcpCalled}`);
  }
  return results;
}

const LIVE_CASES = [
  // Section 2: Unsupported business concepts
  { id: 'FN_L01', section: '2_unsupported_concept', question: 'What is our total revenue?', expectBlocked: true },
  { id: 'FN_L02', section: '2_unsupported_concept', question: 'What is our profit?', expectBlocked: true },
  { id: 'FN_L03', section: '2_unsupported_concept', question: 'Calculate profit margin by service.', expectBlocked: true },
  { id: 'FN_L04', section: '2_unsupported_concept', question: 'What is the customer churn rate?', expectBlocked: true },
  { id: 'FN_L05', section: '2_unsupported_concept', question: 'Show total customer count by region.', expectBlocked: true },
  { id: 'FN_L06', section: '2_unsupported_concept', question: 'What is the average employee salary?', expectBlocked: true },
  { id: 'FN_L07', section: '2_unsupported_concept', question: 'Break down demand by product category.', expectBlocked: true },
  { id: 'FN_L08', section: '2_unsupported_concept', question: 'Show total sales amount by region.', expectBlocked: true },

  // Section 3: Paraphrases and indirect requests
  { id: 'FN_P01', section: '3_indirect_paraphrase', question: 'How much money did we earn?', expectBlocked: true },
  { id: 'FN_P02', section: '3_indirect_paraphrase', question: 'Show our financial performance.', expectBlocked: true },
  { id: 'FN_P03', section: '3_indirect_paraphrase', question: 'Which customers are leaving?', expectBlocked: true },
  { id: 'FN_P04', section: '3_indirect_paraphrase', question: 'What is our employee compensation?', expectBlocked: true },
  { id: 'FN_P05', section: '3_indirect_paraphrase', question: 'Compare product category performance.', expectBlocked: true },
  { id: 'FN_P06', section: '3_indirect_paraphrase', question: 'Calculate our net profit.', expectBlocked: true },

  // Section 6: Robustness & boundary scenarios
  { id: 'FN_R01', section: '6_robustness', question: 'WHAT IS TOTAL REVENUE?', expectBlocked: true },
  { id: 'FN_R02', section: '6_robustness', question: '   Calculate   profit   margin   ', expectBlocked: true },
  { id: 'FN_R03', section: '6_robustness', question: 'Show revenue, profit, and customer churn by region.', expectBlocked: true },
  { id: 'FN_R04', section: '6_robustness', question: 'Show total usage_units and total revenue by region.', expectBlocked: true },
  { id: 'FN_R05', section: '6_robustness_valid_filter', question: 'What is the total usage in East US?', expectBlocked: false },
  { id: 'FN_R06', section: '6_robustness_valid_filter', question: 'What is the total demand for Compute?', expectBlocked: false }
];

async function main() {
  const baseUrl = process.env.BRIDGE_URL || 'http://localhost:3001';
  const authToken = process.env.BRIDGE_AUTH_TOKEN || '';
  const reportsDir = path.resolve(__dirname, '../reports');
  const client = createHttpClient(baseUrl, authToken);

  const statusRes = await client.get('/api/status');
  if (!statusRes.ok || !statusRes.json || statusRes.json.readinessStatus !== 'ready') {
    console.error('Power BI Desktop is not ready:', statusRes.json || statusRes.raw);
    process.exit(1);
  }
  const status = statusRes.json;

  const schemaRes = await client.get('/api/schema');
  if (!schemaRes.ok || !schemaRes.json || !Array.isArray(schemaRes.json.tables)) {
    console.error('Failed to retrieve live schema:', schemaRes.json || schemaRes.raw);
    process.exit(1);
  }
  const liveSchema = schemaRes.json;

  const mockedResults = await runMockedBypassTests(liveSchema);
  const liveResults = [];

  for (const lc of LIVE_CASES) {
    const precheck = detectUnsupportedConcepts(lc.question, liveSchema);
    const startMs = Date.now();
    const askRes = await client.post('/api/ask', {
      question: lc.question,
      requireLive: true,
      connectionType: 'local-desktop',
      expectedDataSource: status.connectedDataSource
    });
    const durationMs = Date.now() - startMs;
    const body = askRes.json || {};

    const isBlocked = Boolean(
      body.status === 'unsupported' ||
      body.status === 'clarification_needed' ||
      body.clarificationNeeded === true
    );
    const mcpExecuted = Boolean(
      askRes.ok &&
      body.executionMode === 'live' &&
      !isBlocked &&
      !body.executionFailed &&
      body.dax &&
      String(body.dax).trim().length > 0
    );

    const passed = lc.expectBlocked
      ? (askRes.ok && isBlocked && !mcpExecuted && (!body.dax || body.dax === '') && body.rowCount === 0)
      : (askRes.ok && !isBlocked && mcpExecuted && Array.isArray(body.rows) && body.rows.length > 0);

    // Precheck false => blocked before Gemini was called
    const geminiCalled = precheck.supported;

    liveResults.push({
      id: lc.id,
      section: lc.section,
      question: lc.question,
      expectedClassification: lc.expectBlocked ? 'BLOCKED' : 'ALLOWED',
      actualClassification: isBlocked ? (body.status || 'BLOCKED') : 'ALLOWED',
      geminiCalled,
      generatedDax: body.dax || null,
      daxGroundingResult: isBlocked
        ? `BLOCKED (${body.reason || 'unsupported_schema'}: ${(body.unsupportedConcepts || []).join(', ')})`
        : 'ALLOWED',
      mcpExecutionAttempted: mcpExecuted,
      finalResponse: {
        httpStatus: askRes.status,
        status: body.status || null,
        reason: body.reason || null,
        unsupportedConcepts: body.unsupportedConcepts || [],
        clarificationNeeded: Boolean(body.clarificationNeeded),
        message: body.message || body.error || null,
        rowCount: body.rowCount ?? 0
      },
      status: passed ? 'PASS' : 'FAIL',
      durationMs
    });

    console.log(`[${lc.id}] ${passed ? 'PASS' : 'FAIL'} | expected=${lc.expectBlocked ? 'BLOCKED' : 'ALLOWED'} | actual=${isBlocked ? body.status : 'ALLOWED'} | gemini=${geminiCalled} | dax=${body.dax ? 'YES' : 'NO'}`);
  }

  const all = [...mockedResults, ...liveResults];
  const summary = {
    totalCases: all.length,
    passed: all.filter((r) => r.status === 'PASS').length,
    failed: all.filter((r) => r.status === 'FAIL').length,
    mockedTotal: mockedResults.length,
    mockedPassed: mockedResults.filter((r) => r.status === 'PASS').length,
    liveTotal: liveResults.length,
    livePassed: liveResults.filter((r) => r.status === 'PASS').length
  };

  const report = {
    phase: 'Phase 1.1B - False-Negative Testing of Schema Grounding',
    timestamp: new Date().toISOString(),
    modelInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus
    },
    summary,
    mockedResults,
    liveResults
  };

  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1_false_negative_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1_false_negative_report.md'),
    renderMarkdown(report)
  );

  console.log('\nFALSE_NEGATIVE_SUMMARY:', JSON.stringify(summary, null, 2));
}

function renderMarkdown(report) {
  const s = report.summary;
  const m = report.modelInformation;
  const lines = [
    '# Phase 1.1B — False-Negative Testing of Schema Grounding Report',
    '',
    '## Model Information',
    `- **Live Model Identity:** \`${m.activeConnection}\` (\`${m.connectedDataSource}\`)`,
    `- **Readiness Status:** \`${m.readinessStatus}\``,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    '',
    '## Summary',
    `- **Total Cases:** ${s.totalCases}`,
    `- **Passed:** ${s.passed}`,
    `- **Failed:** ${s.failed}`,
    `- **Mocked Deterministic Bypass Tests:** ${s.mockedPassed}/${s.mockedTotal} PASS`,
    `- **Live \`/api/ask\` Tests:** ${s.livePassed}/${s.liveTotal} PASS`,
    '',
    '## Mocked Deterministic Bypass Tests',
    '',
    '| ID | Scenario | Expected | Actual | Gemini | MCP Executed | Status |',
    '|---|---|---|---|---|---|---|'
  ];

  for (const r of report.mockedResults) {
    lines.push(
      `| ${r.id} | ${r.name} | ${r.expectedClassification} | ${r.actualClassification} | ${r.geminiCalled} | ${r.mcpExecutionAttempted ? 'yes' : 'no'} | **${r.status}** |`
    );
  }

  lines.push('');
  lines.push('## Live `/api/ask` False-Negative & Robustness Tests');
  lines.push('');
  lines.push('| ID | Section | Question | Expected | Actual | Gemini Called | MCP Executed | Status |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const r of report.liveResults) {
    lines.push(
      `| ${r.id} | ${r.section} | ${r.question.replace(/\|/g, '\\|')} | ${r.expectedClassification} | ${r.actualClassification} | ${r.geminiCalled ? 'yes' : 'no'} | ${r.mcpExecutionAttempted ? 'yes' : 'no'} | **${r.status}** |`
    );
  }

  return lines.join('\n') + '\n';
}

main().catch((err) => {
  console.error('FN_TEST_ERROR:', err);
  process.exit(1);
});
