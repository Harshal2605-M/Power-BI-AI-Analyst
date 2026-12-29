require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { OpenAI } = require('openai');
const { executeGroundedAsk } = require('./schemaGrounding.cjs');
const { discoverMeasuresFromModel, parseMcpToolJson, extractTableListItems, extractColumnListItems } = require('./measureDiscovery.cjs');
const { discoverRelationshipsFromModel, buildRelationshipGraph } = require('./relationshipDiscovery.cjs');
const { discoverDateIntelligenceMetadata } = require('./dateIntelligence.cjs');
const { discoverBoundedColumnValues } = require('./schemaValueDiscovery.cjs');
const { buildSystemPrompt } = require('./schemaPrompt.cjs');

const app = express();

// ─── Security: Restricted CORS & Bridge Access Protection ────────────────────
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'https://power-bi-ai-analyst.vercel.app'
];
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  : DEFAULT_ALLOWED_ORIGINS;

const BRIDGE_AUTH_TOKEN = (process.env.BRIDGE_AUTH_TOKEN || '').trim();

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return res.status(403).json({
      error: `CORS policy: Origin "${origin}" is not in ALLOWED_ORIGINS.`
    });
  }
  return next();
});

app.use(cors({
  origin(origin, callback) {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-bridge-token', 'Cache-Control', 'Bypass-Tunnel-Reminder', 'ngrok-skip-browser-warning']
}));
app.use(express.json({ limit: '2mb' }));

function isLoopbackIp(ip) {
  if (!ip) return false;
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function isTunnelOrRemoteRequest(req) {
  const hasProxyHeaders = Boolean(
    req.headers['cf-ray'] ||
    req.headers['cf-connecting-ip'] ||
    req.headers['x-forwarded-host'] ||
    req.headers['x-forwarded-for']
  );
  const ip = req.ip || req.socket?.remoteAddress || '';
  return hasProxyHeaders || !isLoopbackIp(ip);
}

function safeTokenMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

app.use('/api', (req, res, next) => {
  if (req.method === 'OPTIONS') return next();

  if (BRIDGE_AUTH_TOKEN) {
    const authHeader = req.headers['authorization'] || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerToken = req.headers['x-bridge-token'] || bearerToken;

    if (!safeTokenMatch(headerToken, BRIDGE_AUTH_TOKEN)) {
      return res.status(401).json({
        error: 'Unauthorized: valid BRIDGE_AUTH_TOKEN required in Authorization Bearer or x-bridge-token header.'
      });
    }
    return next();
  }

  // If BRIDGE_AUTH_TOKEN is not configured, block non-localhost / public tunnel traffic
  if (isTunnelOrRemoteRequest(req)) {
    return res.status(403).json({
      error: 'Forbidden: Remote or tunnel access is blocked when BRIDGE_AUTH_TOKEN is not configured on the server.'
    });
  }

  return next();
});

// ─── Structured Execution Logger ─────────────────────────────────────────────
function logExecutionEvent({
  requestId,
  executionMode = 'live',
  model = MODEL,
  generatedDax = null,
  mcpToolName = null,
  mcpStatus = 'n/a',
  daxExecutionMs = null,
  rowCount = null,
  error = null
}) {
  const entry = {
    requestId: requestId || crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    executionMode,
    model,
    generatedDax: generatedDax ? String(generatedDax).slice(0, 2000) : null,
    mcpToolName,
    mcpStatus,
    daxExecutionMs,
    rowCount,
    error: error ? String(error) : null
  };
  console.log(`[AUDIT_LOG] ${JSON.stringify(entry)}`);
  return entry;
}

const PORT = process.env.PORT || 3001;
const LOCAL_MCP_PATH = path.join(__dirname, 'mcp-server', 'powerbi-modeling-mcp.exe');
const DOWNLOADS_MCP_PATH = 'C:\\Users\\harsh\\Downloads\\analysis-services.powerbi-modeling-mcp-0.1.9@win32-x64\\extension\\server\\powerbi-modeling-mcp.exe';
const MCP_PATH = fs.existsSync(LOCAL_MCP_PATH) ? LOCAL_MCP_PATH : DOWNLOADS_MCP_PATH;

// ─── Phase A: Configurable Power BI Readiness & MCP Settings ─────────────────
const POWERBI_READY_RETRY_INTERVAL_MS = Math.max(200, parseInt(process.env.POWERBI_READY_RETRY_INTERVAL_MS || '1500', 10) || 1500);
const POWERBI_READY_TIMEOUT_MS = Math.max(1000, parseInt(process.env.POWERBI_READY_TIMEOUT_MS || '25000', 10) || 25000);
const POWERBI_READY_MAX_ATTEMPTS = Math.max(1, parseInt(process.env.POWERBI_READY_MAX_ATTEMPTS || '10', 10) || 10);
const MCP_REQUEST_TIMEOUT_MS = Math.max(1000, parseInt(process.env.MCP_REQUEST_TIMEOUT_MS || '30000', 10) || 30000);

function logConnectionEvent({
  connectionAttemptId,
  port = null,
  attemptNumber = 1,
  tcpStatus = 'unknown',
  mcpReadinessStatus = 'unknown',
  durationMs = 0,
  timeout = false,
  recoveryStatus = 'initial',
  error = null
}) {
  const entry = {
    connectionAttemptId: connectionAttemptId || crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    port,
    attemptNumber,
    tcpStatus,
    mcpReadinessStatus,
    durationMs,
    timeout,
    recoveryStatus,
    error: error ? String(error) : null
  };
  console.log(`[CONN_LOG] ${JSON.stringify(entry)}`);
  return entry;
}

// ─── Google Gemini Client Configuration ──────────────────────────────────────
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();

const openai = GEMINI_API_KEY ? new OpenAI({
  apiKey: GEMINI_API_KEY,
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/'
}) : null;

// ─── Schema Cache (Model-Scoped) ─────────────────────────────────────────────
const schemaCacheBySource = new Map();
let schemaCache = null;
let schemaCacheTime = 0;
const SCHEMA_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function invalidateSchemaCache(dataSource = null) {
  schemaCache = null;
  schemaCacheTime = 0;
  if (dataSource) {
    schemaCacheBySource.delete(dataSource);
  } else {
    schemaCacheBySource.clear();
  }
}

// ─── MCP Bridge ─────────────────────────────────────────────────────────────
class McpBridge {
  constructor() {
    this.child = null;
    this.buffer = '';
    this.callbacks = new Map();
    this.requestId = 0;
    this.activeConnection = null;
    this.connectedDataSource = null;
    this.queue = [];
    this.isProcessing = false;
    this.isStarting = false;
    this.restartTimer = null;
    this.generation = 0;
    this.startServer();
  }

  startServer() {
    if (this.isStarting) return;
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return;
    }

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    this.isStarting = true;
    this.generation += 1;
    const currentGen = this.generation;
    this.buffer = '';

    console.log(`Spawning MCP server (gen ${currentGen}): ${MCP_PATH}`);
    const child = spawn(MCP_PATH, ['--start']);
    this.child = child;
    this.isStarting = false;

    child.stdout.on('data', (data) => {
      if (this.generation !== currentGen) return;
      this.buffer += data.toString();
      this.processBuffer();
    });

    child.stderr.on('data', (data) => {
      if (this.generation !== currentGen) return;
      console.error('[MCP Server Error]:', data.toString().trim());
    });

    child.on('error', (err) => {
      if (this.generation !== currentGen) return;
      console.error('[MCP Process Error]:', err);
    });

    child.on('close', (code) => {
      if (this.generation !== currentGen) return;
      console.log(`MCP server (gen ${currentGen}) closed with code ${code}. Scheduling restart...`);
      this.child = null;
      this.activeConnection = null;
      this.connectedDataSource = null;
      schemaCache = null;

      // Reject any in-flight callbacks belonging to the dead process
      for (const [id, cb] of this.callbacks.entries()) {
        clearTimeout(cb.timer);
        cb.reject(new Error(`MCP server exited unexpectedly (code ${code})`));
        this.callbacks.delete(id);
      }

      if (!this.restartTimer) {
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          this.startServer();
        }, 1500);
      }
    });
  }

  restartUnresponsiveProcess(reason) {
    console.warn(`[MCP Lifecycle] Restarting unresponsive MCP process: ${reason}`);
    this.activeConnection = null;
    this.connectedDataSource = null;
    schemaCache = null;

    const oldChild = this.child;
    this.generation += 1;
    this.child = null;
    this.buffer = '';

    for (const [id, cb] of this.callbacks.entries()) {
      clearTimeout(cb.timer);
      cb.reject(new Error(`MCP process restarted: ${reason}`));
      this.callbacks.delete(id);
    }

    if (oldChild && !oldChild.killed) {
      try {
        oldChild.kill('SIGKILL');
      } catch {
        // ignore kill error if already exited
      }
    }

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.startServer();
  }

  processBuffer() {
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() || '';

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const message = JSON.parse(line.trim());
        if (message.id !== undefined && this.callbacks.has(message.id)) {
          const cb = this.callbacks.get(message.id);
          clearTimeout(cb.timer);
          this.callbacks.delete(message.id);
          if (message.error) cb.reject(message.error);
          else cb.resolve(message.result);
        }
      } catch {
        // Ignore non-JSON stdout noise
      }
    }
  }

  callTool(toolName, args = {}, timeoutMs = MCP_REQUEST_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      this.queue.push({ toolName, args, timeoutMs, resolve, reject });
      this.processQueue();
    });
  }

  async processQueue() {
    if (this.isProcessing || this.queue.length === 0) return;
    this.isProcessing = true;

    const { toolName, args, timeoutMs, resolve, reject } = this.queue.shift();

    try {
      if (!this.child || !this.child.stdin || !this.child.stdin.writable) {
        this.startServer();
        // Wait briefly for child stdio to become ready
        await new Promise(r => setTimeout(r, 400));
      }

      if (!this.child || !this.child.stdin || !this.child.stdin.writable) {
        throw new Error('MCP stdio process is not writable');
      }

      this.requestId++;
      const id = this.requestId;
      const effectiveTimeout = Math.max(500, timeoutMs || MCP_REQUEST_TIMEOUT_MS);

      const responsePromise = new Promise((res, rej) => {
        const timer = setTimeout(() => {
          if (this.callbacks.has(id)) {
            this.callbacks.delete(id);
            const timeoutErr = new Error(`JSON-RPC Request Timeout after ${Math.round(effectiveTimeout / 1000)} seconds`);
            timeoutErr.isTimeout = true;
            rej(timeoutErr);
            // Unstick wedged MCP stdio process so subsequent requests are never permanently blocked
            this.restartUnresponsiveProcess(`Timeout calling ${toolName} (Request ID: ${id})`);
          }
        }, effectiveTimeout);

        this.callbacks.set(id, { resolve: res, reject: rej, timer });
      });

      const request = {
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name: toolName, arguments: args },
        id
      };

      console.log(`[JSON-RPC Outbound]: Calling tool "${toolName}" (Request ID: ${id})`);
      this.child.stdin.write(JSON.stringify(request) + '\n');

      const result = await responsePromise;
      resolve(result);
    } catch (err) {
      reject(err);
    } finally {
      this.isProcessing = false;
      setTimeout(() => this.processQueue(), 5);
    }
  }
}

