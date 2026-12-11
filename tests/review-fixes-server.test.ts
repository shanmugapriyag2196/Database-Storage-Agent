import { validateRow } from '../shared/validate';
import { withAuth } from '../api/_lib/http';
import projects from '../api/projects';
import tables from '../api/tables';
import columns from '../api/columns';
import exporter from '../api/export';
import { authedCookie, call, freshDb, mockReq, mockRes } from './helpers';

describe('validation (shared with the import)', () => {
  it('rejects NUL characters in text', () => {
    expect(validateRow([{ id: 't', type: 'text', options: [] }], { t: 'a\u0000b' })).toMatch(/text/i);
  });
});

describe('errors after a streamed response has started', () => {
  it('destroys the connection instead of sending a second response', async () => {
    const destroyed = vi.fn();
    const handler = withAuth(async (_req, res) => {
      res.write('partial');
      throw new Error('database went away');
    });
    const res: any = mockRes();
    res.headersSent = true;
    res.destroy = destroyed;
    const json = vi.spyOn(res, 'json');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await handler(mockReq({ cookie: authedCookie() }), res);
    expect(destroyed).toHaveBeenCalledTimes(1);
    expect(json).not.toHaveBeenCalled();
  });
});

describe('export header safety', () => {
  it('neutralises formulas in column names', async () => {
    await freshDb();
    const p = (await call(projects, { method: 'POST', body: { name: 'P' } })).body as any;
    const t = (await call(tables, { method: 'POST', body: { projectId: p.id, name: 'T' } })).body as any;
    await call(columns, { method: 'POST', body: { tableId: t.id, name: '=HYPERLINK("x")', type: 'text' } });
    const csv = await call(exporter, { query: { scope: 'table', id: t.id, format: 'csv' } });
    expect(csv.text.startsWith(`"'=HYPERLINK(""x"")"`)).toBe(true);
  });
});
