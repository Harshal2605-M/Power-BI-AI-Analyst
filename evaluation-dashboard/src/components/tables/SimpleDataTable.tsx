import React from 'react';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

export function SimpleDataTable<T>({
  columns,
  rows,
  rowKey,
  emptyMessage = 'No records available.'
}: {
  columns: Array<TableColumn<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  emptyMessage?: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-[#263247] bg-[#111827] p-6 text-center text-sm text-[#94A3B8]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-[#263247] bg-[#111827]">
      <table className="min-w-full divide-y divide-[#263247] text-sm">
        <thead className="bg-[#172033]">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                className={`px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] ${
                  col.align === 'right' ? 'text-right' : 'text-left'
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#263247]/70">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="transition-colors hover:bg-[#172033]/60">
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`px-4 py-2.5 text-[#F1F5F9] ${
                    col.align === 'right' ? 'text-right tabular-nums' : 'text-left'
                  }`}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