const bridge = new McpBridge();

// ─── Schema Fetcher (Model-Scoped, Enriched with Expressions & Relationships) ──
async function fetchFullSchema(forceRefresh = false) {
  const now = Date.now();
  const sourceKey = bridge.connectedDataSource || '__default__';
  const cachedEntry = schemaCacheBySource.get(sourceKey);

  if (!forceRefresh && cachedEntry && (now - cachedEntry.cachedAt) < SCHEMA_CACHE_TTL_MS) {
    schemaCache = cachedEntry.schema;
    schemaCacheTime = cachedEntry.cachedAt;
    return cachedEntry.schema;
  }

  const inFlightMap = fetchFullSchema._inFlightBySource || (fetchFullSchema._inFlightBySource = new Map());
  if (!forceRefresh && inFlightMap.has(sourceKey)) {
    return inFlightMap.get(sourceKey);
  }

  const fetchPromise = (async () => {

  console.log(`[Schema] Fetching full schema from live model (${sourceKey})...`);
  const schema = { tables: [], measures: [], relationships: [], columnDiscoveryWarnings: [], dataSource: sourceKey };

  try {
    // 1. List all tables (inspect MCP error envelope and response shape explicitly)
    let tablesArray = [];
    try {
      const tablesResult = await bridge.callTool('table_operations', { request: { operation: 'List' } });
      const tablesPayload = parseMcpToolJson(tablesResult, 'table_operations(List)');
      tablesArray = extractTableListItems(tablesPayload, 'table_operations(List)');
    } catch (tblErr) {
      console.error('[Schema] Table discovery failed:', tblErr.message);
      schema.tableDiscoveryError = tblErr.message;
      throw tblErr;
    }

    // 2. For each table, fetch columns (preserve successful tables, record warnings for failures)
    for (const tbl of tablesArray) {
      try {
        const colResult = await bridge.callTool('column_operations', {
          request: { operation: 'List', tableName: tbl.name }
        });
        const colPayload = parseMcpToolJson(colResult, `column_operations(List, ${tbl.name})`);
        const rawCols = extractColumnListItems(colPayload, `column_operations(List, ${tbl.name})`);
        const cols = rawCols.map(c => ({ name: c.name, dataType: c.dataType || 'Text' }));
        schema.tables.push({ name: tbl.name, isHidden: Boolean(tbl.isHidden), columns: cols });
      } catch (colErr) {
        schema.columnDiscoveryWarnings.push({ tableName: tbl.name, error: colErr.message });
        schema.tables.push({ name: tbl.name, isHidden: Boolean(tbl.isHidden), columns: [] });
      }
    }

    // 2b. Fetch INFO.TABLES() once per cold fetchFullSchema execution with explicit state
    let sharedInfoTablesState = { status: 'not_supplied' };
    try {
      const infoTblRes = await executeDax('EVALUATE INFO.TABLES()');
      if (infoTblRes && Array.isArray(infoTblRes.rows)) {
        sharedInfoTablesState = { status: 'success', rows: infoTblRes.rows };
        const hiddenByName = new Map();
        for (const r of infoTblRes.rows) {
          if (r && r.Name) hiddenByName.set(String(r.Name).toLowerCase(), Boolean(r.IsHidden));
        }
        for (const t of schema.tables) {
          if (t && t.name && hiddenByName.has(t.name.toLowerCase())) {
            t.isHidden = hiddenByName.get(t.name.toLowerCase());
          }
        }
      } else {
        const msg = 'INFO.TABLES() returned invalid rows';
        sharedInfoTablesState = { status: 'failed', error: msg };
        schema.infoTablesError = msg;
      }
    } catch (infoErr) {
      sharedInfoTablesState = { status: 'failed', error: infoErr.message };
      schema.infoTablesError = infoErr.message;
      console.warn('[Schema] Shared INFO.TABLES() lookup failed:', infoErr.message);
    }

    // 3. Dynamically discover all explicit measures & metadata (never hardcode tableName: 'All Measures')
    try {
      const measDiscovery = await discoverMeasuresFromModel({
        callToolFn: (t, a) => bridge.callTool(t, a),
        executeDaxFn: executeDax,
        infoTablesRows: sharedInfoTablesState.status === 'success' ? sharedInfoTablesState.rows : null,
        infoTablesState: sharedInfoTablesState
      });
      schema.measures = measDiscovery.measures;
      if (measDiscovery.warnings.length > 0) {
        console.warn('[Schema] Measure discovery warnings:', measDiscovery.warnings.join(' | '));
      }
    } catch (measErr) {
      console.error('[Schema] Measure discovery failed:', measErr.message);
      schema.measures = [];
      schema.measureDiscoveryError = measErr.message;
    }

    // 4. Dynamically discover all relationships & disconnected tables
    try {
      const relDiscovery = await discoverRelationshipsFromModel({
        callToolFn: (t, a, timeoutMs) => bridge.callTool(t, a, timeoutMs),
        executeDaxFn: executeDax,
        tables: schema.tables,
        infoTablesRows: sharedInfoTablesState.status === 'success' ? sharedInfoTablesState.rows : null,
        infoTablesState: sharedInfoTablesState
      });
      schema.relationships = relDiscovery.relationships;
      schema.disconnectedTables = relDiscovery.disconnectedTablesKnown ? relDiscovery.disconnectedUserTables : [];
      schema.relationshipDiscoveryStatus = relDiscovery.status;
      schema.relationshipGraphSummary = buildRelationshipGraph(schema.tables, schema.relationships).getSummary();
      if (relDiscovery.warnings.length > 0) {
        schema.relationshipDiscoveryWarnings = relDiscovery.warnings;
        console.warn('[Schema] Relationship discovery warnings:', relDiscovery.warnings.join(' | '));
      }
    } catch (relErr) {
      console.error('[Schema] Relationship discovery failed:', relErr.message);
      schema.relationships = [];
      schema.disconnectedTables = [];
      schema.relationshipDiscoveryStatus = 'failed';
      schema.relationshipDiscoveryError = relErr.message;
    }

    // 5. Controlled, bounded distinct-value discovery (skips IDs/free-text/high-cardinality, respects budget & concurrency)
    if (typeof discoverBoundedColumnValues === 'function') {
      schema.valueDiscovery = await discoverBoundedColumnValues({
        tables: schema.tables,
        executeDaxFn: executeDax,
        maxDistinctValues: 25,
        maxQueries: 15,
        concurrency: 3,
        queryTimeoutMs: 2500
      });
    }

    // 6. Dynamically discover date intelligence readiness metadata (reusing sharedInfoTablesState)
    try {
      schema.dateIntelligence = await discoverDateIntelligenceMetadata({
        tables: schema.tables,
        relationships: schema.relationships,
        measures: schema.measures,
        executeDaxFn: executeDax,
        infoTablesRows: sharedInfoTablesState.status === 'success' ? sharedInfoTablesState.rows : null,
        infoTablesState: sharedInfoTablesState
      });
      if (schema.columnDiscoveryWarnings.length > 0 && schema.dateIntelligence.status === 'complete') {
        schema.dateIntelligence.status = 'partial';
        schema.dateIntelligence.warnings.push('Column discovery had partial warnings; date column list may be incomplete.');
      }
    } catch (dateErr) {
      console.warn('[Schema] Date intelligence discovery warning:', dateErr.message);
      schema.dateIntelligence = {
        status: 'failed',
        error: dateErr.message,
        candidateDateColumns: [],
        calendarTables: [],
        dateRelationships: [],
        dateRelevantMeasures: [],
        warnings: [dateErr.message]
      };
      schema.dateDiscoveryError = dateErr.message;
    }

    schemaCacheBySource.set(sourceKey, { schema, cachedAt: now });
    schemaCache = schema;
    schemaCacheTime = now;
    console.log(`[Schema] Cached (${sourceKey}): ${schema.tables.length} tables, ${schema.measures.length} measures, ${schema.relationships.length} relationships`);
    return schema;
  } catch (err) {
    console.error('[Schema] Failed to fetch schema:', err.message);
    if (forceRefresh) {
      const refreshErr = new Error(`Fresh schema discovery failed (${sourceKey}): ${err.message}`);
      refreshErr.cause = err;
      throw refreshErr;
    }
    return cachedEntry?.schema || {
      tables: [],
      measures: [],
      relationships: [],
      columnDiscoveryWarnings: schema.columnDiscoveryWarnings || [],
      ...(schema.tableDiscoveryError ? { tableDiscoveryError: schema.tableDiscoveryError } : { tableDiscoveryError: err.message }),
      dataSource: sourceKey
    };
  }
  })();

  if (!forceRefresh) {
    inFlightMap.set(sourceKey, fetchPromise);
  }
  try {
    return await fetchPromise;
  } finally {
    if (!forceRefresh && inFlightMap.get(sourceKey) === fetchPromise) {
      inFlightMap.delete(sourceKey);
    }
  }
}

