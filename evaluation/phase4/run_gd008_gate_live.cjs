require('dotenv').config();
const fs = require('fs');
const http = require('http');
const path = require('path');
const { OpenAI } = require('openai');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { evaluatePreExecutionGate } = require('../../schemaGrounding.cjs');
const { Phase4Runner, computePhase4Scores, computeSchemaHash, computeCacheKey } = require('./phase4_runner.cjs');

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
  if (preBudget.callsDispatched !== 8) {
    throw new Error(`Preflight failed: Expected budget count=8, got ${preBudget.callsDispatched}`);
  }
  if (preBudget.callsDispatched + 1 > 28 || preBudget.callsDispatched + 1 > 30) {
    throw new Error('Preflight failed: Budget cap reached');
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
  const tc = fs.readFileSync(v2Path, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l)).find((c) => c.id === 'GD008');
  if (!tc) throw new Error('GD008 not found');

  const cacheKey = computeCacheKey({
    question: tc.question,
    schemaHash,
    model: runner.config.model,
    promptVersion: runner.config.promptVersion,
    generationSettings: { temperature: 0.1, maxOutputTokens: runner.config.maxOutputTokens }
  });
  const cacheHitBefore = Boolean(runner.cache.get(cacheKey));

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

  const out = await runner.evaluateCase({ testCase: tc, schema, dispatchGeminiFn, executeDaxFn });
  const dax = (out.grounding && out.grounding.dax) || (out.llmResult && out.llmResult.dax) || '';
  const execOk = !out.executionBlocked && Boolean(out.executionResult && out.executionResult.ok && !out.executionResult.body?.executionFailed);
  const actualRows = execOk ? ((out.executionResult && out.executionResult.body && out.executionResult.body.rows) || []) : [];
  const actualVal = actualRows.length === 1 ? Object.values(actualRows[0])[0] : null;
  const semanticMatch = execOk && actualRows.length === 1 && actualVal === 10975;
  const postBudget = runner.budget.getState();

  const scores = computePhase4Scores([
    {
      id: 'GD008',
      kind: 'dax',
      category: 'basic_dax_and_aggregation',
      status: out.status,
      daxGenerated: Boolean(dax),
      schemaGrounded: Boolean(out.grounding?.allowed),
      intentGrounded: Boolean(out.intentGrounding?.valid),
      intentGroundingStatus: out.intentGrounding?.status,
      executionBlocked: Boolean(out.executionBlocked),
      executed: execOk,
      hasVerifiedExpectedResult: true,
      semanticMatch,
      failureCategory: out.executionBlocked
        ? out.failureCategory
        : (!execOk ? 'execution_failure' : (semanticMatch ? null : 'semantic_mismatch'))
    }
  ]);

  const outcomeType = out.executionBlocked
    ? 'OUTCOME_B_SAFELY_BLOCKED'
    : (semanticMatch ? 'OUTCOME_A_CORRECT_EXECUTION' : 'FAIL_EXECUTED_MISMATCH');

  const report = {
    caseId: 'GD008',
    phase4Category: 'basic_dax_and_aggregation',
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
    cacheHitBefore,
    fromCache: out.fromCache,
    tokenUsage: out.tokenUsage,
    question: tc.question,
    generatedDax: dax,
    objectValidity: { valid: Boolean(out.grounding?.allowed), status: out.grounding?.status },
    intentToSchemaGrounding: out.intentGrounding,
    executionGateDecision: out.preExecutionGate,
    executionBlocked: Boolean(out.executionBlocked),
    mcpExecutionCount,
    executionStatus: out.executionBlocked ? 'BLOCKED_BY_GATE' : (execOk ? 'SUCCESS' : 'FAILED'),
    actualRows: out.executionBlocked ? null : actualRows,
    expectedResult: tc.expected_result,
    semanticMatch,
    outcomeType,
    outcome: semanticMatch ? 'PASS' : 'FAIL',
    scores
  };

  fs.writeFileSync(path.resolve(__dirname, 'gd008_execution_gate_live_results.json'), JSON.stringify(report, null, 2));

  const md = [
    '# Phase 4 — GD008 Execution-Gate Live Regression (`promptVersion=v4`)',
    '',
    `- **Model:** \`${report.model}\` (\`promptVersion=${report.promptVersion}\`)`,
    `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **Outcome Classification:** **${outcomeType}** (\`${report.outcome}\`)`,
    `- **Gemini Requests Dispatched:** **${report.budget.dispatchedInRun}** (Budget: ${report.budget.before} -> ${report.budget.after} / ${report.budget.projectCap})`,
    `- **Cache Hits:** ${report.fromCache ? 1 : 0} | **Halted:** ${report.budget.halted}`,
    `- **Token Usage:** ${report.tokenUsage === 'unknown' ? 'unknown' : JSON.stringify(report.tokenUsage)}`,
    '',
    '## Gate & Execution Summary',
    `- **Object Validity:** \`${report.objectValidity.valid}\``,
    `- **Intent-to-Schema Grounding:** \`${report.intentToSchemaGrounding?.status}\` (\`valid=${report.intentToSchemaGrounding?.valid}\`)`,
    `- **Execution-Gate Decision:** \`allowed=${report.executionGateDecision?.allowed}\`, \`blockStatus=${report.executionGateDecision?.blockStatus}\`, \`failureCategory=${report.executionGateDecision?.failureCategory}\``,
    `- **MCP Execution Count:** **${mcpExecutionCount}**`,
    `- **Actual Result:** \`${JSON.stringify(report.actualRows)}\``,
    `- **Expected Result:** \`${JSON.stringify(tc.expected_result)}\``,
    '',
    '## Generated DAX',
    '```dax',
    dax,
    '```'
  ].join('\n') + '\n';
  fs.writeFileSync(path.resolve(__dirname, 'gd008_execution_gate_live_results.md'), md);

  console.log('GD008_GATE_LIVE_COMPLETE:', JSON.stringify({ outcomeType, mcpExecutionCount, actualRows: report.actualRows, budget: report.budget }));
}

main().catch((e) => { console.error('GD008_GATE_LIVE_ERROR:', e); process.exit(1); });
