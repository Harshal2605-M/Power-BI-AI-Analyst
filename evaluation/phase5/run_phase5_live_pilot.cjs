/**
 * Phase 5 — Controlled 10-Case Live Semantic Execution Pilot.
 *
 * STRICTLY NO GEMINI CALLS.
 * Executes ONLY the 10 approved frozen Phase 4 v5 queries via /api/query
 * after passing all 9 mandatory preflight & safety-gate checks.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { verifyLiveModelAndSchema, extractDaxTableAndColumnRefs } = require('../phase1/validator.cjs');
const {
  Phase5Runner,
  runPreExecutionSafetyChecks,
  ELIGIBILITY_STATUSES
} = require('./phase5_runner.cjs');

const ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = __dirname;
const BASE_URL = 'http://127.0.0.1:3001';

const PILOT_IDS = [
  'GD004', 'GD016', 'GD034', 'GD057', 'GD022',
  'GD091', 'GD078', 'GD081', 'GD032', 'GD064'
];

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

function loadJsonl(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
    .split(/\r?\n/)
    .filter(l => l.trim().length > 0)
    .map(l => JSON.parse(l));
}

function createHttpClient(baseUrl) {
  return {
    async get(urlPath) {
      const res = await fetch(`${baseUrl}${urlPath}`);
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      return { ok: res.ok, status: res.status, json };
    },
    async post(urlPath, body) {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      });
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      return { ok: res.ok, status: res.status, json };
    }
  };
}

async function ensureServerRunning(client) {
  try {
    const ping = await client.get('/api/status');
    if (ping.ok) {
      return { spawnedChild: null };
    }
  } catch {
    // Server not running; spawn server.cjs with GEMINI_API_KEY cleared to guarantee 0 Gemini calls
  }

  const child = spawn(process.execPath, [path.join(ROOT, 'server.cjs')], {
    cwd: ROOT,
    env: {
      ...process.env,
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
      PORT: '3001'
    },
    stdio: 'ignore'
  });

  // Wait up to 15s for server to listen
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 500));
    try {
      const ping = await client.get('/api/status');
      if (ping.ok) {
        return { spawnedChild: child };
      }
    } catch {
      // retry listen check
    }
  }

  try { child.kill(); } catch {}
  throw new Error('Local server.cjs failed to start on port 3001 within 15s.');
}

(async () => {
  const client = createHttpClient(BASE_URL);
  let spawnedChild = null;

  try {
    const srv = await ensureServerRunning(client);
    spawnedChild = srv.spawnedChild;
    console.log('Server ready on port 3001.');

    // 1. Check /api/status; if not connected yet, call /api/connect once to attach to open Power BI Desktop
    let stRes = await client.get('/api/status');
    if (!stRes.ok) {
      throw new Error(`Preflight failed: /api/status returned HTTP ${stRes.status}`);
    }
    if (!stRes.json?.activeConnection || stRes.json?.readinessStatus !== 'ready') {
      const instRes = await client.get('/api/instances');
      const firstInst = instRes.json?.instances?.[0];
      if (!firstInst || !firstInst.port) {
        throw new Error('Preflight failed: No running Power BI Desktop instance discovered.');
      }
      console.log(`Connecting to Power BI Desktop instance: ${firstInst.name} (port ${firstInst.port})...`);
      const connRes = await client.post('/api/connect', { port: firstInst.port, name: firstInst.name });
      if (!connRes.ok || !connRes.json?.success) {
        throw new Error(`Preflight failed: /api/connect failed: ${connRes.json?.error || connRes.status}`);
      }
      stRes = await client.get('/api/status');
    }
    console.log(`Connected: ${stRes.json?.activeConnection} (${stRes.json?.connectedDataSource})`);

    // Load Golden Dataset v2, Phase 2 provenance, and frozen Phase 4 v5 results
    const gdCases = loadJsonl('evaluation/golden_dataset/golden_dataset_v2.jsonl');
    const phase2Report = readJson('evaluation/reports/phase2_validation_report.json');
    const resultFiles = [
      'evaluation/phase4/batch1_generation_execution_results.json',
      'evaluation/phase4/batch2_generation_execution_results.json',
      'evaluation/phase4/batch3_generation_execution_results.json',
      'evaluation/phase4/gd057_canary_results.json',
      'evaluation/phase4/batch3_completion_results.json',
      'evaluation/phase4/batch4_generation_execution_results.json',
      'evaluation/phase4/batch5_generation_execution_results.json'
    ];
    const frozenV5Map = new Map();
    for (const rf of resultFiles) {
      const data = readJson(rf);
      const arr = data.cases || data.results || (data.caseResult ? [data.caseResult] : []);
      for (const item of arr) {
        if (!item || !item.id) continue;
        const prev = frozenV5Map.get(item.id);
        if (!prev || rf.includes('canary') || rf.includes('completion')) {
          frozenV5Map.set(item.id, item);
        }
      }
    }
    const liveVerificationMap = new Map();
    for (const r of (phase2Report.detailedResults || [])) {
      liveVerificationMap.set(r.id, r);
    }

    const pilotCases = PILOT_IDS.map(id => {
      const tc = gdCases.find(c => c.id === id);
      if (!tc) throw new Error(`Missing Golden Dataset case: ${id}`);
      return tc;
    });

    // Collect required Gold_final columns for verifyLiveModelAndSchema
    const reqCols = new Set();
    for (const tc of pilotCases) {
      const refs = extractDaxTableAndColumnRefs(tc.reference_dax || '');
      for (const c of (refs.columns['Gold_final'] || [])) reqCols.add(c);
    }

    // 2–6. Run verifyLiveModelAndSchema() (checks /api/status, /api/schema, required table/columns, and /api/pbix/verify-identity)
    const verification = await verifyLiveModelAndSchema({
      client,
      expectedModelFile: 'demandforecastingazure.pbix',
      requiredTable: 'Gold_final',
      requiredColumns: Array.from(reqCols)
    });

    if (!verification.ok) {
      throw new Error(`Preflight verifyLiveModelAndSchema failed at ${verification.stage}: ${verification.reason}`);
    }
    if (verification.identity?.identityStatus !== 'verified') {
      throw new Error(`Preflight failed: identityStatus=${verification.identity?.identityStatus} (expected "verified")`);
    }
    if (!verification.schema || !Array.isArray(verification.schema.tables) || verification.schema.tables.length === 0) {
      throw new Error('Preflight failed: live schema is empty.');
    }

    const expectedDataSource = verification.connectedDataSource;
    if (!expectedDataSource) {
      throw new Error('Preflight failed: connectedDataSource is empty.');
    }

    // 7–8. Pre-check all 10 queries pass read-only safety, grounding, and pre-execution gate BEFORE executing any query
    for (const tc of pilotCases) {
      const frozen = frozenV5Map.get(tc.id);
      if (!frozen || !frozen.generatedDax) {
        throw new Error(`Preflight failed: ${tc.id} has no frozen v5 generatedDax.`);
      }
      const safety = runPreExecutionSafetyChecks({
        question: tc.question,
        dax: frozen.generatedDax,
        schema: verification.schema,
        identity: verification.identity,
        expectedDataSource,
        activeDataSource: expectedDataSource
      });
      if (!safety.allowed) {
        throw new Error(`Preflight safety check blocked ${tc.id} (${safety.stage}): ${safety.reason}`);
      }
    }

    console.log(`PREFLIGHT PASSED: model=${verification.identity.connectedModel}, dataSource=${expectedDataSource}, tables=${verification.tableCount}, measures=${(verification.schema.measures || []).length}`);

    // Execute exactly the 10 approved cases (1 execution each, no auto-retries, no Gemini calls)
    const executionDetails = new Map();
    let mcpErrorCount = 0;

    const runner = new Phase5Runner({
      executeQueryFn: async ({ id, query, expectedDataSource: expDs }) => {
        if (executionDetails.size >= 10) {
          throw new Error('Hard cap reached: maximum 10 live MCP query executions.');
        }
        const t0 = Date.now();
        const qRes = await client.post('/api/query', {
          query,
          expectedDataSource: expDs,
          connectionType: 'local-desktop'
        });
        const durationMs = Date.now() - t0;

        if (!qRes.ok) {
          mcpErrorCount++;
          const errMsg = qRes.json?.error || `HTTP ${qRes.status}`;
          executionDetails.set(id, {
            executionStatus: 'ERROR',
            httpStatus: qRes.status,
            durationMs,
            actualColumns: [],
            actualRows: [],
            rowCount: 0,
            error: errMsg
          });
          throw new Error(errMsg);
        }

        const body = qRes.json || {};
        executionDetails.set(id, {
          executionStatus: 'SUCCESS',
          httpStatus: qRes.status,
          durationMs: body.executionTimeMs ?? durationMs,
          actualColumns: body.columns || [],
          actualRows: body.rows || [],
          rowCount: body.rowCount ?? (body.rows ? body.rows.length : 0),
          error: null
        });

        return {
          columns: body.columns || [],
          rows: body.rows || []
        };
      }
    });

    const batchOut = await runner.runBatch({
      cases: pilotCases,
      frozenV5Map,
      schema: verification.schema,
      liveVerificationMap,
      identity: verification.identity,
      expectedDataSource,
      activeDataSource: expectedDataSource,
      dryRun: false
    });

    const casesReport = batchOut.results.map(r => {
      const tc = pilotCases.find(c => c.id === r.id);
      const frozen = frozenV5Map.get(r.id);
      const exec = executionDetails.get(r.id) || {
        executionStatus: 'NOT_EXECUTED',
        durationMs: 0,
        actualColumns: [],
        actualRows: [],
        error: r.blockingReasons.join('; ') || null
      };
      return {
        id: r.id,
        category: r.category,
        question: r.question,
        frozenDax: frozen.generatedDax,
        executionStatus: exec.executionStatus,
        executionDurationMs: exec.durationMs,
        actualColumns: exec.actualColumns,
        actualRows: exec.actualRows,
        expectedResult: tc.expected_result,
        comparatorStatus: r.comparison ? r.comparison.status : 'NOT_COMPARED',
        comparisonDetail: r.comparison || null,
        error: exec.error
      };
    });

    const totalAttempted = batchOut.counts.queriesExecuted;
    const totalCompleted = casesReport.filter(c => c.executionStatus === 'SUCCESS').length;
    const semanticAccuracyPct = totalAttempted > 0
      ? Number(((batchOut.counts.comparatorPass / totalAttempted) * 100).toFixed(1))
      : 0;

    const finalPayload = {
      timestampUtc: new Date().toISOString(),
      mode: 'phase5_controlled_10_case_live_pilot',
      preflight: {
        connectedModel: verification.identity.connectedModel,
        connectedDataSource: expectedDataSource,
        identityStatus: verification.identity.identityStatus,
        tableOverlapRatio: verification.identity.tableOverlapRatio,
        windowTitleMatch: verification.identity.windowTitleMatch,
        tableCount: verification.tableCount,
        measureCount: (verification.schema.measures || []).length,
        relationshipCount: (verification.schema.relationships || []).length
      },
      summary: {
        casesApproved: PILOT_IDS.length,
        queriesAttempted: totalAttempted,
        queriesCompleted: totalCompleted,
        comparatorPass: batchOut.counts.comparatorPass,
        comparatorFail: batchOut.counts.comparatorFail,
        comparatorInconclusive: batchOut.counts.comparatorInconclusive,
        comparatorNeedsReview: batchOut.counts.comparatorNeedsReview,
        semanticExecutionAccuracyPct: semanticAccuracyPct,
        mcpErrors: mcpErrorCount,
        geminiCalls: 0,
        automaticRetries: 0
      },
      cases: casesReport
    };

    fs.writeFileSync(path.join(OUT_DIR, 'phase5_live_pilot_results.json'), JSON.stringify(finalPayload, null, 2));

    let md = `# Phase 5 — Controlled 10-Case Live Semantic Execution Pilot Report\n\n`;
    md += `**Timestamp (UTC):** ${finalPayload.timestampUtc}\n`;
    md += `**Connected Model:** \`${finalPayload.preflight.connectedModel}\` (\`${expectedDataSource}\`)\n`;
    md += `**Identity Verification:** \`${finalPayload.preflight.identityStatus}\` (tableOverlapRatio=${finalPayload.preflight.tableOverlapRatio}, windowTitleMatch=${finalPayload.preflight.windowTitleMatch})\n`;
    md += `**Gemini Calls:** \`0\` | **Automatic Retries:** \`0\` | **MCP Errors:** \`${mcpErrorCount}\`\n\n`;
    md += `## 1. Aggregate Metrics\n\n`;
    md += `| Metric | Value |\n|---|---:|\n`;
    md += `| Queries attempted | ${totalAttempted} |\n`;
    md += `| Queries completed | ${totalCompleted} |\n`;
    md += `| Comparator PASS | ${batchOut.counts.comparatorPass} |\n`;
    md += `| Comparator FAIL | ${batchOut.counts.comparatorFail} |\n`;
    md += `| Comparator INCONCLUSIVE | ${batchOut.counts.comparatorInconclusive} |\n`;
    md += `| Comparator NEEDS_REVIEW | ${batchOut.counts.comparatorNeedsReview} |\n`;
    md += `| Semantic execution accuracy | ${batchOut.counts.comparatorPass}/${totalAttempted} (${semanticAccuracyPct}%) |\n`;
    md += `| Gemini calls | 0 |\n`;
    md += `| Automatic retries | 0 |\n\n`;

    md += `## 2. Individual Case Results\n\n`;
    md += `| Case ID | Exec Status | Duration (ms) | Comparator | Actual Result (Preview) | Expected Result (Preview) | Notes / Reason |\n`;
    md += `|---|---|---:|---|---|---|---|\n`;
    for (const c of casesReport) {
      const actPrev = JSON.stringify(c.actualRows).slice(0, 80).replace(/\|/g, '\\|');
      const expPrev = JSON.stringify(c.expectedResult).slice(0, 80).replace(/\|/g, '\\|');
      const note = (c.error || (c.comparisonDetail && c.comparisonDetail.reason) || '').replace(/\|/g, '\\|');
      md += `| ${c.id} | ${c.executionStatus} | ${c.executionDurationMs} | **${c.comparatorStatus}** | \`${actPrev}\` | \`${expPrev}\` | ${note} |\n`;
    }
    md += `\n`;

    fs.writeFileSync(path.join(OUT_DIR, 'phase5_live_pilot_report.md'), md, 'utf8');
    console.log('PILOT COMPLETE:', JSON.stringify(finalPayload.summary));
  } finally {
    if (spawnedChild) {
      try { spawnedChild.kill(); } catch {}
    }
  }
})().catch(err => {
  console.error('PILOT ABORTED:', err.message);
  process.exit(1);
});
