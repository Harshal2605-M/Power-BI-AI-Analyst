require('dotenv').config();
const fs = require('fs');
const http = require('http');
const path = require('path');
const { OpenAI } = require('openai');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { evaluatePreExecutionGate } = require('../../schemaGrounding.cjs');
const { Phase4Runner, computePhase4Scores, computeSchemaHash, computeCacheKey } = require('./phase4_runner.cjs');

const STAGE3_CASES = [
  {
    id: 'P4_001',
    category: 'existing_measure_reuse',
    question: "What is the total compute usage using the model's existing measure?",
    expectedMeasures: ['Total Compute Usage'],
    expectedResult: { TotalComputeUsage: 629100022 },
    tolerance: 0
  },
  {
    id: 'P4_002',
    category: 'existing_measure_reuse',
    question: 'Show total compute usage and total storage TB by region using existing measures.',
    expectedMeasures: ['Total Compute Usage', 'Total Storage TB'],
    expectedResult: [
      { region: 'East US', ComputeUsage: 209847261, StorageTB: 1373552 },
      { region: 'West Europe', ComputeUsage: 209783526, StorageTB: 1375834 },
      { region: 'Central India', ComputeUsage: 209469235, StorageTB: 1371579 }
    ],
    tolerance: 0
  },
  {
    id: 'P4_003',
    category: 'existing_measure_reuse',
    question: 'What is the storage percentage and economic impact score across the model?',
    expectedMeasures: ['Storage %', 'Economic Impact Score'],
    expectedResult: { StoragePct: 0.006507941278958273, EconomicImpactScore: 108.4 },
    tolerance: 1e-5
  },
  {
    id: 'P4_004',
    category: 'relationship_aware_dax',
    question: 'Show total storage TB in Storage_Gold grouped by RegionTable region.',
    expectedMeasures: [],
    expectedResult: [
      { region: 'East US', StorageTB: 1373552 },
      { region: 'West Europe', StorageTB: 1375834 },
      { region: 'Central India', StorageTB: 1371579 }
    ],
    tolerance: 0
  },
  {
    id: 'P4_005',
    category: 'relationship_aware_dax',
    question: 'Show forecasted storage from storage_12m_forecast grouped by RegionTable region.',
    expectedMeasures: [],
    expectedResult: [
      { region: 'East US', TotalForecast: 9106.53209956336 },
      { region: 'West Europe', TotalForecast: 8586.971722831016 },
      { region: 'Central India', TotalForecast: 8643.179963825683 }
    ],
    tolerance: 1e-5
  },
  {
    id: 'P4_006',
    category: 'relationship_aware_dax',
    question: 'Show total usage from Gold_final and row count from compute_forecast_single for each Gold_final region.',
    expectedMeasures: [],
    expectedResult: [
      { region: 'Central India', TotalUsage: 209469235, ForecastRows: 30 },
      { region: 'East US', TotalUsage: 209847261, ForecastRows: 30 },
      { region: 'West Europe', TotalUsage: 209783526, ForecastRows: 30 }
    ],
    tolerance: 0
  },
  {
    id: 'P4_007',
    category: 'relationship_aware_dax',
    question: 'Show Storage_Actual_2024 row count when filtering RegionTable to East US, noting whether RegionTable filters Storage_Actual_2024.',
    expectedMeasures: [],
    expectedResult: { RowCount: 1098 },
    tolerance: 0
  }
];

