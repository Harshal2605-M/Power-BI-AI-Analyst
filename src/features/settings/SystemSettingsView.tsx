import React from 'react';
import { Cable, Lock, Settings, ShieldCheck } from 'lucide-react';
import type { ConnectionStatus } from '../../types/powerbi';

interface SystemSettingsViewProps {
  bridgeStatus: ConnectionStatus;
  customGatewayUrl: string;
  hasBridgeToken: boolean;
  onOpenConnections: () => void;
}

export const SystemSettingsView: React.FC<SystemSettingsViewProps> = ({
  bridgeStatus,
  customGatewayUrl,
  hasBridgeToken,
  onOpenConnections
}) => (
  <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', borderBottom: '1px solid var(--glass-border)', paddingBottom: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <Settings size={19} style={{ color: 'var(--primary)' }} />
        <div>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            System &amp; Execution Policy Settings
          </h3>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Runtime gateway configuration, grounding safety guarantees, and connection diagnostics.
          </span>
        </div>
      </div>

      <button type="button" className="btn btn-primary" onClick={onOpenConnections} style={{ fontSize: '0.78rem', padding: '0.38rem 0.85rem' }}>
        <Cable size={13} />
        <span>Manage Connections</span>
      </button>
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
      <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', borderRadius: '10px', padding: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          <Cable size={15} style={{ color: 'var(--primary)' }} />
          <span>Active Gateway Endpoint</span>
        </div>
        <code style={{ fontSize: '0.76rem', color: 'var(--primary)', wordBreak: 'break-all' }}>
          {customGatewayUrl || 'http://localhost:3001'}
        </code>
        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          Status: {bridgeStatus.isConnected ? `Connected (${bridgeStatus.connectionName})` : bridgeStatus.isOffline ? 'Offline' : 'Standby'}
        </span>
      </div>

      <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', borderRadius: '10px', padding: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          <Lock size={15} style={{ color: 'var(--secondary)' }} />
          <span>Bridge Authentication</span>
        </div>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          {hasBridgeToken ? 'Bearer token configured in browser storage' : 'No custom bridge token set (localhost default)'}
        </span>
        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
          Update token under Connections &amp; Gateway.
        </span>
      </div>

      <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', borderRadius: '10px', padding: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          <ShieldCheck size={15} style={{ color: 'var(--success)' }} />
          <span>Schema Grounding &amp; Model Identity</span>
        </div>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          Pre-execution DAX validation, intent-to-schema grounding, and PBIX model identity verification are enforced by the backend.
        </span>
      </div>
    </div>
  </div>
);
