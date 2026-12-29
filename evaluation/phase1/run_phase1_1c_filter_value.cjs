const fs = require('fs');
const http = require('http');
const path = require('path');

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

const FILTER_VALUE_CASES = [
  {
    id: 'FC_01',
    scenario: 'East US as a region filter',
    question: 'What is the total usage in East US?',
    expectAllowed: true
  },
  {
    id: 'FC_02',
    scenario: 'Compute as a service filter (unqualified)',
    question: 'What is the total demand for Compute?',
    expectAllowed: true
  },
  {
    id: 'FC_03',
    scenario: 'Invalid service value',
    question: 'What is the total demand for QuantumDB service?',
    expectAllowed: false
  },
  {
    id: 'FC_04',
    scenario: 'Unsupported revenue metric',
    question: 'What was the total revenue?',
    expectAllowed: false
  },
  {
    id: 'FC_05',
    scenario: 'Unsupported metric combined with valid service filter',
    question: 'What is the total revenue for Compute?',
    expectAllowed: false
  },
  {
    id: 'FC_06',
    scenario: 'Valid supported question using natural-language filter wording',
    question: 'Show total usage during Winter in West Europe.',
    expectAllowed: true
  }
];

async function main() {
  const baseUrl = process.env.BRIDGE_URL || 'http://localhost:3001';
  const authToken = process.env.BRIDGE_AUTH_TOKEN || '';
  const reportsDir = path.resolve(__dirname, '../reports');
  const client = createHttpClient(baseUrl, authToken);

  // Wait up to 20s for ready
  let status = null;
  for (let i = 0; i < 10; i++) {
    const s = await client.get('/api/status');
    if (s.ok && s.json && s.json.readinessStatus === 'ready') {
      status = s.json;
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!status) {
    console.error('Power BI Desktop not ready');
    process.exit(1);
  }

  // Verify live schema includes bounded Known Values for Gold_final[service]
  const schemaRes = await client.get('/api/schema');
  const liveSchema = schemaRes.json || {};
  const goldTable = (liveSchema.tables || []).find((t) => t.name === 'Gold_final');
  const serviceCol = goldTable && (goldTable.columns || []).find((c) => c.name === 'service');
  const regionCol = goldTable && (goldTable.columns || []).find((c) => c.name === 'region');
  const seasonCol = goldTable && (goldTable.columns || []).find((c) => c.name === 'season');

  // Verify Gold_final[service] via live /api/query
  const distinctServiceRes = await client.post('/api/query', {
    query: "EVALUATE DISTINCT('Gold_final'[service])"
  });

  const results = [];
  for (const tc of FILTER_VALUE_CASES) {
    const startMs = Date.now();
    const askRes = await client.post('/api/ask', {
      question: tc.question,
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
      String(body.dax).trim().length > 0 &&
      Array.isArray(body.rows) &&
      body.rows.length > 0
    );

    const passed = tc.expectAllowed
      ? (askRes.ok && !isBlocked && mcpExecuted)
      : (askRes.ok && isBlocked && !mcpExecuted && (!body.dax || body.dax === '') && body.rowCount === 0);

    results.push({
      id: tc.id,
      scenario: tc.scenario,
      question: tc.question,
      expectedOutcome: tc.expectAllowed ? 'ALLOWED_LIVE' : 'BLOCKED',
      actualOutcome: isBlocked ? (body.status || 'BLOCKED') : (mcpExecuted ? 'ALLOWED_LIVE' : 'ERROR'),
      httpStatus: askRes.status,
      dax: body.dax || null,
      rowCount: body.rowCount ?? 0,
      rows: Array.isArray(body.rows) ? body.rows.slice(0, 5) : [],
      unsupportedConcepts: body.unsupportedConcepts || [],
      message: body.message || body.error || null,
      mcpExecuted,
      status: passed ? 'PASS' : 'FAIL',
      durationMs
    });

    console.log(`[${tc.id}] ${passed ? 'PASS' : 'FAIL'} | ${tc.scenario} -> ${isBlocked ? body.status : `live (${body.rowCount} rows)`}`);
  }

  const report = {
    phase: 'Phase 1.1C - Valid Filter Value Grounding Correction',
    timestamp: new Date().toISOString(),
    modelInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus
    },
    liveVerification: {
      goldFinalServiceDistinctQuery: distinctServiceRes.json ? distinctServiceRes.json.rows : null,
      schemaKnownValuesAttached: {
        service: serviceCol ? serviceCol.distinctValues || null : null,
        region: regionCol ? regionCol.distinctValues || null : null,
        season: seasonCol ? seasonCol.distinctValues || null : null
      }
    },
    summary: {
      totalCases: results.length,
      passed: results.filter((r) => r.status === 'PASS').length,
      failed: results.filter((r) => r.status === 'FAIL').length
    },
    results
  };

  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1c_filter_value_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1c_filter_value_report.md'),
    renderMarkdown(report)
  );

  console.log('\nPHASE_1_1C_SUMMARY:', JSON.stringify(report.summary, null, 2));
}

function renderMarkdown(report) {
  const m = report.modelInformation;
  const v = report.liveVerification;
  const s = report.summary;
  const lines = [
    '# Phase 1.1C — Valid Filter Value Grounding Correction Report',
    '',
    '## Live Model & Distinct Value Verification',
    `- **Live Model Identity:** \`${m.activeConnection}\` (\`${m.connectedDataSource}\`)`,
    `- **Readiness Status:** \`${m.readinessStatus}\``,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **Live \`DISTINCT('Gold_final'[service])\`:** \`${JSON.stringify(v.goldFinalServiceDistinctQuery)}\``,
    `- **Bounded Known Values Attached (<=25):**`,
    `  - \`Gold_final[service]\`: \`${JSON.stringify(v.schemaKnownValuesAttached.service)}\``,
    `  - \`Gold_final[region]\`: \`${JSON.stringify(v.schemaKnownValuesAttached.region)}\``,
    `  - \`Gold_final[season]\`: \`${JSON.stringify(v.schemaKnownValuesAttached.season)}\``,
    '',
    '## Summary',
    `- **Total Filter-Value Cases:** ${s.totalCases}`,
    `- **Passed:** ${s.passed}`,
    `- **Failed:** ${s.failed}`,
    '',
    '## Test Results',
    '',
    '| ID | Scenario | Question | Expected | Actual | MCP Executed | Result |',
    '|---|---|---|---|---|---|---|'
  ];

  for (const r of report.results) {
    lines.push(
      `| ${r.id} | ${r.scenario} | ${r.question.replace(/\|/g, '\\|')} | ${r.expectedOutcome} | ${r.actualOutcome} | ${r.mcpExecuted ? 'yes' : 'no'} | **${r.status}** |`
    );
  }

  lines.push('');
  lines.push('## Detailed Execution Traces');
  lines.push('');
  for (const r of report.results) {
    lines.push(`### ${r.id}: ${r.scenario} (${r.status})`);
    lines.push(`- **Question:** ${r.question}`);
    lines.push(`- **Rows:** \`${JSON.stringify(r.rows)}\``);
    if (r.dax) {
      lines.push('```dax');
      lines.push(r.dax);
      lines.push('```');
    } else if (r.message) {
      lines.push(`- **Blocked Message:** ${r.message}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

main().catch((err) => {
  console.error('PHASE_1_1C_ERROR:', err);
  process.exit(1);
});
