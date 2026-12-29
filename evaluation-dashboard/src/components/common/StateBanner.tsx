import React from 'react';
import { AlertCircle, AlertTriangle, Loader2 } from 'lucide-react';

export const LoadingState: React.FC<{ label?: string }> = ({
  label = 'Loading read-only evaluation artifacts...'
}) => (
  <div className="flex items-center gap-3 rounded-lg border border-[#263247] bg-[#111827] p-5 text-sm text-[#94A3B8]">
    <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
    <span>{label}</span>
  </div>
);

export const UnavailableState: React.FC<{ title: string; reason: string }> = ({
  title,
  reason
}) => (
  <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
    <div>
      <p className="font-medium text-amber-300">{title}</p>
      <p className="mt-1 text-xs text-amber-200/80">{reason}</p>
    </div>
  </div>
);

export const ErrorState: React.FC<{ title: string; reason: string }> = ({ title, reason }) => (
  <div className="flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
    <div>
      <p className="font-medium text-red-300">{title}</p>
      <p className="mt-1 text-xs text-red-200/80">{reason}</p>
    </div>
  </div>
);
