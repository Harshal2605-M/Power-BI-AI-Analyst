// Dynamic API Gateway configuration
// Uses localhost:3001 when running locally, or Cloudflare tunnel for remote HTTPS deployments
export const LIVE_TUNNEL_URL = 'https://mag-conditional-declared-hepatitis.trycloudflare.com';

export function getApiBaseUrl(): string {
  const saved = typeof window !== 'undefined' ? localStorage.getItem('powerbi_mcp_gateway_url') : null;
  if (saved) return saved;
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return 'http://localhost:3001';
  }
  return LIVE_TUNNEL_URL;
}

export function setApiBaseUrl(url: string): void {
  const clean = url.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    localStorage.setItem('powerbi_mcp_gateway_url', clean);
  }
}

export function clearApiBaseUrl(): void {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('powerbi_mcp_gateway_url');
  }
}

export function getBridgeAuthToken(): string {
  const saved = typeof window !== 'undefined' ? localStorage.getItem('powerbi_mcp_bridge_token') : null;
  return (saved || import.meta.env.VITE_BRIDGE_AUTH_TOKEN || '').trim();
}

export function setBridgeAuthToken(token: string): void {
  if (typeof window !== 'undefined') {
    const clean = token.trim();
    if (clean) {
      localStorage.setItem('powerbi_mcp_bridge_token', clean);
    } else {
      localStorage.removeItem('powerbi_mcp_bridge_token');
    }
  }
}

export function getBridgeHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'Bypass-Tunnel-Reminder': 'true',
    'ngrok-skip-browser-warning': 'true',
    ...extra
  };
  const token = getBridgeAuthToken();
  if (token) {
    headers['x-bridge-token'] = token;
  }
  return headers;
}
