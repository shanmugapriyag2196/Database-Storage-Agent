import projects from '../api/projects';
import tables from '../api/tables';
import columns from '../api/columns';
import rows, { MAX_BULK } from '../api/rows';
import { validateRow } from '../shared/validate';
import { call, freshAirtable } from './helpers';
import type { FakeAirtable } from './fakeAirtable';

let fake: FakeAirtable;
beforeEach(() => {
  fake = freshAirtable();
});

async function seed() {
  const p = (await call(projects, { method: 'POST', body: { name: 'Alpha' } })).body as any;
  const t = (await call(tables, { method: 'POST', body: { projectId: p.id, name: 'People' } })).body as any;
  const col = async (name: string, type: string, options?: string[]) =>
    (await call(columns, { method: 'POST', body: { projectId: p.id, tableId: t.id, name, type, options } })).body as any;
  const age = await col('Age', 'number');
  const name = (await call(columns, { query: { projectId: p.id, tableId: t.id } })).body as any[];
  return { p, t, col, age, name: name[0] as any, pid: p.id as string, tid: t.id as string };
}

describe('authentication on data routes', () => {
  it.each([
    ['projects', projects],
    ['tables', tables],
    ['columns', columns],
    ['rows', rows],
  ])('%s returns 401 without a session and never reaches Airtable', async (_n, h) => {
    const res = await call(h as any, { anonymous: true });
    expect(res.statusCode).toBe(401);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('projects (Airtable bases) and tables', () => {
  it('creates a base with a first table and lists it', async () => {
    const created = await call(projects, { method: 'POST', body: { name: '  Alpha  ' } });
    expect(created.statusCode).toBe(201);
    expect(fake.bases[0].name).toBe('Alpha');
    expect(fake.bases[0].tables.map((t) => t.name)).toEqual(['Table 1']);
    expect(fake.bases[0].tables[0].fields[0]).toMatchObject({ name: 'Name', type: 'singleLineText' });
    const list = await call(projects);
    expect((list.body as any[]).map((x) => x.name)).toEqual(['Alpha']);
  });

  it('rejects empty and over-long names', async () => {
    expect((await call(projects, { method: 'POST', body: { name: '   ' } })).statusCode).toBe(400);
    expect((await call(projects, { method: 'POST', body: { name: 'x'.repeat(101) } })).statusCode).toBe(400);
    expect(fake.bases).toHaveLength(0);
  });

  it('rejects a malformed id before calling Airtable', async () => {
    expect((await call(projects, { query: { id: "app1' or '1'='1" } })).statusCode).toBe(400);
    expect((await call(tables, { query: { projectId: 'nope' } })).statusCode).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  it('lists, reads and creates tables; unknown ids give 404', async () => {
    const { p, t } = await seed();
    const list = (await call(tables, { query: { projectId: p.id } })).body as any[];
    expect(list.map((x) => x.name)).toEqual(['Table 1', 'People']);
    expect(((await call(tables, { query: { projectId: p.id, id: t.id } })).body as any).name).toBe('People');
    expect((await call(tables, { query: { projectId: p.id, id: 'tblNOTEXISTING000' } })).statusCode).toBe(404);
    expect((await call(projects, { query: { id: 'appNOTEXISTING000' } })).statusCode).toBe(404);
  });

  it('offers no delete or rename for projects and tables', async () => {
    const { p, t } = await seed();
    expect((await call(projects, { method: 'DELETE', query: { id: p.id } })).statusCode).toBe(405);
    expect((await call(tables, { method: 'DELETE', query: { projectId: p.id, id: t.id } })).statusCode).toBe(405);
    expect((await call(columns, { method: 'DELETE', query: { projectId: p.id, tableId: t.id, id: 'fldX0000000000' } })).statusCode).toBe(405);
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
    expect(validateRow(cols, { n: 1.5, c: true, s: 'a', d: '2026-02-28', t: 'hi' })).toBeNull();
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

describe('columns (Airtable fields)', () => {
  it('creates each type with the right Airtable field type', async () => {
    const { p, t, col } = await seed();
    await col('When', 'date');
    await col('Done', 'checkbox');
    await col('Status', 'select', ['Open', 'Closed']);
    await col('Note', 'text');
    const fields = fake.bases.find((b) => b.id === p.id)!.tables.find((x) => x.id === t.id)!.fields;
    expect(fields.map((f) => [f.name, f.type])).toEqual([
      ['Name', 'singleLineText'],
      ['Age', 'number'],
      ['When', 'date'],
      ['Done', 'checkbox'],
      ['Status', 'singleSelect'],
      ['Note', 'singleLineText'],
    ]);
    const listed = (await call(columns, { query: { projectId: p.id, tableId: t.id } })).body as any[];
    expect(listed.find((c) => c.name === 'Status')).toMatchObject({ type: 'select', options: ['Open', 'Closed'] });
  });

  it('rejects an invalid type, a select without options, and a duplicate name', async () => {
    const { p, t, col } = await seed();
    const post = (body: any) => call(columns, { method: 'POST', body: { projectId: p.id, tableId: t.id, ...body } });
    expect((await post({ name: 'X', type: 'blob' })).statusCode).toBe(400);
    expect((await post({ name: 'X', type: 'select' })).statusCode).toBe(400);
    expect((await post({ name: 'age', type: 'number' })).statusCode).toBe(400); // duplicate, case-insensitive
    await col('Ok', 'text');
  });

  it('hides fields of types this app cannot edit', async () => {
    const { p, t } = await seed();
    const table = fake.bases[0].tables.find((x) => x.id === t.id)!;
    table.fields.push({ id: 'fldFORMULA000000', name: 'Calc', type: 'formula' });
    const listed = (await call(columns, { query: { projectId: p.id, tableId: t.id } })).body as any[];
    expect(listed.map((c) => c.name)).toEqual(['Name', 'Age']);
  });
});

describe('rows (Airtable records)', () => {
  it('rejects a number column given "abc" without calling Airtable to write', async () => {
    const { pid, tid, age } = await seed();
    const before = fake.calls.length;
    const res = await call(rows, { method: 'POST', body: { projectId: pid, tableId: tid, data: { [age.id]: 'abc' } } });
    expect(res.statusCode).toBe(400);
    expect(fake.calls.slice(before).some((c) => c.method === 'POST')).toBe(false);
  });

  it('creates, edits, clears and deletes a row', async () => {
    const { pid, tid, name, age } = await seed();
    const c = await call(rows, { method: 'POST', body: { projectId: pid, tableId: tid, data: { [name.id]: 'Ann', [age.id]: 30 } } });
    expect(c.statusCode).toBe(201);
    const id = (c.body as any).id;
    const base = { projectId: pid, tableId: tid, id };
    const u = await call(rows, { method: 'PATCH', query: base, body: { data: { [age.id]: 31 } } });
    expect((u.body as any).data).toEqual({ [name.id]: 'Ann', [age.id]: 31 });
    const cleared = await call(rows, { method: 'PATCH', query: base, body: { data: { [age.id]: null } } });
    expect((cleared.body as any).data).toEqual({ [name.id]: 'Ann' });
    expect((await call(rows, { method: 'DELETE', query: base })).statusCode).toBe(200);
    expect(((await call(rows, { query: { projectId: pid, tableId: tid } })).body as any).rows).toEqual([]);
  });

  it('pages with a cursor: 150 rows come back as 100 then 50', async () => {
    const { pid, tid } = await seed();
    for (let i = 0; i < 3; i++) {
      await call(rows, { method: 'POST', body: { projectId: pid, tableId: tid, rows: Array.from({ length: 50 }, () => ({})) } });
    }
    const p1 = (await call(rows, { query: { projectId: pid, tableId: tid } })).body as any;
    expect(p1.rows).toHaveLength(100);
    expect(p1.nextOffset).toBeTruthy();
    const p2 = (await call(rows, { query: { projectId: pid, tableId: tid, offset: p1.nextOffset } })).body as any;
    expect(p2.rows).toHaveLength(50);
    expect(p2.nextOffset).toBeNull();
  });

  it('sends bulk creates to Airtable 10 records at a time', async () => {
    const { pid, tid } = await seed();
    const before = fake.calls.length;
    const res = await call(rows, { method: 'POST', body: { projectId: pid, tableId: tid, rows: Array.from({ length: 25 }, () => ({})) } });
    expect((res.body as any).inserted).toBe(25);
    const posts = fake.calls.slice(before).filter((c) => c.method === 'POST' && c.body?.records);
    expect(posts.map((c) => c.body.records.length)).toEqual([10, 10, 5]);
  });

  it('validates every bulk row before writing any, and caps a bulk call', async () => {
    const { pid, tid, age } = await seed();
    const bad = await call(rows, { method: 'POST', body: { projectId: pid, tableId: tid, rows: [{ [age.id]: 1 }, { [age.id]: 'bad' }] } });
    expect(bad.statusCode).toBe(400);
    expect(fake.bases[0].tables.find((t) => t.id === tid)!.records).toHaveLength(0);
    const big = await call(rows, { method: 'POST', body: { projectId: pid, tableId: tid, rows: Array.from({ length: MAX_BULK + 1 }, () => ({})) } });
    expect(big.statusCode).toBe(400);
  });

  it('reports how many rows were saved when Airtable fails part-way', async () => {
    const { pid, tid } = await seed();
    const original = fake.fetch;
    let posts = 0;
    (globalThis as any).fetch = async (u: any, i: any) => {
      if (String(u).includes(`/${tid}`) && i?.method === 'POST' && ++posts === 2) return fake.fetch(u, { ...i, headers: {} }); // 401
      return original(u, i);
    };
    const res = await call(rows, { method: 'POST', body: { projectId: pid, tableId: tid, rows: Array.from({ length: 25 }, () => ({})) } });
    expect(res.statusCode).toBe(502);
    expect((res.body as any).error).toMatch(/10 of 25 rows were added/);
  });

  it('searches text and sorts numbers numerically; quotes in the search are escaped', async () => {
    const { pid, tid, name, age } = await seed();
    await call(rows, {
      method: 'POST',
      body: { projectId: pid, tableId: tid, rows: [{ [name.id]: 'Bob', [age.id]: 9 }, { [name.id]: 'Alice "Al"', [age.id]: 10 }, { [name.id]: 'Carol', [age.id]: 100 }] },
    });
    const found = (await call(rows, { query: { projectId: pid, tableId: tid, q: 'ali' } })).body as any;
    expect(found.rows).toHaveLength(1);
    const quoted = (await call(rows, { query: { projectId: pid, tableId: tid, q: '"Al"' } })).body as any;
    expect(quoted.rows).toHaveLength(1);
    const sorted = (await call(rows, { query: { projectId: pid, tableId: tid, sort: age.id, dir: 'desc' } })).body as any;
    expect(sorted.rows.map((r: any) => r.data[age.id])).toEqual([100, 10, 9]);
    const formula = fake.calls.filter((c) => c.path.endsWith(tid)).length;
    expect(formula).toBeGreaterThan(0);
  });

  it('rejects an unknown sort column', async () => {
    const { pid, tid } = await seed();
    const res = await call(rows, { query: { projectId: pid, tableId: tid, sort: "x'; drop" } });
    expect(res.statusCode).toBe(400);
  });
});
