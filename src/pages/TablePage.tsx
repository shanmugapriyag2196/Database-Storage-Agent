import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Grid from '../components/Grid';
import { api, ApiError, Column, ColumnType, exportUrl, RowPage, TableInfo } from '../lib/api';
import { planImport } from '../lib/importMap';
import { parseCsv } from '../../shared/csv';

const BATCH = 500;
const MAX_ADD = 10000;

export default function TablePage() {
  const { tableId = '' } = useParams();
  const [table, setTable] = useState<TableInfo | null>(null);
  const [columns, setColumns] = useState<Column[]>([]);
  const [data, setData] = useState<RowPage>({ rows: [], total: 0, page: 1, pageSize: 100 });
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [addCount, setAddCount] = useState(10);
  const [colForm, setColForm] = useState<{ name: string; type: ColumnType; options: string } | null>(null);

  const latest = useRef(0);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong');

  const loadMeta = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([api<TableInfo>(`/api/tables?id=${tableId}`), api<Column[]>(`/api/columns?tableId=${tableId}`)]);
      setTable(t);
      setColumns(c);
    } catch (e) {
      fail(e);
    }
  }, [tableId]);

  const loadRows = useCallback(async () => {
    const params = new URLSearchParams({ tableId, page: String(page) });
    if (search) params.set('q', search);
    if (sort) {
      params.set('sort', sort);
      params.set('dir', dir);
    }
    const mine = ++latest.current;
    try {
      const result = await api<RowPage>(`/api/rows?${params}`);
      if (mine === latest.current) setData(result);
    } catch (e) {
      if (mine === latest.current) fail(e);
    }
  }, [tableId, page, search, sort, dir]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);
  useEffect(() => {
    loadRows();
  }, [loadRows]);

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  async function edit(rowId: string, columnId: string, value: unknown) {
    setError('');
    try {
      const updated = await api<{ id: string; data: Record<string, unknown> }>(`/api/rows?id=${rowId}`, {
        method: 'PATCH',
        body: { data: { [columnId]: value } },
      });
      setData((d) => ({ ...d, rows: d.rows.map((r) => (r.id === rowId ? updated : r)) }));
    } catch (e) {
      fail(e);
      loadRows();
    }
  }

  async function deleteRow(rowId: string) {
    await api(`/api/rows?id=${rowId}`, { method: 'DELETE' }).catch(fail);
    loadRows();
  }

  async function addRows(n: number) {
    setError('');
    setNotice('');
    const count = Math.min(Math.max(1, Math.floor(n) || 1), MAX_ADD);
    try {
      for (let done = 0; done < count; done += 1000) {
        const size = Math.min(1000, count - done);
        await api('/api/rows', { method: 'POST', body: { tableId, rows: Array.from({ length: size }, () => ({})) } });
      }
      setNotice(`Added ${count} row${count === 1 ? '' : 's'}.`);
      await loadRows();
    } catch (e) {
      fail(e);
    }
  }

  async function addColumn(e: FormEvent) {
    e.preventDefault();
    if (!colForm) return;
    setError('');
    try {
      await api('/api/columns', {
        method: 'POST',
        body: {
          tableId,
          name: colForm.name,
          type: colForm.type,
          options: colForm.type === 'select' ? colForm.options.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        },
      });
      setColForm(null);
      await loadMeta();
    } catch (err) {
      fail(err);
    }
  }

  async function deleteColumn(c: Column) {
    if (!window.confirm(`Delete column "${c.name}" and all its values? This cannot be undone.`)) return;
    await api(`/api/columns?id=${c.id}`, { method: 'DELETE' }).catch(fail);
    await loadMeta();
    await loadRows();
  }

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setNotice('');
    const plan = planImport(parseCsv(await file.text()), columns);
    if (plan.errors.length) return setError(plan.errors.join(' '));
    const ignored = plan.ignored.length ? ` Columns not in this table will be skipped: ${plan.ignored.join(', ')}.` : '';
    if (!window.confirm(`Import ${plan.rows.length} rows?${ignored}`)) return;
    let inserted = 0;
    try {
      for (let i = 0; i < plan.rows.length; i += BATCH) {
        await api('/api/rows', { method: 'POST', body: { tableId, rows: plan.rows.slice(i, i + BATCH) } });
        inserted += Math.min(BATCH, plan.rows.length - i);
      }
      setNotice(`Imported ${inserted} rows.`);
    } catch (err) {
      fail(err);
      setNotice(`Stopped after importing ${inserted} of ${plan.rows.length} rows.`);
    }
    await loadRows();
  }

  function toggleSort(id: string) {
    if (sort === id) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(id);
      setDir('asc');
    }
    setPage(1);
  }

  return (
    <>
      <p className="crumbs">
        <Link to="/">Projects</Link> / {table ? <Link to={`/p/${table.project_id}`}>{table.project_name}</Link> : '…'} / {table?.name ?? '…'}
      </p>
      <div className="row-actions">
        <h1>{table?.name ?? 'Table'}</h1>
        <span className="spacer" />
        <a className="button ghost" href={exportUrl('table', tableId, 'csv')}>
          Export CSV
        </a>
        <a className="button ghost" href={exportUrl('table', tableId, 'json')}>
          Export JSON
        </a>
      </div>

      <div className="toolbar">
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q);
            setPage(1);
          }}
        >
          <input type="search" placeholder="Search rows" aria-label="Search rows" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className="ghost">
            Search
          </button>
        </form>
        <span className="spacer" />
        <button className="ghost" onClick={() => setColForm({ name: '', type: 'text', options: '' })}>
          Add column
        </button>
        <button onClick={() => addRows(1)}>Add row</button>
        <label className="inline small">
          Add
          <input type="number" min={1} max={MAX_ADD} aria-label="Number of rows to add" value={addCount} onChange={(e) => setAddCount(Number(e.target.value))} className="short" />
          rows
        </label>
        <button className="ghost" onClick={() => addRows(addCount)}>
          Add {addCount || 0} rows
        </button>
        <label className="button ghost">
          Import CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={importFile} aria-label="Import CSV file" />
        </label>
      </div>

      {colForm && (
        <form className="card inline wrap" onSubmit={addColumn}>
          <input placeholder="Column name" aria-label="Column name" value={colForm.name} onChange={(e) => setColForm({ ...colForm, name: e.target.value })} required maxLength={100} />
          <select aria-label="Column type" value={colForm.type} onChange={(e) => setColForm({ ...colForm, type: e.target.value as ColumnType })}>
            {['text', 'number', 'date', 'checkbox', 'select'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {colForm.type === 'select' && (
            <input placeholder="Options, comma separated" aria-label="Options" value={colForm.options} onChange={(e) => setColForm({ ...colForm, options: e.target.value })} />
          )}
          <button type="submit">Create column</button>
          <button type="button" className="ghost" onClick={() => setColForm(null)}>
            Cancel
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && <p role="status" className="notice">{notice}</p>}

      <Grid columns={columns} rows={data.rows} sort={sort} dir={dir} onSort={toggleSort} onEdit={edit} onDeleteRow={deleteRow} onDeleteColumn={deleteColumn} />

      <div className="pager">
        <button className="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span className="muted small">
          Page {page} of {pages} · {data.total} rows
        </span>
        <button className="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </>
  );
}
