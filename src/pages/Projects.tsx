import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, Project } from '../lib/api';

export default function Projects() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const load = () =>
    api<Project[]>('/api/projects')
      .then(setProjects)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/projects', { method: 'POST', body: { name } });
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the project');
    }
  }

  async function remove(p: Project) {
    if (!window.confirm(`Delete project "${p.name}" and all its tables and rows? This cannot be undone.`)) return;
    await api(`/api/projects?id=${p.id}`, { method: 'DELETE' }).catch((e) => setError(e.message));
    await load();
  }

  return (
    <>
      <h1>Projects</h1>
      <form className="inline" onSubmit={create}>
        <input placeholder="New project name" aria-label="New project name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        <button type="submit">Create project</button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {projects === null ? (
        <p className="muted">Loading…</p>
      ) : projects.length === 0 ? (
        <p className="muted">No projects yet. Create your first one above.</p>
      ) : (
        <ul className="cards">
          {projects.map((p) => (
            <li key={p.id} className="card">
              <Link to={`/p/${p.id}`} className="card-title">
                {p.name}
              </Link>
              <span className="muted small">{p.table_count ?? 0} tables</span>
              <button className="ghost danger" onClick={() => remove(p)} aria-label={`Delete ${p.name}`}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
