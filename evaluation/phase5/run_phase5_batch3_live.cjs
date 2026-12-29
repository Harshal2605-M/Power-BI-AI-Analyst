/**
 * Phase 5 — Final Batch: 23-Case Live Semantic Execution (Batch 3).
 *
 * STRICTLY NO GEMINI CALLS.
 * Selects the remaining 23 eligible, unexecuted Golden Dataset v2 cases in
 * deterministic order, saves the selection manifest, runs mandatory preflight
 * checks, executes each query once via /api/query with wall-clock timing,
 * and writes the reports.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { verifyLiveModelAndSchema, extractDaxTableAndColumnRefs } = require('../phase1/validator.cjs');
const {
  Phase5Runner,
  assessPilotEligibility,
  runPreExecutionSafetyChecks,
  ELIGIBILITY_STATUSES
} = require('./phase5_runner.cjs');

const ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = __dirname;
const BASE_URL = 'http://127.0.0.1:3001';
const TARGET_BATCH_SIZE = 23;

function sha256File(relPath) {
  const buf = fs.readFileSync(path.join(ROOT, relPath));
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

function loadJsonl(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
    .split(/\r?\n/)
    .filter(l => l.trim().length > 0)
    .map(l => JSON.parse(l));
}

function buildOfflineEvaluationSchema() {
  const p3Model = readJson('evaluation/reports/phase3_model_discovery_report.json');
  const p3Supp = readJson('evaluation/reports/phase3_discovery_supplement.json');

  const tables = (p3Model.tablesInventory || [])
    .filter(t => t && t.name && !t.isInternalAutoDate)
    .map(t => ({
      name: t.name,
      columns: (t.columns || []).map(col => ({
        name: col.name,
        dataType: col.dataType || 'String',
        ...(col.name === 'service' ? { distinctValues: ['Compute', 'Storage'] } : {}),
        ...(col.name === 'region' ? { distinctValues: ['East US', 'West Europe', 'Central India'] } : {}),
        ...(col.name === 'season' ? { distinctValues: ['Winter', 'Spring', 'Summer', 'Fall'] } : {})
      }))
    }));

  const measures = (p3Supp.completeMeasureInventory?.measures || p3Supp.measures || []).map(m => ({
    name: m.name,
    tableName: m.homeTable || m.tableName || '',
    expression: m.expression || '',
    isHidden: Boolean(m.isHidden)
  }));

  const relationships = Array.isArray(p3Supp.completeRelationshipInventory?.userRelationships)
    ? p3Supp.completeRelationshipInventory.userRelationships
    : (Array.isArray(p3Supp.userRelationships) ? p3Supp.userRelationships : []);

  return { tables, measures, relationships };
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
    if (ping.ok) return { spawnedChild: null };
  } catch {
    // spawn server.cjs with GEMINI_API_KEY cleared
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

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 500));
    try {
      const ping = await client.get('/api/status');
      if (ping.ok) return { spawnedChild: child };
    } catch {
      // retry listen
    }
  }
  try { child.kill(); } catch {}
  throw new Error('Local server.cjs failed to start on port 3001 within 15s.');
}

(async () => {
  const baselineFiles = [
    'schemaPrompt.cjs',
    'evaluation/golden_dataset/golden_dataset_v2.jsonl',
    'evaluation/phase4/phase4_budget.json',
    'evaluation/phase4/phase4_cache.json',
    'evaluation/phase5/phase5_live_pilot_report.md',
    'evaluation/phase5/phase5_live_pilot_results.json',
    'evaluation/phase5/phase5_batch2_live_report.md',
    'evaluation/phase5/phase5_batch2_live_results.json'
  ];
  const hashesBefore = {};
  for (const f of baselineFiles) hashesBefore[f] = sha256File(f);

  const pilot1 = readJson('evaluation/phase5/phase5_live_pilot_results.json');
  const batch2 = readJson('evaluation/phase5/phase5_batch2_live_results.json');
  const alreadyExecutedIds = new Set([
    ...pilot1.cases.map(c => c.id),
    ...batch2.cases.map(c => c.id)
  ]);

  if (alreadyExecutedIds.size !== 40) {
    throw new Error(`Expected 40 previously executed cases, found ${alreadyExecutedIds.size}`);
  }

  const gdCases = loadJsonl('evaluation/golden_dataset/golden_dataset_v2.jsonl');
  const phase2Report = readJson('evaluation/reports/phase2_validation_report.json');
  const offlineSchema = buildOfflineEvaluationSchema();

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

  // Deterministic case selection in Golden Dataset v2 order
  const selectedCases = [];
  const manifestEntries = [];

  for (let idx = 0; idx < gdCases.length; idx++) {
    const tc = gdCases[idx];
    if (alreadyExecutedIds.has(tc.id)) continue;

    const frozen = frozenV5Map.get(tc.id);
    const elig = assessPilotEligibility({
      testCase: tc,
      frozenV5Result: frozen,
      schema: offlineSchema,
      liveVerificationMap
    });

    if (elig.eligibilityStatus === ELIGIBILITY_STATUSES.ELIGIBLE) {
      selectedCases.push(tc);
      manifestEntries.push({
        id: tc.id,
        goldenDatasetOrder: idx + 1,
        category: tc.category,
        frozenDaxAvailable: elig.daxAvailable,
        expectedResultProvenance: elig.expectedResultProvenance,
        currentGateStatus: elig.currentGateStatus,
        comparatorSupport: elig.comparatorSupport,
        previousExecutionStatus: 'NOT_EXECUTED'
      });
    }
  }

  if (selectedCases.length !== TARGET_BATCH_SIZE) {
    throw new Error(`Selection aborted: found ${selectedCases.length} eligible remaining cases (expected ${TARGET_BATCH_SIZE}).`);
  }

  const selectedIds = manifestEntries.map(e => e.id);
  const uniqueSet = new Set(selectedIds);
  if (uniqueSet.size !== TARGET_BATCH_SIZE) {
    throw new Error('Selection aborted: duplicate IDs in manifest.');
  }
  for (const id of selectedIds) {
    if (alreadyExecutedIds.has(id)) {
      throw new Error(`Selection aborted: overlap with previous 40 cases detected (${id}).`);
    }
  }

  const manifestPayload = {
    timestampUtc: new Date().toISOString(),
    targetCount: TARGET_BATCH_SIZE,
    selectedCount: selectedIds.length,
    previouslyExecutedCount: alreadyExecutedIds.size,
    selectedIds,
    cases: manifestEntries
  };
  fs.writeFileSync(path.join(OUT_DIR, 'phase5_batch3_selection_manifest.json'), JSON.stringify(manifestPayload, null, 2));
  console.log(`Manifest saved (${selectedIds.length} cases): ${selectedIds.join(', ')}`);

  const client = createHttpClient(BASE_URL);
  let spawnedChild = null;

  try {
    const srv = await ensureServerRunning(client);
    spawnedChild = srv.spawnedChild;

    let stRes = await client.get('/api/status');
    if (!stRes.ok) throw new Error(`Preflight failed: /api/status HTTP ${stRes.status}`);

    if (!stRes.json?.activeConnection || stRes.json?.readinessStatus !== 'ready') {
      const instRes = await client.get('/api/instances');
      const firstInst = instRes.json?.instances?.[0];
      if (!firstInst || !firstInst.port) {
        throw new Error('Preflight failed: No running Power BI Desktop instance discovered.');
      }
      console.log(`Connecting to Power BI Desktop: ${firstInst.name} (port ${firstInst.port})...`);
      const connRes = await client.post('/api/connect', { port: firstInst.port, name: firstInst.name });
      if (!connRes.ok || !connRes.json?.success) {
        throw new Error(`Preflight failed: /api/connect failed: ${connRes.json?.error || connRes.status}`);
      }
      stRes = await client.get('/api/status');
    }

    const reqCols = new Set();
    for (const tc of selectedCases) {
      const refs = extractDaxTableAndColumnRefs(tc.reference_dax || '');
      for (const c of (refs.columns['Gold_final'] || [])) reqCols.add(c);
    }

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
      throw new Error(`Preflight failed: identityStatus=${verification.identity?.identityStatus}`);
    }
    if (!verification.schema || !Array.isArray(verification.schema.tables) || verification.schema.tables.length === 0) {
      throw new Error('Preflight failed: live schema is empty.');
    }

    const expectedDataSource = verification.connectedDataSource;
    if (!expectedDataSource) {
      throw new Error('Preflight failed: connectedDataSource is empty.');
    }

    for (const tc of selectedCases) {
      const frozen = frozenV5Map.get(tc.id);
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

    const execDetails = new Map();
    let mcpErrors = 0;

    const runner = new Phase5Runner({
      executeQueryFn: async ({ id, query, expectedDataSource: expDs }) => {
        if (execDetails.size >= TARGET_BATCH_SIZE) {
          throw new Error(`Hard cap reached: maximum ${TARGET_BATCH_SIZE} live MCP executions.`);
        }
        const dispatchStartUtc = new Date().toISOString();
        const t0 = Date.now();
        const qRes = await client.post('/api/query', {
          query,
          expectedDataSource: expDs,
          connectionType: 'local-desktop'
        });
        const wallClockMs = Math.max(1, Date.now() - t0);
        const completionUtc = new Date().toISOString();

        if (!qRes.ok) {
          mcpErrors++;
          const errMsg = qRes.json?.error || `HTTP ${qRes.status}`;
          execDetails.set(id, {
            executionStatus: qRes.status === 409 ? 'MODEL_MISMATCH_STOP' : 'ERROR',
            httpStatus: qRes.status,
            dispatchStartUtc,
            completionUtc,
            wallClockMs,
            mcpReportedMs: null,
            timingSource: 'wall_clock',
            actualColumns: [],
            actualRows: [],
            error: errMsg
          });
          if (qRes.status === 409 || qRes.status === 503) {
            const stopErr = new Error(`MANDATORY_STOP_CONDITION (${qRes.status}): ${errMsg}`);
            stopErr.mandatoryStop = true;
            throw stopErr;
          }
          throw new Error(errMsg);
        }

        const body = qRes.json || {};
        const mcpReportedMs = typeof body.executionTimeMs === 'number' && body.executionTimeMs > 0
          ? body.executionTimeMs
          : null;

        execDetails.set(id, {
          executionStatus: 'SUCCESS',
          httpStatus: qRes.status,
          dispatchStartUtc,
          completionUtc,
          wallClockMs,
          mcpReportedMs,
          timingSource: mcpReportedMs !== null ? 'mcp_reported' : 'wall_clock',
          actualColumns: body.columns || [],
          actualRows: body.rows || [],
          error: null
        });

        return {
          columns: body.columns || [],
          rows: body.rows || [],
          executionTimeMs: mcpReportedMs !== null ? mcpReportedMs : wallClockMs
        };
      }
    });

    const batchOut = await runner.runBatch({
      cases: selectedCases,
      frozenV5Map,
      schema: verification.schema,
      liveVerificationMap,
      identity: verification.identity,
      expectedDataSource,
      activeDataSource: expectedDataSource,
      dryRun: false
    });

    let extraUnverifiedCount = 0;
    let unavailableTimingCount = 0;
    const measuredDurations = [];

    const casesReport = batchOut.results.map(r => {
      const tc = selectedCases.find(c => c.id === r.id);
      const frozen = frozenV5Map.get(r.id);
      const exec = execDetails.get(r.id) || {
        executionStatus: 'NOT_EXECUTED',
        dispatchStartUtc: null,
        completionUtc: null,
        wallClockMs: null,
        mcpReportedMs: null,
        timingSource: 'unavailable',
        actualColumns: [],
        actualRows: [],
        error: r.blockingReasons.join('; ') || null
      };

      const mappedActual = new Set(((r.comparison && r.comparison.columnMappings) || []).map(m => m.actual));
      const ignoredExtraColumns = (exec.actualColumns || []).filter(c => !mappedActual.has(c));
      const unmappedExpectedColumns = (r.comparison && r.comparison.status === 'NEEDS_REVIEW' && r.comparison.reason)
        ? (r.comparison.reason.match(/expected column\(s\): \[([^\]]+)\]/)?.[1]?.split(',').map(s => s.trim()) || [])
        : [];
      const independentlyUnverifiedFields = ignoredExtraColumns.slice();
      if (independentlyUnverifiedFields.length > 0) extraUnverifiedCount++;

      const durationMs = exec.wallClockMs;
      if (typeof durationMs === 'number' && durationMs > 0) {
        measuredDurations.push(durationMs);
      } else {
        unavailableTimingCount++;
      }

      return {
        id: r.id,
        category: r.category,
        question: r.question,
        frozenDax: frozen.generatedDax,
        executionStatus: exec.executionStatus,
        actualResult: exec.actualRows,
        actualColumns: exec.actualColumns,
        expectedResult: tc.expected_result,
        expectedResultProvenance: r.expectedResultProvenance,
        comparatorStatus: r.comparison ? r.comparison.status : 'NOT_COMPARED',
        comparisonDetails: r.comparison || null,
        valueMismatches: r.comparison ? r.comparison.valueMismatches : [],
        missingGroups: r.comparison ? r.comparison.missingGroups : [],
        unexpectedGroups: r.comparison ? r.comparison.unexpectedGroups : [],
        unmappedColumns: unmappedExpectedColumns,
        ignoredExtraColumns,
        independentlyUnverifiedFields,
        dispatchStartUtc: exec.dispatchStartUtc,
        completionUtc: exec.completionUtc,
        wallClockMs: exec.wallClockMs,
        mcpReportedMs: exec.mcpReportedMs,
        timingSource: exec.timingSource,
        executionDurationMs: durationMs,
        error: exec.error
      };
    });

    const hashesAfter = {};
    for (const f of baselineFiles) hashesAfter[f] = sha256File(f);
    const integrityMatched = baselineFiles.every(f => hashesBefore[f] === hashesAfter[f]);

    const completedComparisons = casesReport.filter(c => c.executionStatus === 'SUCCESS' && c.comparatorStatus !== 'NOT_COMPARED').length;
    const semanticAccuracyPct = completedComparisons > 0
      ? Number(((batchOut.counts.comparatorPass / completedComparisons) * 100).toFixed(1))
      : 0;
    const avgDurationMs = measuredDurations.length > 0
      ? Number((measuredDurations.reduce((a, b) => a + b, 0) / measuredDurations.length).toFixed(1))
      : null;

    const finalPayload = {
      timestampUtc: new Date().toISOString(),
      mode: 'phase5_batch3_23_case_live_execution',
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
        selectedCases: selectedCases.length,
        queriesAttempted: batchOut.counts.queriesExecuted,
        queriesCompleted: completedComparisons,
        pass: batchOut.counts.comparatorPass,
        fail: batchOut.counts.comparatorFail,
        inconclusive: batchOut.counts.comparatorInconclusive,
        needsReview: batchOut.counts.comparatorNeedsReview,
        semanticExecutionAccuracyPct: semanticAccuracyPct,
        mcpErrors,
        geminiApiCalls: 0,
        automaticRetries: 0,
        avgExecutionDurationMs: avgDurationMs,
        unavailableTimingCount,
        extraUnverifiedFieldsCount: extraUnverifiedCount
      },
      baselineIntegrity: {
        allHashesUnchanged: integrityMatched,
        hashesBefore,
        hashesAfter
      },
      cases: casesReport
    };

    fs.writeFileSync(path.join(OUT_DIR, 'phase5_batch3_live_results.json'), JSON.stringify(finalPayload, null, 2));

    let md = `# Phase 5 — Final Batch: 23-Case Live Semantic Execution Report (Batch 3)\n\n`;
    md += `**Timestamp (UTC):** ${finalPayload.timestampUtc}\n`;
    md += `**Connected Model:** \`${finalPayload.preflight.connectedModel}\` (\`${expectedDataSource}\`)\n`;
    md += `**Identity Verification:** \`${finalPayload.preflight.identityStatus}\` (tableOverlapRatio=${finalPayload.preflight.tableOverlapRatio}, windowTitleMatch=${finalPayload.preflight.windowTitleMatch})\n`;
    md += `**Gemini API Calls:** \`0\` | **Automatic Retries:** \`0\` | **MCP Errors:** \`${mcpErrors}\`\n\n`;

    md += `## 1. Aggregate Metrics (23-Case Batch 3 Only)\n\n`;
    md += `| Metric | Value |\n|---|---:|\n`;
    md += `| Selected cases | ${finalPayload.summary.selectedCases} |\n`;
    md += `| Queries attempted | ${finalPayload.summary.queriesAttempted} |\n`;
    md += `| Queries completed | ${finalPayload.summary.queriesCompleted} |\n`;
    md += `| Comparator PASS | ${finalPayload.summary.pass} |\n`;
    md += `| Comparator FAIL | ${finalPayload.summary.fail} |\n`;
    md += `| Comparator INCONCLUSIVE | ${finalPayload.summary.inconclusive} |\n`;
    md += `| Comparator NEEDS_REVIEW | ${finalPayload.summary.needsReview} |\n`;
    md += `| Semantic execution accuracy (PASS / completed) | ${finalPayload.summary.pass}/${finalPayload.summary.queriesCompleted} (${semanticAccuracyPct}%) |\n`;
    md += `| Average wall-clock duration (ms) | ${avgDurationMs ?? 'N/A'} |\n`;
    md += `| Unavailable timing count | ${unavailableTimingCount} |\n`;
    md += `| Unverified output-field count | ${extraUnverifiedCount} |\n`;
    md += `| Gemini API calls | 0 |\n`;
    md += `| Automatic retries | 0 |\n\n`;

    md += `## 2. Selected Case IDs (23)\n\n\`${selectedIds.join(', ')}\`\n\n`;

    md += `## 3. Individual Execution Results\n\n`;
    md += `| Case ID | Category | Exec Status | Wall-Clock (ms) | Comparator | Extra Ignored Columns | Notes / Reason |\n`;
    md += `|---|---|---|---:|---|---|---|\n`;
    for (const c of casesReport) {
      const extraStr = c.ignoredExtraColumns.length > 0 ? c.ignoredExtraColumns.join(', ') : 'None';
      const note = (c.error || (c.comparisonDetails && c.comparisonDetails.reason) || '').replace(/\|/g, '\\|');
      md += `| ${c.id} | ${c.category} | ${c.executionStatus} | ${c.wallClockMs ?? 'unavailable'} | **${c.comparatorStatus}** | ${extraStr} | ${note} |\n`;
    }
    md += `\n`;

    md += `## 4. Baseline Integrity Verification\n\n`;
    md += `All frozen baseline & prior Phase 5 SHA-256 hashes unchanged: **${integrityMatched}**\n\n`;
    md += `| Artifact | SHA-256 |\n|---|---|\n`;
    for (const f of baselineFiles) {
      md += `| \`${f}\` | \`${hashesAfter[f]}\` |\n`;
    }

    fs.writeFileSync(path.join(OUT_DIR, 'phase5_batch3_live_report.md'), md, 'utf8');
    console.log('BATCH 3 COMPLETE:', JSON.stringify(finalPayload.summary));
  } finally {
    if (spawnedChild) {
      try { spawnedChild.kill(); } catch {}
    }
  }
})().catch(err => {
  console.error('BATCH 3 ABORTED:', err.message);
  process.exit(1);
});
