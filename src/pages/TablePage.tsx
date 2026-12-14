import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Grid from '../components/Grid';
import { api, ApiError, Column, ColumnType, exportTableUrl, Project, RowPage, TableInfo } from '../lib/api';
import { planImport } from '../lib/importMap';
import { parseCsv } from '../../shared/csv';

// Airtable takes 10 records per request and 5 requests per second, so keep each call to 200 rows (about 4 seconds).
const BATCH = 200;
const MAX_ADD = 2000;

export default function TablePage() {
  const { projectId = '', tableId = '' } = useParams();
  const [table, setTable] = useState<TableInfo | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [columns, setColumns] = useState<Column[]>([]);
  const [data, setData] = useState<RowPage>({ rows: [], nextOffset: null, pageSize: 100 });
  const [offsets, setOffsets] = useState<string[]>(['']); // cursor for each page visited
  const [pageIdx, setPageIdx] = useState(0);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [addCount, setAddCount] = useState(10);
  const [colForm, setColForm] = useState<{ name: string; type: ColumnType; options: string } | null>(null);
  const latest = useRef(0);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong');
  const scope = `projectId=${projectId}&tableId=${tableId}`;

  const loadMeta = useCallback(async () => {
    try {
      const [t, p, c] = await Promise.all([
        api<TableInfo>(`/api/tables?projectId=${projectId}&id=${tableId}`),
        api<Project>(`/api/projects?id=${projectId}`),
        api<Column[]>(`/api/columns?projectId=${projectId}&tableId=${tableId}`),
      ]);
      setTable(t);
      setProject(p);
      setColumns(c);
    } catch (e) {
      fail(e);
    }
  }, [projectId, tableId]);

  const offset = offsets[pageIdx];
  const loadRows = useCallback(async () => {
    const params = new URLSearchParams({ projectId, tableId });
    if (offset) params.set('offset', offset);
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
  }, [projectId, tableId, offset, search, sort, dir]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);
  useEffect(() => {
    loadRows();
  }, [loadRows]);

  const resetPaging = () => {
    setOffsets(['']);
    setPageIdx(0);
  };

  function next() {
    if (!data.nextOffset) return;
    setOffsets((o) => [...o.slice(0, pageIdx + 1), data.nextOffset!]);
    setPageIdx(pageIdx + 1);
  }

  async function edit(rowId: string, columnId: string, value: unknown) {
    setError('');
    try {
      const updated = await api<{ id: string; data: Record<string, unknown> }>(`/api/rows?${scope}&id=${rowId}`, {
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
    await api(`/api/rows?${scope}&id=${rowId}`, { method: 'DELETE' }).catch(fail);
    loadRows();
  }

  /** Sends rows in batches; reports progress and what was saved if something fails. */
  async function sendRows(rowsToAdd: Record<string, unknown>[], label: string) {
    setError('');
    setNotice('');
    setBusy(true);
    let saved = 0;
    try {
      for (let i = 0; i < rowsToAdd.length; i += BATCH) {
        const chunk = rowsToAdd.slice(i, i + BATCH);
        const r = await api<{ inserted: number }>('/api/rows', { method: 'POST', body: { projectId, tableId, rows: chunk } });
        saved += r.inserted;
        setNotice(`${label}: ${saved} of ${rowsToAdd.length} rows saved…`);
      }
      setNotice(`${label}: ${saved} row${saved === 1 ? '' : 's'} saved.`);
    } catch (e) {
      fail(e);
      setNotice(`${label}: stopped after ${saved} of ${rowsToAdd.length} rows.`);
    } finally {
      setBusy(false);
    }
    await loadRows();
  }

  async function addBlankRows(n: number) {
    const count = Math.min(Math.max(1, Math.floor(n) || 1), MAX_ADD);
    await sendRows(Array.from({ length: count }, () => ({})), 'Add rows');
  }

  async function addColumn(e: FormEvent) {
    e.preventDefault();
    if (!colForm) return;
    setError('');
    try {
      await api('/api/columns', {
        method: 'POST',
        body: {
          projectId,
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

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setNotice('');
    const plan = planImport(parseCsv(await file.text()), columns);
    if (plan.errors.length) return setError(plan.errors.join(' '));
    const ignored = plan.ignored.length ? ` Columns not in this table will be skipped: ${plan.ignored.join(', ')}.` : '';
    const seconds = Math.ceil(plan.rows.length / 50);
    if (!window.confirm(`Import ${plan.rows.length} rows? Airtable accepts about 50 rows per second, so this takes roughly ${seconds} seconds.${ignored}`)) return;
    await sendRows(plan.rows, 'Import');
  }

  function toggleSort(id: string) {
    if (sort === id) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(id);
      setDir('asc');
    }
    resetPaging();
  }

  return (
    <>
      <p className="crumbs">
        <Link to="/">Databases</Link> / {project ? <Link to={`/p/${projectId}`}>{project.name}</Link> : '…'} / {table?.name ?? '…'}
      </p>
      <div className="row-actions">
        <h1>{table?.name ?? 'Table'}</h1>
        <span className="spacer" />
        <a className="button ghost" href={exportTableUrl(projectId, tableId, 'csv')}>
          Export CSV
        </a>
        <a className="button ghost" href={exportTableUrl(projectId, tableId, 'json')}>
          Export JSON
        </a>
      </div>

      <div className="toolbar">
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q);
            resetPaging();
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
        <button disabled={busy} onClick={() => addBlankRows(1)}>
          Add row
        </button>
        <label className="inline small">
          Add
          <input type="number" min={1} max={MAX_ADD} aria-label="Number of rows to add" value={addCount} onChange={(e) => setAddCount(Number(e.target.value))} className="short" />
          rows
        </label>
        <button className="ghost" disabled={busy} onClick={() => addBlankRows(addCount)}>
          Add {addCount || 0} rows
        </button>
        <label className="button ghost">
          Import CSV
          <input type="file" accept=".csv,text/csv" hidden disabled={busy} onChange={importFile} aria-label="Import CSV file" />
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
      <p className="muted small">Columns cannot be deleted, renamed or retyped here; use Airtable for that.</p>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}

      <Grid columns={columns} rows={data.rows} sort={sort} dir={dir} onSort={toggleSort} onEdit={edit} onDeleteRow={deleteRow} />

      <div className="pager">
        <button className="ghost" disabled={pageIdx === 0} onClick={() => setPageIdx(pageIdx - 1)}>
          Previous
        </button>
        <span className="muted small">Page {pageIdx + 1}</span>
        <button className="ghost" disabled={!data.nextOffset} onClick={next}>
          Next
        </button>
      </div>
    </>
  );
}
