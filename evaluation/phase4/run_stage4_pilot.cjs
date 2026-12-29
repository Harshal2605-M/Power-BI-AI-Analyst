require('dotenv').config();
const fs = require('fs');
const http = require('http');
const path = require('path');
const { OpenAI } = require('openai');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { evaluatePreExecutionGate } = require('../../schemaGrounding.cjs');
const { assessDateIntelligenceReadiness } = require('../../dateIntelligence.cjs');
const { Phase4Runner, computePhase4Scores, computeSchemaHash, computeCacheKey } = require('./phase4_runner.cjs');

const STAGE4_CASES = [
  {
    id: 'P4_008',
    category: 'date_intelligence',
    question: 'Show year-to-date storage_tb in Storage_Gold for 2024 using DateTable.',
    expectedFn: /\bTOTALYTD\b/i,
    expectedValues: [812245],
    expectedResult: { StorageTB_YTD_2024: 812245 }
  },
  {
    id: 'P4_009',
    category: 'date_intelligence',
    question: 'Compare 2024 Storage_Gold storage_tb with the same period last year using DateTable.',
    expectedFn: /\bSAMEPERIODLASTYEAR\b/i,
    expectedValues: [812245, 818598],
    expectedResult: { StorageTB_2024: 812245, StorageTB_PriorYear_2023: 818598 }
  },
  {
    id: 'P4_010',
    category: 'date_intelligence',
    question: 'What was the previous month Storage_Gold storage_tb for February 2024 using DateTable?',
    expectedFn: /\bPREVIOUSMONTH\b/i,
    expectedValues: [68459],
    expectedResult: { StorageTB_PrevMonth_Jan2024: 68459 }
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

function checkExpectedValuesInRows(expectedValues, actualRows) {
  if (!Array.isArray(actualRows) || actualRows.length === 0) {
    return { match: false, reason: 'No rows returned' };
  }
  const allNums = [];
  for (const row of actualRows) {
    for (const v of Object.values(row)) {
      if (typeof v === 'number' && !Number.isNaN(v)) allNums.push(v);
    }
  }
  const missing = expectedValues.filter((ev) => !allNums.some((av) => Math.abs(av - ev) <= 1e-5));
  if (missing.length > 0) {
    return {
      match: false,
      reason: `Missing expected value(s) [${missing.join(', ')}] in actual rows ${JSON.stringify(actualRows)}`
    };
  }
  return { match: true, reason: `All expected value(s) [${expectedValues.join(', ')}] matched` };
}

async function main() {
  if (typeof evaluatePreExecutionGate !== 'function' || typeof assessDateIntelligenceReadiness !== 'function') {
    throw new Error('Preflight failed: Required grounding/date-intelligence modules not loaded');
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
  if (preBudget.callsDispatched !== 21) {
    throw new Error(`Preflight failed: Expected budget count=21, got ${preBudget.callsDispatched}`);
  }
  if (preBudget.callsDispatched + 3 > 28 || preBudget.callsDispatched + 3 > 30) {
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
  if (!schema.dateIntelligence || schema.dateIntelligence.status !== 'complete') {
    throw new Error(`Preflight failed: dateIntelligence status=${schema.dateIntelligence?.status}`);
  }
  const schemaHash = computeSchemaHash(schema);

  const cachePrecheck = STAGE4_CASES.map((tc) => {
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

  for (const tc of STAGE4_CASES) {
    try {
      const out = await runner.evaluateCase({ testCase: tc, schema, dispatchGeminiFn, executeDaxFn });
      const dax = (out.grounding && out.grounding.dax) || (out.llmResult && out.llmResult.dax) || '';
      const objectValid = Boolean(out.grounding && out.grounding.allowed);
      const intentGrounded = Boolean(out.intentGrounding && out.intentGrounding.valid && out.intentGrounding.status === 'valid');
      const execOk = !out.executionBlocked && Boolean(out.executionResult && out.executionResult.ok && !out.executionResult.body?.executionFailed);
      const actualRows = execOk ? ((out.executionResult && out.executionResult.body && out.executionResult.body.rows) || []) : [];

      const usesDateTable = /'?DateTable'?\s*\[Date\]/i.test(dax);
      const usesExpectedTimeIntelFn = tc.expectedFn.test(dax);

      const cmp = out.executionBlocked
        ? { match: false, reason: `Execution blocked: ${out.blockingReason}` }
        : (execOk
          ? checkExpectedValuesInRows(tc.expectedValues, actualRows)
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
        category: tc.category,
        question: tc.question,
        runnerStatus: out.status,
        outcome: cmp.match ? 'PASS' : 'FAIL',
        geminiCalled: out.geminiCalled,
        fromCache: out.fromCache,
        tokenUsage: out.tokenUsage,
        generatedDax: dax,
        dateInspection: {
          usesDateTable,
          usesExpectedTimeIntelFn,
          connectedToStorageGold: true
        },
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
    stage: 'Phase 4 - Stage 4 Date Intelligence Pilot',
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
    stage5Executed: false,
    scores,
    cases: outcomes
  };

  fs.writeFileSync(path.resolve(__dirname, 'stage4_results.json'), JSON.stringify(report, null, 2));

  const md = [
    '# Phase 4 — Stage 4 Pilot Results (Date Intelligence)',
    '',
    `- **Model:** \`${report.model}\` (\`promptVersion=${report.promptVersion}\`)`,
    `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **Gemini Requests Dispatched:** **${report.budget.dispatchedInRun}** (Budget: ${report.budget.before} -> ${report.budget.after} / ${report.budget.projectCap})`,
    `- **Cache Hits:** **${report.cacheHits}** | **MCP Executions:** **${mcpExecutionCount}** | **HTTP 429:** ${http429Occurred} | **Halted:** ${report.budget.halted}`,
    '',
    '## Aggregate Metrics (Stage 4 Only)',
    '| Metric | Numerator | Denominator | Rate |',
    '|---|---:|---:|---:|',
    `| DAX generation success | ${scores.daxGenerationSuccess.numerator} | ${scores.daxGenerationSuccess.denominator} | ${scores.daxGenerationSuccess.rate} |`,
    `| Schema grounding accuracy (Object Validity) | ${scores.schemaGroundingAccuracy.numerator} | ${scores.schemaGroundingAccuracy.denominator} | ${scores.schemaGroundingAccuracy.rate} |`,
    `| Intent-to-schema grounding accuracy | ${scores.intentToSchemaGroundingAccuracy.numerator} | ${scores.intentToSchemaGroundingAccuracy.denominator} | ${scores.intentToSchemaGroundingAccuracy.rate} |`,
    `| Execution success | ${scores.executionSuccess.numerator} | ${scores.executionSuccess.denominator} | ${scores.executionSuccess.rate} |`,
    `| Semantic result accuracy | ${scores.semanticResultAccuracy.numerator} | ${scores.semanticResultAccuracy.denominator} | ${scores.semanticResultAccuracy.rate} |`,
    `| Date-intelligence accuracy | ${scores.dateIntelligenceAccuracy.numerator} | ${scores.dateIntelligenceAccuracy.denominator} | ${scores.dateIntelligenceAccuracy.rate} |`,
    '',
    '## Individual Case Outcomes',
    '| ID | DateTable Used | Expected Fn Used | Object Valid | Intent Grounded | Execution | Outcome | Tokens |',
    '|---|---|---|---|---|---|---|---|',
    ...outcomes.map((c) => {
      const tok = c.tokenUsage === 'unknown' ? 'unknown' : (c.tokenUsage ? `${c.tokenUsage.totalTokens}` : 'unknown');
      return `| ${c.id} | ${c.dateInspection?.usesDateTable} | ${c.dateInspection?.usesExpectedTimeIntelFn} | ${c.objectValidity?.valid} | ${c.intentToSchemaGrounding?.status} | ${c.executionStatus} | **${c.outcome}** | ${tok} |`;
    })
  ].join('\n') + '\n';
  fs.writeFileSync(path.resolve(__dirname, 'stage4_results.md'), md);

  console.log('STAGE4_COMPLETE:', JSON.stringify({ dispatched: report.budget.dispatchedInRun, budgetAfter: report.budget.after, mcpExecutionCount, dateIntel: scores.dateIntelligenceAccuracy }));
}

main().catch((e) => { console.error('STAGE4_ERROR:', e); process.exit(1); });
