import React, { useState } from 'react';
import { AlertCircle, Calendar, Database, GitBranch, Layers, Search } from 'lucide-react';
import type { SchemaMetadata, SchemaTable } from '../../types/powerbi';

interface SchemaExplorerViewProps {
  schema: SchemaMetadata | null;
  liveTables: SchemaTable[];
  schemaLoading: boolean;
  schemaError: string | null;
  onRefresh: () => void;
}

export const SchemaExplorerView: React.FC<SchemaExplorerViewProps> = ({
  schema,
  liveTables,
  schemaLoading,
  schemaError,
  onRefresh
}) => {
  const [section, setSection] = useState<'tables' | 'measures' | 'relationships' | 'dates'>('tables');
  const [searchQuery, setSearchQuery] = useState('');

  const measures = schema?.measures ?? [];
  const relationships = schema?.relationships ?? [];
  const disconnectedTables = schema?.disconnectedTables ?? [];
  const dateCols = schema?.dateIntelligence?.candidateDateColumns ?? [];

  const q = searchQuery.trim().toLowerCase();
  const filteredTables = q
    ? liveTables.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          (t.fields ?? []).some((f) => f.name.toLowerCase().includes(q))
      )
    : liveTables;

  const filteredMeasures = q
    ? measures.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          (m.tableName || m.homeTable || '').toLowerCase().includes(q) ||
          (m.expression || '').toLowerCase().includes(q)
      )
    : measures;

  return (
    <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', borderBottom: '1px solid var(--glass-border)', paddingBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <Database size={19} style={{ color: 'var(--primary)' }} />
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
              Semantic Model Schema &amp; Relationships
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              {liveTables.length} Tables · {measures.length} Measures · {relationships.length} Relationships · {dateCols.length} Date Columns
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {(section === 'tables' || section === 'measures') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', borderRadius: '6px', padding: '0.28rem 0.6rem' }}>
              <Search size={13} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder={section === 'tables' ? 'Filter tables or columns...' : 'Filter measures...'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-primary)', fontSize: '0.76rem', outline: 'none', width: '170px' }}
              />
            </div>
          )}

          <button
            type="button"
            className="btn btn-secondary"
            onClick={onRefresh}
            disabled={schemaLoading}
            style={{ fontSize: '0.76rem', padding: '0.35rem 0.75rem' }}
          >
            {schemaLoading ? 'Refreshing...' : 'Refresh Schema'}
          </button>
        </div>
      </div>

      {schemaError && (
        <div style={{ background: 'var(--danger-glow)', border: '1px solid rgba(220, 38, 38, 0.25)', borderRadius: '8px', padding: '0.8rem 1rem', fontSize: '0.8rem', color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertCircle size={16} />
          <span>Schema discovery error: {schemaError}</span>
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="button" className={`btn ${section === 'tables' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setSection('tables')} style={{ fontSize: '0.76rem', padding: '0.36rem 0.75rem' }}>
          <Database size={13} />
          <span>Tables &amp; Columns ({liveTables.length})</span>
        </button>
        <button type="button" className={`btn ${section === 'measures' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setSection('measures')} style={{ fontSize: '0.76rem', padding: '0.36rem 0.75rem' }}>
          <Layers size={13} />
          <span>Explicit Measures ({measures.length})</span>
        </button>
        <button type="button" className={`btn ${section === 'relationships' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setSection('relationships')} style={{ fontSize: '0.76rem', padding: '0.36rem 0.75rem' }}>
          <GitBranch size={13} />
          <span>Relationships ({relationships.length})</span>
        </button>
        <button type="button" className={`btn ${section === 'dates' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setSection('dates')} style={{ fontSize: '0.76rem', padding: '0.36rem 0.75rem' }}>
          <Calendar size={13} />
          <span>Date Intelligence ({dateCols.length})</span>
        </button>
      </div>

      {section === 'tables' && (
        filteredTables.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(270px, 100%), 1fr))', gap: '0.9rem' }}>
            {filteredTables.map((tbl) => (
              <div key={tbl.name} className="schema-table-box" style={{ background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', borderRadius: '8px', padding: '0.95rem' }}>
                <div className="schema-table-title" style={{ display: 'flex', alignItems: 'center', gap: '7px', color: 'var(--primary)', fontWeight: 700, fontSize: '0.86rem', marginBottom: '0.65rem' }}>
                  <Database size={13} />
                  <span>{tbl.name}</span>
                  <span style={{ fontSize: '0.66rem', background: 'var(--bg-elevated)', padding: '0.1rem 0.4rem', borderRadius: '4px', marginLeft: 'auto', color: 'var(--text-secondary)' }}>
                    {tbl.fields?.length || 0} cols
                  </span>
                </div>
                <div className="schema-table-fields" style={{ maxHeight: '220px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {tbl.fields && tbl.fields.length > 0 ? (
                    tbl.fields.map((f) => (
                      <div key={f.name} className="schema-field-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', padding: '0.2rem 0', borderBottom: '1px solid rgba(38, 50, 71, 0.35)' }}>
                        <span style={{ color: 'var(--text-primary)' }}>{f.name}</span>
                        <span className="field-type" style={{ color: 'var(--secondary)', fontSize: '0.68rem', fontFamily: 'var(--font-mono)' }}>{f.key}</span>
                      </div>
                    ))
                  ) : (
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>No column details cached.</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary)' }}>
            <Database size={34} style={{ color: 'var(--text-muted)', margin: '0 auto 0.85rem auto' }} />
            <h4 style={{ margin: 0, color: 'var(--text-primary)' }}>
              {liveTables.length > 0 ? 'No Matching Tables' : 'No Semantic Model Tables Discovered'}
            </h4>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.45rem' }}>
              {liveTables.length > 0
                ? 'Try clearing your search filter.'
                : 'Connect to an active Power BI Desktop model under Connections & Gateway to explore tables and fields.'}
            </p>
          </div>
        )
      )}

      {section === 'measures' && (
        filteredMeasures.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: '0.85rem' }}>
            {filteredMeasures.map((m) => (
              <div key={`${m.tableName || m.homeTable || ''}.${m.name}`} style={{ background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', borderRadius: '8px', padding: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--primary)' }}>[{m.name}]</span>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{m.tableName || m.homeTable || 'Model'}</span>
                </div>
                {m.expression && (
                  <pre className="dax-code-block" style={{ borderRadius: '6px', border: '1px solid var(--glass-border)', padding: '0.55rem 0.7rem', fontSize: '0.72rem' }}>
                    {m.expression}
                  </pre>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {measures.length > 0 ? 'No matching measures.' : 'No explicit measures discovered on the active model.'}
          </div>
        )
      )}

      {section === 'relationships' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {relationships.length > 0 ? (
            <div className="results-table-container">
              <table className="results-table">
                <thead>
                  <tr>
                    <th>From</th>
                    <th>To</th>
                    <th>Cardinality</th>
                    <th>Cross-Filter</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {relationships.map((r, idx) => (
                    <tr key={idx}>
                      <td>{r.fromTable}[{r.fromColumn}]</td>
                      <td>{r.toTable}[{r.toColumn}]</td>
                      <td>{r.cardinality || 'Unknown'}</td>
                      <td>{r.crossFilterDirection || 'Unknown'}</td>
                      <td>
                        <span className={`provenance-pill ${r.isActive === false ? 'simulated' : 'live'}`}>
                          {r.isActive === false ? 'Inactive' : 'Active'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No user relationships discovered.</div>
          )}

          {disconnectedTables.length > 0 && (
            <div style={{ background: 'var(--warning-glow)', border: '1px solid rgba(180, 83, 9, 0.25)', borderRadius: '8px', padding: '0.85rem 1rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--warning)', marginBottom: '0.4rem' }}>
                Disconnected User Tables ({disconnectedTables.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {disconnectedTables.map((t) => (
                  <span key={t} className="clarification-chip">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'dates' && (
        dateCols.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {schema?.dateIntelligence?.status === 'partial' && (
              <div style={{ background: 'var(--warning-glow)', border: '1px solid rgba(180, 83, 9, 0.25)', borderRadius: '8px', padding: '0.7rem 1rem', fontSize: '0.78rem', color: 'var(--warning)' }}>
                Date intelligence discovery was partial; some coverage metrics may be incomplete.
              </div>
            )}
            <div className="results-table-container">
              <table className="results-table">
                <thead>
                  <tr>
                    <th>Table[Column]</th>
                    <th>Role</th>
                    <th>Min Date</th>
                    <th>Max Date</th>
                    <th>Coverage</th>
                    <th>Granularity</th>
                  </tr>
                </thead>
                <tbody>
                  {dateCols.map((d) => (
                    <tr key={`${d.tableName}.${d.columnName}`}>
                      <td>{d.tableName}[{d.columnName}]</td>
                      <td>
                        {d.role || 'date'}
                        {d.dateTableStatus === 'confirmed_marked' ? ' (Confirmed)' : d.dateTableStatus === 'inferred_candidate' ? ' (Candidate)' : ''}
                      </td>
                      <td>{d.minDate || '—'}</td>
                      <td>{d.maxDate || '—'}</td>
                      <td>
                        {d.isEmpty
                          ? 'Empty'
                          : d.yearCount
                            ? `${d.yearCount}y / ${d.distinctDays ?? '—'}d (${d.gapCount ?? 0} gaps)`
                            : '—'}
                      </td>
                      <td>{d.granularity || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {schema?.dateIntelligence?.status === 'failed'
              ? 'Date intelligence discovery failed; availability unknown.'
              : 'No date intelligence metadata discovered.'}
          </div>
        )
      )}
    </div>
  );
};