// ─── DAX Execution Helper ────────────────────────────────────────────────────
async function executeDax(daxQuery) {
  const result = await bridge.callTool('dax_query_operations', {
    request: {
      operation: 'Execute',
      query: daxQuery,
      executionMetricsOnly: false,
      getExecutionMetrics: true
    }
  });

  if (result && result.isError) {
    const errText = result.content?.[0]?.text || 'Unknown MCP DAX execution error';
    throw new Error(errText);
  }

  if (result && result.content && result.content[0]) {
    const rawText = result.content[0].text;
    let payload;
    try {
      payload = JSON.parse(rawText);
    } catch {
      throw new Error(rawText || 'Invalid JSON response from DAX execution');
    }

    if (payload.success === false || payload.error || payload.errorMessage) {
      throw new Error(payload.errorMessage || payload.error || payload.message || 'DAX execution failed');
    }

    const dataObj = payload.data || payload;
    if (dataObj && Array.isArray(dataObj.rows)) {
      // Helper to normalize column names:
      // 1. Strip square brackets: [ColName] -> ColName
      // 2. Strip table prefix: Table[ColName] -> ColName
      // 3. Strip quoted table prefix: 'Table'[ColName] -> ColName
      const cleanKey = (key) => {
        if (typeof key !== 'string') return key;
        let k = key.trim();
        if (k.startsWith('[') && k.endsWith(']')) k = k.slice(1, -1);
        const bracketIdx = k.lastIndexOf('[');
        if (bracketIdx > 0 && k.endsWith(']')) {
          k = k.slice(bracketIdx + 1, -1);
        }
        return k;
      };
      const cleanedRows = dataObj.rows.map(row => {
        const cleaned = {};
        for (const [k, v] of Object.entries(row)) cleaned[cleanKey(k)] = v;
        return cleaned;
      });

      return {
        columns: cleanedRows.length > 0 ? Object.keys(cleanedRows[0]) : [],
        rows: cleanedRows,
        executionTimeMs: payload.executionMetrics?.durationMs ?? 0
      };
    }
  }
  throw new Error('No data returned from DAX execution');
}

// ─── GPT DAX Generator ───────────────────────────────────────────────────────
async function generateDaxWithGPT(question, schema, querySpec = null, daxPlan = null) {
  if (!openai) {
    throw new Error('GEMINI_API_KEY is not configured on the backend server.');
  }
  const systemPrompt = buildSystemPrompt(question, schema, querySpec, daxPlan);

  const userPrompt = `Generate a DAX query to answer this question: "${question}"`;

  console.log('[Gemini] Generating DAX for:', question);

  let response;
  let attempts = 0;
  while (attempts < 3) {
    try {
      attempts++;
      response = await openai.chat.completions.create({
        model: MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.1,
        max_tokens: 8000,
        response_format: { type: 'json_object' }
      });
      break;
    } catch (err) {
      if ((err.status === 429 || String(err.message).includes('429')) && attempts < 3) {
        console.log(`[Gemini] Rate limit hit (429). Retrying attempt ${attempts + 1} after 3s...`);
        await new Promise(r => setTimeout(r, 3000));
      } else if (err.status === 403 || String(err.message).includes('403')) {
        throw new Error(
          `Gemini API permission denied (HTTP 403) for model "${MODEL}". Verify GEMINI_API_KEY in .env is active (not leaked/revoked) and has access to this model.`
        );
      } else {
        throw err;
      }
    }
  }

  const content = response.choices[0].message.content.trim();
  console.log('[GPT] Raw response:', content);

  // Parse JSON response from GPT
  let parsed;
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]);
    } else {
      throw new Error('No JSON object found in GPT response');
    }
  } catch (e) {
    throw new Error(`GPT returned invalid JSON: ${content.substring(0, 200)}`);
  }

  if (
    parsed.status === 'unsupported' ||
    parsed.status === 'clarification_needed' ||
    parsed.clarificationNeeded === true ||
    parsed.dax === null
  ) {
    const isClarification = parsed.status === 'clarification_needed' || parsed.clarificationNeeded === true;
    return {
      status: isClarification ? 'clarification_needed' : 'unsupported',
      outcome: isClarification ? 'CLARIFICATION_REQUIRED' : 'UNSUPPORTED',
      reason: parsed.reason || (isClarification ? 'clarification_needed' : 'unsupported_schema'),
      unsupportedConcepts: Array.isArray(parsed.unsupportedConcepts) ? parsed.unsupportedConcepts : [],
      clarificationNeeded: isClarification,
      dax: '',
      message: parsed.message || parsed.explanation || 'The requested concept is not available in the active semantic model.',
      explanation: parsed.message || parsed.explanation || '',
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : []
    };
  }

  if (!parsed.dax) {
    throw new Error('GPT response missing "dax" field');
  }

  return { 
    status: 'supported',
    dax: parsed.dax.trim(), 
    explanation: parsed.explanation || '', 
    suggestions: parsed.suggestions || []
  };
}

