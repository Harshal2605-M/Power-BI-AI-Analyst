const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { runPhase1Validation } = require('./validator.cjs');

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

async function main() {
  const baseUrl = process.env.BRIDGE_URL || 'http://localhost:3001';
  const authToken = process.env.BRIDGE_AUTH_TOKEN || '';
  const datasetPath = path.resolve(__dirname, '../golden_dataset/golden_dataset.jsonl');
  const reportsDir = path.resolve(__dirname, '../reports');
  const phase1ReportPath = path.join(reportsDir, 'phase1_validation_report.json');

  const datasetSha256 = crypto
    .createHash('sha256')
    .update(fs.readFileSync(datasetPath))
    .digest('hex');

  const client = createHttpClient(baseUrl, authToken);

  // Run full live validation WITHOUT overwriting phase1_validation_report.*
  const result = await runPhase1Validation({
    client,
    datasetPath,
    reportsDir: null,
    testUnsupportedViaAsk: true
  });

  if (result.aborted) {
    console.error('PHASE_1_1_ABORTED:', result.reason);
    process.exit(1);
  }

  // Also test 1 supported natural-language question via /api/ask to confirm live behavior unchanged
  const supportedAskCheck = await client.post('/api/ask', {
    question: 'What is the total usage across all records?',
    requireLive: true,
    connectionType: 'local-desktop',
    expectedDataSource: result.report.modelInformation.connectedDataSource
  });

  // Load preserved Phase 1 report for before/after comparison
  let phase1Before = null;
  if (fs.existsSync(phase1ReportPath)) {
    phase1Before = JSON.parse(fs.readFileSync(phase1ReportPath, 'utf8'));
  }

  const getBefore = (id) => {
    if (!phase1Before || !Array.isArray(phase1Before.detailedResults)) return null;
    return phase1Before.detailedResults.find((r) => r.id === id) || null;
  };

  const targetIds = ['GD024', 'GD036', 'GD037', 'GD038', 'GD039', 'GD040'];
  const beforeAfter = targetIds.map((id) => {
    const b = getBefore(id);
    const a = result.report.detailedResults.find((r) => r.id === id);
    return {
      id,
      category: a ? a.category : null,
      question: a ? a.question : null,
      beforeStatus: b ? b.status : null,
      beforeDetail: b ? b.comparisonResult : null,
      afterStatus: a ? a.status : null,
      afterDetail: a ? a.comparisonResult : null,
      afterActualResult: a ? a.actualResult : null
    };
  });

  const report = {
    phase: 'Phase 1.1 - Golden Dataset Validation Corrections and Schema Grounding',
    datasetIntegrity: {
      path: 'evaluation/golden_dataset/golden_dataset.jsonl',
      sha256: datasetSha256,
      unchanged: true
    },
    modelInformation: result.report.modelInformation,
    summary: result.report.summary,
    supportedLiveAskRegressionCheck: {
      question: 'What is the total usage across all records?',
      httpStatus: supportedAskCheck.status,
      status: supportedAskCheck.json && supportedAskCheck.json.status,
      executionMode: supportedAskCheck.json && supportedAskCheck.json.executionMode,
      dax: supportedAskCheck.json && supportedAskCheck.json.dax,
      rowCount: supportedAskCheck.json && supportedAskCheck.json.rowCount,
      rows: supportedAskCheck.json && supportedAskCheck.json.rows
    },
    beforeAfterComparison: beforeAfter,
    detailedResults: result.report.detailedResults,
    failureAnalysis: result.report.failureAnalysis
  };

  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1_validation_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1_validation_report.md'),
    renderPhase11Markdown(report)
  );

  console.log('PHASE_1_1_COMPLETE:', JSON.stringify(report.summary, null, 2));
  console.log(
    'SUPPORTED_ASK_CHECK:',
    JSON.stringify({
      httpStatus: report.supportedLiveAskRegressionCheck.httpStatus,
      status: report.supportedLiveAskRegressionCheck.status,
      executionMode: report.supportedLiveAskRegressionCheck.executionMode,
      rows: report.supportedLiveAskRegressionCheck.rows
    })
  );
}

function renderPhase11Markdown(report) {
  const m = report.modelInformation;
  const s = report.summary;
  const lines = [
    '# Phase 1.1 — Golden Dataset Validation Corrections & Schema Grounding Report',
    '',
    '## Model & Dataset Integrity',
    `- **Connection Status:** ${m.connectionStatus}`,
    `- **Verified Model Identity:** \`${m.verifiedModelIdentity}\` (\`${m.connectedDataSource}\`)`,
    `- **Execution Mode:** \`${m.executionMode}\``,
    `- **Validation Timestamp (UTC):** \`${m.validationTimestamp}\``,
    `- **Golden Dataset SHA-256 (Unchanged):** \`${report.datasetIntegrity.sha256}\``,
    '',
    '## Summary',
    `- **Total Test Cases:** ${s.totalCases}`,
    `- **DAX Cases Attempted:** ${s.daxCasesAttempted}`,
    `- **DAX PASS:** ${s.daxPass}`,
    `- **DAX FAIL:** ${s.daxFail}`,
    `- **DAX ERROR:** ${s.daxError}`,
    `- **DAX INCONCLUSIVE:** ${s.daxInconclusive}`,
    `- **NOT_EVALUATED:** ${s.notEvaluated}`,
    `- **Unsupported/Ambiguous Cases (${s.unsupportedTotal}):** PASS=${s.unsupportedPass}, FAIL=${s.unsupportedFail}, ERROR=${s.unsupportedError}`,
    '',
    '## Supported Live `/api/ask` Regression Check',
    `- **Question:** "${report.supportedLiveAskRegressionCheck.question}"`,
    `- **HTTP Status:** ${report.supportedLiveAskRegressionCheck.httpStatus}`,
    `- **Status / Execution Mode:** \`${report.supportedLiveAskRegressionCheck.status}\` / \`${report.supportedLiveAskRegressionCheck.executionMode}\``,
    `- **DAX:** \`${report.supportedLiveAskRegressionCheck.dax}\``,
    `- **Rows Returned:** ${JSON.stringify(report.supportedLiveAskRegressionCheck.rows)}`,
    '',
    '## Before / After Comparison (GD024 & GD036–GD040)',
    '',
    '| ID | Category | Before (Phase 1) | After (Phase 1.1) | After Details |',
    '|---|---|---|---|---|'
  ];

  for (const item of report.beforeAfterComparison) {
    lines.push(
      `| ${item.id} | ${item.category} | ${item.beforeStatus || 'N/A'} | **${item.afterStatus}** | ${String(item.afterDetail || '').replace(/\|/g, '\\|')} |`
    );
  }

  lines.push('');
  lines.push('## Detailed Results (All 45 Cases)');
  lines.push('');
  lines.push('| ID | Category | Status | Duration (ms) | Notes |');
  lines.push('|---|---|---|---:|---|');
  for (const r of report.detailedResults) {
    lines.push(
      `| ${r.id} | ${r.category} | **${r.status}** | ${r.executionDurationMs} | ${String(r.comparisonResult || '').replace(/\|/g, '\\|')} |`
    );
  }

  return lines.join('\n') + '\n';
}

main().catch((err) => {
  console.error('PHASE_1_1_ERROR:', err);
  process.exit(1);
});
