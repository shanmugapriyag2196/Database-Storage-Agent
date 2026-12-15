import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { api, Project, TableInfo } from '../lib/api';

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const [bases, setBases] = useState<Project[]>([]);
  const [tables, setTables] = useState<TableInfo[]>([]);
  const onProject = useMatch('/p/:projectId');
  const onTable = useMatch('/t/:projectId/:tableId');
  const projectId = onProject?.params.projectId ?? onTable?.params.projectId ?? '';
  const activeTable = onTable?.params.tableId ?? '';

  useEffect(() => {
    api<Project[]>('/api/projects').then((b) => setBases(Array.isArray(b) ? b : [])).catch(() => setBases([]));
  }, []);
  useEffect(() => {
    if (!projectId) return setTables([]);
    api<TableInfo[]>(`/api/tables?projectId=${projectId}`).then((t) => setTables(Array.isArray(t) ? t : [])).catch(() => setTables([]));
  }, [projectId]);

  const current = bases.find((b) => b.id === projectId);

  return (
    <nav className="sidebar" aria-label="Main">
      <Link to="/" className="brand" onClick={onNavigate}>
        <img src="/value-global-logo.png" alt="Value Global" className="logo" />
      </Link>
      <p className="side-product">Data Workspace</p>

      <NavLink to="/" end className={({ isActive }) => `side-link${isActive ? ' active' : ''}`} onClick={onNavigate}>
        <span className="dot" aria-hidden="true" />
        All databases
      </NavLink>

      {bases.length > 0 && <p className="side-label">Databases</p>}
      <ul className="side-list">
        {bases.map((b) => (
          <li key={b.id}>
            <NavLink to={`/p/${b.id}`} className={`side-link${b.id === projectId ? ' active' : ''}`} onClick={onNavigate}>
              <span className="dot" aria-hidden="true" />
              {b.name}
            </NavLink>
            {b.id === projectId && tables.length > 0 && (
              <ul className="side-sub" aria-label={`Tables in ${current?.name ?? 'database'}`}>
                {tables.map((t) => (
                  <li key={t.id}>
                    <NavLink to={`/t/${projectId}/${t.id}`} className={`side-link sub${t.id === activeTable ? ' active' : ''}`} onClick={onNavigate}>
                      {t.name}
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <NavLink to="/settings" className={({ isActive }) => `side-link settings-link${isActive ? ' active' : ''}`} onClick={onNavigate}>
        <span className="dot" aria-hidden="true" />
        Settings
      </NavLink>
      <p className="side-foot">www.valueglobal.net</p>
    </nav>
  );
}

export default function RequireAuth() {
  const [state, setState] = useState<'checking' | 'in' | 'out'>('checking');
  const [email, setEmail] = useState('');
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    api<{ email: string }>('/api/auth/me')
      .then((u) => {
        setEmail(u.email);
        setState('in');
      })
      .catch(() => setState('out'));
  }, []);
  useEffect(() => setOpen(false), [location.pathname]);

  if (state === 'checking') return <p className="center muted">Loading…</p>;
  if (state === 'out') return <Navigate to="/login" replace />;

  async function signOut() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    navigate('/login', { replace: true });
  }

  return (
    <div className={`shell${open ? ' menu-open' : ''}`}>
      <Sidebar onNavigate={() => setOpen(false)} />
      <div className="main-col">
        <header className="topbar">
          <button className="ghost menu-btn" aria-label="Toggle menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            ☰
          </button>
          <span className="spacer" />
          <span className="avatar" aria-hidden="true">
            {email.slice(0, 1).toUpperCase()}
          </span>
          <span className="muted small who">{email}</span>
          <button className="ghost" onClick={signOut}>
            Sign out
          </button>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
      <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />
    </div>
  );
}
