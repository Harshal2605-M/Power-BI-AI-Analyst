const http = require('http');
const path = require('path');
const { runPhase1Validation } = require('./validator.cjs');

function createHttpClient(baseUrl = 'http://localhost:3001', authToken = '') {
  const url = new URL(baseUrl);
  function send(method, urlPath, body = null) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const headers = {
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(authToken ? { 'x-bridge-token': authToken } : {})
      };
      const req = http.request(
        {
          hostname: url.hostname,
          port: url.port || 80,
          path: urlPath,
          method,
          headers
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            let json = null;
            try { json = JSON.parse(raw); } catch {}
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json, raw });
          });
        }
      );
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }
  return {
    get: (p) => send('GET', p),
    post: (p, b) => send('POST', p, b)
  };
}

(async () => {
  const baseUrl = process.env.BRIDGE_URL || 'http://localhost:3001';
  const authToken = process.env.BRIDGE_AUTH_TOKEN || '';
  const datasetPath = path.join(__dirname, '..', 'golden_dataset', 'golden_dataset.jsonl');
  const reportsDir = path.join(__dirname, '..', 'reports');

  const client = createHttpClient(baseUrl, authToken);
  const res = await runPhase1Validation({
    client,
    datasetPath,
    reportsDir,
    testUnsupportedViaAsk: true
  });

  if (res.aborted) {
    console.error('PHASE_1_ABORTED:', res.reason);
    process.exit(1);
  }

  console.log('PHASE_1_COMPLETE:', JSON.stringify(res.report.summary, null, 2));
})();
