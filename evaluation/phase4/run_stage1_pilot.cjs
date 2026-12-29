require('dotenv').config();
const fs = require('fs');
const http = require('http');
const path = require('path');
const { OpenAI } = require('openai');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { Phase4Runner, computePhase4Scores, computeSchemaHash, computeCacheKey } = require('./phase4_runner.cjs');

const STAGE1_IDS = ['GD001', 'GD004', 'GD006', 'GD008', 'GD010'];
const STAGE1_CATEGORY_MAP = {
  GD001: 'basic_dax_and_aggregation',
  GD004: 'basic_dax_and_aggregation',
  GD006: 'basic_dax_and_aggregation',
  GD008: 'basic_dax_and_aggregation',
  GD010: 'date_intelligence'
};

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

function compareScalarOrSingleRowAliasTolerant(expected, actualRows, tolerance = 1e-5) {
  if (!Array.isArray(actualRows) || actualRows.length !== 1) {
    return { match: false, reason: `Expected 1 row, got ${Array.isArray(actualRows) ? actualRows.length : 0}` };
  }
  const actualRow = actualRows[0];
  const expEntries = Object.entries(expected);
  const actEntries = Object.entries(actualRow);
  if (actEntries.length < expEntries.length) {
    return { match: false, reason: `Expected ${expEntries.length} column(s), got ${actEntries.length}` };
  }

  // Match each expected value against actualRow values (exact key first, then alias-tolerant value match)
  const usedKeys = new Set();
  for (const [expKey, expVal] of expEntries) {
    let matchedKey = null;
    if (Object.prototype.hasOwnProperty.call(actualRow, expKey) && !usedKeys.has(expKey)) {
      if (valuesEqual(expVal, actualRow[expKey], tolerance)) matchedKey = expKey;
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
    if (!matchedKey) {
      return {
        match: false,
        reason: `Could not match expected ${expKey}=${JSON.stringify(expVal)} in actual row ${JSON.stringify(actualRow)}`
      };
    }
    usedKeys.add(matchedKey);
  }
  return { match: true, reason: 'All expected values matched (alias-tolerant)' };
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

async function main() {
  const budgetFilePath = path.resolve(__dirname, 'phase4_budget.json');
  const cacheFilePath = path.resolve(__dirname, 'phase4_cache.json');

  const runner = new Phase4Runner({
    config: {
      evaluationEnabled: String(process.env.PHASE4_EVALUATION_ENABLED || 'false').toLowerCase() === 'true',
      maxGeminiCalls: 30,
      maxOutputTokens: Number(process.env.PHASE4_MAX_OUTPUT_TOKENS || 1024),
      model: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
      promptVersion: 'v1'
    },
    budgetFilePath,
    cacheFilePath
  });

  // 1. Preflight checks BEFORE any Gemini request
  if (!runner.config.evaluationEnabled || runner.config.mode !== 'live') {
    throw new Error(`Preflight failed: PHASE4_EVALUATION_ENABLED=${runner.config.evaluationEnabled}, mode=${runner.config.mode}`);
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error('Preflight failed: GEMINI_API_KEY not configured');
  }
  const preBudget = runner.budget.getState();
  if (preBudget.halted) {
    throw new Error(`Preflight failed: Budget halted (${preBudget.haltedReason})`);
  }
  if (preBudget.callsDispatched + 5 > 30 || preBudget.callsDispatched + 5 > 28) {
    throw new Error(`Preflight failed: Insufficient remaining budget (${preBudget.callsDispatched} dispatched)`);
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
  const stage1Cases = STAGE1_IDS.map((id) => {
    const found = allCases.find((c) => c.id === id);
    if (!found) throw new Error(`Missing case ${id}`);
    return found;
  });

  // Check existing cache entries before dispatch
  const cachePrecheck = stage1Cases.map((tc) => {
    const key = computeCacheKey({
      question: tc.question,
      schemaHash,
      model: runner.config.model,
      promptVersion: runner.config.promptVersion,
      generationSettings: { temperature: 0.1, maxOutputTokens: runner.config.maxOutputTokens }
    });
    return { id: tc.id, cached: Boolean(runner.cache.get(key)) };
  });

  const openai = new OpenAI({
    apiKey,
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/'
  });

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

  const executeDaxFn = async (dax) => {
    const qRes = await httpReq('POST', '/api/query', {
      query: dax,
      expectedDataSource: status.connectedDataSource,
      connectionType: 'local-desktop'
    });
    return { ok: qRes.ok, status: qRes.status, body: qRes.json };
  };

  const caseOutcomes = [];
  const scoreRecords = [];
  let http429Occurred = false;

  for (const tc of stage1Cases) {
    const preservedCategory = STAGE1_CATEGORY_MAP[tc.id];
    try {
      const out = await runner.evaluateCase({
        testCase: tc,
        schema,
        dispatchGeminiFn,
        executeDaxFn
      });

      const generatedDax = (out.grounding && out.grounding.dax) || (out.llmResult && out.llmResult.dax) || '';
      const daxGenerated = Boolean(generatedDax);
      const schemaGrounded = Boolean(out.grounding && out.grounding.allowed);
      const execOk = Boolean(out.executionResult && out.executionResult.ok && !out.executionResult.body?.executionFailed);
      const actualRows = (out.executionResult && out.executionResult.body && out.executionResult.body.rows) || [];
      const cmp = execOk
        ? compareScalarOrSingleRowAliasTolerant(tc.expected_result, actualRows, tc.validation?.tolerance || 1e-5)
        : { match: false, reason: 'DAX did not execute successfully' };

      const caseStatus = cmp.match ? 'PASS' : 'FAIL';
      caseOutcomes.push({
        id: tc.id,
        originalDatasetCategory: tc.category,
        phase4Category: preservedCategory,
        question: tc.question,
        runnerStatus: out.status,
        outcome: caseStatus,
        geminiCalled: out.geminiCalled,
        fromCache: out.fromCache,
        tokenUsage: out.tokenUsage,
        generatedDax,
        schemaGrounding: out.grounding ? { allowed: out.grounding.allowed, status: out.grounding.status, reason: out.grounding.reason } : null,
        executionStatus: execOk ? 'SUCCESS' : 'FAILED',
        actualRows,
        expectedResult: tc.expected_result,
        semanticMatch: cmp.match,
        comparisonDetail: cmp.reason,
        failureCategory: cmp.match ? null : (!daxGenerated ? 'generation_failure' : (!schemaGrounded ? 'grounding_failure' : (!execOk ? 'execution_failure' : 'semantic_mismatch')))
      });

      scoreRecords.push({
        id: tc.id,
        kind: 'dax',
        category: preservedCategory,
        status: out.status,
        daxGenerated,
        schemaGrounded,
        executed: execOk,
        hasVerifiedExpectedResult: true,
        semanticMatch: cmp.match
      });
    } catch (err) {
      if (err.code === 'HTTP_429' || err.code === 'RESOURCE_EXHAUSTED') {
        http429Occurred = true;
      }
      caseOutcomes.push({
        id: tc.id,
        originalDatasetCategory: tc.category,
        phase4Category: preservedCategory,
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
    stage: 'Phase 4 - Stage 1 Controlled Pilot',
    timestamp: new Date().toISOString(),
    model: runner.config.model,
    promptVersion: runner.config.promptVersion,
    connectedModel: { activeConnection: status.activeConnection, connectedDataSource: status.connectedDataSource },
    preflight: {
      evaluationEnabled: runner.config.evaluationEnabled,
      mode: runner.config.mode,
      budgetBefore: preBudget.callsDispatched,
      budgetAfter: postBudget.callsDispatched,
      maxGeminiCalls: runner.config.maxGeminiCalls,
      cachePrecheck
    },
    safety: {
      geminiRequestsDispatched: postBudget.callsDispatched - preBudget.callsDispatched,
      cacheHits: caseOutcomes.filter((c) => c.fromCache).length,
      http429Occurred,
      halted: postBudget.halted,
      haltedReason: postBudget.haltedReason,
      stages2To5Evaluated: false
    },
    scores,
    cases: caseOutcomes
  };

  fs.writeFileSync(path.resolve(__dirname, 'stage1_results.json'), JSON.stringify(report, null, 2));

  const mdLines = [
    '# Phase 4 — Stage 1 Pilot Results',
    '',
    `- **Model:** \`${report.model}\` (\`promptVersion=${report.promptVersion}\`)`,
    `- **Connected Power BI Instance:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **Gemini Requests Dispatched:** **${report.safety.geminiRequestsDispatched}** (Budget: ${preBudget.callsDispatched} -> ${postBudget.callsDispatched} / ${runner.config.maxGeminiCalls})`,
    `- **Cache Hits:** **${report.safety.cacheHits}**`,
    `- **HTTP 429 Occurred:** ${http429Occurred} | **Halted:** ${postBudget.halted}`,
    '',
    '## Aggregate Metrics (Stage 1 Pilot Only — Not Full 78-Case Evaluation)',
    '| Metric | Numerator | Denominator | Rate |',
    '|---|---:|---:|---:|',
    `| DAX generation success | ${scores.daxGenerationSuccess.numerator} | ${scores.daxGenerationSuccess.denominator} | ${scores.daxGenerationSuccess.rate} |`,
    `| Schema grounding accuracy | ${scores.schemaGroundingAccuracy.numerator} | ${scores.schemaGroundingAccuracy.denominator} | ${scores.schemaGroundingAccuracy.rate} |`,
    `| Execution success | ${scores.executionSuccess.numerator} | ${scores.executionSuccess.denominator} | ${scores.executionSuccess.rate} |`,
    `| Semantic result accuracy | ${scores.semanticResultAccuracy.numerator} | ${scores.semanticResultAccuracy.denominator} | ${scores.semanticResultAccuracy.rate} |`,
    `| Date-intelligence accuracy (` + '`GD010`' + `) | ${scores.dateIntelligenceAccuracy.numerator} | ${scores.dateIntelligenceAccuracy.denominator} | ${scores.dateIntelligenceAccuracy.rate} |`,
    '',
    '## Individual Case Outcomes',
    '| ID | Phase 4 Category | Runner Status | Outcome | Dispatched | Cached | Tokens | Actual vs Expected |',
    '|---|---|---|---|---|---|---|---|',
    ...caseOutcomes.map((c) => {
      const tok = c.tokenUsage === 'unknown' ? 'unknown' : (c.tokenUsage ? `${c.tokenUsage.totalTokens}` : 'unknown');
      const act = c.actualRows && c.actualRows[0] ? JSON.stringify(c.actualRows[0]) : (c.error || 'none');
      return `| ${c.id} | ${c.phase4Category} | ${c.runnerStatus} | **${c.outcome}** | ${Boolean(c.geminiCalled)} | ${Boolean(c.fromCache)} | ${tok} | \`${act}\` |`;
    })
  ];
  fs.writeFileSync(path.resolve(__dirname, 'stage1_results.md'), mdLines.join('\n') + '\n');

  console.log('STAGE1_COMPLETE:', JSON.stringify(report.safety));
}

main().catch((e) => {
  console.error('STAGE1_ERROR:', e);
  process.exit(1);
});
