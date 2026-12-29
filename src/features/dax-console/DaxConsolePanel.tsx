import React from 'react';
import { Database, Play, Terminal } from 'lucide-react';
import type { ConnectionStatus, SchemaTable } from '../../types/powerbi';

interface DaxConsolePanelProps {
  isExpanded: boolean;
  onToggle: () => void;
  currentDax: string;
  onDaxChange: (val: string) => void;
  onRunCustomDax: () => void;
  bridgeStatus: ConnectionStatus;
  liveTables: SchemaTable[];
  standalone?: boolean;
}

export const DaxConsolePanel: React.FC<DaxConsolePanelProps> = ({
  isExpanded,
  onToggle,
  currentDax,
  onDaxChange,
  onRunCustomDax,
  bridgeStatus,
  liveTables,
  standalone = false
}) => {
  const consoleBody = (
    <div
      className="dev-tools-content"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
        paddingTop: standalone ? 0 : '1.15rem'
      }}
    >
      <div className="glass-panel dax-console-card" style={{ padding: '1.25rem' }}>
        <div className="dax-console-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Terminal size={16} style={{ color: 'var(--secondary)' }} />
            <h3 style={{ fontSize: '0.95rem', margin: 0, color: 'var(--text-primary)' }}>
              Manual DAX Execution Editor
            </h3>
          </div>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Edit or author DAX queries and execute directly against Analysis Services via MCP
          </span>
        </div>

        <div className="dax-editor-container">
          <textarea
            className="dax-code-textarea"
            value={currentDax}
            onChange={(e) => onDaxChange(e.target.value)}
            placeholder="EVALUATE SUMMARIZECOLUMNS( ... )"
          />
          <button type="button" className="dax-run-btn" onClick={onRunCustomDax}>
            <Play size={11} />
            Run Query
          </button>
        </div>
      </div>

      <div className="glass-panel schema-browser" style={{ padding: '1.25rem' }}>
        <div className="schema-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Database size={16} style={{ color: 'var(--primary)' }} />
            <h3 style={{ fontSize: '0.95rem', margin: 0, color: 'var(--text-primary)' }}>
              {bridgeStatus.isConnected ? 'Live Schema Reference' : 'Semantic Schema Reference'}
            </h3>
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            {bridgeStatus.isConnected
              ? `${liveTables.length} Active Tables Discovered via MCP`
              : 'Connect to Power BI to browse schema'}
          </span>
        </div>

        <div className="schema-tables">
          {liveTables.map((tbl) => (
            <div
              key={tbl.name}
              className="schema-table-box"
              style={{ borderColor: 'var(--glass-border)' }}
            >
              <div className="schema-table-title" style={{ color: 'var(--primary)' }}>
                <Database size={12} />
                <span>{tbl.name}</span>
                <span
                  style={{
                    fontSize: '0.62rem',
                    background: 'var(--bg-elevated)',
                    padding: '0.08rem 0.35rem',
                    borderRadius: '4px',
                    marginLeft: 'auto',
                    color: 'var(--text-secondary)'
                  }}
                >
                  {tbl.fields?.length || 0} cols
                </span>
              </div>
              <div className="schema-table-fields" style={{ maxHeight: '200px', overflowY: 'auto' }}>
                {tbl.fields && tbl.fields.length > 0 ? (
                  tbl.fields.map((f) => (
                    <div key={f.name} className="schema-field-item">
                      <span>{f.name}</span>
                      <span className="field-type" style={{ color: 'var(--secondary)' }}>
                        {f.key}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="schema-field-item">
                    <span style={{ color: 'var(--text-muted)' }}>Fields:</span>
                    <span className="field-type" style={{ color: 'var(--primary)' }}>
                      Dynamic
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  if (standalone) {
    return consoleBody;
  }

  return (
    <div className={`dev-tools-accordion ${isExpanded ? 'expanded' : ''}`}>
      <div className="dev-tools-trigger" onClick={onToggle}>
        <h3 style={{ margin: 0, fontSize: '0.84rem' }}>
          <Terminal size={14} style={{ color: 'var(--secondary)' }} />
          Developer DAX Console &amp; Quick Schema Reference
        </h3>
        <span>
          {isExpanded ? 'Collapse Console ▲' : 'Expand Manual DAX Editor ▼'}
        </span>
      </div>
      {isExpanded && consoleBody}
    </div>
  );
};
