import settings from '../api/settings';
import { call, freshAirtable } from './helpers';

describe('GET /api/settings', () => {
  beforeEach(() => {
    freshAirtable();
    process.env.ADMIN_PASSWORD = '1234567';
    process.env.AIRTABLE_WORKSPACE_ID = 'wspABCDEFGHIJKLM';
    process.env.AIRTABLE_TOKEN ||= 'test-token-not-real';
  });
  afterEach(() => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.AIRTABLE_WORKSPACE_ID;
  });

  it('requires sign-in', async () => {
    expect((await call(settings, { anonymous: true })).statusCode).toBe(401);
  });

  it('returns account details and never a secret', async () => {
    const res = await call(settings);
    const body = res.body as any;
    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ role: 'Super admin', sessionHours: 12, passwordMode: 'plain' });
    expect(body.airtable).toMatchObject({ tokenSet: true, connected: true, workspace: 'wsp…JKLM' });
    const text = JSON.stringify(body);
    for (const secret of ['1234567', process.env.SESSION_SECRET!, 'wspABCDEFGHIJKLM', process.env.AIRTABLE_TOKEN!]) {
      expect(text).not.toContain(secret);
    }
  });

  it('rejects other methods', async () => {
    expect((await call(settings, { method: 'POST', body: {} })).statusCode).toBe(405);
  });
});
