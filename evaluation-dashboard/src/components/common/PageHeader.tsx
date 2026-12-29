import React from 'react';

export const PageHeader: React.FC<{
  title: string;
  description: string;
  baseline?: string;
  freshness?: string | null;
  actions?: React.ReactNode;
}> = ({ title, description, baseline = 'Prompt v5 (Frozen)', freshness, actions }) => (
  <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[#263247] bg-[#111827] px-5 py-4">
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-lg font-semibold tracking-tight text-[#F1F5F9]">{title}</h1>
        <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-cyan-300">
          {baseline}
        </span>
        {freshness && (
          <span className="rounded border border-[#263247] bg-[#172033] px-2 py-0.5 font-mono text-[11px] text-[#94A3B8]">
            {freshness.slice(0, 19).replace('T', ' ')} UTC
          </span>
        )}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{description}</p>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