// ─── PBIX Schema Analysis & Simulated Result Generator ────────────────────────
async function generateDaxWithSimulation(question, schema) {
  if (!openai) {
    throw new Error('GEMINI_API_KEY is not configured on the backend server.');
  }
  const userTables = (schema.tables || []).filter(t => 
    !t.name.startsWith('LocalDateTable_') && 
    !t.name.startsWith('DateTableTemplate_')
  );

  const tablesSummary = (userTables.length > 0 ? userTables : schema.tables || []).map(t => {
    const cols = (t.columns || []).map(c => `    [${c.name}] (${c.dataType})`).join('\n');
    return `Table: '${t.name}'\n${cols || '    (no columns)'}`;
  }).join('\n\n');

  const measuresSummary = (schema.measures || []).map(m =>
    `  Measure Name: [${m.name}]\n  Formula/DAX: ${m.expression || 'Calculates ' + m.name}\n  Description: ${m.description || ''}`
  ).join('\n\n');

  const systemPrompt = `You are an expert Power BI DAX AI Analyst analyzing an uploaded Power BI (.pbix) report model.
You formulate mathematically grounded DAX queries, describe the analytical calculation logic, and generate a realistic simulated preview dataset representing the analytical result.

PBIX MODEL SCHEMA:
==================
${tablesSummary}

AVAILABLE MODEL MEASURES:
=========================
${measuresSummary || '  (No pre-built measures found; formulate DAX directly using table columns)'}

CRITICAL RULES:
1. STRICT ADHERENCE: ONLY reference table names, column names, and measures that strictly exist in the PBIX MODEL SCHEMA above.
2. The DAX query must start with EVALUATE or DEFINE.
3. For "columns" and "rows": generate 3 to 8 realistic, consistent preview data rows that would result from executing this DAX query, so charts and tables can be visualized accurately in the frontend.
4. Suggestions: provide 3 intelligent, analytical follow-up questions tailored to this specific model.

OUTPUT FORMAT:
Respond with a single, pure JSON object (no markdown, no backticks):
{
  "dax": "<valid DAX query>",
  "explanation": "<detailed business & calculation explanation>",
  "columns": ["<Col1>", "<Col2>"],
  "rows": [
    { "<Col1>": "Category A", "<Col2>": 12500 }
  ],
  "suggestions": [
    "<follow-up question 1>",
    "<follow-up question 2>",
    "<follow-up question 3>"
  ]
}`;

  const userPrompt = `Answer this analytical question on the .pbix model: "${question}"`;
  console.log('[Gemini PBIX Analysis] Generating grounded DAX & preview for:', question);

  let response;
  let attempts = 0;
  while (attempts < 3) {
    try {
      attempts++;
      response = await openai.chat.completions.create({
        model: MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.1,
        max_tokens: 8000,
        response_format: { type: 'json_object' }
      });
      break;
    } catch (err) {
      if ((err.status === 429 || String(err.message).includes('429')) && attempts < 3) {
        console.log(`[Gemini] Rate limit hit (429). Retrying attempt ${attempts + 1} after 3s...`);
        await new Promise(r => setTimeout(r, 3000));
      } else if (err.status === 403 || String(err.message).includes('403')) {
        throw new Error(
          `Gemini API permission denied (HTTP 403) for model "${MODEL}". Verify GEMINI_API_KEY in .env is active (not leaked/revoked) and has access to this model.`
        );
      } else {
        throw err;
      }
    }
  }

  const content = response.choices[0].message.content.trim();
  let parsed;
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : content);
  } catch (e) {
    throw new Error(`GPT returned invalid JSON: ${content.substring(0, 200)}`);
  }

  return {
    dax: (parsed.dax || '').trim(),
    explanation: parsed.explanation || '',
    suggestions: parsed.suggestions || [],
    columns: Array.isArray(parsed.columns) ? parsed.columns : [],
    rows: Array.isArray(parsed.rows) ? parsed.rows : []
  };
}

// ─── Local Instance Discovery (Supports both Store App and MSI PowerBI) ──────
function checkPortAlive(port) {
  return new Promise((resolve) => {
    const s = net.createConnection({ port, host: '127.0.0.1' }, () => {
      s.destroy();
      resolve(true);
    });
    s.setTimeout(800, () => {
      s.destroy();
      resolve(false);
    });
    s.on('error', () => {
      resolve(false);
    });
  });
}

async function discoverAllLocalInstances() {
  const instances = [];
  const seenPorts = new Set();

  // 1. Try MCP built-in ListLocalInstances first (works for standard MSI installers)
  try {
    const result = await bridge.callTool('connection_operations', {
      request: { operation: 'ListLocalInstances' }
    });
    if (result && result.content && result.content[0]) {
      const payload = JSON.parse(result.content[0].text);
      const mcpInstances = payload.data || payload.instances || payload.localInstances || [];
      for (const inst of mcpInstances) {
        if (inst && inst.port) {
          const p = Number(inst.port);
          seenPorts.add(p);
          instances.push({
            port: p,
            name: inst.name || inst.parentWindowTitle || `Power BI Desktop (Port ${p})`,
            parentWindowTitle: inst.parentWindowTitle || 'Power BI Desktop'
          });
        }
      }
    }
  } catch (e) {
    console.warn('[Discovery] MCP ListLocalInstances check failed:', e.message);
  }

  // 2. Scan Microsoft Store App and classic Desktop AnalysisServicesWorkspaces directories
  const candidateDirs = [
    path.join(process.env.USERPROFILE || '', 'Microsoft', 'Power BI Desktop Store App', 'AnalysisServicesWorkspaces'),
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Power BI Desktop', 'AnalysisServicesWorkspaces'),
    path.join(process.env.LOCALAPPDATA || '', 'Packages', 'Microsoft.MicrosoftPowerBIDesktop_8wekyb3d8bbwe', 'LocalCache', 'Microsoft', 'Power BI Desktop', 'AnalysisServicesWorkspaces')
  ];

  for (const baseDir of candidateDirs) {
    if (!fs.existsSync(baseDir)) continue;
    try {
      const folders = fs.readdirSync(baseDir);
      for (const folder of folders) {
        const portFilePath = path.join(baseDir, folder, 'Data', 'msmdsrv.port.txt');
        if (fs.existsSync(portFilePath)) {
          try {
            const raw = fs.readFileSync(portFilePath);
            const port = parseInt(raw.toString('utf16le').trim(), 10);
            if (port && !isNaN(port) && !seenPorts.has(port)) {
              const isAlive = await checkPortAlive(port);
              if (isAlive) {
                seenPorts.add(port);
                instances.push({
                  port: port,
                  name: `Power BI Desktop (Port ${port})`,
                  parentWindowTitle: 'Power BI Desktop'
                });
              }
            }
          } catch (err) {
            // Ignore unreadable port file
          }
        }
      }
    } catch (dirErr) {
      // Ignore directory read error
    }
  }

  return instances;
}

// ─── Phase A: Model Readiness & Bounded Retry Connection Manager ─────────────
let activeConnectPromise = null;
let lastConnectionState = {
  status: 'disconnected', // 'disconnected' | 'connecting' | 'ready' | 'model_loading' | 'port_unavailable' | 'timeout' | 'failed'
  port: null,
  connectionAttemptId: null,
  lastError: null,
  updatedAt: new Date().toISOString()
};

function setConnectionState(patch) {
  lastConnectionState = {
    ...lastConnectionState,
    ...patch,
    updatedAt: new Date().toISOString()
  };
}

function isTransientInitError(errMsg) {
  const msg = String(errMsg || '').toLowerCase();
  return (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('was lost') ||
    msg.includes('not ready') ||
    msg.includes('initializing') ||
    msg.includes('cannot connect') ||
    msg.includes('connection refused') ||
    msg.includes('econnrefused') ||
    msg.includes('not open') ||
    msg.includes('model is loading') ||
    msg.includes('msolap') ||
    msg.includes('server exited')
  );
}

async function probeModelReadiness(port, probeTimeoutMs = 5000) {
  const tcpOpen = await checkPortAlive(port);
  if (!tcpOpen) {
    return { status: 'port_unavailable', tcpStatus: 'unavailable', error: `TCP port ${port} is not reachable` };
  }

  const ds = `localhost:${port}`;
  try {
    const connResult = await bridge.callTool('connection_operations', {
      request: {
        operation: 'Connect',
        connectionString: `Provider=MSOLAP;Data Source=${ds}`
      }
    }, Math.min(probeTimeoutMs, POWERBI_READY_TIMEOUT_MS));

    let connectionName = null;
    if (connResult && connResult.content && connResult.content[0]) {
      try {
        const connInfo = JSON.parse(connResult.content[0].text);
        if (connResult.isError || connInfo.success === false) {
          throw new Error(connInfo.errorMessage || connInfo.error || connInfo.message || 'Connect returned error');
        }
        const candidateName = connInfo.data || connInfo.connectionName;
        if (candidateName && !String(candidateName).startsWith('Power BI Desktop (Port ')) {
          connectionName = candidateName;
        }
      } catch (parseErr) {
        if (connResult.isError) throw parseErr;
      }
    }

    // Lightweight model readiness probe: list tables to verify Analysis Services model is initialized
    const tblResult = await bridge.callTool('table_operations', {
      request: { operation: 'List' }
    }, Math.min(probeTimeoutMs, 5000));

    if (tblResult && tblResult.isError) {
      const errText = tblResult.content?.[0]?.text || 'table_operations error';
      throw new Error(errText);
    }

    const tblPayload = tblResult?.content?.[0]?.text ? JSON.parse(tblResult.content[0].text) : {};
    if (tblPayload.success === false) {
      throw new Error(tblPayload.errorMessage || tblPayload.error || 'Model tables not ready');
    }

    const tablesArray = tblPayload.data || tblPayload.tables || [];
    if (!Array.isArray(tablesArray) || tablesArray.length === 0) {
      return {
        status: 'model_loading',
        tcpStatus: 'open',
        error: 'Port open and connected, but semantic model has 0 tables (still initializing)'
      };
    }

    // Lightweight DAX execution probe to verify VertiPaq query engine is ready
    const daxProbe = await bridge.callTool('dax_query_operations', {
      request: {
        operation: 'Execute',
        query: 'EVALUATE ROW("__ready", 1)',
        executionMetricsOnly: false,
        getExecutionMetrics: false
      }
    }, Math.min(probeTimeoutMs, 5000));

    if (daxProbe && daxProbe.isError) {
      throw new Error(daxProbe.content?.[0]?.text || 'DAX readiness probe error');
    }
    const daxProbePayload = daxProbe?.content?.[0]?.text ? JSON.parse(daxProbe.content[0].text) : {};
    if (daxProbePayload.success === false || daxProbePayload.error || daxProbePayload.errorMessage) {
      throw new Error(daxProbePayload.errorMessage || daxProbePayload.error || 'DAX readiness probe failed');
    }

    return {
      status: 'ready',
      tcpStatus: 'open',
      connectionName,
      tableCount: tablesArray.length,
      details: connResult
    };
  } catch (err) {
    const errMsg = err?.message || String(err);
    return {
      status: isTransientInitError(errMsg) ? 'model_loading' : 'failed',
      tcpStatus: 'open',
      timeout: Boolean(err?.isTimeout),
      error: errMsg
    };
  }
}

