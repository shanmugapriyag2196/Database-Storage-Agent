import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, Project } from '../lib/api';

/** Home: the Airtable bases the connected token can see. Bases are created in Airtable, not here. */
export default function Projects() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Project[]>('/api/projects')
      .then(setProjects)
      .catch((e) => {
        setError(e.message);
        setProjects([]);
      });
  }, []);

  return (
    <>
      <h1>Databases</h1>
      <p className="muted small">Databases come from your Airtable workspace. Create or delete them in Airtable; they appear here.</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {projects === null ? (
        <p className="muted">Loading…</p>
      ) : projects.length === 0 && !error ? (
        <p className="muted">No databases found. Create a base in Airtable, then reload this page.</p>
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
