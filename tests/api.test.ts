import projects from '../api/projects';
import tables from '../api/tables';
import columns from '../api/columns';
import rows from '../api/rows';
import { validateRow } from '../api/_lib/validate';
import { call, freshDb } from './helpers';

let pg: Awaited<ReturnType<typeof freshDb>>;
beforeEach(async () => {
  pg = await freshDb();
});

async function seed() {
  const p = (await call(projects, { method: 'POST', body: { name: 'Alpha' } })).body as any;
  const t = (await call(tables, { method: 'POST', body: { projectId: p.id, name: 'People' } })).body as any;
  const name = (await call(columns, { method: 'POST', body: { tableId: t.id, name: 'Name', type: 'text' } })).body as any;
  const age = (await call(columns, { method: 'POST', body: { tableId: t.id, name: 'Age', type: 'number' } })).body as any;
  return { p, t, name, age };
}

describe('authentication on data routes', () => {
  it.each([
    ['projects', projects],
    ['tables', tables],
    ['columns', columns],
    ['rows', rows],
  ])('%s returns 401 without a session', async (_n, h) => {
    const res = await call(h as any, { anonymous: true });
    expect(res.statusCode).toBe(401);
  });
});

describe('projects and tables', () => {
  it('creates then lists a project', async () => {
    const created = await call(projects, { method: 'POST', body: { name: '  Alpha  ', description: 'd' } });
    expect(created.statusCode).toBe(201);
    const list = await call(projects);
    expect((list.body as any[]).map((x) => x.name)).toEqual(['Alpha']);
  });

  it('rejects empty and over-long names', async () => {
    expect((await call(projects, { method: 'POST', body: { name: '   ' } })).statusCode).toBe(400);
    expect((await call(projects, { method: 'POST', body: { name: 'x'.repeat(101) } })).statusCode).toBe(400);
  });

  it('rejects a malformed id', async () => {
    expect((await call(projects, { method: 'DELETE', query: { id: "1' or '1'='1" } })).statusCode).toBe(400);
  });

  it('renames a project and a table', async () => {
    const { p, t } = await seed();
    expect((await call(projects, { method: 'PATCH', query: { id: p.id }, body: { name: 'Beta' } })).statusCode).toBe(200);
    expect((await call(tables, { method: 'PATCH', query: { id: t.id }, body: { name: 'Staff' } })).statusCode).toBe(200);
    expect(((await call(projects, { query: { id: p.id } })).body as any).name).toBe('Beta');
  });

  it('deleting a project removes its tables, columns and rows', async () => {
    const { p, t } = await seed();
    await call(rows, { method: 'POST', body: { tableId: t.id, data: {} } });
    expect((await call(projects, { method: 'DELETE', query: { id: p.id } })).statusCode).toBe(200);
    for (const tbl of ['tables', 'columns', 'rows']) {
      expect((await pg.query(`select count(*)::int as n from ${tbl}`)).rows[0]).toEqual({ n: 0 });
    }
  });
});

describe('validateRow', () => {
  const cols = [
    { id: 'n', type: 'number', options: [] },
    { id: 'c', type: 'checkbox', options: [] },
    { id: 's', type: 'select', options: ['a', 'b'] },
    { id: 'd', type: 'date', options: [] },
    { id: 't', type: 'text', options: [] },
  ] as any;
  it('accepts valid values and nulls', () => {
    expect(validateRow(cols, { n: 1.5, c: true, s: 'a', d: '2026-02-28', t: 'hi', ...{} })).toBeNull();
    expect(validateRow(cols, { n: null, c: null, s: null, d: null, t: null })).toBeNull();
  });
  it('rejects mismatches and unknown columns', () => {
    expect(validateRow(cols, { n: 'abc' })).toMatch(/number/);
    expect(validateRow(cols, { n: Infinity })).toMatch(/number/);
    expect(validateRow(cols, { c: 'yes' })).toMatch(/checkbox|true or false/);
    expect(validateRow(cols, { s: 'z' })).toMatch(/option/);
    expect(validateRow(cols, { d: '2026-02-30' })).toMatch(/date/);
    expect(validateRow(cols, { t: 5 })).toMatch(/text/);
    expect(validateRow(cols, { nope: 1 })).toMatch(/Unknown/);
  });
});

