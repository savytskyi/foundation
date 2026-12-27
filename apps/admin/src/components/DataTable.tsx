import type { PropsWithChildren } from 'react';

type DataTableProps = PropsWithChildren<{
  label: string;
  columns: string[];
  /** Shown instead of the rows, while loading or when there are none. */
  message?: string | null;
}>;

export function DataTable({ label, columns, message, children }: DataTableProps) {
  return (
    // Focusable, so the keyboard can scroll a table that is wider than the screen.
    <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {message ? (
            <tr>
              <td colSpan={columns.length} className="table__empty">
                {message}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}
