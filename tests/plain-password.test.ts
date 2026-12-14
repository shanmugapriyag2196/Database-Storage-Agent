import login from '../api/auth/login';
import { hashPassword, verifyPlainPassword } from '../api/_lib/auth';
import { resetLimits } from '../api/_lib/ratelimit';
import { mockReq, mockRes } from './helpers';

const tryLogin = async (email: string, password: string) => {
  const res = mockRes();
  await login(mockReq({ method: 'POST', body: { email, password } }), res);
  return res;
};

describe('verifyPlainPassword', () => {
  it('matches only the exact password', () => {
    expect(verifyPlainPassword('1234567', '1234567')).toBe(true);
    expect(verifyPlainPassword('1234568', '1234567')).toBe(false);
    expect(verifyPlainPassword('', '1234567')).toBe(false);
    expect(verifyPlainPassword('12345678', '1234567')).toBe(false);
  });
});

describe('login with a plain ADMIN_PASSWORD', () => {
  beforeEach(() => {
    resetLimits();
    process.env.ADMIN_EMAIL = 'admin@example.com';
    delete process.env.ADMIN_PASSWORD_HASH;
    process.env.ADMIN_PASSWORD = '1234567';
  });
  afterEach(() => {
    delete process.env.ADMIN_PASSWORD;
  });

  it('signs in with the plain password', async () => {
    const res = await tryLogin('Admin@Example.com', '1234567');
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['set-cookie'])).toMatch(/HttpOnly/);
  });

  it('rejects a wrong password or email with the same message', async () => {
    const a = await tryLogin('admin@example.com', '7654321');
    const b = await tryLogin('someone@else.com', '1234567');
    expect([a.statusCode, b.statusCode]).toEqual([401, 401]);
    expect(a.body).toEqual(b.body);
  });

  it('does not accept a hash string typed as the password', async () => {
    process.env.ADMIN_PASSWORD_HASH = hashPassword('1234567');
    const res = await tryLogin('admin@example.com', process.env.ADMIN_PASSWORD_HASH);
    expect(res.statusCode).toBe(401);
  });

  it('prefers ADMIN_PASSWORD over a stale ADMIN_PASSWORD_HASH', async () => {
    process.env.ADMIN_PASSWORD_HASH = hashPassword('old-forgotten-password');
    expect((await tryLogin('admin@example.com', '1234567')).statusCode).toBe(200);
    expect((await tryLogin('admin@example.com', 'old-forgotten-password')).statusCode).toBe(401);
  });

  it('ignores an empty ADMIN_PASSWORD and falls back to the hash', async () => {
    process.env.ADMIN_PASSWORD = '';
    process.env.ADMIN_PASSWORD_HASH = hashPassword('from-the-hash');
    expect((await tryLogin('admin@example.com', 'from-the-hash')).statusCode).toBe(200);
    expect((await tryLogin('admin@example.com', '')).statusCode).toBe(401);
  });
});