async function connectWithReadinessRetry(port, preferredName = null, { singleAttempt = false } = {}) {
  const numericPort = Number(port);
  if (!numericPort || isNaN(numericPort)) {
    throw new Error(`Invalid Power BI Desktop port: ${port}`);
  }

  // Prevent overlapping connection attempts
  if (activeConnectPromise) {
    return activeConnectPromise;
  }

  const connectionAttemptId = crypto.randomUUID();
  const startTime = Date.now();
  const maxAttempts = singleAttempt ? 1 : POWERBI_READY_MAX_ATTEMPTS;
  const wasRecovering = lastConnectionState.status === 'timeout' || lastConnectionState.status === 'model_loading' || lastConnectionState.status === 'disconnected';

  setConnectionState({
    status: 'connecting',
    port: numericPort,
    connectionAttemptId,
    lastError: null
  });

  activeConnectPromise = (async () => {
    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const elapsedMs = Date.now() - startTime;
        if (elapsedMs >= POWERBI_READY_TIMEOUT_MS) {
          const timeoutErr = `Readiness timeout exceeded (${POWERBI_READY_TIMEOUT_MS}ms) on port ${numericPort}`;
          logConnectionEvent({
            connectionAttemptId,
            port: numericPort,
            attemptNumber: attempt,
            tcpStatus: 'open',
            mcpReadinessStatus: 'timeout',
            durationMs: elapsedMs,
            timeout: true,
            recoveryStatus: 'disconnected_recoverable',
            error: timeoutErr
          });
          bridge.activeConnection = null;
          bridge.connectedDataSource = null;
          schemaCache = null;
          setConnectionState({ status: 'timeout', lastError: timeoutErr });
          return { connected: false, status: 'timeout', connectionAttemptId, error: timeoutErr };
        }

        const remainingMs = Math.max(1000, POWERBI_READY_TIMEOUT_MS - elapsedMs);
        const probe = await probeModelReadiness(numericPort, Math.min(6000, remainingMs));
        const attemptDurationMs = Date.now() - startTime;

        if (probe.status === 'ready') {
          const finalName = preferredName && !preferredName.startsWith('Power BI Desktop (Port ')
            ? preferredName
            : (probe.connectionName || preferredName || `Power BI Desktop (Port ${numericPort})`);
          bridge.activeConnection = finalName;
          bridge.connectedDataSource = `localhost:${numericPort}`;
          invalidateSchemaCache(bridge.connectedDataSource);
          setConnectionState({ status: 'ready', port: numericPort, connectionAttemptId, lastError: null });

          logConnectionEvent({
            connectionAttemptId,
            port: numericPort,
            attemptNumber: attempt,
            tcpStatus: 'open',
            mcpReadinessStatus: 'ready',
            durationMs: attemptDurationMs,
            timeout: false,
            recoveryStatus: (attempt > 1 || wasRecovering) ? 'recovered' : 'initial'
          });

          fetchFullSchema().catch(e => console.error('[Schema warmup error]', e.message));
          return {
            connected: true,
            status: 'ready',
            connectionAttemptId,
            activeConnection: finalName,
            dataSource: `localhost:${numericPort}`,
            tableCount: probe.tableCount,
            details: probe.details
          };
        }

        if (probe.status === 'port_unavailable') {
          logConnectionEvent({
            connectionAttemptId,
            port: numericPort,
            attemptNumber: attempt,
            tcpStatus: 'unavailable',
            mcpReadinessStatus: 'skipped',
            durationMs: attemptDurationMs,
            timeout: false,
            recoveryStatus: 'disconnected_recoverable',
            error: probe.error
          });
          bridge.activeConnection = null;
          bridge.connectedDataSource = null;
          schemaCache = null;
          setConnectionState({ status: 'port_unavailable', lastError: probe.error });
          return { connected: false, status: 'port_unavailable', connectionAttemptId, error: probe.error };
        }

        if (probe.status === 'failed') {
          logConnectionEvent({
            connectionAttemptId,
            port: numericPort,
            attemptNumber: attempt,
            tcpStatus: probe.tcpStatus,
            mcpReadinessStatus: 'failed',
            durationMs: attemptDurationMs,
            timeout: Boolean(probe.timeout),
            recoveryStatus: 'failed',
            error: probe.error
          });
          bridge.activeConnection = null;
          bridge.connectedDataSource = null;
          schemaCache = null;
          setConnectionState({ status: 'failed', lastError: probe.error });
          return { connected: false, status: 'failed', connectionAttemptId, error: probe.error };
        }

        // probe.status === 'model_loading'
        const isLastAttempt = attempt >= maxAttempts;
        logConnectionEvent({
          connectionAttemptId,
          port: numericPort,
          attemptNumber: attempt,
          tcpStatus: 'open',
          mcpReadinessStatus: 'loading',
          durationMs: attemptDurationMs,
          timeout: Boolean(probe.timeout),
          recoveryStatus: isLastAttempt ? 'disconnected_recoverable' : 'retrying',
          error: probe.error
        });

        if (isLastAttempt) {
          bridge.activeConnection = null;
          bridge.connectedDataSource = null;
          schemaCache = null;
          const terminalStatus = singleAttempt ? 'model_loading' : 'timeout';
          setConnectionState({ status: terminalStatus, lastError: probe.error });
          return { connected: false, status: terminalStatus, connectionAttemptId, error: probe.error };
        }

        const sleepMs = Math.min(POWERBI_READY_RETRY_INTERVAL_MS, Math.max(200, POWERBI_READY_TIMEOUT_MS - (Date.now() - startTime)));
        await new Promise(r => setTimeout(r, sleepMs));
      }
    } finally {
      activeConnectPromise = null;
    }
  })();

  return activeConnectPromise;
}

// ─── Express API Routes ──────────────────────────────────────────────────────

