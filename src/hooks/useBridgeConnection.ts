import { useCallback, useEffect, useState } from 'react';
import type React from 'react';
import type { PbixConnectionInfo } from '../components/PbixStudio';
import {
  clearApiBaseUrl,
  getApiBaseUrl,
  getBridgeAuthToken,
  getBridgeHeaders,
  LIVE_TUNNEL_URL,
  setApiBaseUrl,
  setBridgeAuthToken
} from '../config';
import type { PbixParsedData } from '../services/pbixParser';
import type { ConnectionStatus, LocalInstance } from '../types/powerbi';
import { useSchema } from './useSchema';

export interface GatewayStatusMessage {
  type: 'success' | 'error' | 'loading';
  text: string;
}

export function useBridgeConnection() {
  const [bridgeStatus, setBridgeStatus] = useState<ConnectionStatus>({
    isConnected: false,
    connectionName: 'No Model Connected',
    isOffline: true
  });
  const [pbixData, setPbixData] = useState<PbixParsedData | null>(null);
  const [pbixConnection, setPbixConnection] = useState<PbixConnectionInfo>({ status: 'idle' });
  const [localInstances, setLocalInstances] = useState<LocalInstance[]>([]);
  const [fabricWorkspace, setFabricWorkspace] = useState('');
  const [fabricModel, setFabricModel] = useState('');
  const [fabricConnectionState, setFabricConnectionState] = useState<{
    isConnected: boolean;
    workspace: string;
    model: string;
  } | null>(null);
  const [settingsMode, setSettingsMode] = useState<'fabric' | 'local'>('local');
  const [isConnecting, setIsConnecting] = useState(false);
  const [customGatewayUrl, setCustomGatewayUrl] = useState(getApiBaseUrl());
  const [bridgeToken, setBridgeToken] = useState(getBridgeAuthToken());
  const [gatewayStatusMsg, setGatewayStatusMsg] = useState<GatewayStatusMessage | null>(null);

  const apiFetch = useCallback((path: string, options: RequestInit = {}) => {
    const baseUrl = getApiBaseUrl();
    const extraHeaders = (options.headers as Record<string, string>) || {};
    return fetch(`${baseUrl}${path}`, {
      ...options,
      headers: getBridgeHeaders(extraHeaders)
    });
  }, []);

  const {
    schema,
    liveTables,
    schemaLoading,
    schemaError,
    fetchLiveSchema,
    setExtractedPbixSchema,
    clearSchema
  } = useSchema(apiFetch);

  const handleConnectLocal = useCallback(
    async (port: number, name: string) => {
      setIsConnecting(true);
      try {
        const res = await apiFetch('/api/connect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ port, name })
        });
        if (res.ok) {
          const data = await res.json();
          setBridgeStatus({
            isConnected: true,
            connectionName: data.activeConnection || name,
            isOffline: false,
            connectedDataSource: data.dataSource || `localhost:${port}`,
            readinessStatus: 'ready',
            lastError: null
          });
          setFabricConnectionState(null);
          await fetchLiveSchema();
          return true;
        }
      } catch {
        // ignore transient connect failure
      } finally {
        setIsConnecting(false);
      }
      return false;
    },
    [apiFetch, fetchLiveSchema]
  );

  const fetchLocalInstances = useCallback(
    async (shouldAutoConnect = true) => {
      try {
        const res = await apiFetch('/api/instances');
        if (res.ok) {
          const data = await res.json();
          if (data && data.content && data.content[0]) {
            const payload = JSON.parse(data.content[0].text);
            const rawInstances = (payload.data || payload.localInstances || []) as Array<
              Partial<LocalInstance> & { port: number }
            >;
            const instances: LocalInstance[] = rawInstances.map((inst) => ({
              ...inst,
              port: inst.port,
              name: inst.name || inst.parentWindowTitle || 'Untitled Model'
            }));
            setLocalInstances(instances);

            if (shouldAutoConnect && instances.length === 1 && !isConnecting) {
              const inst = instances[0];
              handleConnectLocal(
                inst.port,
                inst.name || inst.parentWindowTitle || 'Untitled Model'
              );
            }
          }
        }
      } catch {
        setLocalInstances([]);
      }
    },
    [apiFetch, handleConnectLocal, isConnecting]
  );

  const syncBridgeStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/status');
      if (res.ok) {
        const data = await res.json();
        const readinessStatus: string | undefined = data.readinessStatus;
        const readinessOk = readinessStatus ? readinessStatus === 'ready' : true;
        const connected = Boolean((data.connected ?? data.activeConnection) && readinessOk);
        const rawInstances = Array.isArray(data.instances)
          ? (data.instances as Array<Partial<LocalInstance> & { port: number }>)
          : null;

        if (rawInstances) {
          setLocalInstances(
            rawInstances.map((inst) => ({
              ...inst,
              port: inst.port,
              name: inst.name || inst.parentWindowTitle || 'Untitled Model'
            }))
          );
        } else {
          fetchLocalInstances(false);
        }

        if (
          pbixConnection.status === 'connected_ready' &&
          (!connected ||
            (pbixConnection.dataSource &&
              data.connectedDataSource !== pbixConnection.dataSource))
        ) {
          setPbixConnection({
            status: 'connection_failed',
            message:
              'Power BI Desktop connection was lost or switched to a different model. Re-verify or re-open the PBIX.'
          });
        }

        const instanceCount = rawInstances ? rawInstances.length : undefined;

        const derivedName = connected
          ? data.activeConnection || 'Local Model'
          : fabricConnectionState?.isConnected
            ? `Fabric: ${fabricConnectionState.model}`
            : readinessStatus === 'model_loading' || readinessStatus === 'connecting'
              ? 'Loading Power BI Model...'
              : readinessStatus === 'multiple_instances'
                ? `Multiple Instances (${instanceCount ?? 2})`
                : 'No Model Connected';

        setBridgeStatus({
          isConnected: connected || !!fabricConnectionState?.isConnected,
          connectionName: derivedName,
          isOffline: false,
          connectedDataSource: data.connectedDataSource || null,
          readinessStatus,
          instanceCount,
          lastError: data.connectionState?.lastError || null
        });
      } else {
        setBridgeStatus({
          isConnected: !!fabricConnectionState?.isConnected,
          connectionName: fabricConnectionState?.isConnected
            ? `Fabric: ${fabricConnectionState.model}`
            : 'No Model Connected',
          isOffline: true
        });
      }
    } catch {
      setBridgeStatus({
        isConnected: !!fabricConnectionState?.isConnected,
        connectionName: fabricConnectionState?.isConnected
          ? `Fabric: ${fabricConnectionState.model}`
          : 'No Model Connected',
        isOffline: true
      });
    }
  }, [
    apiFetch,
    fabricConnectionState,
    fetchLocalInstances,
    pbixConnection.dataSource,
    pbixConnection.status
  ]);

  const handleSaveGateway = useCallback(
    async (urlToSave?: string) => {
      const targetUrl = (urlToSave !== undefined ? urlToSave : customGatewayUrl)
        .trim()
        .replace(/\/+$/, '');
      if (!targetUrl) return;

      setGatewayStatusMsg({ type: 'loading', text: `Testing connection to ${targetUrl}...` });
      setCustomGatewayUrl(targetUrl);
      setApiBaseUrl(targetUrl);
      setBridgeAuthToken(bridgeToken);

      try {
        const res = await fetch(`${targetUrl}/api/status`, {
          headers: getBridgeHeaders()
        });
        if (res.ok) {
          const data = await res.json();
          setGatewayStatusMsg({
            type: 'success',
            text: `✅ Connected! Active Model: ${data.activeConnection || 'Power BI Instance'}`
          });
          syncBridgeStatus();
        } else {
          setGatewayStatusMsg({
            type: 'error',
            text: `⚠️ Gateway responded with HTTP ${res.status}. Verify server.cjs is running.`
          });
        }
      } catch (err: unknown) {
        const isMixedContent =
          typeof window !== 'undefined' &&
          window.location.protocol === 'https:' &&
          targetUrl.startsWith('http://');
        const msg = err instanceof Error ? err.message : 'Connection refused';
        if (isMixedContent) {
          setGatewayStatusMsg({
            type: 'error',
            text: '❌ Mixed Content Blocked: On HTTPS sites (Vercel), browsers block insecure "http://" links. Use an HTTPS tunnel (Cloudflare/ngrok) or run the frontend locally at http://localhost:5173.'
          });
        } else {
          setGatewayStatusMsg({
            type: 'error',
            text: `❌ Unable to reach gateway at ${targetUrl}: ${msg}. Verify tunnel is running.`
          });
        }
      }
    },
    [bridgeToken, customGatewayUrl, syncBridgeStatus]
  );

  const handleResetGateway = useCallback(() => {
    clearApiBaseUrl();
    const def = LIVE_TUNNEL_URL;
    setCustomGatewayUrl(def);
    handleSaveGateway(def);
  }, [handleSaveGateway]);

  const handleConnectFabric = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!fabricWorkspace.trim() || !fabricModel.trim()) return;
      setIsConnecting(true);
      setGatewayStatusMsg({
        type: 'loading',
        text: `Connecting to Fabric XMLA model "${fabricModel.trim()}"...`
      });

      try {
        const res = await apiFetch('/api/connect-fabric', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceConnection: fabricWorkspace.trim(),
            semanticModelName: fabricModel.trim()
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setFabricConnectionState(null);
          setGatewayStatusMsg({
            type: 'error',
            text: `❌ ${data.error || `Fabric XMLA connection failed (HTTP ${res.status}).`}`
          });
          return;
        }
        setFabricConnectionState({
          isConnected: true,
          workspace: fabricWorkspace.trim(),
          model: fabricModel.trim()
        });
        setBridgeStatus({
          isConnected: true,
          connectionName: data.activeConnection || `Fabric: ${fabricModel.trim()}`,
          isOffline: false
        });
        setGatewayStatusMsg({
          type: 'success',
          text: `✅ Connected to Fabric XMLA model "${fabricModel.trim()}"`
        });
        await fetchLiveSchema();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Fabric XMLA connection failed';
        setGatewayStatusMsg({ type: 'error', text: `❌ ${msg}` });
      } finally {
        setIsConnecting(false);
      }
    },
    [apiFetch, fabricModel, fabricWorkspace, fetchLiveSchema]
  );

  const handleDisconnectFabric = useCallback(() => {
    setFabricConnectionState(null);
    setBridgeStatus((prev) => ({
      ...prev,
      isConnected: false,
      connectionName: 'No Model Connected'
    }));
    clearSchema();
  }, [clearSchema]);

  useEffect(() => {
    if (bridgeStatus.isConnected && (!pbixData || pbixConnection.status === 'connected_ready')) {
      fetchLiveSchema();
    } else if (!pbixData && !fabricConnectionState?.isConnected) {
      clearSchema();
    }
  }, [
    bridgeStatus.isConnected,
    bridgeStatus.connectedDataSource,
    bridgeStatus.connectionName,
    fabricConnectionState,
    pbixData,
    pbixConnection.status,
    fetchLiveSchema,
    clearSchema
  ]);

  useEffect(() => {
    const interval = setInterval(() => {
      syncBridgeStatus();
    }, 4000);
    return () => clearInterval(interval);
  }, [syncBridgeStatus]);

  return {
    bridgeStatus,
    pbixData,
    setPbixData,
    pbixConnection,
    setPbixConnection,
    localInstances,
    schema,
    liveTables,
    schemaLoading,
    schemaError,
    fetchLiveSchema,
    setExtractedPbixSchema,
    fabricWorkspace,
    setFabricWorkspace,
    fabricModel,
    setFabricModel,
    fabricConnectionState,
    settingsMode,
    setSettingsMode,
    isConnecting,
    customGatewayUrl,
    setCustomGatewayUrl,
    bridgeToken,
    setBridgeToken,
    gatewayStatusMsg,
    apiFetch,
    syncBridgeStatus,
    fetchLocalInstances,
    handleConnectLocal,
    handleConnectFabric,
    handleDisconnectFabric,
    handleSaveGateway,
    handleResetGateway
  };
}
