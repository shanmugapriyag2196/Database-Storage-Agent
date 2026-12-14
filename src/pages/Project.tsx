import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, exportProjectUrl, Project as ProjectT, TableInfo } from '../lib/api';

export default function Project() {
  const { projectId = '' } = useParams();
  const [project, setProject] = useState<ProjectT | null>(null);
  const [tables, setTables] = useState<TableInfo[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    Promise.all([api<ProjectT>(`/api/projects?id=${projectId}`), api<TableInfo[]>(`/api/tables?projectId=${projectId}`)])
      .then(([p, t]) => {
        setProject(p);
        setTables(t);
      })
      .catch((e) => {
        setError(e.message);
        setTables([]);
      });
  useEffect(() => {
    load();
  }, [projectId]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/tables', { method: 'POST', body: { projectId, name } });
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the table');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="crumbs">
        <Link to="/">Databases</Link> / {project?.name ?? '…'}
      </p>
      <div className="row-actions">
        <h1>{project?.name ?? 'Project'}</h1>
        <span className="spacer" />
        <a className="button ghost" href={exportProjectUrl(projectId)}>
          Export project (JSON)
        </a>
      </div>
      <form className="inline" onSubmit={create}>
        <input placeholder="New table name" aria-label="New table name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        <button type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create table'}
        </button>
      </form>
      <p className="muted small">Tables cannot be deleted here; use Airtable for that.</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {tables === null ? (
        <p className="muted">Loading…</p>
      ) : tables.length === 0 ? (
        <p className="muted">No tables yet. Create one above.</p>
      ) : (
        <ul className="cards">
          {tables.map((t) => (
            <li key={t.id} className="card">
              <Link to={`/t/${projectId}/${t.id}`} className="card-title">
                {t.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
