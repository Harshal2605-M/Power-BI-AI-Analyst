import React, { useState } from 'react';
import { Check, Code2, Copy, Play, Terminal } from 'lucide-react';

interface DaxPresentationCardProps {
  dax: string;
  executionSource: 'live' | 'simulated' | 'manual' | null;
  executionTimeMs?: number;
  isExecuting?: boolean;
  onRunCustomDax: () => void;
  onOpenDaxConsole: () => void;
}

export const DaxPresentationCard: React.FC<DaxPresentationCardProps> = ({
  dax,
  executionSource,
  executionTimeMs,
  isExecuting,
  onRunCustomDax,
  onOpenDaxConsole
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!dax.trim()) return;
    navigator.clipboard.writeText(dax);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const provenanceLabel =
    executionSource === 'live'
      ? 'Executed on Live Power BI (MCP)'
      : executionSource === 'simulated'
        ? 'Simulated Preview (Metadata Only)'
        : executionSource === 'manual'
          ? 'Manual DAX Execution'
          : 'Generated DAX';

  const provenanceClass =
    executionSource === 'live'
      ? 'live'
      : executionSource === 'simulated'
        ? 'simulated'
        : executionSource === 'manual'
          ? 'manual'
          : 'offline';

  return (
    <div className="dax-presentation-card">
      <div className="dax-presentation-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Code2 size={16} style={{ color: 'var(--primary)' }} />
          <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Generated DAX Query
          </span>
          <span className={`provenance-pill ${provenanceClass}`}>{provenanceLabel}</span>
          {typeof executionTimeMs === 'number' && dax.trim() && (
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              {executionTimeMs}ms
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleCopy}
            disabled={!dax.trim()}
            style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
          >
            {copied ? <Check size={12} style={{ color: 'var(--success)' }} /> : <Copy size={12} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={onOpenDaxConsole}
            style={{ padding: '0.28rem 0.65rem', fontSize: '0.74rem' }}
          >
            <Terminal size={12} style={{ color: 'var(--secondary)' }} />
            <span>Edit in Console</span>
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={onRunCustomDax}
            disabled={!dax.trim() || isExecuting}
            style={{ padding: '0.28rem 0.7rem', fontSize: '0.74rem' }}
          >
            <Play size={11} />
            <span>{isExecuting ? 'Running...' : 'Re-run'}</span>
          </button>
        </div>
      </div>

      {dax.trim() ? (
        <pre className="dax-code-block">{dax}</pre>
      ) : (
        <div style={{ padding: '1rem 1.1rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          No DAX query generated yet. Ask a question in the Copilot drawer or write a query in the DAX Console.
        </div>
      )}
    </div>
  );
};
