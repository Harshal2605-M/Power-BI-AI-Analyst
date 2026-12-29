import { getApiBaseUrl, getBridgeHeaders } from '../config';

export interface DaxResult {
  columns: string[];
  rows: Record<string, any>[];
  executionTimeMs: number;
  executionMode?: 'live' | 'simulated';
  error?: string;
}

export class DaxEngine {
  public isLiveConnected: boolean = false;
  public activeConnectionName: string = 'No Model Connected';

  public getJoinedRecords(): any[] {
    return [];
  }

  public async syncLiveStatus(): Promise<boolean> {
    try {
      const baseUrl = getApiBaseUrl();
      const res = await fetch(`${baseUrl}/api/status`, {
        headers: getBridgeHeaders({ 'Cache-Control': 'no-cache' })
      });
      if (res.ok) {
        const data = await res.json();
        this.isLiveConnected = !!data.activeConnection;
        this.activeConnectionName = data.activeConnection || 'No Model Connected';
        return true;
      }
    } catch {
      this.isLiveConnected = false;
      this.activeConnectionName = 'No Model Connected';
    }
    return false;
  }

  public async evaluate(
    dax: string,
    options?: { expectedDataSource?: string; connectionType?: string }
  ): Promise<DaxResult> {
    const startTime = performance.now();
    const baseUrl = getApiBaseUrl();
    try {
      const res = await fetch(`${baseUrl}/api/query`, {
        method: 'POST',
        headers: getBridgeHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          query: dax,
          expectedDataSource: options?.expectedDataSource,
          connectionType: options?.connectionType
        })
      });

      const data = await res.json();
      if (!res.ok) {
        return {
          columns: [],
          rows: [],
          executionTimeMs: Math.round(performance.now() - startTime),
          executionMode: data?.executionMode || 'live',
          error: data?.error || `DAX query failed with HTTP ${res.status}`
        };
      }

      const rows = Array.isArray(data.rows) ? data.rows : [];
      const columns = Array.isArray(data.columns)
        ? data.columns
        : (rows.length > 0 ? Object.keys(rows[0]) : []);

      return {
        columns,
        rows,
        executionTimeMs: data.executionTimeMs ?? Math.round(performance.now() - startTime),
        executionMode: data.executionMode || 'live'
      };
    } catch (err: any) {
      return {
        columns: [],
        rows: [],
        executionTimeMs: Math.round(performance.now() - startTime),
        executionMode: 'live',
        error: `Backend gateway unreachable at ${baseUrl}: ${err?.message || 'Failed to fetch'}`
      };
    }
  }
}

export const daxEngine = new DaxEngine();
