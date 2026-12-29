import React from 'react';
import { StatusBadge, type StatusTone } from '@/components/common/StatusBadge';

export interface KpiCardProps {
  label: string;
  value: string;
  denominator?: string;
  badge?: { text: string; tone: StatusTone };
  note?: string;
  progressPct?: number | null;
  accentColor?: 'cyan' | 'violet' | 'blue' | 'emerald' | 'amber' | 'red' | 'slate';
}

const ACCENT_BAR: Record<NonNullable<KpiCardProps['accentColor']>, string> = {
  cyan: 'bg-cyan-400',
  violet: 'bg-violet-400',
  blue: 'bg-blue-400',
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  red: 'bg-red-400',
  slate: 'bg-slate-400'
};

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  denominator,
  badge,
  note,
  progressPct,
  accentColor = 'cyan'
}) => {
  return (
    <div className="rounded-lg border border-[#263247] bg-[#111827] p-4 transition-colors hover:border-slate-600">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
          {label}
        </span>
        {badge && <StatusBadge status={badge.text} tone={badge.tone} />}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-[#F1F5F9]">
        {value}
      </div>
      {typeof progressPct === 'number' && (
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#172033]">
          <div
            className={`h-full rounded-full ${ACCENT_BAR[accentColor]}`}
            style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
          />
        </div>
      )}
      {denominator && (
        <div className="mt-2 font-mono text-[11px] tabular-nums text-[#94A3B8]">
          {denominator}
        </div>
      )}
      {note && <div className="mt-1.5 text-xs text-[#94A3B8]/90">{note}</div>}
    </div>
  );
};
