import React from 'react';
import { AlertCircle, Cloud, Database, FlaskConical, Link, ShieldCheck, Zap } from 'lucide-react';
import { LIVE_TUNNEL_URL } from '../../config';
import type { GatewayStatusMessage } from '../../hooks/useBridgeConnection';
import type { ConnectionStatus, LocalInstance } from '../../types/powerbi';

interface ConnectionsViewProps {
  settingsMode: 'fabric' | 'local';
  setSettingsMode: (mode: 'fabric' | 'local') => void;
  bridgeStatus: ConnectionStatus;
  isConnecting: boolean;
  fabricWorkspace: string;
  setFabricWorkspace: (val: string) => void;
  fabricModel: string;
  setFabricModel: (val: string) => void;
  fabricConnectionState: { isConnected: boolean; workspace: string; model: string } | null;
  handleConnectFabric: (e: React.FormEvent) => void;
  handleDisconnectFabric: () => void;
  onAskCopilot: () => void;
  customGatewayUrl: string;
  setCustomGatewayUrl: (val: string) => void;
  bridgeToken: string;
  setBridgeToken: (val: string) => void;
  gatewayStatusMsg: GatewayStatusMessage | null;
  handleSaveGateway: (urlToSave?: string) => void;
  handleResetGateway: () => void;
  localInstances: LocalInstance[];
  handleConnectLocal: (port: number, name: string) => void;
}

