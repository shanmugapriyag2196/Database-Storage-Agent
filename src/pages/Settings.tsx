import { useEffect, useState } from 'react';
import { api } from '../lib/api';

type SettingsInfo = {
  email: string;
  role: string;
  sessionHours: number;
  passwordMode: 'plain' | 'hash' | 'unset';
  airtable: { tokenSet: boolean; workspace: string; connected: boolean | null; databases: number; error: string };
};

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="kv">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

export default function Settings() {
  const [info, setInfo] = useState<SettingsInfo | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<SettingsInfo>('/api/settings').then(setInfo).catch((e) => setError(e.message));
  }, []);

  if (error)
    return (
      <p role="alert" className="error">
        {error}
      </p>
    );
  if (!info) return <p className="muted">Loading…</p>;
  const a = info.airtable;

  return (
    <>
      <h1>Settings</h1>
      <p className="muted small">Read-only. Change these values in Vercel (Project, Settings, Environment Variables), then redeploy.</p>

      <section className="card settings">
        <h2>Account</h2>
        <dl>
          <Row label="Email">{info.email}</Row>
          <Row label="Role">{info.role}</Row>
          <Row label="Sign-in">Single shared admin account, no sign-up</Row>
          <Row label="Session length">{info.sessionHours} hours, then you sign in again</Row>
          <Row label="Password">
            {info.passwordMode === 'plain' && 'Set as plain text (ADMIN_PASSWORD). A hash (ADMIN_PASSWORD_HASH) is safer.'}
            {info.passwordMode === 'hash' && 'Stored as a hash (ADMIN_PASSWORD_HASH)'}
            {info.passwordMode === 'unset' && 'Not configured'}
          </Row>
        </dl>
      </section>

      <section className="card settings">
        <h2>Airtable connection</h2>
        <dl>
          <Row label="Status">
            {a.connected === true && <span className="pill ok">Connected</span>}
            {a.connected === false && <span className="pill bad">Not connected</span>}
            {a.connected === null && <span className="pill">Not configured (demo mode)</span>}
          </Row>
          {a.connected && <Row label="Databases visible">{a.databases}</Row>}
          <Row label="Access token">{a.tokenSet ? 'Set (hidden)' : 'Not set'}</Row>
          <Row label="Workspace ID">{a.workspace || 'Not set'}</Row>
        </dl>
        {a.error && (
          <p role="alert" className="error">
            {a.error}
          </p>
        )}
      </section>

      <section className="card settings">
        <h2>Limits</h2>
        <p className="muted small">
          Databases, tables and columns cannot be deleted or renamed from this app; use Airtable. Paging is Previous and Next only, and big additions run in batches of 200 rows.
        </p>
      </section>
    </>
  );
}
