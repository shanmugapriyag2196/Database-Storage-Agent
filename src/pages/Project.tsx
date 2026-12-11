import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, exportUrl, Project as ProjectT, TableInfo } from '../lib/api';

export default function Project() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<ProjectT | null>(null);
  const [tables, setTables] = useState<TableInfo[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const load = () =>
    Promise.all([api<ProjectT>(`/api/projects?id=${projectId}`), api<TableInfo[]>(`/api/tables?projectId=${projectId}`)])
      .then(([p, t]) => {
        setProject(p);
        setTables(t);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [projectId]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/tables', { method: 'POST', body: { projectId, name } });
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the table');
    }
  }

  async function rename() {
    const next = window.prompt('Project name', project?.name ?? '');
    if (!next || next === project?.name) return;
    await api(`/api/projects?id=${projectId}`, { method: 'PATCH', body: { name: next } }).catch((e) => setError(e.message));
    await load();
  }

  async function removeProject() {
    if (!window.confirm(`Delete project "${project?.name}" and all its tables and rows? This cannot be undone.`)) return;
    await api(`/api/projects?id=${projectId}`, { method: 'DELETE' });
    navigate('/');
  }

  async function removeTable(t: TableInfo) {
    if (!window.confirm(`Delete table "${t.name}" and all its rows? This cannot be undone.`)) return;
    await api(`/api/tables?id=${t.id}`, { method: 'DELETE' }).catch((e) => setError(e.message));
    await load();
  }

  return (
    <>
      <p className="crumbs">
        <Link to="/">Projects</Link> / {project?.name ?? '…'}
      </p>
      <div className="row-actions">
        <h1>{project?.name ?? 'Project'}</h1>
        <span className="spacer" />
        <button className="ghost" onClick={rename}>
          Rename
        </button>
        <a className="button ghost" href={exportUrl('project', projectId)}>
          Export project (JSON)
        </a>
        <button className="ghost danger" onClick={removeProject}>
          Delete project
        </button>
      </div>
      <form className="inline" onSubmit={create}>
        <input placeholder="New table name" aria-label="New table name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        <button type="submit">Create table</button>
      </form>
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
              <Link to={`/t/${t.id}`} className="card-title">
                {t.name}
              </Link>
              <span className="muted small">{t.row_count ?? 0} rows</span>
              <button className="ghost danger" onClick={() => removeTable(t)} aria-label={`Delete ${t.name}`}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
