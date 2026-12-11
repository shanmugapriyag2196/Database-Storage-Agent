import projects from '../api/projects';
import rows from '../api/rows';
import { listBases, createBase } from '../api/_lib/airtable';
import { call, freshAirtable } from './helpers';

describe('Airtable client', () => {
  it('explains a missing token without calling Airtable', async () => {
    const fake = freshAirtable();
    delete process.env.AIRTABLE_TOKEN;
    const res = await call(projects);
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).toMatch(/AIRTABLE_TOKEN is missing/);
    expect(fake.calls).toHaveLength(0);
  });

  it('asks for a workspace id before creating a base', async () => {
    freshAirtable();
    delete process.env.AIRTABLE_WORKSPACE_ID;
    await expect(createBase('X')).rejects.toThrow(/AIRTABLE_WORKSPACE_ID/);
  });

  it('turns a 429 into a clear message and does not retry', async () => {
    const fake = freshAirtable();
    fake.rateLimitNext = 1;
    const res = await call(projects);
    expect(res.statusCode).toBe(429);
    expect((res.body as any).error).toMatch(/30 seconds/);
    expect(fake.calls).toHaveLength(1);
  });

  it('maps a rejected token to a generic message that does not echo secrets', async () => {
    freshAirtable();
    process.env.AIRTABLE_TOKEN = 'pat-wrong-token-value';
    const res = await call(projects);
    expect(res.statusCode).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain('pat-wrong-token-value');
  });

  it('follows base-list pagination offsets', async () => {
    const fake = freshAirtable();
    for (let i = 0; i < 3; i++) await call(projects, { method: 'POST', body: { name: `P${i}` } });
    const original = fake.fetch;
    (globalThis as any).fetch = async (u: string, i: any) => {
      const url = new URL(u);
      if (url.pathname === '/v0/meta/bases') {
        const off = Number(url.searchParams.get('offset') ?? 0);
        const all = fake.bases.map((b) => ({ id: b.id, name: b.name }));
        return { ok: true, status: 200, json: async () => ({ bases: all.slice(off, off + 2), ...(off + 2 < all.length ? { offset: String(off + 2) } : {}) }) } as Response;
      }
      return original(u, i);
    };
    expect((await listBases()).map((b) => b.name)).toEqual(['P0', 'P1', 'P2']);
  });

  it('spaces requests to the same base to stay under 5 per second', async () => {
    freshAirtable();
    process.env.AIRTABLE_MIN_INTERVAL_MS = '60';
    const p = (await call(projects, { method: 'POST', body: { name: 'Pace' } })).body as any;
    const started = Date.now();
    await Promise.all([1, 2, 3].map(() => call(rows, { query: { projectId: p.id, tableId: 'tblNOTEXISTING000' } })));
    expect(Date.now() - started).toBeGreaterThanOrEqual(110);
  });
});
