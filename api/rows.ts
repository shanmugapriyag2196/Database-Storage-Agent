import { createRecord, createRecords, deleteRecord, getTable, listRecords, toColumns, updateRecord, PAGE_SIZE } from './_lib/airtable.js';
import { HttpError, atId, body, methodNotAllowed, withAuth } from './_lib/http.js';
import { validateRow } from '../shared/validate.js';

export { PAGE_SIZE };
// Airtable accepts 10 records per request and 5 requests per second, so 200 rows is about 4 seconds.
export const MAX_BULK = 200;

function data(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'data must be an object');
  return value as Record<string, unknown>;
}

const toRow = (r: { id: string; fields: Record<string, unknown> }) => ({ id: r.id, data: r.fields });

export default withAuth(async (req, res) => {
  const source = req.method === 'GET' || req.method === 'DELETE' || req.method === 'PATCH' ? req.query : body(req);
  const projectId = atId('app', source.projectId, 'project');
  const tableId = atId('tbl', source.tableId, 'table');

  switch (req.method) {
    case 'GET': {
      const cols = toColumns(await getTable(projectId, tableId));
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      let filter: string | undefined;
      if (q && cols.length) {
        const s = q.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        filter = `OR(${cols.map((c) => `SEARCH(LOWER("${s}"), LOWER({${c.id}}&""))`).join(',')})`;
      }
      let sort: { field: string; dir: 'asc' | 'desc' } | undefined;
      if (typeof req.query.sort === 'string' && req.query.sort) {
        const col = cols.find((c) => c.id === req.query.sort);
        if (!col) throw new HttpError(400, 'Unknown sort column');
        sort = { field: col.id, dir: req.query.dir === 'desc' ? 'desc' : 'asc' };
      }
      const offset = typeof req.query.offset === 'string' && req.query.offset ? req.query.offset : undefined;
      const r = await listRecords(projectId, tableId, { offset, filter, sort });
      return res.status(200).json({ rows: r.records.map(toRow), nextOffset: r.offset ?? null, pageSize: PAGE_SIZE });
    }

    case 'POST': {
      const b = source as Record<string, any>;
      const cols = toColumns(await getTable(projectId, tableId));

      if (Array.isArray(b.rows)) {
        if (b.rows.length < 1 || b.rows.length > MAX_BULK) throw new HttpError(400, `rows must contain 1 to ${MAX_BULK} items`);
        b.rows.forEach((row: unknown, i: number) => {
          const err = validateRow(cols, data(row));
          if (err) throw new HttpError(400, `Row ${i + 1}: ${err}`);
        });
        let inserted = 0;
        try {
          inserted = await createRecords(projectId, tableId, b.rows, (n) => (inserted = n));
        } catch (e) {
          if (e instanceof HttpError) throw new HttpError(e.status, `${e.message} (${inserted} of ${b.rows.length} rows were added before the error)`);
          throw e;
        }
        return res.status(201).json({ inserted });
      }

      const row = data(b.data ?? {});
      const err = validateRow(cols, row);
      if (err) throw new HttpError(400, err);
      return res.status(201).json(toRow(await createRecord(projectId, tableId, row)));
    }

    case 'PATCH': {
      const id = atId('rec', req.query.id, 'row');
      const patch = data(body(req).data);
      const cols = toColumns(await getTable(projectId, tableId));
      const err = validateRow(cols, patch);
      if (err) throw new HttpError(400, err);
      return res.status(200).json(toRow(await updateRecord(projectId, tableId, id, patch)));
    }

    case 'DELETE': {
      await deleteRecord(projectId, tableId, atId('rec', req.query.id, 'row'));
      return res.status(200).json({ ok: true });
    }

    default:
      return methodNotAllowed();
  }
});
