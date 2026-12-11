import { parseCsv, toCsv } from '../shared/csv';
import projects from '../api/projects';
import tables from '../api/tables';
import columns from '../api/columns';
import rows from '../api/rows';
import exporter from '../api/export';
import { call, freshAirtable } from './helpers';

describe('csv', () => {
  it('round-trips commas, quotes, newlines and unicode', () => {
    const data = [
      ['a,b', 'say "hi"', 'line1\nline2'],
      ['ünïcödé ✓', '', ' padded '],
    ];
    expect(parseCsv(toCsv(['x', 'y', 'z'], data))).toEqual([['x', 'y', 'z'], ...data]);
  });
  it('handles CRLF, a BOM and blank lines', () => {
    expect(parseCsv('﻿a,b\r\n1,2\r\n\r\n3,4\r\n')).toEqual([['a', 'b'], ['1', '2'], ['3', '4']]);
  });
  it('parses a final line with no newline and an empty last cell', () => {
    expect(parseCsv('a,b\n1,')).toEqual([['a', 'b'], ['1', '']]);
  });
  it('returns no rows for empty input', () => {
    expect(parseCsv('')).toEqual([]);
  });
});

describe('export', () => {
  beforeEach(() => {
    freshAirtable();
  });

  async function seed() {
    const p = (await call(projects, { method: 'POST', body: { name: 'Proj' } })).body as any;
    const t = (await call(tables, { method: 'POST', body: { projectId: p.id, name: 'T/1: "x"' } })).body as any;
    const add = async (name: string, type: string) =>
      (await call(columns, { method: 'POST', body: { projectId: p.id, tableId: t.id, name, type } })).body as any;
    const txt = (await call(columns, { query: { projectId: p.id, tableId: t.id } })).body as any[]; // primary "Name"
    const num = await add('Qty', 'number');
    const chk = await add('Done', 'checkbox');
    return { p, t, txt: txt[0], num, chk };
  }
  const exp = (q: Record<string, string>) => call(exporter, { query: q });

  it('exports an empty table as a header-only CSV and [] JSON', async () => {
    const { p, t } = await seed();
    expect((await exp({ scope: 'table', projectId: p.id, id: t.id, format: 'csv' })).text).toBe('Name,Qty,Done\r\n');
    expect(JSON.parse((await exp({ scope: 'table', projectId: p.id, id: t.id, format: 'json' })).text)).toEqual([]);
  });

  it('neutralises spreadsheet formulas in text but keeps negative numbers', async () => {
    const { p, t, txt, num, chk } = await seed();
    await call(rows, { method: 'POST', body: { projectId: p.id, tableId: t.id, data: { [txt.id]: '=SUM(1,2)', [num.id]: -5, [chk.id]: true } } });
    const csv = await exp({ scope: 'table', projectId: p.id, id: t.id, format: 'csv' });
    expect(parseCsv(csv.text)).toEqual([['Name', 'Qty', 'Done'], ["'=SUM(1,2)", '-5', 'true']]);
    const json = await exp({ scope: 'table', projectId: p.id, id: t.id, format: 'json' });
    expect(JSON.parse(json.text)).toEqual([{ Name: '=SUM(1,2)', Qty: -5, Done: true }]);
  });

  it('sets a safe download filename', async () => {
    const { p, t } = await seed();
    const res = await exp({ scope: 'table', projectId: p.id, id: t.id, format: 'csv' });
    expect(String(res.headers['content-disposition'])).toMatch(/^attachment; filename="[A-Za-z0-9_.-]+\.csv"$/);
  });

  it('follows Airtable page cursors to export more than 100 rows', async () => {
    const { p, t, num } = await seed();
    for (let i = 0; i < 6; i++) {
      await call(rows, { method: 'POST', body: { projectId: p.id, tableId: t.id, rows: Array.from({ length: 50 }, (_, k) => ({ [num.id]: i * 50 + k })) } });
    }
    const csv = await exp({ scope: 'table', projectId: p.id, id: t.id, format: 'csv' });
    const parsed = parseCsv(csv.text);
    expect(parsed.length).toBe(301);
    expect(new Set(parsed.slice(1).map((r) => r[1])).size).toBe(300);
  });

  it('exports a whole project as JSON with tables, columns and rows', async () => {
    const { p, t, txt } = await seed();
    await call(rows, { method: 'POST', body: { projectId: p.id, tableId: t.id, data: { [txt.id]: 'hello' } } });
    const out = JSON.parse((await exp({ scope: 'project', id: p.id })).text);
    expect(out.project.name).toBe('Proj');
    expect(out.tables.map((x: any) => x.name)).toEqual(['Table 1', 'T/1: "x"']);
    expect(out.tables[1].columns.map((c: any) => c.name)).toEqual(['Name', 'Qty', 'Done']);
    expect(out.tables[1].rows).toEqual([{ Name: 'hello' }]);
  });

  it('requires a session and a valid format', async () => {
    const { p, t } = await seed();
    expect((await call(exporter, { anonymous: true, query: { scope: 'table', projectId: p.id, id: t.id } })).statusCode).toBe(401);
    expect((await exp({ scope: 'table', projectId: p.id, id: t.id, format: 'xml' })).statusCode).toBe(400);
  });
});