app.get('/api/status', async (req, res) => {
  try {
    let instances = [];
    try {
      instances = await discoverAllLocalInstances();
    } catch (e) {
      console.error('[Status check] Failed to list instances:', e.message);
    }

    // Check if currently connected port is still alive
    if (bridge.connectedDataSource) {
      const portMatch = bridge.connectedDataSource.match(/:(\d+)$/);
      const currentPort = portMatch ? parseInt(portMatch[1], 10) : null;
      const isAlive = instances.some(inst => inst.port === currentPort);

      if (!isAlive) {
        console.log(`[Status check] Connected instance on port ${currentPort} is no longer running. Clearing connection.`);
        invalidateSchemaCache(bridge.connectedDataSource);
        bridge.activeConnection = null;
        bridge.connectedDataSource = null;
        setConnectionState({ status: 'disconnected', port: null, lastError: 'Power BI Desktop instance closed' });
      }
    }

    // Auto-connect if not connected:
    // - 1 instance: probe readiness and connect automatically
    // - >1 instances: surface multiple_instances so user picks the intended model
    // - 0 instances: disconnected
    if (!bridge.activeConnection) {
      if (instances.length === 1) {
        const target = instances[0];
        if (!activeConnectPromise) {
          await connectWithReadinessRetry(target.port, target.name, { singleAttempt: true });
        } else {
          await activeConnectPromise.catch(() => {});
        }
      } else if (instances.length > 1) {
        setConnectionState({ status: 'multiple_instances', port: null, lastError: null });
      } else if (lastConnectionState.status !== 'disconnected') {
        setConnectionState({ status: 'disconnected', port: null, lastError: null });
      }
    }

    const isReady = Boolean(
      bridge.activeConnection &&
      bridge.connectedDataSource &&
      lastConnectionState.status === 'ready'
    );

    res.json({
      status: bridge.child ? 'running' : 'stopped',
      connected: isReady,
      modelReady: isReady,
      activeConnection: bridge.activeConnection,
      connectedDataSource: bridge.connectedDataSource,
      readinessStatus: lastConnectionState.status,
      connectionState: lastConnectionState,
      instances,
      serverExecutable: MCP_PATH,
      aiEnabled: !!openai
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/instances', async (req, res) => {
  try {
    const instances = await discoverAllLocalInstances();
    res.json({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            success: true,
            message: `Found ${instances.length} local PowerBI Desktop and Analysis Services instances`,
            operation: 'ListLocalInstances',
            data: instances
          })
        }
      ]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function connectToLocalDataSource(dataSource) {
  const portMatch = String(dataSource).match(/:(\d+)$/) || String(dataSource).match(/^(\d+)$/);
  if (!portMatch) {
    throw new Error(`Invalid local dataSource (expected localhost:<port>): ${dataSource}`);
  }
  const port = parseInt(portMatch[1], 10);
  const res = await connectWithReadinessRetry(port);
  if (!res.connected) {
    const err = new Error(res.error || `Failed to connect to Power BI Desktop on port ${port} (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return res.details;
}

app.post('/api/connect', async (req, res) => {
  const { dataSource, port } = req.body;
  const resolvedSource = dataSource || (port ? `localhost:${port}` : '');
  if (!resolvedSource) return res.status(400).json({ error: 'dataSource or port parameter is required' });

  try {
    const result = await connectToLocalDataSource(resolvedSource);
    res.json({ success: true, activeConnection: bridge.activeConnection, dataSource: resolvedSource, details: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Alias kept for backwards compatibility with older frontend builds
app.post('/api/connect-local', async (req, res) => {
  const { dataSource, port } = req.body;
  const resolvedSource = dataSource || (port ? `localhost:${port}` : '');
  if (!resolvedSource) return res.status(400).json({ error: 'dataSource or port parameter is required' });

  try {
    const result = await connectToLocalDataSource(resolvedSource);
    res.json({ success: true, activeConnection: bridge.activeConnection, dataSource: resolvedSource, details: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/connect-fabric', async (req, res) => {
  const { workspaceName, semanticModelName, workspaceConnection } = req.body;
  const ws = (workspaceConnection || workspaceName || '').trim();
  const model = (semanticModelName || '').trim();

  if (!ws || !model) {
    return res.status(400).json({ error: 'Workspace Connection and Semantic Model Name are required' });
  }

  // Build MSOLAP connection string for Fabric XMLA
  let ds = ws;
  if (!ds.startsWith('powerbi://') && !ds.includes(':')) {
    ds = `powerbi://api.powerbi.com/v1.0/myorg/${ds}`;
  }

  const connStr = `Provider=MSOLAP;Data Source=${ds};Initial Catalog=${model};`;
  console.log(`[Fabric XMLA] Establishing connection to: ${connStr}`);

  try {
    const result = await bridge.callTool('connection_operations', {
      request: { operation: 'Connect', connectionString: connStr }
    });
    parseMcpToolJson(result, 'connection_operations(Connect)');

    bridge.activeConnection = `Fabric: ${model}`;
    bridge.connectedDataSource = ds;
    invalidateSchemaCache(ds);

    const liveSchema = await fetchFullSchema(true);
    if (!liveSchema || !Array.isArray(liveSchema.tables) || liveSchema.tables.length === 0) {
      throw new Error(`Connected to "${model}", but no semantic model tables could be discovered.`);
    }

    return res.json({
      success: true,
      activeConnection: bridge.activeConnection,
      dataSource: ds,
      schemaSummary: {
        tableCount: liveSchema.tables.length,
        measureCount: (liveSchema.measures || []).length,
        relationshipCount: (liveSchema.relationships || []).length
      },
      details: result
    });
  } catch (err) {
    console.warn('[Fabric XMLA Connection/Discovery Failed]:', err.message);
    bridge.activeConnection = null;
    bridge.connectedDataSource = null;
    invalidateSchemaCache(ds);
    return res.status(502).json({
      success: false,
      error: `Fabric XMLA connection or schema discovery failed for "${model}": ${err.message}. Ensure the Power BI Modeling MCP gateway supports XMLA authentication for this workspace.`
    });
  }
});

app.get('/api/tables', async (req, res) => {
  try {
    const result = await bridge.callTool('table_operations', { request: { operation: 'List' } });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/measures', async (req, res) => {
  const { tableName } = req.query;
  try {
    const result = await bridge.callTool('measure_operations', {
      request: { operation: 'List', ...(tableName ? { tableName } : {}) }
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/columns', async (req, res) => {
  const { tableName } = req.query;
  if (!tableName) return res.status(400).json({ error: 'tableName parameter is required' });
  try {
    const result = await bridge.callTool('column_operations', {
      request: { operation: 'List', tableName }
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/schema — Expose full cached schema to the frontend
app.get('/api/schema', async (req, res) => {
  if (!bridge.activeConnection) {
    return res.status(503).json({ error: 'Not connected to any Power BI model' });
  }
  try {
    const schema = await fetchFullSchema();
    res.json(schema);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Phase B: PBIX Model Identity Verification & Launch Helpers ──────────────
function normalizeModelLabel(name) {
  return String(name || '')
    .replace(/^PBIDesktop-/i, '')
    .replace(/-\d+$/, '')
    .replace(/\.(pbix|pbit)$/i, '')
    .replace(/[\s_-]+/g, '')
    .toLowerCase();
}

async function verifyModelIdentity({ expectedFileName = '', expectedTables = [] } = {}) {
  if (!bridge.activeConnection || !bridge.connectedDataSource) {
    return {
      identityStatus: 'unverified',
      connected: false,
      connectedModel: null,
      connectedDataSource: null,
      expectedFileName,
      windowTitleMatch: false,
      tableOverlapRatio: 0,
      matchedTables: [],
      missingTables: expectedTables,
      reason: 'No active Power BI Desktop connection'
    };
  }

  const instances = await discoverAllLocalInstances().catch(() => []);
  const portMatch = bridge.connectedDataSource.match(/:(\d+)$/);
  const currentPort = portMatch ? parseInt(portMatch[1], 10) : null;
  const activeInst = instances.find(i => i.port === currentPort);

  const normExpected = normalizeModelLabel(expectedFileName);
  const candidateLabels = [
    bridge.activeConnection,
    activeInst?.name,
    activeInst?.parentWindowTitle
  ].filter(Boolean);

  const windowTitleMatch = Boolean(
    normExpected &&
    normExpected.length >= 3 &&
    candidateLabels.some(lbl => {
      const normLbl = normalizeModelLabel(lbl);
      return normLbl && normLbl === normExpected;
    })
  );

  const liveSchema = await fetchFullSchema(true);
  const liveTableNames = (liveSchema.tables || [])
    .map(t => t.name)
    .filter(n => n && !n.startsWith('LocalDateTable_') && !n.startsWith('DateTableTemplate_'));
  const liveTableSet = new Set(liveTableNames.map(n => n.toLowerCase()));

  const cleanExpectedTables = (expectedTables || [])
    .map(t => (typeof t === 'string' ? t : t?.name))
    .filter(n => n && !n.startsWith('LocalDateTable_') && !n.startsWith('DateTableTemplate_'));

  const matchedTables = cleanExpectedTables.filter(t => liveTableSet.has(t.toLowerCase()));
  const missingTables = cleanExpectedTables.filter(t => !liveTableSet.has(t.toLowerCase()));
  const tableOverlapRatio = cleanExpectedTables.length > 0
    ? matchedTables.length / cleanExpectedTables.length
    : 0;

  let identityStatus = 'unverified';
  let reason = '';

  if (cleanExpectedTables.length > 0) {
    if (tableOverlapRatio >= 0.7 && windowTitleMatch) {
      identityStatus = 'verified';
      reason = `Verified live model "${bridge.activeConnection}" (${matchedTables.length}/${cleanExpectedTables.length} tables matched, window title matched).`;
    } else if (tableOverlapRatio < 0.4) {
      identityStatus = 'mismatch';
      reason = `Connected model "${bridge.activeConnection}" does not match "${expectedFileName}" (${matchedTables.length}/${cleanExpectedTables.length} tables matched).`;
    } else {
      identityStatus = 'unverified';
      reason = `Unverified model "${bridge.activeConnection}" (${matchedTables.length}/${cleanExpectedTables.length} tables matched, windowTitleMatch=${windowTitleMatch}). Confirm the matching PBIX window is active.`;
    }
  } else {
    identityStatus = 'unverified';
    reason = `Could not verify "${bridge.activeConnection}" against "${expectedFileName}" without extracted table metadata.`;
  }

  return {
    identityStatus,
    connected: true,
    connectedModel: bridge.activeConnection,
    connectedDataSource: bridge.connectedDataSource,
    expectedFileName,
    windowTitleMatch,
    tableOverlapRatio: Number(tableOverlapRatio.toFixed(2)),
    matchedTables,
    missingTables,
    liveTableCount: liveTableNames.length,
    liveMeasureCount: (liveSchema.measures || []).length,
    liveRelationshipCount: (liveSchema.relationships || []).length,
    schema: liveSchema,
    reason
  };
}

async function launchPbixAndConnect(resolvedPath, expectedFileName, expectedTables = []) {
  const beforeInstances = await discoverAllLocalInstances().catch(() => []);
  const beforePorts = new Set(beforeInstances.map(i => i.port));
  const normExpected = normalizeModelLabel(expectedFileName);

  console.log(`[Open-PBIX] Launching Power BI Desktop with: "${path.basename(resolvedPath)}"`);
  const launcher = spawn('explorer.exe', [resolvedPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false
  });
  launcher.unref();

  // Wait up to POWERBI_READY_TIMEOUT_MS for a new or matching Power BI Desktop port
  const deadline = Date.now() + Math.max(20000, POWERBI_READY_TIMEOUT_MS);
  let targetInstance = null;

  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 2000));
    const currentInstances = await discoverAllLocalInstances().catch(() => []);
    // Prefer newly spawned port, or an instance whose title/name matches expectedFileName
    targetInstance =
      currentInstances.find(i => !beforePorts.has(i.port)) ||
      currentInstances.find(i => {
        const lbl = normalizeModelLabel(i.name || i.parentWindowTitle);
        return normExpected && lbl && (lbl.includes(normExpected) || normExpected.includes(lbl));
      });
    if (targetInstance) break;
  }

  if (!targetInstance) {
    return {
      success: false,
      status: 'waiting_desktop_timeout',
      error: `Power BI Desktop did not expose a local Analysis Services port for "${expectedFileName}" within timeout. Verify Power BI Desktop is installed and opened the file.`
    };
  }

  const connRes = await connectWithReadinessRetry(targetInstance.port, expectedFileName);
  if (!connRes.connected) {
    return {
      success: false,
      status: connRes.status || 'connection_failed',
      port: targetInstance.port,
      error: connRes.error || 'Model failed to reach ready state'
    };
  }

  const identity = await verifyModelIdentity({ expectedFileName, expectedTables });
  return {
    success: identity.identityStatus === 'verified',
    status: identity.identityStatus === 'verified' ? 'connected_ready' : identity.identityStatus,
    port: targetInstance.port,
    activeConnection: bridge.activeConnection,
    dataSource: bridge.connectedDataSource,
    identity
  };
}

// POST /api/query — Direct DAX execution (used by frontend DAX console)
app.post('/api/query', async (req, res) => {
  const requestId = crypto.randomUUID();
  const { query, expectedDataSource, connectionType } = req.body;
  if (!query || typeof query !== 'string') {
    return res.status(400).json({ requestId, executionMode: 'live', error: 'DAX query parameter is required' });
  }

  if (!bridge.activeConnection) {
    logExecutionEvent({
      requestId,
      executionMode: 'live',
      model: null,
      generatedDax: query,
      mcpToolName: 'dax_query_operations',
      mcpStatus: 'skipped_disconnected',
      error: 'Not connected to any Power BI model'
    });
    return res.status(503).json({
      requestId,
      executionMode: 'live',
      offline: true,
      error: 'Not connected to any Power BI model. Please connect Power BI Desktop first.'
    });
  }

  if (expectedDataSource && bridge.connectedDataSource !== expectedDataSource) {
    return res.status(409).json({
      requestId,
      executionMode: 'live',
      error: `Model mismatch: expected "${expectedDataSource}", but active model is "${bridge.connectedDataSource}". Re-select or reconnect the target model.`
    });
  }

  try {
    const result = await executeDax(query);
    logExecutionEvent({
      requestId,
      executionMode: 'live',
      model: bridge.activeConnection,
      generatedDax: query,
      mcpToolName: 'dax_query_operations',
      mcpStatus: 'success',
      daxExecutionMs: result.executionTimeMs,
      rowCount: result.rows.length
    });
    res.json({
      requestId,
      connectionType: connectionType || 'local-desktop',
      executionMode: 'live',
      modelIdentity: bridge.activeConnection,
      dataSource: bridge.connectedDataSource,
      columns: result.columns,
      rows: result.rows,
      rowCount: result.rows.length,
      executionTimeMs: result.executionTimeMs
    });
  } catch (err) {
    logExecutionEvent({
      requestId,
      executionMode: 'live',
      model: bridge.activeConnection,
      generatedDax: query,
      mcpToolName: 'dax_query_operations',
      mcpStatus: 'error',
      error: err.message
    });
    res.status(422).json({
      requestId,
      connectionType: connectionType || 'local-desktop',
      executionMode: 'live',
      modelIdentity: bridge.activeConnection,
      executionFailed: true,
      error: err.message
    });
  }
});

// POST /api/pbix/upload-and-open — Accepts uploaded .pbix/.pbit binary, opens in Power BI Desktop, connects & verifies identity
app.post(
  '/api/pbix/upload-and-open',
  express.raw({ type: 'application/octet-stream', limit: '150mb' }),
  async (req, res) => {
    const rawName = String(req.headers['x-pbix-filename'] || 'uploaded_model.pbix');
    const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._\-\s()]/g, '_');
    const ext = path.extname(safeName).toLowerCase();

    if (ext !== '.pbix' && ext !== '.pbit') {
      return res.status(400).json({ error: 'Only .pbix and .pbit files are permitted' });
    }

    if (!Buffer.isBuffer(req.body) || req.body.length < 100) {
      return res.status(400).json({ error: 'Uploaded PBIX file is empty or invalid' });
    }

    let expectedTables = [];
    try {
      const rawTablesHdr = req.headers['x-pbix-tables'];
      if (rawTablesHdr) expectedTables = JSON.parse(String(rawTablesHdr));
    } catch {
      expectedTables = [];
    }

    const tempDir = path.join(os.tmpdir(), 'powerbi-mcp-pbix');
    fs.mkdirSync(tempDir, { recursive: true });

    // Best-effort cleanup of stale (>1h) unlocked temp PBIX files
    try {
      const cutoff = Date.now() - 60 * 60 * 1000;
      for (const entry of fs.readdirSync(tempDir)) {
        const p = path.join(tempDir, entry);
        try {
          if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p);
        } catch {
          // Ignore locked files still open in Power BI Desktop
        }
      }
    } catch {
      // Ignore temp cleanup errors
    }

    const tempFilePath = path.join(tempDir, `${Date.now()}-${safeName}`);

    try {
      fs.writeFileSync(tempFilePath, req.body);
      const outcome = await launchPbixAndConnect(tempFilePath, safeName, expectedTables);
      if (!outcome.success && outcome.status === 'waiting_desktop_timeout') {
        return res.status(504).json(outcome);
      }
      if (!outcome.success && outcome.status === 'connection_failed') {
        return res.status(502).json(outcome);
      }
      return res.json(outcome);
    } catch (err) {
      return res.status(500).json({ success: false, status: 'connection_failed', error: err.message });
    }
  }
);

// POST /api/pbix/verify-identity — Verifies currently connected Power BI model against uploaded PBIX metadata
app.post('/api/pbix/verify-identity', async (req, res) => {
  const { expectedFileName, expectedTables } = req.body || {};
  try {
    const identity = await verifyModelIdentity({
      expectedFileName: expectedFileName || '',
      expectedTables: Array.isArray(expectedTables) ? expectedTables : []
    });
    return res.json(identity);
  } catch (err) {
    return res.status(500).json({ identityStatus: 'unverified', error: err.message });
  }
});

// POST /api/open-pbix — Launches a local Windows .pbix/.pbit file in Power BI Desktop safely
app.post('/api/open-pbix', async (req, res) => {
  const { filePath, expectedTables } = req.body;
  if (!filePath || typeof filePath !== 'string') {
    return res.status(400).json({ error: 'filePath parameter is required' });
  }

  // Prevent shell/control-character injection and restrict to .pbix / .pbit files
  if (/[\r\n\0"&|<>^;`]/.test(filePath)) {
    return res.status(400).json({ error: 'Invalid characters in filePath' });
  }

  const resolvedPath = path.resolve(filePath.trim());
  const ext = path.extname(resolvedPath).toLowerCase();
  if (ext !== '.pbix' && ext !== '.pbit') {
    return res.status(400).json({ error: 'Only .pbix and .pbit files are permitted' });
  }

  if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
    return res.status(404).json({ error: `File not found on system: ${resolvedPath}` });
  }

  try {
    const outcome = await launchPbixAndConnect(
      resolvedPath,
      path.basename(resolvedPath),
      Array.isArray(expectedTables) ? expectedTables : []
    );
    return res.json({
      ...outcome,
      message: outcome.success
        ? `Launched & verified "${path.basename(resolvedPath)}" on ${outcome.dataSource}`
        : (outcome.error || outcome.identity?.reason || `Launched "${path.basename(resolvedPath)}"`)
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/ask — LLM-powered question answering (main AI endpoint)
app.post('/api/ask', async (req, res) => {
  const requestId = crypto.randomUUID();
  const { question, customSchema, requireLive, expectedDataSource, connectionType, clarificationContext } = req.body;
  if (!question || typeof question !== 'string') {
    return res.status(400).json({ requestId, error: 'question parameter is required' });
  }

  const resolvedConnType = connectionType || 'local-desktop';
  const hasLiveConnection = !!bridge.activeConnection;
  const forceLive = requireLive === true || !customSchema;

  // Enforce strict live mode when requested or when no customSchema is supplied
  if (forceLive) {
    if (!hasLiveConnection) {
      logExecutionEvent({
        requestId,
        executionMode: 'live',
        model: MODEL,
        mcpToolName: 'dax_query_operations',
        mcpStatus: 'skipped_disconnected',
        error: 'Not connected to any Power BI Desktop model'
      });
      return res.status(503).json({
        requestId,
        connectionType: resolvedConnType,
        executionMode: 'live',
        error: 'Not connected to any live Power BI model. Please open Power BI Desktop and verify the gateway connection.',
        offline: true
      });
    }

    if (expectedDataSource && bridge.connectedDataSource !== expectedDataSource) {
      return res.status(409).json({
        requestId,
        connectionType: resolvedConnType,
        executionMode: 'live',
        failureType: 'MODEL_IDENTITY_ERROR',
        error: `Model mismatch: expected "${expectedDataSource}", but active model is "${bridge.connectedDataSource}". Refusing to execute against a different model.`
      });
    }

    const schema = await fetchFullSchema();
    if (!schema || !schema.tables || schema.tables.length === 0) {
      logExecutionEvent({
        requestId,
        executionMode: 'live',
        model: MODEL,
        mcpToolName: 'table_operations',
        mcpStatus: 'empty_schema',
        error: 'Schema not yet available'
      });
      return res.status(503).json({
        requestId,
        connectionType: resolvedConnType,
        executionMode: 'live',
        error: 'Semantic model schema not yet available. Please retry in a moment.'
      });
    }

    try {
      const grounded = await executeGroundedAsk({
        question,
        schema,
        generateDaxFn: generateDaxWithGPT,
        executeDaxFn: executeDax,
        clarificationContext: clarificationContext || null,
        modelIdentity: bridge.activeConnection
      });

      if (grounded.blocked) {
        logExecutionEvent({
          requestId,
          executionMode: 'live',
          model: MODEL,
          mcpToolName: 'dax_query_operations',
          mcpStatus: 'blocked_unsupported_schema',
          error: grounded.response.message
        });
        return res.status(200).json({
          requestId,
          connectionType: resolvedConnType,
          executionMode: 'live',
          modelIdentity: bridge.activeConnection,
          dataSource: bridge.connectedDataSource,
          status: grounded.response.status,
          outcome: grounded.response.outcome || (grounded.response.status === 'clarification_needed' ? 'CLARIFICATION_REQUIRED' : 'UNSUPPORTED'),
          failureType: grounded.failureType || (grounded.response.status === 'clarification_needed' ? 'CLARIFICATION_REQUIRED' : 'UNSUPPORTED_REQUEST'),
          reason: grounded.response.reason,
          unsupportedConcepts: grounded.response.unsupportedConcepts,
          clarificationNeeded: Boolean(grounded.response.clarificationNeeded),
          clarificationCancelled: Boolean(grounded.response.clarificationCancelled),
          clarification: grounded.response.clarification || null,
          message: grounded.response.message,
          executionFailed: false,
          dax: '',
          explanation: grounded.response.message,
          suggestions: grounded.response.suggestions || [],
          columns: [],
          rows: [],
          rowCount: 0,
          executionTimeMs: 0
        });
      }

      const { dax, explanation, suggestions } = grounded.response;
      if (grounded.daxFailed) {
        logExecutionEvent({
          requestId,
          executionMode: 'live',
          model: MODEL,
          generatedDax: dax,
          mcpToolName: 'dax_query_operations',
          mcpStatus: 'error',
          error: grounded.error
        });
        return res.status(200).json({
          requestId,
          connectionType: resolvedConnType,
          executionMode: 'live',
          modelIdentity: bridge.activeConnection,
          failureType: grounded.failureType || 'EXECUTION_ERROR',
          executionFailed: true,
          dax,
          explanation,
          suggestions: suggestions || [],
          error: `DAX execution failed: ${grounded.error}`,
          columns: [],
          rows: [],
          rowCount: 0,
          executionTimeMs: 0
        });
      }

      const queryResult = grounded.queryResult;

      logExecutionEvent({
        requestId,
        executionMode: 'live',
        model: MODEL,
        generatedDax: dax,
        mcpToolName: 'dax_query_operations',
        mcpStatus: 'success',
        daxExecutionMs: queryResult.executionTimeMs,
        rowCount: queryResult.rows.length
      });

      return res.json({
        requestId,
        connectionType: resolvedConnType,
        executionMode: 'live',
        modelIdentity: bridge.activeConnection,
        dataSource: bridge.connectedDataSource,
        status: 'supported',
        outcome: 'READY',
        clarificationNeeded: false,
        unsupportedConcepts: [],
        queryUnderstanding: grounded.queryUnderstanding || null,
        daxPlan: grounded.daxPlan || null,
        dax,
        explanation,
        suggestions: suggestions || [],
        columns: queryResult.columns,
        rows: queryResult.rows,
        rowCount: queryResult.rows.length,
        executionTimeMs: queryResult.executionTimeMs
      });
    } catch (err) {
      logExecutionEvent({
        requestId,
        executionMode: 'live',
        model: MODEL,
        mcpToolName: 'dax_query_operations',
        mcpStatus: 'error',
        error: err.message
      });
      return res.status(500).json({
        requestId,
        executionMode: 'live',
        error: err.message
      });
    }
  }

  // Simulated Mode: PBIX / Fabric preview without live Power BI query execution
  if (!customSchema || !customSchema.tables || customSchema.tables.length === 0) {
    return res.status(400).json({
      requestId,
      executionMode: 'simulated',
      error: 'Valid customSchema is required for simulated PBIX/Fabric analysis.'
    });
  }

  try {
    const simResult = await generateDaxWithSimulation(question, customSchema);
    logExecutionEvent({
      requestId,
      executionMode: 'simulated',
      model: MODEL,
      generatedDax: simResult.dax,
      mcpToolName: null,
      mcpStatus: 'simulated_preview',
      daxExecutionMs: 0,
      rowCount: (simResult.rows || []).length
    });
    return res.json({
      requestId,
      executionMode: 'simulated',
      dax: simResult.dax,
      explanation: simResult.explanation,
      suggestions: simResult.suggestions || [],
      columns: simResult.columns || [],
      rows: simResult.rows || [],
      rowCount: (simResult.rows || []).length,
      executionTimeMs: 0,
      isPbixAnalysis: true
    });
  } catch (err) {
    logExecutionEvent({
      requestId,
      executionMode: 'simulated',
      model: MODEL,
      mcpToolName: null,
      mcpStatus: 'error',
      error: err.message
    });
    return res.status(500).json({
      requestId,
      executionMode: 'simulated',
      error: err.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`PowerBI MCP Bridge Server running on http://localhost:${PORT}`);
  const aiProvider = openai
    ? `Google Gemini (${MODEL}) ✓`
    : 'NOT CONFIGURED ✗ (Set GEMINI_API_KEY in .env)';
  console.log(`LLM Provider: ${aiProvider}`);

  // Auto-connect to active local PowerBI instances on start with bounded readiness check
  setTimeout(async () => {
    try {
      console.log('[Auto-Connect] Scanning for active local PowerBI instances...');
      const instances = await discoverAllLocalInstances();
      if (instances.length === 1) {
        const target = instances[0];
        console.log(`[Auto-Connect] Found instance on port ${target.port}. Running readiness check...`);
        const connOutcome = await connectWithReadinessRetry(target.port, target.name);
        if (connOutcome.connected) {
          console.log(`[Auto-Connect] Connected successfully to: ${connOutcome.activeConnection}`);
        } else {
          console.warn(`[Auto-Connect] Instance not ready (${connOutcome.status}): ${connOutcome.error}`);
        }
      } else if (instances.length > 1) {
        console.log(`[Auto-Connect] Found ${instances.length} local PowerBI instances. Waiting for user selection.`);
        setConnectionState({ status: 'multiple_instances', port: null, lastError: null });
      } else {
        console.log('[Auto-Connect] No active local PowerBI instances discovered. Waiting for client to connect.');
      }
    } catch (err) {
      console.error('[Auto-Connect] Failed during startup:', err.message);
    }
  }, 2000);
});
