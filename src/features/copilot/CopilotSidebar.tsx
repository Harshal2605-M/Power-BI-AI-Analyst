import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, Send, Sparkles } from 'lucide-react';
import type { GroundedQuery } from '../../services/daxGenerator';
import type { ChatMessage, ConnectionStatus } from '../../types/powerbi';
import { resolveClarificationOutcome } from '../clarification/clarificationOutcome';

interface CopilotSidebarProps {
  copilotCollapsed: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  messages: ChatMessage[];
  inputValue: string;
  onInputChange: (val: string) => void;
  onSubmitQuestion: (q: string) => void;
  filterCategory: string;
  onSelectCategory: (cat: string) => void;
  categoriesList: Array<{ id: string; label: string }>;
  filteredSuggestions: GroundedQuery[];
  bridgeStatus: ConnectionStatus;
  isExecuting?: boolean;
  hideFloatingButton?: boolean;
  clarificationError?: string | null;
  onCancelClarification?: () => void;
}

export const CopilotSidebar: React.FC<CopilotSidebarProps> = ({
  copilotCollapsed,
  onExpand,
  onCollapse,
  messages,
  inputValue,
  onInputChange,
  onSubmitQuestion,
  bridgeStatus,
  isExecuting,
  hideFloatingButton = false,
  clarificationError,
  onCancelClarification
}) => {
  const [clarificationInput, setClarificationInput] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const chatHistoryEl = document.querySelector('.chat-history');
    if (chatHistoryEl) {
      chatHistoryEl.scrollTo({
        top: chatHistoryEl.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [messages]);

  return (
    <>
      {copilotCollapsed && !hideFloatingButton && (
        <button
          type="button"
          className="floating-copilot-btn"
          onClick={onExpand}
          title="Open Analytics Copilot"
        >
          <div className="floating-copilot-dot" />
          <Sparkles size={15} />
          <span>Ask Copilot</span>
        </button>
      )}

      <div className={`copilot-sidebar ${copilotCollapsed ? 'collapsed' : ''}`}>
        <div className="copilot-header">
          <div className="copilot-user-info">
            <div className="copilot-avatar">
              <Sparkles size={16} style={{ color: 'var(--bg-dark-forest)' }} />
            </div>
            <div className="copilot-name-group">
              <h3>Analytics Copilot</h3>
              <p>
                <span
                  className="copilot-status-dot"
                  style={{ background: bridgeStatus.isConnected ? 'var(--success)' : 'var(--warning)' }}
                />
                {bridgeStatus.isConnected ? 'Connected via MCP' : 'Bridge offline'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onCollapse}
            style={{ width: '26px', height: '26px', borderRadius: '6px' }}
            title="Collapse Copilot"
          >
            ×
          </button>
        </div>

        <div className="chat-history">
          <div className="message-bubble assistant">
            <div className="message-content">
              Ask any analytical question about your connected Power BI semantic model. I generate schema-grounded DAX, execute via Modeling MCP, and visualize results.
            </div>
          </div>

          {messages.map((msg) => (
            <div key={msg.id} className={`message-bubble ${msg.sender}`}>
              <div className="message-content" style={{ whiteSpace: 'pre-line' }}>
                {msg.text}

                {msg.clarification && (() => {
                  const outcome = resolveClarificationOutcome(msg.clarification);
                  const isUnsupported = outcome === 'UNSUPPORTED';
                  const isLatestMsg = messages[messages.length - 1]?.id === msg.id;
                  return (
                    <div
                      style={{
                        marginTop: '0.65rem',
                        padding: '0.65rem',
                        borderRadius: '8px',
                        background: isUnsupported ? 'rgba(220, 38, 38, 0.08)' : 'rgba(245, 158, 11, 0.08)',
                        border: isUnsupported ? '1px solid rgba(220, 38, 38, 0.28)' : '1px solid rgba(245, 158, 11, 0.28)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.45rem'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: isUnsupported ? 'var(--danger)' : 'var(--warning)'
                          }}
                        >
                          <AlertTriangle size={12} />
                          <span>
                            {isUnsupported
                              ? 'Request Unsupported by Semantic Model'
                              : `Clarification Required${msg.clarification.pendingSlot ? ` · ${msg.clarification.pendingSlot}` : ''}`}
                          </span>
                        </div>
                        {!isUnsupported && isLatestMsg && onCancelClarification && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={onCancelClarification}
                            style={{ fontSize: '0.66rem', padding: '0.15rem 0.45rem' }}
                          >
                            Dismiss
                          </button>
                        )}
                      </div>

                      {!isUnsupported && msg.clarification.originalQuestion && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                          Original request: <strong>{msg.clarification.originalQuestion}</strong>
                        </div>
                      )}

                      {!isUnsupported && msg.clarification.resolvedSlots && Object.keys(msg.clarification.resolvedSlots).length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}>
                          {Object.entries(msg.clarification.resolvedSlots).map(([slot, val]) => (
                            <span key={slot} className="provenance-pill live" style={{ fontSize: '0.65rem' }}>
                              {slot}: {val}
                            </span>
                          ))}
                        </div>
                      )}

                      {msg.clarification.unsupportedConcepts && msg.clarification.unsupportedConcepts.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                          {msg.clarification.unsupportedConcepts.map((c) => (
                            <span key={c} className="clarification-chip" style={{ fontSize: '0.68rem' }}>
                              {c}
                            </span>
                          ))}
                        </div>
                      )}

                      {!isUnsupported && (
                        <>
                          {msg.clarification.options && msg.clarification.options.length > 0 ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                              {msg.clarification.options.map((opt) => (
                                <button
                                  key={`${opt.kind || 'opt'}-${opt.value}`}
                                  type="button"
                                  className="btn btn-primary"
                                  disabled={Boolean(isExecuting)}
                                  onClick={() => onSubmitQuestion(opt.value)}
                                  style={{ fontSize: '0.7rem', padding: '0.25rem 0.55rem' }}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                              No selectable metadata options were returned. Enter a value below or rephrase.
                            </div>
                          )}
                          {isLatestMsg && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const trimmed = clarificationInput.trim();
                                if (!trimmed || isExecuting) return;
                                setClarificationInput('');
                                onSubmitQuestion(trimmed);
                              }}
                              style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}
                            >
                              <input
                                type="text"
                                value={clarificationInput}
                                onChange={(e) => setClarificationInput(e.target.value)}
                                placeholder={isExecuting ? 'Validating...' : 'Type answer...'}
                                disabled={Boolean(isExecuting)}
                                style={{
                                  flex: 1,
                                  padding: '0.28rem 0.5rem',
                                  borderRadius: '6px',
                                  border: '1px solid var(--glass-border)',
                                  background: 'var(--bg-primary)',
                                  color: 'var(--text-primary)',
                                  fontSize: '0.72rem'
                                }}
                              />
                              <button
                                type="submit"
                                className="btn btn-secondary"
                                disabled={!clarificationInput.trim() || Boolean(isExecuting)}
                                style={{ fontSize: '0.7rem', padding: '0.28rem 0.55rem' }}
                              >
                                Continue
                              </button>
                            </form>
                          )}
                          {isLatestMsg && clarificationError && (
                            <div style={{ fontSize: '0.7rem', color: 'var(--danger)', fontWeight: 600 }}>
                              {clarificationError}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()}

                {msg.statusSteps && (
                  <div className="pipeline-stepper">
                    {msg.statusSteps.map((step, idx) => (
                      <div key={idx} className={`pipeline-step ${step.status}`}>
                        <div className="pipeline-step-dot" />
                        <span>
                          {step.name} ({step.status})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {msg.daxResult && (
                <div
                  style={{
                    padding: '0.45rem 0.8rem',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--glass-border)',
                    borderTop: 'none',
                    borderBottomRightRadius: msg.suggestions && msg.suggestions.length > 0 ? '0px' : '8px',
                    borderBottomLeftRadius: msg.suggestions && msg.suggestions.length > 0 ? '0px' : '8px',
                    fontSize: '0.72rem',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <span
                    style={{
                      color:
                        msg.executionMode === 'simulated'
                          ? 'var(--warning)'
                          : msg.isManual
                            ? 'var(--secondary)'
                            : 'var(--success)',
                      fontWeight: 600
                    }}
                  >
                    {msg.isManual
                      ? 'Manual DAX'
                      : msg.executionMode === 'simulated'
                        ? 'Simulated Preview'
                        : 'Live MCP Execution'}
                  </span>
                  <div style={{ display: 'flex', gap: '0.35rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    <Clock size={10} style={{ display: 'inline', alignSelf: 'center' }} />
                    <span>{msg.daxResult?.executionTimeMs || 0}ms</span>
                  </div>
                </div>
              )}

              {msg.suggestions && msg.suggestions.length > 0 && (
                <div
                  style={{
                    padding: '0.55rem 0.8rem',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--glass-border)',
                    borderTop: 'none',
                    borderBottomRightRadius: '8px',
                    borderBottomLeftRadius: '8px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.35rem'
                  }}
                >
                  <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
                    Suggested Follow-ups
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    {msg.suggestions.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onSubmitQuestion(s)}
                        style={{
                          textAlign: 'left',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          padding: '0.32rem 0.55rem',
                          borderRadius: '6px',
                          fontSize: '0.74rem',
                          background: 'rgba(34, 211, 238, 0.08)',
                          border: '1px solid rgba(34, 211, 238, 0.2)',
                          cursor: 'pointer',
                          color: 'var(--primary)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <span style={{ color: 'var(--secondary)' }}>→</span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{s}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>

        <div className="chat-input-panel">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!inputValue.trim() || isExecuting) return;
              onSubmitQuestion(inputValue);
              onInputChange('');
            }}
          >
            <div className="input-container">
              <input
                type="text"
                className="chat-text-input"
                placeholder={isExecuting ? 'Executing query...' : 'Ask a question about your model...'}
                value={inputValue}
                onChange={(e) => onInputChange(e.target.value)}
              />
              <button type="submit" className="chat-send-btn" disabled={!inputValue.trim() || isExecuting}>
                <Send size={14} />
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
};
