import { parseCsv, toCsv } from '../shared/csv';
import projects from '../api/projects';
import tables from '../api/tables';
import columns from '../api/columns';
import rows from '../api/rows';
import exporter from '../api/export';
import { call, freshDb } from './helpers';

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
  beforeEach(async () => {
    await freshDb();
  });

  async function seed() {
    const p = (await call(projects, { method: 'POST', body: { name: 'Proj' } })).body as any;
    const t = (await call(tables, { method: 'POST', body: { projectId: p.id, name: 'T/1: "x"' } })).body as any;
    const txt = (await call(columns, { method: 'POST', body: { tableId: t.id, name: 'Note', type: 'text' } })).body as any;
    const num = (await call(columns, { method: 'POST', body: { tableId: t.id, name: 'Qty', type: 'number' } })).body as any;
    const chk = (await call(columns, { method: 'POST', body: { tableId: t.id, name: 'Done', type: 'checkbox' } })).body as any;
    return { p, t, txt, num, chk };
  }

  it('exports an empty table as a header-only CSV and [] JSON', async () => {
    const { t } = await seed();
    const csv = await call(exporter, { query: { scope: 'table', id: t.id, format: 'csv' } });
    expect(csv.text).toBe('Note,Qty,Done\r\n');
    const json = await call(exporter, { query: { scope: 'table', id: t.id, format: 'json' } });
    expect(JSON.parse(json.text)).toEqual([]);
  });

  it('neutralises spreadsheet formulas in text but keeps negative numbers', async () => {
    const { t, txt, num, chk } = await seed();
    await call(rows, { method: 'POST', body: { tableId: t.id, data: { [txt.id]: '=SUM(1,2)', [num.id]: -5, [chk.id]: true } } });
    const csv = await call(exporter, { query: { scope: 'table', id: t.id, format: 'csv' } });
    expect(parseCsv(csv.text)).toEqual([['Note', 'Qty', 'Done'], ["'=SUM(1,2)", '-5', 'true']]);
    const json = await call(exporter, { query: { scope: 'table', id: t.id, format: 'json' } });
    expect(JSON.parse(json.text)).toEqual([{ Note: '=SUM(1,2)', Qty: -5, Done: true }]);
  });

  it('sets a safe download filename', async () => {
    const { t } = await seed();
    const res = await call(exporter, { query: { scope: 'table', id: t.id, format: 'csv' } });
    const disp = String(res.headers['content-disposition']);
    expect(disp).toMatch(/^attachment; filename="[A-Za-z0-9_.-]+\.csv"$/);
  });

  it('exports more rows than one batch', async () => {
    const { t, num } = await seed();
    for (let i = 0; i < 3; i++) {
      await call(rows, { method: 'POST', body: { tableId: t.id, rows: Array.from({ length: 1000 }, (_, k) => ({ [num.id]: i * 1000 + k })) } });
    }
    const csv = await call(exporter, { query: { scope: 'table', id: t.id, format: 'csv' } });
    expect(parseCsv(csv.text).length).toBe(3001);
  });

  it('exports a whole project as JSON with tables, columns and rows', async () => {
    const { p, t, txt } = await seed();
    await call(rows, { method: 'POST', body: { tableId: t.id, data: { [txt.id]: 'hello' } } });
    const res = await call(exporter, { query: { scope: 'project', id: p.id } });
    const out = JSON.parse(res.text);
    expect(out.project.name).toBe('Proj');
    expect(out.tables[0].columns.map((c: any) => c.name)).toEqual(['Note', 'Qty', 'Done']);
    expect(out.tables[0].rows).toEqual([{ Note: 'hello' }]);
  });

  it('requires a session and a valid format', async () => {
    const { t } = await seed();
    expect((await call(exporter, { anonymous: true, query: { scope: 'table', id: t.id } })).statusCode).toBe(401);
    expect((await call(exporter, { query: { scope: 'table', id: t.id, format: 'xml' } })).statusCode).toBe(400);
  });
});
