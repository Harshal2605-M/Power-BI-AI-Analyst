const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');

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
        { hostname: url.hostname, port: url.port || 80, path: urlPath, method, headers },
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
  return { get: (p) => send('GET', p), post: (p, b) => send('POST', p, b) };
}

async function main() {
  const client = createHttpClient(process.env.BRIDGE_URL || 'http://localhost:3001');
  const reportsDir = path.resolve(__dirname, '../reports');

  let status = null;
  for (let i = 0; i < 15; i++) {
    try {
      const s = await client.get('/api/status');
      if (s.ok && s.json && s.json.readinessStatus === 'ready') {
        status = s.json;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!status) {
    console.error('Power BI Desktop not ready');
    process.exit(1);
  }

  const schemaRes = await client.get('/api/schema');
  assert.strictEqual(schemaRes.ok, true);
  const schema = schemaRes.json || {};

  const userRels = (schema.relationships || []).filter((r) => !r.isInternalDateRel);
  const disconnected = schema.disconnectedTables || [];
  const dateCols = (schema.dateIntelligence && schema.dateIntelligence.candidateDateColumns) || [];

  assert.strictEqual((schema.tables || []).length, 23, `Expected 23 tables, got ${(schema.tables || []).length}`);
  assert.strictEqual((schema.measures || []).length, 73, `Expected 73 measures, got ${(schema.measures || []).length}`);
  assert.strictEqual(userRels.length, 4, `Expected 4 user relationships, got ${userRels.length}`);
  assert.strictEqual(disconnected.length, 8, `Expected 8 disconnected user tables, got ${disconnected.length}`);
  assert.strictEqual(dateCols.length, 9, `Expected 9 candidate date columns, got ${dateCols.length}`);

  // Verify buildSystemPrompt includes all integrated metadata
  const prompt = buildSystemPrompt('Show Storage_Gold storage_tb YTD for 2024', schema);
  assert.ok(prompt.includes('[Total Compute Usage]'));
  assert.ok(prompt.includes('Many-to-One, Active, Cross-Filter: Single'));
  assert.ok(prompt.includes('DISCONNECTED USER TABLES:'));
  assert.ok(prompt.includes('DATE INTELLIGENCE METADATA:'));
  assert.ok(!prompt.includes('SCHEMA DISCOVERY WARNINGS:'));

  // Verify /api/query live execution
  const qRes = await client.post('/api/query', { query: 'EVALUATE ROW("TotalComputeUsage", [Total Compute Usage])' });
  assert.strictEqual(qRes.ok, true);
  assert.strictEqual(qRes.json.rows[0].TotalComputeUsage, 629100022);

  // Verify /api/ask live execution on supported question and deterministic block on unsupported YTD
  const askOk = await client.post('/api/ask', {
    question: 'What is the total usage_units in Gold_final?',
    requireLive: true,
    connectionType: 'local-desktop',
    expectedDataSource: status.connectedDataSource
  });
  assert.strictEqual(askOk.ok, true);
  assert.strictEqual(askOk.json.status, 'supported');
  assert.strictEqual(askOk.json.executionMode, 'live');
  assert.strictEqual(askOk.json.rows[0][Object.keys(askOk.json.rows[0])[0]], 629100022);

  const askBlocked = await client.post('/api/ask', {
    question: 'What was our total revenue in 2024?',
    requireLive: true,
    connectionType: 'local-desktop',
    expectedDataSource: status.connectedDataSource
  });
  assert.strictEqual(askBlocked.ok, true);
  assert.strictEqual(askBlocked.json.status, 'unsupported');
  assert.strictEqual(askBlocked.json.clarificationNeeded, true);
  assert.strictEqual(askBlocked.json.dax, '');

  const report = {
    phase: 'Phase 3 - Step 5: Integrated Discovery Regression (INT_05)',
    timestamp: new Date().toISOString(),
    modelInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus
    },
    integratedSchemaCounts: {
      totalTables: schema.tables.length,
      measures: schema.measures.length,
      userRelationships: userRels.length,
      disconnectedUserTables: disconnected.length,
      candidateDateColumns: dateCols.length
    },
    liveChecks: {
      apiSchema: 'PASS',
      apiQueryMeasure: qRes.json.rows[0],
      apiAskSupported: { status: askOk.json.status, executionMode: askOk.json.executionMode, rows: askOk.json.rows },
      apiAskBlocked: { status: askBlocked.json.status, clarificationNeeded: askBlocked.json.clarificationNeeded }
    }
  };

  fs.writeFileSync(
    path.join(reportsDir, 'phase3_integrated_discovery_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase3_integrated_discovery_report.md'),
    [
      '# Phase 3 — Step 5: Integrated Discovery Regression Report',
      '',
      `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
      `- **Timestamp (UTC):** \`${report.timestamp}\``,
      `- **Integrated Schema Counts:** ${schema.tables.length} tables, ${schema.measures.length} measures, ${userRels.length} user relationships, ${disconnected.length} disconnected user tables, ${dateCols.length} candidate date columns`,
      '',
      '## Live `INT_05` Verification',
      `- \`/api/schema\`: **PASS**`,
      `- \`/api/query\` (\`[Total Compute Usage]\`): **PASS** (\`${JSON.stringify(qRes.json.rows[0])}\`)`,
      `- \`/api/ask\` (supported): **PASS** (\`${JSON.stringify(askOk.json.rows)}\`)`,
      `- \`/api/ask\` (unsupported revenue): **PASS** (\`status=${askBlocked.json.status}\`, \`clarificationNeeded=${askBlocked.json.clarificationNeeded}\`)`
    ].join('\n') + '\n'
  );

  console.log('PHASE_3_STEP5_INT_05_PASS:', report.integratedSchemaCounts);
}

main().catch((err) => {
  console.error('INT_05_ERROR:', err);
  process.exit(1);
});