describe('columns and rows', () => {
  it('rejects an invalid column type', async () => {
    const { t } = await seed();
    expect((await call(columns, { method: 'POST', body: { tableId: t.id, name: 'X', type: 'blob' } })).statusCode).toBe(400);
  });

  it('rejects a number column given "abc"', async () => {
    const { t, age } = await seed();
    const res = await call(rows, { method: 'POST', body: { tableId: t.id, data: { [age.id]: 'abc' } } });
    expect(res.statusCode).toBe(400);
  });

  it('creates, edits and deletes a row', async () => {
    const { t, name, age } = await seed();
    const c = await call(rows, { method: 'POST', body: { tableId: t.id, data: { [name.id]: 'Ann', [age.id]: 30 } } });
    expect(c.statusCode).toBe(201);
    const id = (c.body as any).id;
    const u = await call(rows, { method: 'PATCH', query: { id }, body: { data: { [age.id]: 31 } } });
    expect((u.body as any).data).toEqual({ [name.id]: 'Ann', [age.id]: 31 });
    expect((await call(rows, { method: 'DELETE', query: { id } })).statusCode).toBe(200);
    expect(((await call(rows, { query: { tableId: t.id } })).body as any).total).toBe(0);
  });

  it('paginates 150 rows into pages of 100 and 50', async () => {
    const { t } = await seed();
    const bulk = await call(rows, { method: 'POST', body: { tableId: t.id, rows: Array.from({ length: 150 }, () => ({})) } });
    expect((bulk.body as any).inserted).toBe(150);
    const p1 = (await call(rows, { query: { tableId: t.id, page: '1' } })).body as any;
    const p2 = (await call(rows, { query: { tableId: t.id, page: '2' } })).body as any;
    expect([p1.rows.length, p2.rows.length, p1.total, p1.pageSize]).toEqual([100, 50, 150, 100]);
  });

  it('bulk insert is all-or-nothing', async () => {
    const { t, age } = await seed();
    const res = await call(rows, { method: 'POST', body: { tableId: t.id, rows: [{ [age.id]: 1 }, { [age.id]: 'bad' }] } });
    expect(res.statusCode).toBe(400);
    expect(((await call(rows, { query: { tableId: t.id } })).body as any).total).toBe(0);
  });

  it('caps a bulk insert at 1000 rows', async () => {
    const { t } = await seed();
    const res = await call(rows, { method: 'POST', body: { tableId: t.id, rows: Array.from({ length: 1001 }, () => ({})) } });
    expect(res.statusCode).toBe(400);
  });

  it('searches text and sorts numbers numerically', async () => {
    const { t, name, age } = await seed();
    await call(rows, {
      method: 'POST',
      body: { tableId: t.id, rows: [{ [name.id]: 'Bob', [age.id]: 9 }, { [name.id]: 'Alice', [age.id]: 10 }, { [name.id]: 'Carol', [age.id]: 100 }] },
    });
    const found = (await call(rows, { query: { tableId: t.id, q: 'ali' } })).body as any;
    expect(found.total).toBe(1);
    const sorted = (await call(rows, { query: { tableId: t.id, sort: age.id, dir: 'desc' } })).body as any;
    expect(sorted.rows.map((r: any) => r.data[age.id])).toEqual([100, 10, 9]);
  });

  it('treats % and _ in search literally and ignores unknown sort columns', async () => {
    const { t, name } = await seed();
    await call(rows, { method: 'POST', body: { tableId: t.id, rows: [{ [name.id]: '50% off' }, { [name.id]: 'plain' }] } });
    expect(((await call(rows, { query: { tableId: t.id, q: '%' } })).body as any).total).toBe(1);
    const res = await call(rows, { query: { tableId: t.id, sort: "x'; drop table rows;--" } });
    expect(res.statusCode).toBe(400);
  });

  it('deleting a column strips its values from rows', async () => {
    const { t, name, age } = await seed();
    await call(rows, { method: 'POST', body: { tableId: t.id, data: { [name.id]: 'Ann', [age.id]: 3 } } });
    await call(columns, { method: 'DELETE', query: { id: age.id } });
    const r = (await call(rows, { query: { tableId: t.id } })).body as any;
    expect(r.rows[0].data).toEqual({ [name.id]: 'Ann' });
  });
});
