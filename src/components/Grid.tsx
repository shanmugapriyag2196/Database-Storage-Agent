import { useState } from 'react';
import type { Column, Row } from '../lib/api';

type Props = {
  columns: Column[];
  rows: Row[];
  sort: string;
  dir: 'asc' | 'desc';
  onSort: (columnId: string) => void;
  onEdit: (rowId: string, columnId: string, value: unknown) => void;
  onDeleteRow: (rowId: string) => void;
  onDeleteColumn: (column: Column) => void;
};

function Cell({ column, value, onCommit }: { column: Column; value: unknown; onCommit: (v: unknown) => void }) {
  const [draft, setDraft] = useState<string>(value === null || value === undefined ? '' : String(value));
  const label = column.name;

  if (column.type === 'checkbox') {
    return <input type="checkbox" aria-label={label} checked={value === true} onChange={(e) => onCommit(e.target.checked)} />;
  }
  if (column.type === 'select') {
    return (
      <select aria-label={label} value={typeof value === 'string' ? value : ''} onChange={(e) => onCommit(e.target.value === '' ? null : e.target.value)}>
        <option value=""></option>
        {column.options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }
  const commit = () => {
    const original = value === null || value === undefined ? '' : String(value);
    if (draft === original) return;
    if (draft === '') return onCommit(null);
    if (column.type === 'number') {
      const n = Number(draft);
      if (!Number.isFinite(n)) return setDraft(original);
      return onCommit(n);
    }
    onCommit(draft);
  };
  return (
    <input
      aria-label={label}
      type={column.type === 'date' ? 'date' : column.type === 'number' ? 'number' : 'text'}
      step={column.type === 'number' ? 'any' : undefined}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

export default function Grid({ columns, rows, sort, dir, onSort, onEdit, onDeleteRow, onDeleteColumn }: Props) {
  if (columns.length === 0) return <p className="muted">Add a column to start entering data.</p>;
  return (
    <div className="grid-wrap">
      <table className="grid">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id}>
                <button className="th-btn" onClick={() => onSort(c.id)} title="Sort">
                  {c.name} <span className="muted small">{c.type}</span>
                  {sort === c.id ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}
                </button>
                <button className="x" aria-label={`Delete column ${c.name}`} onClick={() => onDeleteColumn(c)}>
                  ×
                </button>
              </th>
            ))}
            <th className="narrow" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {columns.map((c) => (
                <td key={c.id}>
                  <Cell key={`${r.id}:${JSON.stringify(r.data[c.id])}`} column={c} value={r.data[c.id]} onCommit={(v) => onEdit(r.id, c.id, v)} />
                </td>
              ))}
              <td className="narrow">
                <button className="x" aria-label="Delete row" onClick={() => onDeleteRow(r.id)}>
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="muted pad">No rows yet.</p>}
    </div>
  );
}
