import { db, type Queryable } from './_lib/db';
import { HttpError, body, methodNotAllowed, uuid, withAuth } from './_lib/http';
import { validateRow, type Column } from '../shared/validate';

export const PAGE_SIZE = 100;
export const MAX_BULK = 1000;

async function loadColumns(q: Queryable, tableId: string): Promise<Column[]> {
  const t = await q.query('select 1 from tables where id = $1', [tableId]);
  if (!t.rows[0]) throw new HttpError(404, 'Table not found');
  const r = await q.query('select id, type, options from columns where table_id = $1', [tableId]);
  return r.rows as Column[];
}

function data(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'data must be an object');
  return value as Record<string, unknown>;
}

export default withAuth(async (req, res) => {
  const id = req.query.id ? uuid(req.query.id, 'id') : null;

  switch (req.method) {
    case 'GET': {
      const tableId = uuid(req.query.tableId, 'tableId');
      const cols = await loadColumns(db, tableId);
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
      const params: unknown[] = [tableId];
      let where = 'table_id = $1';

      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (q) {
        params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
        where += ` and exists (select 1 from jsonb_each_text(data) e where e.value ilike $${params.length} escape '\\')`;
      }
      const total = (await db.query(`select count(*)::int as n from rows where ${where}`, params)).rows[0].n;

      let order = 'seq';
      const sort = typeof req.query.sort === 'string' ? req.query.sort : '';
      if (sort) {
        const col = cols.find((c) => c.id === sort);
        if (!col) throw new HttpError(400, 'Unknown sort column');
        params.push(col.id);
        const expr = col.type === 'number' ? `(data->>$${params.length})::numeric` : `data->>$${params.length}`;
        const dir = req.query.dir === 'desc' ? 'desc' : 'asc';
        order = `${expr} ${dir} nulls last, seq`;
      }
      params.push(PAGE_SIZE, (page - 1) * PAGE_SIZE);
      const r = await db.query(
        `select id, data from rows where ${where} order by ${order} limit $${params.length - 1} offset $${params.length}`,
        params,
      );
      return res.status(200).json({ rows: r.rows, total, page, pageSize: PAGE_SIZE });
    }

    case 'POST': {
      const b = body(req);
      const tableId = uuid(b.tableId, 'tableId');
      const cols = await loadColumns(db, tableId);

      if (Array.isArray(b.rows)) {
        if (b.rows.length < 1 || b.rows.length > MAX_BULK) throw new HttpError(400, `rows must contain 1 to ${MAX_BULK} items`);
        b.rows.forEach((row: unknown, i: number) => {
          const err = validateRow(cols, data(row));
          if (err) throw new HttpError(400, `Row ${i + 1}: ${err}`);
        });
        await db.transaction((tx) =>
          tx.query('insert into rows (table_id, data) select $1, x from jsonb_array_elements($2::jsonb) as x', [
            tableId,
            JSON.stringify(b.rows),
          ]),
        );
        return res.status(201).json({ inserted: b.rows.length });
      }

      const row = data(b.data ?? {});
      const err = validateRow(cols, row);
      if (err) throw new HttpError(400, err);
      const r = await db.query('insert into rows (table_id, data) values ($1, $2::jsonb) returning id, data', [
        tableId,
        JSON.stringify(row),
      ]);
      return res.status(201).json(r.rows[0]);
    }

    case 'PATCH': {
      if (!id) throw new HttpError(400, 'id is required');
      const patch = data(body(req).data);
      const existing = await db.query('select table_id from rows where id = $1', [id]);
      if (!existing.rows[0]) throw new HttpError(404, 'Row not found');
      const cols = await loadColumns(db, existing.rows[0].table_id);
      const err = validateRow(cols, patch);
      if (err) throw new HttpError(400, err);
      const r = await db.query('update rows set data = data || $2::jsonb, updated_at = now() where id = $1 returning id, data', [
        id,
        JSON.stringify(patch),
      ]);
      return res.status(200).json(r.rows[0]);
    }

    case 'DELETE': {
      if (!id) throw new HttpError(400, 'id is required');
      const r = await db.query('delete from rows where id = $1', [id]);
      if (!r.rowCount) throw new HttpError(404, 'Row not found');
      return res.status(200).json({ ok: true });
    }

    default:
      return methodNotAllowed();
  }
});
