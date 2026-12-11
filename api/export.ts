import type { VercelResponse } from '@vercel/node';
import { csvLine } from '../shared/csv';
import { db } from './_lib/db';
import { HttpError, methodNotAllowed, uuid, withAuth } from './_lib/http';

const BATCH = 1000;

type Col = { id: string; name: string; type: string };

function safeFile(name: string, ext: string): string {
  const base = name.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'export';
  return `${base}.${ext}`;
}

/** Unique, stable headers: duplicate column names get " (2)", " (3)" ... */
function headers(cols: Col[]): string[] {
  const seen = new Map<string, number>();
  return cols.map((c) => {
    const n = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, n);
    return n === 1 ? c.name : `${c.name} (${n})`;
  });
}

// A cell that starts with one of these is treated as a formula by spreadsheet apps.
function guard(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function csvValue(col: Col, v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? guard(v) : String(v);
}

async function* batches(tableId: string): AsyncGenerator<{ data: Record<string, unknown> }[]> {
  let after = 0;
  for (;;) {
    const r = await db.query('select data, seq::text as last_seq from rows where table_id = $1 and seq > $2 order by seq limit $3', [
      tableId,
      after,
      BATCH,
    ]);
    if (!r.rows.length) return;
    yield r.rows;
    after = Number(r.rows[r.rows.length - 1].last_seq);
    if (r.rows.length < BATCH) return;
  }
}

async function columnsOf(tableId: string): Promise<Col[]> {
  return (await db.query('select id, name, type from columns where table_id = $1 order by position, id', [tableId])).rows;
}

function keyed(cols: Col[], heads: string[], data: Record<string, unknown>): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  cols.forEach((c, i) => {
    if (data[c.id] !== undefined && data[c.id] !== null) o[heads[i]] = data[c.id];
  });
  return o;
}

async function streamJsonRows(res: VercelResponse, tableId: string, cols: Col[], heads: string[]) {
  res.write('[');
  let first = true;
  for await (const batch of batches(tableId)) {
    for (const r of batch) {
      res.write((first ? '' : ',') + JSON.stringify(keyed(cols, heads, r.data)));
      first = false;
    }
  }
  res.write(']');
}

export default withAuth(async (req, res) => {
  if (req.method !== 'GET') return methodNotAllowed();
  const id = uuid(req.query.id, 'id');
  const scope = req.query.scope;

  if (scope === 'table') {
    const format = req.query.format ?? 'csv';
    if (format !== 'csv' && format !== 'json') throw new HttpError(400, 'format must be csv or json');
    const t = (await db.query('select id, name from tables where id = $1', [id])).rows[0];
    if (!t) throw new HttpError(404, 'Table not found');
    const cols = await columnsOf(id);
    const heads = headers(cols);

    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile(t.name, format)}"`);
    if (format === 'csv') {
      res.write(csvLine(heads.map(guard)));
      for await (const batch of batches(id)) {
        res.write(batch.map((r) => csvLine(cols.map((c) => csvValue(c, r.data[c.id])))).join(''));
      }
    } else {
      await streamJsonRows(res, id, cols, heads);
    }
    return res.end();
  }

  if (scope === 'project') {
    const p = (await db.query('select id, name, description from projects where id = $1', [id])).rows[0];
    if (!p) throw new HttpError(404, 'Project not found');
    const tbls = (await db.query('select id, name from tables where project_id = $1 order by position, created_at', [id])).rows;

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile(p.name, 'json')}"`);
    res.write(`{"project":${JSON.stringify({ name: p.name, description: p.description })},"tables":[`);
    for (let i = 0; i < tbls.length; i++) {
      const cols = await columnsOf(tbls[i].id);
      const heads = headers(cols);
      res.write(
        `${i ? ',' : ''}{"name":${JSON.stringify(tbls[i].name)},"columns":${JSON.stringify(
          cols.map((c, k) => ({ name: heads[k], type: c.type })),
        )},"rows":`,
      );
      await streamJsonRows(res, tbls[i].id, cols, heads);
      res.write('}');
    }
    res.write(']}');
    return res.end();
  }

  throw new HttpError(400, 'scope must be table or project');
});
