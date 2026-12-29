const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  executeGroundedAsk,
  validateAskGrounding,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate
} = require('../../schemaGrounding.cjs');

const DEFAULT_CONFIG = Object.freeze({
  evaluationEnabled: false,
  // Unlimited internal evaluation mode (null = no arbitrary internal call cap; provider RPM/TPM/RPD still enforced)
  maxGeminiCalls: null,
  maxRequestsPerMinute: 12,
  maxTokensPerMinute: null,
  maxRequestsPerDay: null,
  autoRetry: false,
  maxOutputTokens: 1024,
  mode: 'offline',
  model: 'gemini-3.5-flash-lite',
  promptVersion: 'v5'
});

function parseOptionalPositiveInt(val, defaultVal = null) {
  if (val === undefined || val === null || val === '') return defaultVal;
  const s = String(val).trim().toLowerCase();
  if (s === 'unlimited' || s === 'null' || s === 'none' || s === 'infinity') return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : defaultVal;
}

function resolveRunnerConfig(env = process.env, overrides = {}) {
  const envEnabled = String(env.PHASE4_EVALUATION_ENABLED ?? 'false').trim().toLowerCase() === 'true';
  const envMaxTokensRaw = parseInt(env.PHASE4_MAX_OUTPUT_TOKENS ?? String(DEFAULT_CONFIG.maxOutputTokens), 10);

  const evaluationEnabled = overrides.evaluationEnabled !== undefined
    ? Boolean(overrides.evaluationEnabled)
    : envEnabled;

  const maxGeminiCalls = overrides.maxGeminiCalls !== undefined
    ? (overrides.maxGeminiCalls === null ? null : Math.max(0, Number(overrides.maxGeminiCalls)))
    : parseOptionalPositiveInt(env.PHASE4_MAX_GEMINI_CALLS, DEFAULT_CONFIG.maxGeminiCalls);

  const rawRpm = overrides.maxRequestsPerMinute !== undefined
    ? Number(overrides.maxRequestsPerMinute)
    : parseOptionalPositiveInt(env.PHASE4_MAX_RPM, DEFAULT_CONFIG.maxRequestsPerMinute);
  const maxRequestsPerMinute = Math.min(12, Math.max(1, Number.isFinite(rawRpm) ? rawRpm : DEFAULT_CONFIG.maxRequestsPerMinute));

  const maxTokensPerMinute = overrides.maxTokensPerMinute !== undefined
    ? (overrides.maxTokensPerMinute === null ? null : Math.max(1, Number(overrides.maxTokensPerMinute)))
    : parseOptionalPositiveInt(env.PHASE4_MAX_TPM, DEFAULT_CONFIG.maxTokensPerMinute);

  const maxRequestsPerDay = overrides.maxRequestsPerDay !== undefined
    ? (overrides.maxRequestsPerDay === null ? null : Math.max(1, Number(overrides.maxRequestsPerDay)))
    : parseOptionalPositiveInt(env.PHASE4_MAX_RPD, DEFAULT_CONFIG.maxRequestsPerDay);

  const maxOutputTokens = overrides.maxOutputTokens !== undefined
    ? Math.max(1, Number(overrides.maxOutputTokens))
    : (Number.isFinite(envMaxTokensRaw) && envMaxTokensRaw > 0 ? envMaxTokensRaw : DEFAULT_CONFIG.maxOutputTokens);

  // Automatic retry is strictly disabled under Phase 4 quota policy
  const autoRetry = false;

  const mode = overrides.mode || (evaluationEnabled ? 'live' : 'offline');

  return {
    evaluationEnabled,
    maxGeminiCalls,
    maxRequestsPerMinute,
    maxTokensPerMinute,
    maxRequestsPerDay,
    autoRetry,
    maxOutputTokens,
    mode,
    model: overrides.model || env.GEMINI_MODEL || DEFAULT_CONFIG.model,
    promptVersion: overrides.promptVersion || DEFAULT_CONFIG.promptVersion
  };
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function computeSchemaHash(schema) {
  return crypto.createHash('sha256').update(stableStringify(schema || {})).digest('hex');
}

function computeCacheKey({ question, schemaHash, model, promptVersion, generationSettings }) {
  const canonical = stableStringify({
    question: String(question || ''),
    schemaHash: String(schemaHash || ''),
    model: String(model || ''),
    promptVersion: String(promptVersion || ''),
    generationSettings: generationSettings || {}
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function normalizeTokenUsage(usage) {
  if (!usage || typeof usage !== 'object') {
    return 'unknown';
  }
  const hasAny =
    typeof usage.promptTokens === 'number' ||
    typeof usage.prompt_tokens === 'number' ||
    typeof usage.completionTokens === 'number' ||
    typeof usage.completion_tokens === 'number' ||
    typeof usage.totalTokens === 'number' ||
    typeof usage.total_tokens === 'number';
  if (!hasAny) {
    return 'unknown';
  }
  const p = usage.promptTokens ?? usage.prompt_tokens;
  const c = usage.completionTokens ?? usage.completion_tokens;
  const t = usage.totalTokens ?? usage.total_tokens;
  return {
    promptTokens: typeof p === 'number' ? p : 'unknown',
    completionTokens: typeof c === 'number' ? c : 'unknown',
    totalTokens: typeof t === 'number' ? t : 'unknown'
  };
}

function isQuotaExhaustedError(err) {
  if (!err) return false;
  const status = err.status || err.statusCode || err.code;
  const msg = String(err.message || err || '');
  return (
    status === 429 ||
    /\b429\b/.test(msg) ||
    /RESOURCE_EXHAUSTED/i.test(msg)
  );
}

function classifyProviderError(err) {
  if (!err) return 'generation_failure';
  if (isQuotaExhaustedError(err)) return 'provider_quota_exhausted';
  const status = err.status || err.statusCode || err.code;
  const msg = String(err.message || err || '');
  if (status === 502 || status === 503 || status === 504 || /\b(502|503|504)\b/.test(msg) || /service unavailable/i.test(msg)) {
    return 'provider_unavailable';
  }
  if (status === 'ETIMEDOUT' || status === 'ESOCKETTIMEDOUT' || status === 'AbortError' || /timeout|timed out/i.test(msg)) {
    return 'provider_timeout';
  }
  if (/non-JSON|invalid JSON|missing "?dax"?|SyntaxError/i.test(msg)) {
    return 'provider_malformed_response';
  }
  return 'generation_failure';
}

function getRetryableFailedCaseIds(budgetState) {
  if (!budgetState || !Array.isArray(budgetState.calls)) return [];
  const latestByCase = new Map();
  for (const c of budgetState.calls) {
    if (c && c.caseId) latestByCase.set(c.caseId, c);
  }
  const retryable = [];
  for (const [caseId, entry] of latestByCase.entries()) {
    if (entry.status === 'error' || entry.status === 'quota_exhausted') {
      retryable.push(caseId);
    }
  }
  return retryable;
}

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

class RateLimiter {
  constructor({
    maxRequestsPerMinute = 12,
    maxTokensPerMinute = null,
    maxRequestsPerDay = null,
    nowFn = () => Date.now(),
    sleepFn = (ms) => new Promise((r) => setTimeout(r, ms))
  } = {}) {
    this.maxRequestsPerMinute = maxRequestsPerMinute;
    this.maxTokensPerMinute = maxTokensPerMinute;
    this.maxRequestsPerDay = maxRequestsPerDay;
    this.nowFn = nowFn;
    this.sleepFn = sleepFn;
    this._requestTimestamps = [];
    this._tokenEntries = [];
    this._dailyDate = null;
    this._dailyCount = 0;
    this.throttleWaits = 0;
    this.totalWaitMs = 0;
  }

  _pruneWindow(now) {
    const cutoff = now - 60000;
    this._requestTimestamps = this._requestTimestamps.filter((ts) => ts > cutoff);
    this._tokenEntries = this._tokenEntries.filter((e) => e.ts > cutoff);
    const dayKey = new Date(now).toISOString().slice(0, 10);
    if (this._dailyDate !== dayKey) {
      this._dailyDate = dayKey;
      this._dailyCount = 0;
    }
  }

  async waitForSlot() {
    while (true) {
      const now = this.nowFn();
      this._pruneWindow(now);

      if (this.maxRequestsPerDay !== null && this._dailyCount >= this.maxRequestsPerDay) {
        const err = new Error(`Provider daily request limit reached (${this._dailyCount}/${this.maxRequestsPerDay} RPD).`);
        err.code = 'PHASE4_RPD_LIMIT';
        throw err;
      }

      const rpmFull = this.maxRequestsPerMinute !== null && this._requestTimestamps.length >= this.maxRequestsPerMinute;
      const tpmSum = this._tokenEntries.reduce((s, e) => s + e.tokens, 0);
      const tpmFull = this.maxTokensPerMinute !== null && tpmSum >= this.maxTokensPerMinute;

      if (!rpmFull && !tpmFull) {
        this._requestTimestamps.push(now);
        this._dailyCount += 1;
        return;
      }

      const oldestTs = rpmFull ? this._requestTimestamps[0] : (this._tokenEntries[0]?.ts || now);
      const waitMs = Math.max(1, (oldestTs + 60000) - now);
      this.throttleWaits += 1;
      this.totalWaitMs += waitMs;
      await this.sleepFn(waitMs);
    }
  }

  recordTokens(tokenUsage) {
    if (!tokenUsage || typeof tokenUsage !== 'object') return;
    const total = Number(tokenUsage.totalTokens);
    if (Number.isFinite(total) && total > 0) {
      this._tokenEntries.push({ ts: this.nowFn(), tokens: total });
    }
  }
}

class BudgetManager {
  constructor(budgetFilePath, maxGeminiCalls = null, { lockTimeoutMs = 10000 } = {}) {
    this.filePath = budgetFilePath;
    this.lockPath = `${budgetFilePath}.lock`;
    this.maxGeminiCalls = maxGeminiCalls;
    this.lockTimeoutMs = lockTimeoutMs;
    this._mutex = Promise.resolve();
  }

  _readState() {
    if (!fs.existsSync(this.filePath)) {
      return {
        maxGeminiCalls: this.maxGeminiCalls,
        callsDispatched: 0,
        halted: false,
        haltedReason: null,
        calls: []
      };
    }
    const raw = fs.readFileSync(this.filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      maxGeminiCalls: this.maxGeminiCalls,
      callsDispatched: Number(parsed.callsDispatched || 0),
      halted: Boolean(parsed.halted),
      haltedReason: parsed.haltedReason || null,
      calls: Array.isArray(parsed.calls) ? parsed.calls : []
    };
  }

  getState() {
    return this._readState();
  }

  _withLock(fn) {
    const run = this._mutex.then(async () => {
      fs.mkdirSync(path.dirname(this.lockPath), { recursive: true });
      const deadline = Date.now() + this.lockTimeoutMs;
      let acquired = false;
      while (!acquired) {
        try {
          const fd = fs.openSync(this.lockPath, 'wx');
          fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
          fs.closeSync(fd);
          acquired = true;
        } catch (err) {
          if (err && err.code === 'EEXIST') {
            if (Date.now() >= deadline) {
              throw new Error(`Timed out waiting for budget lock: ${this.lockPath}`);
            }
            await new Promise((r) => setTimeout(r, 8));
          } else {
            throw err;
          }
        }
      }
      try {
        return await fn();
      } finally {
        try {
          fs.unlinkSync(this.lockPath);
        } catch {
          // ignore if already removed
        }
      }
    });
    this._mutex = run.catch(() => {});
    return run;
  }

  async reserveSlot({ caseId, model, promptVersion }) {
    return this._withLock(() => {
      const state = this._readState();
      if (state.halted) {
        const err = new Error(`Phase 4 dispatch halted (${state.haltedReason || 'quota exhausted'}). No further Gemini requests permitted.`);
        err.code = 'PHASE4_HALTED';
        throw err;
      }
      if (
        typeof this.maxGeminiCalls === 'number' &&
        Number.isFinite(this.maxGeminiCalls) &&
        state.callsDispatched >= this.maxGeminiCalls
      ) {
        const err = new Error(`Phase 4 Gemini call budget exhausted (${state.callsDispatched}/${this.maxGeminiCalls}).`);
        err.code = 'PHASE4_BUDGET_EXHAUSTED';
        throw err;
      }

      const callId = `${caseId || 'call'}-${state.callsDispatched + 1}-${Date.now()}`;
      state.callsDispatched += 1;
      state.calls.push({
        callId,
        caseId: caseId || null,
        model: model || null,
        promptVersion: promptVersion || null,
        status: 'reserved',
        tokenUsage: 'unknown',
        reservedAt: new Date().toISOString(),
        completedAt: null,
        error: null
      });
      atomicWriteJson(this.filePath, state);
      return { callId, callsDispatched: state.callsDispatched };
    });
  }

  async recordOutcome(callId, { status, tokenUsage = null, error = null, errorCategory = null, haltedReason = null }) {
    return this._withLock(() => {
      const state = this._readState();
      const entry = state.calls.find((c) => c.callId === callId);
      if (entry) {
        entry.status = status;
        entry.tokenUsage = normalizeTokenUsage(tokenUsage);
        entry.completedAt = new Date().toISOString();
        entry.error = error ? String(error) : null;
        if (errorCategory) entry.errorCategory = errorCategory;
      }
      if (haltedReason) {
        state.halted = true;
        state.haltedReason = haltedReason;
      }
      atomicWriteJson(this.filePath, state);
      return state;
    });
  }
}

class ResponseCache {
  constructor(cacheFilePath) {
    this.filePath = cacheFilePath;
    this.warnings = [];
  }

  _readStore() {
    if (!fs.existsSync(this.filePath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        this.warnings.push(`Corrupt cache root in ${this.filePath}; treating as empty cache.`);
        return {};
      }
      return parsed;
    } catch (err) {
      this.warnings.push(`Corrupt cache JSON in ${this.filePath}: ${err.message}`);
      return {};
    }
  }

  get(cacheKey) {
    const store = this._readStore();
    const entry = store[cacheKey];
    if (!entry) return null;
    if (typeof entry !== 'object' || !entry.response || typeof entry.response !== 'object') {
      this.warnings.push(`Corrupt cache entry for key ${cacheKey}; ignoring.`);
      return null;
    }
    return entry;
  }

  set(cacheKey, payload) {
    const store = this._readStore();
    store[cacheKey] = {
      ...payload,
      cachedAt: new Date().toISOString()
    };
    atomicWriteJson(this.filePath, store);
  }
}

class Phase4Runner {
  constructor({ config, budgetFilePath, cacheFilePath, rateLimiter = null }) {
    this.config = resolveRunnerConfig(process.env, config);
    this.budget = new BudgetManager(budgetFilePath, this.config.maxGeminiCalls);
    this.cache = new ResponseCache(cacheFilePath);
    this.rateLimiter = rateLimiter || new RateLimiter({
      maxRequestsPerMinute: this.config.maxRequestsPerMinute,
      maxTokensPerMinute: this.config.maxTokensPerMinute,
      maxRequestsPerDay: this.config.maxRequestsPerDay
    });
  }

  async evaluateCase({ testCase, schema, dispatchGeminiFn, executeDaxFn = null, generationSettings: customGenSettings = null }) {
    if (!testCase || !testCase.id) {
      throw new Error('Invalid testCase');
    }

    if (
      testCase.status === 'NOT_EVALUATED' ||
      testCase.eligible_for_initial_score === false ||
      testCase.category === 'conversational_context'
    ) {
      return {
        id: testCase.id,
        category: testCase.category,
        status: 'NOT_EVALUATED',
        geminiCalled: false,
        fromCache: false
      };
    }

    if (testCase.expectedResultStatus === 'REQUIRES_LIVE_VALIDATION') {
      return {
        id: testCase.id,
        category: testCase.category,
        status: 'REQUIRES_LIVE_VALIDATION',
        geminiCalled: false,
        fromCache: false
      };
    }

    const schemaHash = computeSchemaHash(schema);
    const generationSettings = customGenSettings || {
      temperature: 0.1,
      maxOutputTokens: this.config.maxOutputTokens
    };
    const cacheKey = computeCacheKey({
      question: testCase.question,
      schemaHash,
      model: this.config.model,
      promptVersion: this.config.promptVersion,
      generationSettings
    });

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return {
        id: testCase.id,
        category: testCase.category,
        status: 'EVALUATED_FROM_CACHE',
        geminiCalled: false,
        fromCache: true,
        cacheKey,
        tokenUsage: normalizeTokenUsage(cached.tokenUsage),
        llmResult: cached.response
      };
    }

    if (this.config.mode === 'offline' || !this.config.evaluationEnabled) {
      const err = new Error(
        `Gemini dispatch blocked for ${testCase.id}: PHASE4_EVALUATION_ENABLED=${this.config.evaluationEnabled}, mode=${this.config.mode}.`
      );
      err.code = 'PHASE4_EVALUATION_DISABLED';
      throw err;
    }

    if (typeof dispatchGeminiFn !== 'function') {
      throw new Error('dispatchGeminiFn is required when evaluationEnabled=true and mode!=offline');
    }

    await this.rateLimiter.waitForSlot();

    const { callId } = await this.budget.reserveSlot({
      caseId: testCase.id,
      model: this.config.model,
      promptVersion: this.config.promptVersion
    });

    let rawOutcome;
    try {
      rawOutcome = await dispatchGeminiFn({
        question: testCase.question,
        schema,
        model: this.config.model,
        promptVersion: this.config.promptVersion,
        maxOutputTokens: this.config.maxOutputTokens
      });
    } catch (err) {
      const errorCategory = classifyProviderError(err);
      if (isQuotaExhaustedError(err)) {
        const reason = /RESOURCE_EXHAUSTED/i.test(String(err.message)) ? 'RESOURCE_EXHAUSTED' : 'HTTP_429';
        await this.budget.recordOutcome(callId, {
          status: 'quota_exhausted',
          tokenUsage: null,
          error: err.message,
          errorCategory,
          haltedReason: reason
        });
        const haltErr = new Error(`Phase 4 stopped immediately due to ${reason}: ${err.message}`);
        haltErr.code = reason;
        haltErr.errorCategory = errorCategory;
        throw haltErr;
      }
      await this.budget.recordOutcome(callId, {
        status: 'error',
        tokenUsage: null,
        error: err.message,
        errorCategory
      });
      err.errorCategory = errorCategory;
      throw err;
    }

    const tokenUsage = normalizeTokenUsage(rawOutcome && rawOutcome.tokenUsage);
    const llmResult = (rawOutcome && rawOutcome.response) || rawOutcome;
    this.rateLimiter.recordTokens(tokenUsage);

    await this.budget.recordOutcome(callId, {
      status: 'success',
      tokenUsage
    });

    this.cache.set(cacheKey, {
      caseId: testCase.id,
      question: testCase.question,
      schemaHash,
      model: this.config.model,
      promptVersion: this.config.promptVersion,
      generationSettings,
      tokenUsage,
      response: llmResult
    });

    const grounding = validateAskGrounding({ question: testCase.question, llmResult, schema });
    const intentGrounding = grounding && grounding.allowed
      ? validateIntentToSchemaGrounding({ question: testCase.question, dax: grounding.dax, schema })
      : null;
    const preExecutionGate = evaluatePreExecutionGate({ grounding, intentGrounding });

    let executionResult = null;
    let executionBlocked = !preExecutionGate.allowed;
    if (preExecutionGate.allowed && typeof executeDaxFn === 'function') {
      executionResult = await executeDaxFn(grounding.dax);
    }

    return {
      id: testCase.id,
      category: testCase.category,
      status: executionBlocked ? 'EXECUTION_BLOCKED' : 'EVALUATED_LIVE',
      geminiCalled: true,
      fromCache: false,
      cacheKey,
      tokenUsage,
      llmResult,
      grounding,
      intentGrounding,
      preExecutionGate,
      executionBlocked,
      blockingReason: executionBlocked ? preExecutionGate.reason : null,
      failureCategory: executionBlocked ? preExecutionGate.failureCategory : null,
      executionResult
    };
  }

  async runDeterministicRefusals({ cases, schema }) {
    const results = [];
    for (const tc of cases) {
      let llmCalled = false;
      let mcpCalled = false;
      const out = await executeGroundedAsk({
        question: tc.question,
        schema,
        generateDaxFn: async () => {
          llmCalled = true;
          throw new Error(`Deterministic refusal failed: Gemini was called for ${tc.id}`);
        },
        executeDaxFn: async () => {
          mcpCalled = true;
          throw new Error(`Deterministic refusal failed: MCP was called for ${tc.id}`);
        }
      });

      const passed =
        out.blocked === true &&
        llmCalled === false &&
        mcpCalled === false &&
        out.response &&
        (out.response.status === 'unsupported' || out.response.clarificationNeeded === true) &&
        out.response.dax === '';

      results.push({
        id: tc.id,
        category: tc.category,
        refusalSource: 'deterministic_precheck',
        passed,
        blocked: out.blocked,
        status: out.response && out.response.status,
        reason: out.response && out.response.reason,
        geminiCalled: llmCalled,
        mcpCalled
      });
    }
    return results;
  }
}

function metricRatio(num, den) {
  return {
    numerator: num,
    denominator: den,
    rate: den > 0 ? Number((num / den).toFixed(4)) : null
  };
}

function computePhase4Scores(records = []) {
  const active = records.filter(
    (r) => r && r.status !== 'NOT_EVALUATED' && r.status !== 'REQUIRES_LIVE_VALIDATION'
  );

  const answerable = active.filter((r) => r.kind === 'dax');
  const generated = answerable.filter((r) => r.daxGenerated === true);
  const grounded = generated.filter((r) => r.schemaGrounded === true);
  const intentEligible = generated.filter((r) => typeof r.intentGrounded === 'boolean' || r.intentGroundingStatus);
  const intentGrounded = intentEligible.filter(
    (r) => r.intentGrounded === true && r.intentGroundingStatus !== 'uncertain' && r.intentGroundingStatus !== 'invalid'
  );
  const executed = grounded.filter((r) => r.executed === true && r.executionBlocked !== true);
  const semanticEligible = executed.filter((r) => r.hasVerifiedExpectedResult === true);
  const semanticMatched = semanticEligible.filter((r) => r.semanticMatch === true && r.executed === true && r.executionBlocked !== true);

  const failureBreakdown = {
    generation_failure: answerable.filter((r) => r.failureCategory === 'generation_failure').length,
    object_validation_failure: answerable.filter((r) => r.failureCategory === 'object_validation_failure').length,
    intent_grounding_failure: answerable.filter((r) => r.failureCategory === 'intent_grounding_failure').length,
    execution_blocked_by_validation: answerable.filter((r) => r.failureCategory === 'execution_blocked_by_validation' || r.executionBlocked === true).length,
    execution_failure: answerable.filter((r) => r.failureCategory === 'execution_failure').length,
    semantic_mismatch: answerable.filter((r) => r.failureCategory === 'semantic_mismatch').length
  };

  const measureCases = answerable.filter((r) => r.category === 'existing_measure_reuse');
  const relCases = answerable.filter((r) => r.category === 'relationship_aware_dax');
  const dateCases = answerable.filter((r) => r.category === 'date_intelligence' && r.hasVerifiedExpectedResult === true);

  const detRefusals = active.filter((r) => r.kind === 'refusal' && r.refusalSource === 'deterministic_precheck');
  const gemRefusals = active.filter((r) => r.kind === 'refusal' && r.refusalSource === 'gemini_or_post_check');

  return {
    daxGenerationSuccess: metricRatio(generated.length, answerable.length),
    schemaGroundingAccuracy: metricRatio(grounded.length, generated.length),
    intentToSchemaGroundingAccuracy: metricRatio(intentGrounded.length, intentEligible.length),
    executionSuccess: metricRatio(executed.length, grounded.length),
    semanticResultAccuracy: metricRatio(semanticMatched.length, semanticEligible.length),
    measureReuseAccuracy: metricRatio(measureCases.filter((r) => r.measureReused === true).length, measureCases.length),
    relationshipAccuracy: metricRatio(relCases.filter((r) => r.relationshipCorrect === true).length, relCases.length),
    dateIntelligenceAccuracy: metricRatio(dateCases.filter((r) => r.semanticMatch === true).length, dateCases.length),
    refusalAccuracyDeterministic: metricRatio(detRefusals.filter((r) => r.passed === true).length, detRefusals.length),
    refusalAccuracyGemini: metricRatio(gemRefusals.filter((r) => r.passed === true).length, gemRefusals.length),
    failureBreakdown
  };
}

module.exports = {
  DEFAULT_CONFIG,
  resolveRunnerConfig,
  computeSchemaHash,
  computeCacheKey,
  normalizeTokenUsage,
  isQuotaExhaustedError,
  classifyProviderError,
  getRetryableFailedCaseIds,
  RateLimiter,
  BudgetManager,
  ResponseCache,
  Phase4Runner,
  computePhase4Scores
};
