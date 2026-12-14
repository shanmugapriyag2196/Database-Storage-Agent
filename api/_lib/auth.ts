import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { VercelRequest } from '@vercel/node';

export const SESSION_MAX_AGE_SECONDS = 12 * 3600;
const KEYLEN = 64;

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, KEYLEN).toString('hex')}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  try {
    const [salt, hash] = (stored ?? '').split(':');
    if (!salt || !hash || !/^[0-9a-f]+$/i.test(hash) || hash.length !== KEYLEN * 2) return false;
    const expected = Buffer.from(hash, 'hex');
    const actual = scryptSync(pw, salt, KEYLEN);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** Constant-time comparison of a typed password with a plain configured one (digests have equal length). */
export function verifyPlainPassword(input: string, expected: string): boolean {
  const a = createHash('sha256').update(input ?? '').digest();
  const b = createHash('sha256').update(expected ?? '').digest();
  return timingSafeEqual(a, b);
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');
const mac = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest('base64url');

export function signSession(email: string, secret: string, now = Date.now()): string {
  const payload = b64(JSON.stringify({ email, exp: now + SESSION_MAX_AGE_SECONDS * 1000 }));
  return `${payload}.${mac(payload, secret)}`;
}

export function verifySession(token: string, secret: string, now = Date.now()): { email: string } | null {
  try {
    const [payload, sig] = (token ?? '').split('.');
    if (!payload || !sig) return null;
    const expected = Buffer.from(mac(payload, secret));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof data.email !== 'string' || typeof data.exp !== 'number' || data.exp < now) return null;
    return { email: data.email };
  } catch {
    return null;
  }
}

export function readCookie(req: VercelRequest, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export function requireAuth(req: VercelRequest): { email: string } | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) return null;
  const token = readCookie(req, 'session');
  return token ? verifySession(token, secret) : null;
}

export function sessionCookie(token: string, maxAge = SESSION_MAX_AGE_SECONDS): string {
  return `session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}
