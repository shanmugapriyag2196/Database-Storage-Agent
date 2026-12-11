import { hashPassword, verifyPassword, signSession, verifySession } from '../api/_lib/auth';
import { isLimited, recordFailure, resetLimits } from '../api/_lib/ratelimit';
import login from '../api/auth/login';
import me from '../api/auth/me';
import logout from '../api/auth/logout';
import { mockReq, mockRes } from './helpers';

const SECRET = 'unit-test-secret-unit-test-secret-1234';

describe('password hashing', () => {
  it('verifies the correct password', () => {
    expect(verifyPassword('correct horse battery', hashPassword('correct horse battery'))).toBe(true);
  });
  it('rejects a wrong password', () => {
    expect(verifyPassword('nope nope nope', hashPassword('correct horse battery'))).toBe(false);
  });
  it('returns false for malformed stored values', () => {
    expect(verifyPassword('x', '')).toBe(false);
    expect(verifyPassword('x', 'nocolon')).toBe(false);
    expect(verifyPassword('x', 'zz:zz')).toBe(false);
  });
});

describe('session tokens', () => {
  it('round-trips', () => {
    const t = signSession('a@b.test', SECRET, 1000);
    expect(verifySession(t, SECRET, 2000)).toEqual({ email: 'a@b.test' });
  });
  it('rejects tampered tokens', () => {
    const t = signSession('a@b.test', SECRET, 1000);
    const [p, s] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ email: 'evil@b.test', exp: 9e15 })).toString('base64url');
    expect(verifySession(`${forged}.${s}`, SECRET, 2000)).toBeNull();
    expect(verifySession(`${p}.AAAA`, SECRET, 2000)).toBeNull();
    expect(verifySession('garbage', SECRET, 2000)).toBeNull();
  });
  it('rejects tokens signed with another secret', () => {
    expect(verifySession(signSession('a@b.test', 'other-secret-other-secret-other-1', 1000), SECRET, 2000)).toBeNull();
  });
  it('expires after 12 hours', () => {
    const t = signSession('a@b.test', SECRET, 0);
    expect(verifySession(t, SECRET, 12 * 3600 * 1000 - 1)).not.toBeNull();
    expect(verifySession(t, SECRET, 12 * 3600 * 1000 + 1)).toBeNull();
  });
});

describe('rate limit', () => {
  beforeEach(() => resetLimits());
  it('limits after five failures', () => {
    for (let i = 0; i < 5; i++) {
      expect(isLimited('1.1.1.1')).toBe(false);
      recordFailure('1.1.1.1');
    }
    expect(isLimited('1.1.1.1')).toBe(true);
    expect(isLimited('2.2.2.2')).toBe(false);
  });
});

describe('auth endpoints', () => {
  const PASSWORD = 'a-long-test-password';
  beforeEach(() => {
    resetLimits();
    process.env.ADMIN_EMAIL = 'admin@example.test';
    process.env.ADMIN_PASSWORD_HASH = hashPassword(PASSWORD);
  });

  it('logs in with correct credentials and sets a secure cookie', async () => {
    const res = mockRes();
    await login(mockReq({ method: 'POST', body: { email: 'ADMIN@example.test', password: PASSWORD } }), res);
    expect(res.statusCode).toBe(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Max-Age=43200/);
  });

  it('gives the same 401 for a wrong password, wrong email and missing env', async () => {
    const bodies: string[] = [];
    for (const body of [
      { email: 'admin@example.test', password: 'wrong-password-123' },
      { email: 'other@example.test', password: PASSWORD },
      {},
    ]) {
      const res = mockRes();
      await login(mockReq({ method: 'POST', body }), res);
      expect(res.statusCode).toBe(401);
      bodies.push(JSON.stringify(res.body));
    }
    delete process.env.ADMIN_PASSWORD_HASH;
    const res = mockRes();
    await login(mockReq({ method: 'POST', body: { email: 'admin@example.test', password: PASSWORD } }), res);
    expect(res.statusCode).toBe(401);
    bodies.push(JSON.stringify(res.body));
    expect(new Set(bodies).size).toBe(1);
  });

  it('returns 429 after repeated failures from one address', async () => {
    let last = 0;
    for (let i = 0; i < 7; i++) {
      const res = mockRes();
      await login(mockReq({ method: 'POST', body: { email: 'x@y.test', password: 'bad-password-1' }, ip: '9.9.9.9' }), res);
      last = res.statusCode;
    }
    expect(last).toBe(429);
  });

  it('me returns 401 without a cookie and 200 with one; logout clears it', async () => {
    const r1 = mockRes();
    await me(mockReq({ method: 'GET' }), r1);
    expect(r1.statusCode).toBe(401);

    const token = signSession('admin@example.test', process.env.SESSION_SECRET!);
    const r2 = mockRes();
    await me(mockReq({ method: 'GET', cookie: `session=${token}` }), r2);
    expect(r2.statusCode).toBe(200);

    const r3 = mockRes();
    await logout(mockReq({ method: 'POST' }), r3);
    expect(String(r3.headers['set-cookie'])).toMatch(/Max-Age=0/);
  });
});
