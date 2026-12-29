const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { runPhase1Validation } = require('../phase1/validator.cjs');
const { detectUnsupportedConcepts } = require('../../schemaGrounding.cjs');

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
  const root = path.resolve(__dirname, '../..');
  const baseUrl = process.env.BRIDGE_URL || 'http://localhost:3001';
  const authToken = process.env.BRIDGE_AUTH_TOKEN || '';
  const origJsonlPath = path.join(root, 'evaluation/golden_dataset/golden_dataset.jsonl');
  const origCsvPath = path.join(root, 'evaluation/golden_dataset/golden_dataset.csv');
  const v2JsonlPath = path.join(root, 'evaluation/golden_dataset/golden_dataset_v2.jsonl');
  const reportsDir = path.join(root, 'evaluation/reports');

  const origJsonlHash = crypto.createHash('sha256').update(fs.readFileSync(origJsonlPath)).digest('hex');
  const origCsvHash = crypto.createHash('sha256').update(fs.readFileSync(origCsvPath)).digest('hex');

  const client = createHttpClient(baseUrl, authToken);
  const schemaRes = await client.get('/api/schema');
  const liveSchema = schemaRes.json || { tables: [], measures: [] };

  const res = await runPhase1Validation({
    client,
    datasetPath: v2JsonlPath,
    reportsDir: null,
    testUnsupportedViaAsk: true
  });

  if (res.aborted) {
    console.error('PHASE_2_ABORTED:', res.reason);
    process.exit(1);
  }

  const r = res.report;
  const byCategory = {};
  for (const item of r.detailedResults) {
    if (!byCategory[item.category]) {
      byCategory[item.category] = { total: 0, pass: 0, fail: 0, error: 0, inconclusive: 0, notEvaluated: 0 };
    }
    const c = byCategory[item.category];
    c.total++;
    if (item.status === 'PASS') c.pass++;
    else if (item.status === 'FAIL') c.fail++;
    else if (item.status === 'ERROR') c.error++;
    else if (item.status === 'INCONCLUSIVE') c.inconclusive++;
    else if (item.status === 'NOT_EVALUATED') c.notEvaluated++;
  }

  // Distinguish deterministic precheck vs Gemini rejection for unsupported_or_ambiguous cases
  const unsupportedBreakdown = r.detailedResults
    .filter((x) => x.category === 'unsupported_or_ambiguous')
    .map((x) => {
      const pre = detectUnsupportedConcepts(x.question, liveSchema);
      return {
        id: x.id,
        question: x.question,
        status: x.status,
        rejectedBy: pre.supported ? 'gemini_or_post_check' : 'deterministic_precheck',
        precheckBlockedConcepts: pre.unsupportedConcepts,
        detail: x.comparisonResult
      };
    });

  const gd064 = r.detailedResults.find((x) => x.id === 'GD064');
  const gd087 = r.detailedResults.find((x) => x.id === 'GD087');
  const beforeAfterCorrections = [
    {
      id: 'GD064',
      beforeStatus: 'FAIL',
      beforeDetail: 'COUNTROWS returned BLANK (null) instead of numeric 0 when 0 rows matched downtime_min >= 5.',
      afterStatus: gd064 ? gd064.status : null,
      afterActualResult: gd064 ? gd064.actualResult : null,
      afterDetail: gd064 ? gd064.comparisonResult : null
    },
    {
      id: 'GD087',
      beforeStatus: 'FAIL',
      beforeDetail: 'Gemini substituted usage_units, econ_index, and downtime_min for undefined "business health".',
      afterStatus: gd087 ? gd087.status : null,
      afterActualResult: gd087 ? gd087.actualResult : null,
      afterDetail: gd087 ? gd087.comparisonResult : null
    }
  ];

  const phase2Report = {
    phase: 'Phase 2 - Expanded Golden Dataset Validation (v2)',
    originalDatasetHashes: {
      'golden_dataset.jsonl': origJsonlHash,
      'golden_dataset.csv': origCsvHash
    },
    modelInformation: r.modelInformation,
    summary: {
      ...r.summary,
      originalCases: 45,
      newlyAddedCases: r.summary.totalCases - 45,
      contextCases: r.summary.notEvaluated,
      byCategory
    },
    beforeAfterCorrections,
    unsupportedBreakdown,
    detailedResults: r.detailedResults,
    failureAnalysis: r.failureAnalysis
  };

  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportsDir, 'phase2_validation_report.json'),
    JSON.stringify(phase2Report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase2_validation_report.md'),
    renderMarkdown(phase2Report)
  );

  console.log('PHASE_2_COMPLETE:', JSON.stringify(phase2Report.summary, null, 2));
}

