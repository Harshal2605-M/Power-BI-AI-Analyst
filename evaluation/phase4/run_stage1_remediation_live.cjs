require('dotenv').config();
const fs = require('fs');
const http = require('http');
const path = require('path');
const { OpenAI } = require('openai');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { Phase4Runner, computePhase4Scores, computeSchemaHash, computeCacheKey } = require('./phase4_runner.cjs');

const TARGET_IDS = ['GD008', 'GD010'];
const CATEGORY_MAP = {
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

function compareAliasTolerant(expected, actualRows, tolerance = 1e-5) {
  if (!Array.isArray(actualRows) || actualRows.length !== 1) {
    return { match: false, reason: `Expected 1 row, got ${Array.isArray(actualRows) ? actualRows.length : 0}` };
  }
  const actualRow = actualRows[0];
  const expEntries = Object.entries(expected);
  const actEntries = Object.entries(actualRow);
  if (actEntries.length < expEntries.length) {
    return { match: false, reason: `Expected ${expEntries.length} column(s), got ${actEntries.length}` };
  }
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
      return { match: false, reason: `Could not match ${expKey}=${JSON.stringify(expVal)} in ${JSON.stringify(actualRow)}` };
    }
    usedKeys.add(matchedKey);
  }
  return { match: true, reason: 'All expected values matched (alias-tolerant)' };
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
      promptVersion: 'v2'
    },
    budgetFilePath,
    cacheFilePath
  });

  // Preflight checks
  if (!runner.config.evaluationEnabled || runner.config.mode !== 'live') {
    throw new Error(`Preflight failed: PHASE4_EVALUATION_ENABLED=${runner.config.evaluationEnabled}, mode=${runner.config.mode}`);
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('Preflight failed: GEMINI_API_KEY not configured');

  const preBudget = runner.budget.getState();
  if (preBudget.halted) throw new Error(`Preflight failed: Budget halted (${preBudget.haltedReason})`);
  if (preBudget.callsDispatched !== 5) {
    throw new Error(`Preflight failed: Expected budget count=5 before run, got ${preBudget.callsDispatched}`);
  }
  if (preBudget.callsDispatched + 2 > 28 || preBudget.callsDispatched + 2 > 30) {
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
  const cases = TARGET_IDS.map((id) => {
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

  const outcomes = [];
  const scoreRecords = [];
  let http429Occurred = false;

  for (const tc of cases) {
    const cat = CATEGORY_MAP[tc.id];
    try {
      const out = await runner.evaluateCase({ testCase: tc, schema, dispatchGeminiFn, executeDaxFn });
      const dax = (out.grounding && out.grounding.dax) || (out.llmResult && out.llmResult.dax) || '';
      const objectValid = Boolean(out.grounding && out.grounding.allowed);
      const intentGrounded = Boolean(out.intentGrounding && out.intentGrounding.valid);
      const execOk = Boolean(out.executionResult && out.executionResult.ok && !out.executionResult.body?.executionFailed);
      const actualRows = (out.executionResult && out.executionResult.body && out.executionResult.body.rows) || [];
      const cmp = execOk
        ? compareAliasTolerant(tc.expected_result, actualRows, tc.validation?.tolerance || 1e-5)
        : { match: false, reason: 'DAX did not execute' };

      outcomes.push({
        id: tc.id,
        phase4Category: cat,
        question: tc.question,
        runnerStatus: out.status,
        outcome: cmp.match ? 'PASS' : 'FAIL',
        geminiCalled: out.geminiCalled,
        fromCache: out.fromCache,
        tokenUsage: out.tokenUsage,
        generatedDax: dax,
        objectValidity: { valid: objectValid, status: out.grounding?.status, reason: out.grounding?.reason || null },
        intentToSchemaGrounding: out.intentGrounding || { valid: false, issues: [] },
        executionStatus: execOk ? 'SUCCESS' : 'FAILED',
        actualRows,
        expectedResult: tc.expected_result,
        semanticMatch: cmp.match,
        comparisonDetail: cmp.reason,
        failureDiagnosis: cmp.match ? null : cmp.reason
      });

      scoreRecords.push({
        id: tc.id,
        kind: 'dax',
        category: cat,
        status: out.status,
        daxGenerated: Boolean(dax),
        schemaGrounded: objectValid,
        intentGrounded,
        executed: execOk,
        hasVerifiedExpectedResult: true,
        semanticMatch: cmp.match
      });
    } catch (err) {
      if (err.code === 'HTTP_429' || err.code === 'RESOURCE_EXHAUSTED') http429Occurred = true;
      outcomes.push({
        id: tc.id,
        phase4Category: cat,
        question: tc.question,
        runnerStatus: 'ERROR',
        outcome: 'FAIL',
        error: err.message
      });
      break;
    }
  }

  const postBudget = runner.budget.getState();
  const scores = computePhase4Scores(scoreRecords);

  const report = {
    stage: 'Phase 4 - Stage 1 Remediation Live Regression (GD008 & GD010)',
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
      halted: postBudget.halted
    },
    cachePrecheck,
    cacheHits: outcomes.filter((o) => o.fromCache).length,
    http429Occurred,
    scores,
    cases: outcomes
  };

  fs.writeFileSync(path.resolve(__dirname, 'stage1_remediation_live_results.json'), JSON.stringify(report, null, 2));

  const md = [
    '# Phase 4 — Stage 1 Remediation Live Regression Results (`GD008` & `GD010`)',
    '',
    `- **Model:** \`${report.model}\` (\`promptVersion=${report.promptVersion}\`)`,
    `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **Gemini Requests Dispatched:** **${report.budget.dispatchedInRun}** (Budget: ${report.budget.before} -> ${report.budget.after} / ${report.budget.projectCap})`,
    `- **Cache Hits:** **${report.cacheHits}** | **HTTP 429:** ${http429Occurred} | **Halted:** ${report.budget.halted}`,
    '',
    '## Case Outcomes',
    '| ID | Category | Object Valid | Intent Grounded | Executed | Outcome | Actual Result | Expected Result |',
    '|---|---|---|---|---|---|---|---|',
    ...outcomes.map((c) => {
      const act = c.actualRows && c.actualRows[0] ? JSON.stringify(c.actualRows[0]) : (c.error || 'none');
      return `| ${c.id} | ${c.phase4Category} | ${c.objectValidity?.valid} | ${c.intentToSchemaGrounding?.valid} | ${c.executionStatus} | **${c.outcome}** | \`${act}\` | \`${JSON.stringify(c.expectedResult)}\` |`;
    })
  ].join('\n') + '\n';
  fs.writeFileSync(path.resolve(__dirname, 'stage1_remediation_live_results.md'), md);

  console.log('REMEDIATION_LIVE_COMPLETE:', JSON.stringify(report.budget));
}

main().catch((e) => { console.error('REMEDIATION_LIVE_ERROR:', e); process.exit(1); });
