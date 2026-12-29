import React from 'react';
import { PageHeader } from '@/components/common/PageHeader';

const PIPELINE_STAGES = [
  { step: '1', title: 'Golden Dataset Construction', detail: '95 cases (78 DAX-bearing verified via Gold_final.csv + Phase 2 live MCP, 12 unsupported/ambiguous, 5 conversational).' },
  { step: '2', title: 'Dynamic Schema Discovery', detail: 'Runtime INFO.TABLES(), measure_operations, relationship_operations, date profiling, and bounded value probing.' },
  { step: '3', title: 'Grounded DAX Generation', detail: 'Gemini (gemini-3.5-flash-lite) prompted with frozen Prompt v5 and dynamic schema + measure Scope Notes.' },
  { step: '4', title: 'Object & Intent Validation', detail: 'validateDaxAgainstSchema() and validateIntentToSchemaGrounding() check objects, inline filters, and date context.' },
  { step: '5', title: 'Pre-Execution Safety Gate', detail: 'evaluatePreExecutionGate() + read-only single-pass EVALUATE lexer + model identity & expectedDataSource pinning.' },
  { step: '6', title: 'Live Power BI Execution', detail: 'Single read-only dax_query_operations(Execute) dispatch via powerbi-modeling-mcp.exe with wall-clock timing.' },
  { step: '7', title: 'Semantic Result Comparison', detail: 'Alias-safe column mapping, numeric tolerance (1e-6), strict BLANK vs. 0, canonical group keys, duplicate detection.' },
  { step: '8', title: 'Outcome Classification', detail: 'PASS, FAIL, NEEDS_REVIEW (ambiguous aliases/timezones), and INCONCLUSIVE (runtime/malformed) tracked independently.' }
];

export const Methodology: React.FC = () => (
  <div className="space-y-6">
    <PageHeader
      title="Evaluation Methodology"
      description="Eight-stage verification pipeline separating schema discovery, DAX generation, pre-execution safety, and live semantic result comparison."
      baseline="Frozen v5 + Phase 5 Comparator"
    />

    <section className="rounded-lg border border-[#263247] bg-[#111827] p-5">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
        8-Stage Evaluation Pipeline
      </h2>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PIPELINE_STAGES.map((st) => (
          <div key={st.step} className="rounded-md border border-[#263247] bg-[#172033]/70 p-3.5">
            <div className="font-mono text-xs font-semibold text-cyan-400">Stage 0{st.step}</div>
            <div className="mt-0.5 text-sm font-semibold text-[#F1F5F9]">{st.title}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#94A3B8]">{st.detail}</p>
          </div>
        ))}
      </div>
    </section>

    <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="space-y-2 rounded-lg border border-[#263247] bg-[#111827] p-5 text-xs text-[#94A3B8]">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Semantic Comparator Rules</h3>
        <p><strong className="text-[#F1F5F9]">Shapes:</strong> Supports scalar, single-row, grouped, tabular, and empty (<code className="text-cyan-300">[]</code>) results.</p>
        <p><strong className="text-[#F1F5F9]">Numeric Tolerance:</strong> Absolute and relative tolerance of <code className="text-cyan-300">1e-6</code> without silent rounding.</p>
        <p><strong className="text-[#F1F5F9]">BLANK vs. Zero:</strong> Strictly distinct by default (e.g., <code className="text-cyan-300">GD064</code> returns <code className="text-red-400">FAIL</code> when <code className="text-cyan-300">COALESCE</code> is omitted).</p>
        <p><strong className="text-[#F1F5F9]">Column Mapping:</strong> Explicit map → exact name → unique normalized name → 1-to-1 type match; ambiguous multi-column cases return <code className="text-amber-400">NEEDS_REVIEW</code>.</p>
        <p><strong className="text-[#F1F5F9]">Grouped Keys:</strong> Canonical unordered key matching (ordered when <code className="text-cyan-300">ORDER BY</code> is present) with duplicate-key detection.</p>
      </div>

      <div className="space-y-2 rounded-lg border border-[#263247] bg-[#111827] p-5 text-xs text-[#94A3B8]">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Execution Safety &amp; Provenance</h3>
        <p><strong className="text-[#F1F5F9]">Model Identity:</strong> <code className="text-cyan-300">verifyModelIdentity()</code> requires <code className="text-cyan-300">tableOverlapRatio &gt;= 0.7</code> and window title match.</p>
        <p><strong className="text-[#F1F5F9]">Data-Source Pinning:</strong> Rejects execution (<code className="text-red-400">HTTP 409</code>) if active port mismatches <code className="text-cyan-300">expectedDataSource</code>.</p>
        <p><strong className="text-[#F1F5F9]">Read-Only Lexer:</strong> Single-pass DAX scanner enforces exactly one <code className="text-cyan-300">EVALUATE</code> statement and blocks DDL/TMSL/mutation keywords.</p>
        <p><strong className="text-[#F1F5F9]">Provenance:</strong> Distinguishes <code className="text-emerald-400">INDEPENDENTLY_VERIFIED</code> (CSV + Phase 2 live cross-check) from <code className="text-amber-400">REFERENCE_DAX_DERIVED</code> and <code className="text-slate-300">UNVERIFIED</code>.</p>
      </div>
    </section>
  </div>
);
