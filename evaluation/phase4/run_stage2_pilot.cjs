require('dotenv').config();
const fs = require('fs');
const http = require('http');
const path = require('path');
const { OpenAI } = require('openai');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { evaluatePreExecutionGate } = require('../../schemaGrounding.cjs');
const { Phase4Runner, computePhase4Scores, computeSchemaHash, computeCacheKey } = require('./phase4_runner.cjs');

const STAGE2_IDS = ['GD011', 'GD016', 'GD053', 'GD062', 'GD064'];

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
  if (typeof expVal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expVal) && typeof actVal === 'string') {
    return actVal.slice(0, 10) === expVal;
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
  if (!Array.isArray(actualRows)) {
    return { match: false, reason: 'Actual rows is not an array' };
  }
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

  // Preflight checks
  if (!runner.config.evaluationEnabled || runner.config.mode !== 'live') {
    throw new Error(`Preflight failed: PHASE4_EVALUATION_ENABLED=${runner.config.evaluationEnabled}`);
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('Preflight failed: GEMINI_API_KEY missing');

  const preBudget = runner.budget.getState();
  if (preBudget.halted) throw new Error(`Preflight failed: Budget halted (${preBudget.haltedReason})`);
  if (preBudget.callsDispatched !== 9) {
    throw new Error(`Preflight failed: Expected budget count=9, got ${preBudget.callsDispatched}`);
  }
  if (preBudget.callsDispatched + 5 > 28 || preBudget.callsDispatched + 5 > 30) {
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

  const v2Path = path.resolve(__dirname, '../golden_dataset/golden_dataset_v2.jsonl');
  const allCases = fs.readFileSync(v2Path, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  const cases = STAGE2_IDS.map((id) => {
    const found = allCases.find((c) => c.id === id);
    if (!found) throw new Error(`Missing case ${id}`);
    return found;
  });

  const cachePrecheck = cases.map((tc) => {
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

  for (const tc of cases) {
    const originalCategory = tc.category;
    try {
      const out = await runner.evaluateCase({ testCase: tc, schema, dispatchGeminiFn, executeDaxFn });
      const dax = (out.grounding && out.grounding.dax) || (out.llmResult && out.llmResult.dax) || '';
      const objectValid = Boolean(out.grounding && out.grounding.allowed);
      const intentGrounded = Boolean(out.intentGrounding && out.intentGrounding.valid && out.intentGrounding.status === 'valid');
      const execOk = !out.executionBlocked && Boolean(out.executionResult && out.executionResult.ok && !out.executionResult.body?.executionFailed);
      const actualRows = execOk ? ((out.executionResult && out.executionResult.body && out.executionResult.body.rows) || []) : [];
      const cmp = out.executionBlocked
        ? { match: false, reason: `Execution blocked: ${out.blockingReason}` }
        : (execOk
          ? compareExpectedVsActual(tc.expected_result, actualRows, tc.validation?.tolerance || 1e-5)
          : { match: false, reason: `DAX execution failed: ${out.executionResult?.body?.error || 'unknown error'}` });

      const failureCategory = out.executionBlocked
        ? out.failureCategory
        : (!dax
          ? 'generation_failure'
          : (!objectValid
            ? 'object_validation_failure'
            : (!execOk ? 'execution_failure' : (cmp.match ? null : 'semantic_mismatch'))));

      outcomes.push({
        id: tc.id,
        originalCategory,
        question: tc.question,
        runnerStatus: out.status,
        outcome: cmp.match ? 'PASS' : 'FAIL',
        geminiCalled: out.geminiCalled,
        fromCache: out.fromCache,
        tokenUsage: out.tokenUsage,
        generatedDax: dax,
        objectValidity: { valid: objectValid, status: out.grounding?.status, reason: out.grounding?.reason || null },
        intentToSchemaGrounding: out.intentGrounding,
        executionGateDecision: out.preExecutionGate,
        executionBlocked: Boolean(out.executionBlocked),
        executionStatus: out.executionBlocked ? 'BLOCKED_BY_GATE' : (execOk ? 'SUCCESS' : 'FAILED'),
        actualRows: out.executionBlocked ? null : actualRows,
        expectedResult: tc.expected_result,
        semanticMatch: cmp.match,
        comparisonDetail: cmp.reason,
        failureCategory,
        failureDiagnosis: cmp.match ? null : cmp.reason
      });

      scoreRecords.push({
        id: tc.id,
        kind: 'dax',
        category: originalCategory,
        status: out.status,
        daxGenerated: Boolean(dax),
        schemaGrounded: objectValid,
        intentGrounded,
        intentGroundingStatus: out.intentGrounding?.status,
        executionBlocked: Boolean(out.executionBlocked),
        executed: execOk,
        hasVerifiedExpectedResult: true,
        semanticMatch: cmp.match,
        failureCategory
      });
    } catch (err) {
      if (err.code === 'HTTP_429' || err.code === 'RESOURCE_EXHAUSTED') http429Occurred = true;
      outcomes.push({
        id: tc.id,
        originalCategory,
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
    stage: 'Phase 4 - Stage 2 Filtering and Grouping Pilot',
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
    stages3To5Executed: false,
    scores,
    cases: outcomes
  };

  fs.writeFileSync(path.resolve(__dirname, 'stage2_results.json'), JSON.stringify(report, null, 2));

  const md = [
    '# Phase 4 — Stage 2 Pilot Results (Filtering and Grouping)',
    '',
    `- **Model:** \`${report.model}\` (\`promptVersion=${report.promptVersion}\`)`,
    `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **Gemini Requests Dispatched:** **${report.budget.dispatchedInRun}** (Budget: ${report.budget.before} -> ${report.budget.after} / ${report.budget.projectCap})`,
    `- **Cache Hits:** **${report.cacheHits}** | **MCP Executions:** **${mcpExecutionCount}** | **HTTP 429:** ${http429Occurred} | **Halted:** ${report.budget.halted}`,
    '',
    '## Aggregate Metrics (Stage 2 Only — Not Full 78-Case Evaluation)',
    '| Metric | Numerator | Denominator | Rate |',
    '|---|---:|---:|---:|',
    `| DAX generation success | ${scores.daxGenerationSuccess.numerator} | ${scores.daxGenerationSuccess.denominator} | ${scores.daxGenerationSuccess.rate} |`,
    `| Schema grounding accuracy (Object Validity) | ${scores.schemaGroundingAccuracy.numerator} | ${scores.schemaGroundingAccuracy.denominator} | ${scores.schemaGroundingAccuracy.rate} |`,
    `| Intent-to-schema grounding accuracy | ${scores.intentToSchemaGroundingAccuracy.numerator} | ${scores.intentToSchemaGroundingAccuracy.denominator} | ${scores.intentToSchemaGroundingAccuracy.rate} |`,
    `| Execution success | ${scores.executionSuccess.numerator} | ${scores.executionSuccess.denominator} | ${scores.executionSuccess.rate} |`,
    `| Semantic result accuracy | ${scores.semanticResultAccuracy.numerator} | ${scores.semanticResultAccuracy.denominator} | ${scores.semanticResultAccuracy.rate} |`,
    '',
    '## Individual Case Outcomes',
    '| ID | Original Category | Object Valid | Intent Grounded | Gate | Execution | Outcome | Tokens |',
    '|---|---|---|---|---|---|---|---|',
    ...outcomes.map((c) => {
      const tok = c.tokenUsage === 'unknown' ? 'unknown' : (c.tokenUsage ? `${c.tokenUsage.totalTokens}` : 'unknown');
      return `| ${c.id} | ${c.originalCategory} | ${c.objectValidity?.valid} | ${c.intentToSchemaGrounding?.status} | ${c.executionGateDecision?.blockStatus} | ${c.executionStatus} | **${c.outcome}** | ${tok} |`;
    })
  ].join('\n') + '\n';
  fs.writeFileSync(path.resolve(__dirname, 'stage2_results.md'), md);

  console.log('STAGE2_COMPLETE:', JSON.stringify({ dispatched: report.budget.dispatchedInRun, budgetAfter: report.budget.after, mcpExecutionCount, semantic: scores.semanticResultAccuracy }));
}

main().catch((e) => { console.error('STAGE2_ERROR:', e); process.exit(1); });