function renderMarkdown(report) {
  const m = report.modelInformation;
  const s = report.summary;
  const lines = [
    '# Phase 2 — Expanded Golden Dataset (v2) Validation Report',
    '',
    '## Model & Dataset Integrity',
    `- **Live Model Identity:** \`${m.verifiedModelIdentity}\` (\`${m.connectedDataSource}\`)`,
    `- **Connection Status:** \`${m.connectionStatus}\``,
    `- **Execution Mode:** \`${m.executionMode}\``,
    `- **Validation Timestamp (UTC):** \`${m.validationTimestamp}\``,
    `- **Original \`golden_dataset.jsonl\` SHA-256:** \`${report.originalDatasetHashes['golden_dataset.jsonl']}\``,
    `- **Original \`golden_dataset.csv\` SHA-256:** \`${report.originalDatasetHashes['golden_dataset.csv']}\``,
    '',
    '## Summary',
    `- **Total Cases:** ${s.totalCases} (${s.originalCases} original + ${s.newlyAddedCases} new)`,
    `- **Reference DAX Cases Attempted:** ${s.daxCasesAttempted}`,
    `- **DAX PASS:** ${s.daxPass}`,
    `- **DAX FAIL:** ${s.daxFail}`,
    `- **DAX ERROR:** ${s.daxError}`,
    `- **DAX INCONCLUSIVE:** ${s.daxInconclusive}`,
    `- **Unsupported/Ambiguous Cases (${s.unsupportedTotal}):** PASS=${s.unsupportedPass}, FAIL=${s.unsupportedFail}, ERROR=${s.unsupportedError}`,
    `- **Context Cases (\`NOT_EVALUATED\`):** ${s.contextCases}`,
    '',
    '## Category Breakdown',
    '',
    '| Category | Total | Pass | Fail | Error | Not Evaluated |',
    '|---|---:|---:|---:|---:|---:|'
  ];

  for (const [cat, c] of Object.entries(s.byCategory)) {
    lines.push(`| ${cat} | ${c.total} | ${c.pass} | ${c.fail} | ${c.error} | ${c.notEvaluated} |`);
  }

  lines.push('');
  lines.push('## Targeted Corrections (GD064 & GD087 Before / After)');
  lines.push('');
  lines.push('| ID | Before | After | After Details |');
  lines.push('|---|---|---|---|');
  for (const ba of report.beforeAfterCorrections || []) {
    lines.push(`| ${ba.id} | ${ba.beforeStatus} (${ba.beforeDetail}) | **${ba.afterStatus}** | ${String(ba.afterDetail || '').replace(/\|/g, '\\|')} |`);
  }

  lines.push('');
  lines.push('## Unsupported / Ambiguous Rejection Breakdown');
  lines.push('');
  lines.push('| ID | Question | Rejected By | Status | Detail |');
  lines.push('|---|---|---|---|---|');
  for (const u of report.unsupportedBreakdown) {
    lines.push(`| ${u.id} | ${u.question.replace(/\|/g, '\\|')} | \`${u.rejectedBy}\` | **${u.status}** | ${String(u.detail).replace(/\|/g, '\\|')} |`);
  }

  if (report.failureAnalysis.length > 0) {
    lines.push('');
    lines.push('## Failure Analysis');
    lines.push('');
    for (const f of report.failureAnalysis) {
      lines.push(`### ${f.id} (${f.category}) — ${f.status}`);
      lines.push(`- **Detail:** ${f.comparisonResult}`);
      if (f.referenceDax) lines.push(`- **Reference DAX:** \`${f.referenceDax}\``);
      lines.push(`- **Expected:** \`${JSON.stringify(f.expectedResult)}\``);
      lines.push(`- **Actual:** \`${JSON.stringify(f.actualResult)}\``);
      lines.push('');
    }
  }

  lines.push('');
  lines.push('## Detailed Results (All 95 Cases)');
  lines.push('');
  lines.push('| ID | Category | Status | Duration (ms) | Notes |');
  lines.push('|---|---|---|---:|---|');
  for (const r of report.detailedResults) {
    lines.push(`| ${r.id} | ${r.category} | **${r.status}** | ${r.executionDurationMs} | ${String(r.comparisonResult || '').replace(/\|/g, '\\|')} |`);
  }

  return lines.join('\n') + '\n';
}

main().catch((err) => {
  console.error('PHASE_2_ERROR:', err);
  process.exit(1);
});
