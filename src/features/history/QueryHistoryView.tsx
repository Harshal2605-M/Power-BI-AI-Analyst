import React from 'react';
import { ArrowUpRight, Clock, Code2, History } from 'lucide-react';
import type { ChatMessage } from '../../types/powerbi';

interface QueryHistoryViewProps {
  messages: ChatMessage[];
  onLoadEntry: (msg: ChatMessage) => void;
}

export const QueryHistoryView: React.FC<QueryHistoryViewProps> = ({
  messages,
  onLoadEntry
}) => {
  const executedMessages = messages.filter((m) => m.sender === 'assistant' && (m.dax || m.daxResult));

  return (
    <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          borderBottom: '1px solid var(--glass-border)',
          paddingBottom: '0.9rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <History size={18} style={{ color: 'var(--primary)' }} />
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Session Query History
            </h3>
            <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              Inspect previously generated DAX queries, execution provenance, and row counts from this session.
            </span>
          </div>
        </div>
        <span className="provenance-pill offline">
          {executedMessages.length} Recorded Quer{executedMessages.length === 1 ? 'y' : 'ies'}
        </span>
      </div>

      {executedMessages.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary)' }}>
          <History size={34} style={{ color: 'var(--text-muted)', margin: '0 auto 0.85rem auto' }} />
          <h4 style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
            No Queries Executed in This Session
          </h4>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.45rem', maxWidth: '460px', marginInline: 'auto' }}>
            Run a natural-language question in Analytics Copilot or execute a manual query in the DAX Console to record it here. Persistent cross-session history is planned for a future release.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {[...executedMessages].reverse().map((msg) => {
            const provenance = msg.isManual
              ? 'manual'
              : msg.executionMode === 'simulated'
                ? 'simulated'
                : 'live';
            const provenanceLabel =
              provenance === 'manual'
                ? 'Manual DAX'
                : provenance === 'simulated'
                  ? 'Simulated Preview'
                  : 'Live MCP';

            return (
              <div
                key={msg.id}
                style={{
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--glass-border)',
                  borderRadius: '10px',
                  padding: '1rem 1.15rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                      {msg.question || 'DAX Query'}
                    </span>
                    <span className={`provenance-pill ${provenance}`}>{provenanceLabel}</span>
                    {msg.daxResult && (
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {msg.daxResult.rows.length} rows · {msg.daxResult.executionTimeMs}ms
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Clock size={11} />
                      {msg.timestamp.toLocaleTimeString()}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => onLoadEntry(msg)}
                      style={{ padding: '0.28rem 0.65rem', fontSize: '0.74rem' }}
                    >
                      <span>Open Result</span>
                      <ArrowUpRight size={12} />
                    </button>
                  </div>
                </div>

                {msg.dax && (
                  <pre className="dax-code-block" style={{ borderRadius: '6px', border: '1px solid var(--glass-border)', padding: '0.7rem 0.85rem', fontSize: '0.74rem' }}>
                    <Code2 size={11} style={{ display: 'inline', marginRight: '6px', color: 'var(--primary)' }} />
                    {msg.dax}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
