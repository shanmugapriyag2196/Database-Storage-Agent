import type { VercelResponse } from '@vercel/node';
import { csvLine } from '../shared/csv.js';
import { getSchema, listBases, listRecords, toColumns, type AtTable, type NamedColumn } from './_lib/airtable.js';
import { HttpError, atId, methodNotAllowed, withAuth } from './_lib/http.js';

function safeFile(name: string, ext: string): string {
  const base = name.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'export';
  return `${base}.${ext}`;
}

/** Unique, stable headers: duplicate column names get " (2)", " (3)" ... */
function headers(cols: NamedColumn[]): string[] {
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

function csvValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? guard(v) : String(v);
}

/** Reads every record of a table, one Airtable page (100 records) at a time. */
async function* pages(baseId: string, tableId: string): AsyncGenerator<Record<string, unknown>[]> {
  let offset: string | undefined;
  do {
    const r = await listRecords(baseId, tableId, { offset });
    if (r.records.length) yield r.records.map((x) => x.fields);
    offset = r.offset;
  } while (offset);
}

function keyed(cols: NamedColumn[], heads: string[], data: Record<string, unknown>): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  cols.forEach((c, i) => {
    if (data[c.id] !== undefined && data[c.id] !== null) o[heads[i]] = data[c.id];
  });
  return o;
}

async function streamJsonRows(res: VercelResponse, baseId: string, table: AtTable, cols: NamedColumn[], heads: string[]) {
  res.write('[');
  let first = true;
  for await (const batch of pages(baseId, table.id)) {
    for (const data of batch) {
      res.write((first ? '' : ',') + JSON.stringify(keyed(cols, heads, data)));
      first = false;
    }
  }
  res.write(']');
}

export default withAuth(async (req, res) => {
  if (req.method !== 'GET') return methodNotAllowed();
  const scope = req.query.scope;

  if (scope === 'table') {
    const format = req.query.format ?? 'csv';
    if (format !== 'csv' && format !== 'json') throw new HttpError(400, 'format must be csv or json');
    const baseId = atId('app', req.query.projectId, 'project');
    const tableId = atId('tbl', req.query.id, 'table');
    const table = (await getSchema(baseId)).find((t) => t.id === tableId);
    if (!table) throw new HttpError(404, 'Table not found');
    const cols = toColumns(table);
    const heads = headers(cols);

    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile(table.name, format)}"`);
    if (format === 'csv') {
      res.write(csvLine(heads.map(guard)));
      for await (const batch of pages(baseId, tableId)) {
        res.write(batch.map((data) => csvLine(cols.map((c) => csvValue(data[c.id])))).join(''));
      }
    } else {
      await streamJsonRows(res, baseId, table, cols, heads);
    }
    return res.end();
  }

  if (scope === 'project') {
    const baseId = atId('app', req.query.id, 'project');
    const project = (await listBases()).find((b) => b.id === baseId);
    if (!project) throw new HttpError(404, 'Project not found');
    const tables = await getSchema(baseId);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile(project.name, 'json')}"`);
    res.write(`{"project":${JSON.stringify({ name: project.name })},"tables":[`);
    for (let i = 0; i < tables.length; i++) {
      const cols = toColumns(tables[i]);
      const heads = headers(cols);
      res.write(
        `${i ? ',' : ''}{"name":${JSON.stringify(tables[i].name)},"columns":${JSON.stringify(
          cols.map((c, k) => ({ name: heads[k], type: c.type })),
        )},"rows":`,
      );
      await streamJsonRows(res, baseId, tables[i], cols, heads);
      res.write('}');
    }
    res.write(']}');
    return res.end();
  }

  throw new HttpError(400, 'scope must be table or project');
});
