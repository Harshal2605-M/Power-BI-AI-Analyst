import React from 'react';
import { Search } from 'lucide-react';

export interface FilterOption {
  label: string;
  value: string;
}

export const FilterBar: React.FC<{
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  selects?: Array<{
    label: string;
    value: string;
    options: FilterOption[];
    onChange: (val: string) => void;
  }>;
}> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  selects = []
}) => {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#263247] bg-[#111827] p-3">
      <div className="relative min-w-52 flex-1">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
        <input
          type="text"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full rounded-md border border-[#263247] bg-[#080B14] py-1.5 pl-9 pr-3 text-sm text-[#F1F5F9] placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
        />
      </div>
      {selects.map((sel) => (
        <label key={sel.label} className="flex items-center gap-2 text-xs text-[#94A3B8]">
          <span className="font-medium">{sel.label}:</span>
          <select
            value={sel.value}
            onChange={(e) => sel.onChange(e.target.value)}
            className="rounded-md border border-[#263247] bg-[#080B14] px-2.5 py-1.5 text-sm text-[#F1F5F9] focus:border-cyan-500/60 focus:outline-none"
          >
            {sel.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
};