function httpReq(method, urlPath, body = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {};
    const req = http.request({ hostname: 'localhost', port: 3001, path: urlPath, method, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch {}
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function valuesEqual(expVal, actVal, tolerance = 1e-5) {
  if (typeof expVal === 'number') {
    if (typeof actVal !== 'number' || Number.isNaN(actVal)) return false;
    return Math.abs(expVal - actVal) <= tolerance;
  }
  return expVal === actVal;
}

function rowMatchesAliasTolerant(expRow, actRow, tolerance = 1e-5) {
  const expEntries = Object.entries(expRow);
  const actEntries = Object.entries(actRow);
  if (actEntries.length < expEntries.length) return false;
  const usedKeys = new Set();
  for (const [expKey, expVal] of expEntries) {
    let matchedKey = null;
    if (Object.prototype.hasOwnProperty.call(actRow, expKey) && !usedKeys.has(expKey)) {
      if (valuesEqual(expVal, actRow[expKey], tolerance)) matchedKey = expKey;
    }
    if (!matchedKey) {
      for (const [actKey, actVal] of actEntries) {
        if (usedKeys.has(actKey)) continue;
        if (valuesEqual(expVal, actVal, tolerance)) {
          matchedKey = actKey;
          break;
        }
      }
    }
    if (!matchedKey) return false;
    usedKeys.add(matchedKey);
  }
  return true;
}

function compareExpectedVsActual(expected, actualRows, tolerance = 1e-5) {
  if (!Array.isArray(actualRows)) return { match: false, reason: 'Actual rows is not an array' };
  const expArray = Array.isArray(expected) ? expected : [expected];
  if (actualRows.length !== expArray.length) {
    return { match: false, reason: `Expected ${expArray.length} row(s), got ${actualRows.length}` };
  }
  const usedRowIdx = new Set();
  for (let i = 0; i < expArray.length; i++) {
    let found = false;
    for (let j = 0; j < actualRows.length; j++) {
      if (usedRowIdx.has(j)) continue;
      if (rowMatchesAliasTolerant(expArray[i], actualRows[j], tolerance)) {
        usedRowIdx.add(j);
        found = true;
        break;
      }
    }
    if (!found) {
      return {
        match: false,
        reason: `Expected row ${JSON.stringify(expArray[i])} not matched in actual rows ${JSON.stringify(actualRows)}`
      };
    }
  }
  return { match: true, reason: `All ${expArray.length} row(s) matched (alias-tolerant)` };
}

function extractReusedMeasures(dax, schemaMeasures = []) {
  const known = new Set(schemaMeasures.map((m) => m.name.toLowerCase()));
  const found = new Set();
  const re = /\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(String(dax || ''))) !== null) {
    const prefix = String(dax || '').slice(Math.max(0, m.index - 1), m.index);
    if (/['A-Za-z0-9_\]]/.test(prefix)) continue;
    if (known.has(m[1].trim().toLowerCase())) found.add(m[1].trim());
  }
  return [...found];
}

async function main() {
  if (typeof evaluatePreExecutionGate !== 'function') {
    throw new Error('Preflight failed: evaluatePreExecutionGate not loaded');
  }

  const budgetFilePath = path.resolve(__dirname, 'phase4_budget.json');
  const cacheFilePath = path.resolve(__dirname, 'phase4_cache.json');

  const runner = new Phase4Runner({
    config: {
      evaluationEnabled: String(process.env.PHASE4_EVALUATION_ENABLED || 'false').toLowerCase() === 'true',
      maxGeminiCalls: 30,
      maxOutputTokens: Number(process.env.PHASE4_MAX_OUTPUT_TOKENS || 1024),
      model: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
      promptVersion: 'v4'
    },
    budgetFilePath,
    cacheFilePath
  });

  if (!runner.config.evaluationEnabled || runner.config.mode !== 'live') {
    throw new Error(`Preflight failed: PHASE4_EVALUATION_ENABLED=${runner.config.evaluationEnabled}`);
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('Preflight failed: GEMINI_API_KEY missing');

  const preBudget = runner.budget.getState();
  if (preBudget.halted) throw new Error(`Preflight failed: Budget halted (${preBudget.haltedReason})`);
  if (preBudget.callsDispatched !== 14) {
    throw new Error(`Preflight failed: Expected budget count=14, got ${preBudget.callsDispatched}`);
  }
  if (preBudget.callsDispatched + 7 > 28 || preBudget.callsDispatched + 7 > 30) {
    throw new Error(`Preflight failed: Insufficient budget (${preBudget.callsDispatched})`);
  }

  let status = null;
  for (let i = 0; i < 20; i++) {
    try {
      const s = await httpReq('GET', '/api/status');
      if (s.ok && s.json && s.json.readinessStatus === 'ready') {
        status = s.json;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!status) throw new Error('Preflight failed: Power BI Desktop not ready');

  const schemaRes = await httpReq('GET', '/api/schema');
  if (!schemaRes.ok || !schemaRes.json || !Array.isArray(schemaRes.json.tables) || schemaRes.json.tables.length === 0) {
    throw new Error('Preflight failed: Live schema unavailable');
  }
  const schema = schemaRes.json;
  const schemaHash = computeSchemaHash(schema);

  const cachePrecheck = STAGE3_CASES.map((tc) => {
    const key = computeCacheKey({
      question: tc.question,
      schemaHash,
      model: runner.config.model,
      promptVersion: runner.config.promptVersion,
      generationSettings: { temperature: 0.1, maxOutputTokens: runner.config.maxOutputTokens }
    });
    return { id: tc.id, cached: Boolean(runner.cache.get(key)) };
  });

  const openai = new OpenAI({ apiKey, baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/' });

  const dispatchGeminiFn = async ({ question, schema: s, model, maxOutputTokens }) => {
    const systemPrompt = buildSystemPrompt(question, s);
    const resp = await openai.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Generate a DAX query to answer this question: "${question}"` }
      ],
      temperature: 0.1,
      max_tokens: maxOutputTokens,
      response_format: { type: 'json_object' }
    });
    const raw = resp.choices[0].message.content.trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    if (parsed.status === 'unsupported' || parsed.status === 'clarification_needed' || parsed.dax === null) {
      return {
        response: {
          status: parsed.status || 'unsupported',
          reason: parsed.reason || 'unsupported_schema',
          clarificationNeeded: true,
          dax: '',
          message: parsed.message || parsed.explanation || ''
        },
        tokenUsage: resp.usage || null
      };
    }
    return {
      response: {
        status: 'supported',
        dax: String(parsed.dax || '').trim(),
        explanation: parsed.explanation || '',
        suggestions: parsed.suggestions || []
      },
      tokenUsage: resp.usage || null
    };
  };

  let mcpExecutionCount = 0;
  const executeDaxFn = async (dax) => {
    mcpExecutionCount++;
    const qRes = await httpReq('POST', '/api/query', {
      query: dax,
      expectedDataSource: status.connectedDataSource,
      connectionType: 'local-desktop'
    });
    return { ok: qRes.ok, status: qRes.status, body: qRes.json };
  };

  const outcomes = [];
  const scoreRecords = [];
  let http429Occurred = false;

  for (const tc of STAGE3_CASES) {
    try {
      const out = await runner.evaluateCase({ testCase: tc, schema, dispatchGeminiFn, executeDaxFn });
      const dax = (out.grounding && out.grounding.dax) || (out.llmResult && out.llmResult.dax) || '';
      const reusedMeasures = extractReusedMeasures(dax, schema.measures || []);
      const objectValid = Boolean(out.grounding && out.grounding.allowed);
      const intentGrounded = Boolean(out.intentGrounding && out.intentGrounding.valid && out.intentGrounding.status === 'valid');
      const execOk = !out.executionBlocked && Boolean(out.executionResult && out.executionResult.ok && !out.executionResult.body?.executionFailed);
      const actualRows = execOk ? ((out.executionResult && out.executionResult.body && out.executionResult.body.rows) || []) : [];

      let cmp = { match: false, reason: 'Not executed' };
      if (out.executionBlocked) {
        cmp = { match: false, reason: `Execution blocked: ${out.blockingReason}` };
      } else if (execOk) {
        cmp = compareExpectedVsActual(tc.expectedResult, actualRows, tc.tolerance || 0);
      } else if (tc.id === 'P4_007' && out.llmResult && out.llmResult.status === 'unsupported') {
        // Note: if Gemini explicitly refused P4_007 due to Storage_Actual_2024 being disconnected, record clearly
        cmp = { match: false, reason: `Gemini marked unsupported/disconnected: ${out.llmResult.message}` };
      } else {
        cmp = { match: false, reason: `DAX execution failed: ${out.executionResult?.body?.error || 'unknown error'}` };
      }

      const measureReusedOk =
        tc.category === 'existing_measure_reuse'
          ? tc.expectedMeasures.every((em) => reusedMeasures.some((rm) => rm.toLowerCase() === em.toLowerCase())) && cmp.match
          : undefined;
      const relationshipCorrectOk =
        tc.category === 'relationship_aware_dax'
          ? (tc.id === 'P4_007'
            ? (cmp.match || (out.llmResult && out.llmResult.status === 'unsupported' && /disconnect/i.test(out.llmResult.message || '')))
            : cmp.match)
          : undefined;

      const failureCategory = out.executionBlocked
        ? out.failureCategory
        : (!dax
          ? 'generation_failure'
          : (!objectValid
            ? 'object_validation_failure'
            : (!execOk ? 'execution_failure' : (cmp.match ? null : 'semantic_mismatch'))));

      outcomes.push({
        id: tc.id,
        category: tc.category,
        question: tc.question,
        runnerStatus: out.status,
        outcome: cmp.match ? 'PASS' : 'FAIL',
        geminiCalled: out.geminiCalled,
        fromCache: out.fromCache,
        tokenUsage: out.tokenUsage,
        generatedDax: dax,
        reusedMeasures,
        llmExplanation: out.llmResult?.explanation || out.llmResult?.message || '',
        objectValidity: { valid: objectValid, status: out.grounding?.status, reason: out.grounding?.reason || null },
        intentToSchemaGrounding: out.intentGrounding,
        executionGateDecision: out.preExecutionGate,
        executionBlocked: Boolean(out.executionBlocked),
        executionStatus: out.executionBlocked ? 'BLOCKED_BY_GATE' : (execOk ? 'SUCCESS' : 'FAILED'),
        actualRows: out.executionBlocked ? null : actualRows,
        expectedResult: tc.expectedResult,
        semanticMatch: cmp.match,
        comparisonDetail: cmp.reason,
        failureCategory,
        failureDiagnosis: cmp.match ? null : cmp.reason
      });

      scoreRecords.push({
        id: tc.id,
        kind: 'dax',
        category: tc.category,
        status: out.status,
        daxGenerated: Boolean(dax),
        schemaGrounded: objectValid,
        intentGrounded,
        intentGroundingStatus: out.intentGrounding?.status,
        executionBlocked: Boolean(out.executionBlocked),
        executed: execOk,
        hasVerifiedExpectedResult: true,
        semanticMatch: cmp.match,
        measureReused: measureReusedOk,
        relationshipCorrect: relationshipCorrectOk,
        failureCategory
      });
    } catch (err) {
      if (err.code === 'HTTP_429' || err.code === 'RESOURCE_EXHAUSTED') http429Occurred = true;
      outcomes.push({
        id: tc.id,
        category: tc.category,
        question: tc.question,
        runnerStatus: 'ERROR',
        outcome: 'FAIL',
        error: err.message,
        failureCategory: err.code || 'runtime_error'
      });
      break;
    }
  }

  const postBudget = runner.budget.getState();
  const scores = computePhase4Scores(scoreRecords);

  const report = {
    stage: 'Phase 4 - Stage 3 Measure Reuse and Relationship-Aware DAX',
    timestamp: new Date().toISOString(),
    model: runner.config.model,
    promptVersion: runner.config.promptVersion,
    connectedModel: { activeConnection: status.activeConnection, connectedDataSource: status.connectedDataSource },
    budget: {
      before: preBudget.callsDispatched,
      after: postBudget.callsDispatched,
      dispatchedInRun: postBudget.callsDispatched - preBudget.callsDispatched,
      pilotCap: 28,
      projectCap: 30,
      halted: postBudget.halted,
      haltedReason: postBudget.haltedReason
    },
    cachePrecheck,
    cacheHits: outcomes.filter((o) => o.fromCache).length,
    mcpExecutionCount,
    http429Occurred,
    stages4To5Executed: false,
    scores,
    cases: outcomes
  };

  fs.writeFileSync(path.resolve(__dirname, 'stage3_results.json'), JSON.stringify(report, null, 2));

  const md = [
    '# Phase 4 — Stage 3 Pilot Results (Measure Reuse & Relationship-Aware DAX)',
    '',
    `- **Model:** \`${report.model}\` (\`promptVersion=${report.promptVersion}\`)`,
    `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **Gemini Requests Dispatched:** **${report.budget.dispatchedInRun}** (Budget: ${report.budget.before} -> ${report.budget.after} / ${report.budget.projectCap})`,
    `- **Cache Hits:** **${report.cacheHits}** | **MCP Executions:** **${mcpExecutionCount}** | **HTTP 429:** ${http429Occurred} | **Halted:** ${report.budget.halted}`,
    '',
    '## Aggregate Metrics (Stage 3 Only)',
    '| Metric | Numerator | Denominator | Rate |',
    '|---|---:|---:|---:|',
    `| DAX generation success | ${scores.daxGenerationSuccess.numerator} | ${scores.daxGenerationSuccess.denominator} | ${scores.daxGenerationSuccess.rate} |`,
    `| Schema grounding accuracy (Object Validity) | ${scores.schemaGroundingAccuracy.numerator} | ${scores.schemaGroundingAccuracy.denominator} | ${scores.schemaGroundingAccuracy.rate} |`,
    `| Intent-to-schema grounding accuracy | ${scores.intentToSchemaGroundingAccuracy.numerator} | ${scores.intentToSchemaGroundingAccuracy.denominator} | ${scores.intentToSchemaGroundingAccuracy.rate} |`,
    `| Execution success | ${scores.executionSuccess.numerator} | ${scores.executionSuccess.denominator} | ${scores.executionSuccess.rate} |`,
    `| Semantic result accuracy | ${scores.semanticResultAccuracy.numerator} | ${scores.semanticResultAccuracy.denominator} | ${scores.semanticResultAccuracy.rate} |`,
    `| Measure reuse accuracy | ${scores.measureReuseAccuracy.numerator} | ${scores.measureReuseAccuracy.denominator} | ${scores.measureReuseAccuracy.rate} |`,
    `| Relationship accuracy | ${scores.relationshipAccuracy.numerator} | ${scores.relationshipAccuracy.denominator} | ${scores.relationshipAccuracy.rate} |`,
    '',
    '## Individual Case Outcomes',
    '| ID | Category | Measures Reused | Object Valid | Intent Grounded | Execution | Outcome | Tokens |',
    '|---|---|---|---|---|---|---|---|',
    ...outcomes.map((c) => {
      const tok = c.tokenUsage === 'unknown' ? 'unknown' : (c.tokenUsage ? `${c.tokenUsage.totalTokens}` : 'unknown');
      const meas = (c.reusedMeasures || []).join(', ') || '—';
      return `| ${c.id} | ${c.category} | ${meas} | ${c.objectValidity?.valid} | ${c.intentToSchemaGrounding?.status} | ${c.executionStatus} | **${c.outcome}** | ${tok} |`;
    })
  ].join('\n') + '\n';
  fs.writeFileSync(path.resolve(__dirname, 'stage3_results.md'), md);

  console.log('STAGE3_COMPLETE:', JSON.stringify({ dispatched: report.budget.dispatchedInRun, budgetAfter: report.budget.after, mcpExecutionCount, semantic: scores.semanticResultAccuracy, measureReuse: scores.measureReuseAccuracy, relationship: scores.relationshipAccuracy }));
}

main().catch((e) => { console.error('STAGE3_ERROR:', e); process.exit(1); });
