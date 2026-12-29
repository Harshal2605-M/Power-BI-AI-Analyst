import React, { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';

const DAX_KEYWORDS = new Set([
  'EVALUATE',
  'DEFINE',
  'VAR',
  'RETURN',
  'ORDER',
  'BY',
  'ASC',
  'DESC',
  'CALCULATE',
  'CALCULATETABLE',
  'SUMMARIZECOLUMNS',
  'SUMMARIZE',
  'ADDCOLUMNS',
  'SELECTCOLUMNS',
  'FILTER',
  'TOPN',
  'ROW',
  'VALUES',
  'ALL',
  'DISTINCTCOUNT',
  'COUNTROWS',
  'SUM',
  'AVERAGE',
  'MAX',
  'MIN',
  'COALESCE',
  'DATE',
  'YEAR',
  'MONTH',
  'RANKX',
  'SAMEPERIODLASTYEAR',
  'TOTALYTD',
  'PREVIOUSMONTH',
  'DATEADD'
]);

function highlightDaxLine(line: string, lineIdx: number): React.ReactNode {
  const tokenRe = /("(?:[^"]|"")*"|'(?:[^']|'')*'\[[^\]]+\]|'(?:[^']|'')*'|\b[A-Za-z_][A-Za-z0-9_]*\b|\b\d+(?:\.\d+)?\b)/g;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let seg = 0;

  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) {
      parts.push(line.slice(last, m.index));
    }
    const tok = m[0];
    const key = `${lineIdx}-${seg++}`;
    if (tok.startsWith('"')) {
      parts.push(
        <span key={key} className="text-emerald-400">
          {tok}
        </span>
      );
    } else if (tok.startsWith("'")) {
      parts.push(
        <span key={key} className="text-amber-300">
          {tok}
        </span>
      );
    } else if (/^\d/.test(tok)) {
      parts.push(
        <span key={key} className="text-blue-400">
          {tok}
        </span>
      );
    } else if (DAX_KEYWORDS.has(tok.toUpperCase())) {
      parts.push(
        <span key={key} className="font-semibold text-cyan-300">
          {tok}
        </span>
      );
    } else {
      parts.push(tok);
    }
    last = m.index + tok.length;
  }

  if (last < line.length) {
    parts.push(line.slice(last));
  }
  return parts;
}

export const DaxCodeViewer: React.FC<{
  title: string;
  code: string | null | undefined;
  emptyText?: string;
}> = ({ title, code, emptyText = 'Unavailable (not present in source artifact).' }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!code || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="overflow-hidden rounded-lg border border-[#263247] bg-[#080B14]">
      <div className="flex items-center justify-between border-b border-[#263247] bg-[#172033]/70 px-3.5 py-2 text-xs">
        <div className="flex items-center gap-2 font-mono text-[#94A3B8]">
          <Terminal className="h-3.5 w-3.5 text-cyan-400" />
          <span>{title}</span>
        </div>
        {code && (
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded border border-[#263247] bg-[#111827] px-2 py-0.5 text-[11px] text-[#94A3B8] transition-colors hover:border-cyan-500/40 hover:text-[#F1F5F9]"
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        )}
      </div>
      {code ? (
        <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-[#F1F5F9]">
          <code>
            {code.split('\n').map((line, idx) => (
              <div key={idx}>{highlightDaxLine(line, idx)}</div>
            ))}
          </code>
        </pre>
      ) : (
        <div className="p-3.5 text-xs italic text-[#94A3B8]">{emptyText}</div>
      )}
    </div>
  );
};
