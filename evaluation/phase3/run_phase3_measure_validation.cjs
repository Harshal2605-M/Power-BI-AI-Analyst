const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { validateDaxAgainstSchema } = require('../../schemaGrounding.cjs');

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
  const schema = schemaRes.json || {};
  const measures = Array.isArray(schema.measures) ? schema.measures : [];

  const infoMeasRes = await client.post('/api/query', { query: 'EVALUATE INFO.MEASURES()' });
  const infoRows = (infoMeasRes.json && infoMeasRes.json.rows) || [];
  const infoNames = new Set(infoRows.map((r) => r.Name));
  const schemaNames = new Set(measures.map((m) => m.name));

  const missingInSchema = [...infoNames].filter((n) => !schemaNames.has(n));
  assert.strictEqual(measures.length, 73, `Expected 73 measures in /api/schema, got ${measures.length}`);
  assert.strictEqual(missingInSchema.length, 0, `Missing measures: ${missingInSchema.join(', ')}`);

  // Reference DAX execution for 4 valid explicit measures
  const measureDaxCases = [
    { id: 'M_01', measure: '[Total Compute Usage]', dax: 'EVALUATE ROW("TotalComputeUsage", [Total Compute Usage])' },
    { id: 'M_02', measure: '[Total Storage TB]', dax: 'EVALUATE ROW("TotalStorageTB", [Total Storage TB])' },
    { id: 'M_03', measure: '[Compute Demand Actual]', dax: 'EVALUATE ROW("ComputeDemandActual", [Compute Demand Actual])' },
    { id: 'M_04', measure: '[Total Compute Usage] & [Total Storage TB]', dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"ComputeUsage\", [Total Compute Usage], \"StorageTB\", [Total Storage TB])" }
  ];

  const liveMeasureResults = [];
  for (const mc of measureDaxCases) {
    const grounding = validateDaxAgainstSchema(mc.dax, schema);
    assert.strictEqual(grounding.valid, true, `Grounding failed for ${mc.id}: ${grounding.errors.join('; ')}`);
    const qRes = await client.post('/api/query', { query: mc.dax });
    const body = qRes.json || {};
    assert.strictEqual(qRes.ok && body.executionMode === 'live' && Array.isArray(body.rows) && body.rows.length > 0, true);
    liveMeasureResults.push({
      id: mc.id,
      measure: mc.measure,
      dax: mc.dax,
      groundingValid: grounding.valid,
      rowCount: body.rowCount,
      rows: body.rows,
      status: 'PASS'
    });
  }

  // Unknown measure rejection checks
  const unknownMeasureCases = [
    { id: 'UM_01', dax: 'EVALUATE ROW("X", [NonExistentMeasureOne])' },
    { id: 'UM_02', dax: 'EVALUATE ROW("Y", [Fake Revenue Measure])' }
  ];
  const unknownMeasureResults = unknownMeasureCases.map((uc) => {
    const check = validateDaxAgainstSchema(uc.dax, schema);
    assert.strictEqual(check.valid, false, `Expected unknown measure rejection for ${uc.dax}`);
    return {
      id: uc.id,
      dax: uc.dax,
      valid: check.valid,
      missingMeasures: check.missingMeasures,
      status: 'PASS'
    };
  });

  const report = {
    phase: 'Phase 3 - Step 2: Generic Dynamic Measure Discovery and Grounding',
    timestamp: new Date().toISOString(),
    modelInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus
    },
    apiSchemaComparison: {
      beforeMeasuresCount: 0,
      afterMeasuresCount: measures.length,
      infoMeasuresCount: infoRows.length,
      missingInSchema,
      sampleDiscoveredMeasures: measures.slice(0, 5)
    },
    liveMeasureReferenceResults: liveMeasureResults,
    unknownMeasureRejectionResults: unknownMeasureResults
  };

  fs.writeFileSync(
    path.join(reportsDir, 'phase3_measure_discovery_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase3_measure_discovery_report.md'),
    [
      '# Phase 3 — Step 2: Generic Dynamic Measure Discovery & Grounding Report',
      '',
      `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
      `- **\`/api/schema\` Measures Before:** 0`,
      `- **\`/api/schema\` Measures After:** ${measures.length} (matches \`INFO.MEASURES()\`: ${infoRows.length}, missing: 0)`,
      '',
      '## Live Reference DAX Measure Validation',
      '| ID | Measure(s) | Grounding | Rows | Result | Status |',
      '|---|---|---|---:|---|---|',
      ...liveMeasureResults.map((r) => `| ${r.id} | \`${r.measure}\` | ${r.groundingValid} | ${r.rowCount} | \`${JSON.stringify(r.rows)}\` | **${r.status}** |`),
      '',
      '## Unknown Measure Rejection',
      '| ID | DAX | Missing Measures | Status |',
      '|---|---|---|---|',
      ...unknownMeasureResults.map((r) => `| ${r.id} | \`${r.dax}\` | \`${r.missingMeasures.join(', ')}\` | **${r.status}** |`)
    ].join('\n') + '\n'
  );

  console.log('PHASE_3_STEP2_LIVE_COMPLETE:', {
    schemaMeasures: measures.length,
    infoMeasures: infoRows.length,
    liveMeasureDaxPass: liveMeasureResults.length,
    unknownMeasureRejectPass: unknownMeasureResults.length
  });
}

main().catch((err) => {
  console.error('PHASE_3_STEP2_ERROR:', err);
  process.exit(1);
});
