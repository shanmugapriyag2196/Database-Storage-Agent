import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';

export default function RequireAuth() {
  const [state, setState] = useState<'checking' | 'in' | 'out'>('checking');
  const [email, setEmail] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api<{ email: string }>('/api/auth/me')
      .then((u) => {
        setEmail(u.email);
        setState('in');
      })
      .catch(() => setState('out'));
  }, []);

  if (state === 'checking') return <p className="center muted">Loading…</p>;
  if (state === 'out') return <Navigate to="/login" replace />;

  async function signOut() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    navigate('/login', { replace: true });
  }

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/value-global-logo.png" alt="Value Global" className="logo" />
          <span>Data Workspace</span>
        </Link>
        <span className="spacer" />
        <span className="muted small">{email}</span>
        <button className="ghost" onClick={signOut}>
          Sign out
        </button>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}
