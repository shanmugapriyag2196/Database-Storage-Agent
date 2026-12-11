import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, Project } from '../lib/api';

export default function Projects() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    api<Project[]>('/api/projects')
      .then(setProjects)
      .catch((e) => {
        setError(e.message);
        setProjects([]);
      });
  useEffect(() => {
    load();
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/projects', { method: 'POST', body: { name } });
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the project');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Projects</h1>
      <form className="inline" onSubmit={create}>
        <input placeholder="New project name" aria-label="New project name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        <button type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create project'}
        </button>
      </form>
      <p className="muted small">Each project is an Airtable base. Projects cannot be deleted or renamed here; use Airtable for that.</p>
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
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