export const ConnectionsView: React.FC<ConnectionsViewProps> = ({
  settingsMode,
  setSettingsMode,
  bridgeStatus,
  isConnecting,
  fabricWorkspace,
  setFabricWorkspace,
  fabricModel,
  setFabricModel,
  fabricConnectionState,
  handleConnectFabric,
  handleDisconnectFabric,
  onAskCopilot,
  customGatewayUrl,
  setCustomGatewayUrl,
  bridgeToken,
  setBridgeToken,
  gatewayStatusMsg,
  handleSaveGateway,
  handleResetGateway,
  localInstances,
  handleConnectLocal
}) => (
  <div
    className="glass-panel"
    style={{
      padding: 'clamp(1rem, 2vw, 1.75rem)',
      display: 'flex',
      flexDirection: 'column',
      gap: '1.35rem',
      borderColor: bridgeStatus.isConnected ? 'rgba(16, 185, 129, 0.3)' : 'var(--glass-border)'
    }}
  >
    <div className="mode-switcher-container">
      <button
        type="button"
        className="mode-switcher-btn"
        onClick={() => setSettingsMode('local')}
        style={{
          border: settingsMode === 'local' ? '1px solid rgba(34, 211, 238, 0.45)' : '1px solid transparent',
          background: settingsMode === 'local' ? 'rgba(34, 211, 238, 0.1)' : 'transparent',
          color: settingsMode === 'local' ? 'var(--text-primary)' : 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem'
        }}
      >
        <ShieldCheck size={16} style={{ color: 'var(--success)' }} />
        <span>Local Power BI Desktop Bridge</span>
        <span className="provenance-pill live" style={{ fontSize: '0.64rem', padding: '0.1rem 0.45rem' }}>
          Primary Verified
        </span>
      </button>

      <button
        type="button"
        className="mode-switcher-btn"
        onClick={() => setSettingsMode('fabric')}
        style={{
          border: settingsMode === 'fabric' ? '1px solid rgba(139, 92, 246, 0.45)' : '1px solid transparent',
          background: settingsMode === 'fabric' ? 'rgba(139, 92, 246, 0.1)' : 'transparent',
          color: settingsMode === 'fabric' ? 'var(--text-primary)' : 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem'
        }}
      >
        <Cloud size={16} style={{ color: 'var(--secondary)' }} />
        <span>Microsoft Fabric XMLA</span>
        <span className="provenance-pill simulated" style={{ fontSize: '0.64rem', padding: '0.1rem 0.45rem' }}>
          Experimental
        </span>
      </button>
    </div>

    {settingsMode === 'local' ? (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            borderBottom: '1px solid var(--glass-border)',
            paddingBottom: '1rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            <Link size={19} style={{ color: bridgeStatus.isConnected ? 'var(--success)' : 'var(--primary)' }} />
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                {bridgeStatus.isConnected
                  ? `Connected: ${bridgeStatus.connectionName}`
                  : 'Local Power BI Desktop MCP Bridge'}
              </h3>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                Connect directly to local Power BI Desktop Analysis Services instances via Modeling MCP.
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            {bridgeStatus.isConnected ? (
              <span className="provenance-pill live">Verified Live MCP</span>
            ) : bridgeStatus.isOffline ? (
              <span className="provenance-pill offline" style={{ color: 'var(--danger)', borderColor: 'rgba(220, 38, 38, 0.28)', background: 'var(--danger-glow)' }}>
                <AlertCircle size={12} />
                Proxy Offline (Run node server.cjs)
              </span>
            ) : (
              <span className="provenance-pill offline">Ready to Connect</span>
            )}
          </div>
        </div>

        <div
          style={{
            background: 'var(--bg-primary)',
            border: '1px solid var(--glass-border)',
            padding: '1.2rem',
            borderRadius: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.8rem'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <label style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Zap size={14} style={{ color: 'var(--primary)' }} />
              MCP Gateway Endpoint URL
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary" onClick={() => handleSaveGateway(LIVE_TUNNEL_URL)} style={{ fontSize: '0.72rem', padding: '0.25rem 0.6rem' }}>
                Use Tunnel URL
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleResetGateway} style={{ fontSize: '0.72rem', padding: '0.25rem 0.6rem' }}>
                Reset Default
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              type="text"
              className="chat-text-input"
              placeholder="http://localhost:3001 or https://your-tunnel.trycloudflare.com"
              value={customGatewayUrl}
              onChange={(e) => setCustomGatewayUrl(e.target.value)}
              style={{ flex: 2, minWidth: '240px', background: 'var(--bg-secondary)', border: '1px solid var(--glass-border)', borderRadius: '6px', fontSize: '0.8rem', padding: '0.45rem 0.75rem', color: 'var(--text-primary)' }}
            />
            <input
              type="password"
              className="chat-text-input"
              placeholder="Bridge Token (optional for localhost)"
              value={bridgeToken}
              onChange={(e) => setBridgeToken(e.target.value)}
              style={{ flex: 1, minWidth: '180px', background: 'var(--bg-secondary)', border: '1px solid var(--glass-border)', borderRadius: '6px', fontSize: '0.8rem', padding: '0.45rem 0.75rem', color: 'var(--text-primary)' }}
            />
            <button type="button" className="btn btn-primary" onClick={() => handleSaveGateway()} style={{ padding: '0.45rem 1rem', fontSize: '0.8rem', borderRadius: '6px' }}>
              Save &amp; Connect
            </button>
          </div>

          {gatewayStatusMsg && (
            <div
              style={{
                padding: '0.55rem 0.8rem',
                borderRadius: '6px',
                fontSize: '0.78rem',
                background:
                  gatewayStatusMsg.type === 'success'
                    ? 'rgba(16, 185, 129, 0.12)'
                    : gatewayStatusMsg.type === 'error'
                      ? 'rgba(244, 63, 94, 0.12)'
                      : 'rgba(34, 211, 238, 0.12)',
                border:
                  gatewayStatusMsg.type === 'success'
                    ? '1px solid rgba(16, 185, 129, 0.3)'
                    : gatewayStatusMsg.type === 'error'
                      ? '1px solid rgba(244, 63, 94, 0.3)'
                      : '1px solid rgba(34, 211, 238, 0.3)',
                color:
                  gatewayStatusMsg.type === 'success'
                    ? 'var(--success)'
                    : gatewayStatusMsg.type === 'error'
                      ? 'var(--danger)'
                      : 'var(--primary)'
              }}
            >
              {gatewayStatusMsg.text}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h4 style={{ fontSize: '0.92rem', color: 'var(--text-primary)', margin: 0, fontWeight: 700 }}>
              Discovered Local Power BI Desktop Instances
            </h4>
            <span className={`provenance-pill ${!bridgeStatus.isOffline ? 'live' : 'offline'}`}>
              {!bridgeStatus.isOffline ? 'Local Gateway Online' : 'Local Gateway Offline'}
            </span>
          </div>

          {!bridgeStatus.isOffline ? (
            <>
              {!bridgeStatus.isConnected && (bridgeStatus.readinessStatus === 'model_loading' || bridgeStatus.readinessStatus === 'connecting') && (
                <div style={{ background: 'rgba(34, 211, 238, 0.08)', border: '1px solid rgba(34, 211, 238, 0.28)', padding: '0.85rem 1rem', borderRadius: '8px', fontSize: '0.8rem', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>Power BI Desktop detected — waiting for semantic model readiness...</span>
                </div>
              )}
              {!bridgeStatus.isConnected && localInstances.length > 1 && (
                <div style={{ background: 'var(--warning-glow)', border: '1px solid rgba(180, 83, 9, 0.28)', padding: '0.85rem 1rem', borderRadius: '8px', fontSize: '0.8rem', color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span>Multiple Power BI Desktop instances detected ({localInstances.length}). Select the instance you want to connect to below.</span>
                </div>
              )}
              {localInstances.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {localInstances.map((inst) => (
                  <div
                    key={inst.port}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--glass-border)',
                      padding: '0.8rem 1rem',
                      borderRadius: '8px',
                      fontSize: '0.82rem'
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                        {inst.name || 'Untitled Model'}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        localhost:{inst.port}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={isConnecting}
                      onClick={() => handleConnectLocal(inst.port, inst.name || 'Untitled Model')}
                      style={{ padding: '0.35rem 0.85rem', fontSize: '0.76rem', borderRadius: '6px' }}
                    >
                      {isConnecting ? 'Connecting...' : 'Connect'}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', padding: '1rem', borderRadius: '8px', fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={16} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                <span>No open Power BI Desktop instances discovered. Open a .pbix file in Power BI Desktop and click Refresh in the top header.</span>
              </div>
            )}
            </>
          ) : (
            <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', borderRadius: '8px', padding: '1.15rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Start the local MCP bridge with <code style={{ color: 'var(--primary)' }}>node server.cjs</code> to discover and query open Power BI Desktop models.
            </div>
          )}
        </div>
      </div>
    ) : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            borderBottom: '1px solid var(--glass-border)',
            paddingBottom: '1rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: 'rgba(139, 92, 246, 0.14)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid rgba(139, 92, 246, 0.3)'
              }}
            >
              <Cloud size={20} style={{ color: 'var(--secondary)' }} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Microsoft Fabric XMLA Endpoint (Experimental)
              </h3>
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Experimental cloud workspace endpoint configuration. Requires live XMLA backend support to execute queries.
              </p>
            </div>
          </div>
          <span className="provenance-pill simulated">
            <FlaskConical size={12} />
            Experimental
          </span>
        </div>

        {fabricConnectionState?.isConnected && (
          <div
            style={{
              background: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              borderRadius: '10px',
              padding: '1.1rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
              <Zap size={20} style={{ color: 'var(--success)' }} />
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--success)' }}>
                  Connected to Cloud Model: {fabricConnectionState.model}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Workspace: <code>{fabricConnectionState.workspace}</code>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn btn-primary" onClick={onAskCopilot} style={{ fontSize: '0.78rem', padding: '0.4rem 0.85rem' }}>
                Ask Copilot
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleDisconnectFabric} style={{ fontSize: '0.78rem', padding: '0.4rem 0.85rem', color: 'var(--danger)' }}>
                Disconnect
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={handleConnectFabric}
          style={{
            background: 'var(--bg-primary)',
            border: '1px solid var(--glass-border)',
            padding: '1.35rem',
            borderRadius: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.1rem'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Configure Fabric XMLA Endpoint
            </h4>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setFabricWorkspace('powerbi://api.powerbi.com/v1.0/myorg/SalesAnalytics_Production');
                setFabricModel('Global_Sales_Enterprise_Model');
              }}
              style={{ fontSize: '0.72rem', padding: '0.25rem 0.6rem' }}
            >
              Fill Sample Workspace
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-primary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Link size={13} style={{ color: 'var(--primary)' }} />
              Workspace Connection (XMLA Endpoint URL)
            </label>
            <input
              type="text"
              className="chat-text-input"
              placeholder="powerbi://api.powerbi.com/v1.0/myorg/YourWorkspaceName"
              value={fabricWorkspace}
              onChange={(e) => setFabricWorkspace(e.target.value)}
              style={{ background: 'var(--bg-secondary)', border: '1px solid var(--glass-border)', borderRadius: '8px', fontSize: '0.82rem', height: '40px', width: '100%', padding: '0 0.85rem', color: 'var(--text-primary)' }}
              required
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-primary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Database size={13} style={{ color: 'var(--secondary)' }} />
              Semantic Model / Dataset Name
            </label>
            <input
              type="text"
              className="chat-text-input"
              placeholder="e.g. Sales_Analytics_Model"
              value={fabricModel}
              onChange={(e) => setFabricModel(e.target.value)}
              style={{ background: 'var(--bg-secondary)', border: '1px solid var(--glass-border)', borderRadius: '8px', fontSize: '0.82rem', height: '40px', width: '100%', padding: '0 0.85rem', color: 'var(--text-primary)' }}
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={isConnecting || !fabricWorkspace.trim() || !fabricModel.trim()}
            style={{ fontSize: '0.85rem', padding: '0.6rem', width: '100%', height: '42px', borderRadius: '8px' }}
          >
            {isConnecting ? 'Connecting...' : 'Connect to Fabric XMLA (Experimental)'}
          </button>
        </form>
      </div>
    )}
  </div>
);
