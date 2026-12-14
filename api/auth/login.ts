import type { VercelRequest, VercelResponse } from '@vercel/node';
import { hashPassword, sessionCookie, signSession, verifyPassword, verifyPlainPassword } from '../_lib/auth.js';
import { isLimited, recordFailure } from '../_lib/ratelimit.js';

// Used so a wrong email costs the same time as a wrong password.
const DUMMY_HASH = hashPassword('dummy-password-for-timing');

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const ip = String(req.headers['x-forwarded-for'] ?? 'unknown').split(',')[0].trim();
  if (isLimited(ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });

  const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';

  const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  const plainPassword = process.env.ADMIN_PASSWORD ?? '';
  const storedHash = process.env.ADMIN_PASSWORD_HASH ?? '';
  const secret = process.env.SESSION_SECRET ?? '';

  // ADMIN_PASSWORD (plain) wins when set; otherwise ADMIN_PASSWORD_HASH (salt:hash) is used.
  const passwordOk = plainPassword
    ? verifyPlainPassword(password, plainPassword)
    : verifyPassword(password, storedHash || DUMMY_HASH);
  const configured = Boolean(plainPassword) || Boolean(storedHash);
  const ok = Boolean(adminEmail) && email === adminEmail && configured && passwordOk && secret.length >= 16;

  if (!ok) {
    recordFailure(ip);
    return res.status(401).json({ error: 'Incorrect email or password' });
  }
  res.setHeader('Set-Cookie', sessionCookie(signSession(adminEmail, secret)));
  return res.status(200).json({ email: adminEmail });
}
