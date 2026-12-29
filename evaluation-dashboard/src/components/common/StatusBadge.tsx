import React from 'react';

export type StatusTone =
  | 'PASS'
  | 'FAIL'
  | 'NEEDS_REVIEW'
  | 'INCONCLUSIVE'
  | 'INFO'
  | 'UNAVAILABLE';

const TONE_CLASSES: Record<StatusTone, string> = {
  PASS: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  FAIL: 'bg-red-500/10 text-red-400 border-red-500/30',
  NEEDS_REVIEW: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  INCONCLUSIVE: 'bg-slate-500/15 text-slate-300 border-slate-600/40',
  INFO: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
  UNAVAILABLE: 'bg-slate-800/80 text-slate-400 border-slate-700'
};

export const StatusBadge: React.FC<{
  status: string;
  tone?: StatusTone;
}> = ({ status, tone }) => {
  const resolvedTone: StatusTone =
    tone ??
    (status === 'PASS' ||
    status === 'FAIL' ||
    status === 'NEEDS_REVIEW' ||
    status === 'INCONCLUSIVE'
      ? status
      : 'INFO');

  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-medium tracking-tight ${TONE_CLASSES[resolvedTone]}`}
    >
      {status}
    </span>
  );
};
