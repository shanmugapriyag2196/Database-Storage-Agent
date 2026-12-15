import { listBases } from './_lib/airtable.js';
import { SESSION_MAX_AGE_SECONDS, requireAuth } from './_lib/auth.js';
import { methodNotAllowed, withAuth } from './_lib/http.js';

const mask = (v: string) => (v.length > 8 ? `${v.slice(0, 3)}…${v.slice(-4)}` : v ? '…' : '');

// Read-only account and connection details. Never returns the token, password, hash or session secret.
export default withAuth(async (req, res) => {
  const user = requireAuth(req)!;
  if (req.method !== 'GET') return methodNotAllowed();
  const token = process.env.AIRTABLE_TOKEN ?? '';
  const workspace = process.env.AIRTABLE_WORKSPACE_ID ?? '';
  let connected: boolean | null = null;
  let databases = 0;
  let error = '';
  if (token) {
    try {
      databases = (await listBases()).length;
      connected = true;
    } catch (e) {
      connected = false;
      error = e instanceof Error ? e.message : 'Could not reach Airtable';
    }
  }
  return res.status(200).json({
    email: user.email,
    role: 'Super admin',
    sessionHours: SESSION_MAX_AGE_SECONDS / 3600,
    passwordMode: process.env.ADMIN_PASSWORD ? 'plain' : process.env.ADMIN_PASSWORD_HASH ? 'hash' : 'unset',
    airtable: { tokenSet: Boolean(token), workspace: mask(workspace), connected, databases, error },
  });
});
