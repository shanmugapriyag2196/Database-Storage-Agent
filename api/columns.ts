import { db } from './_lib/db';
import { HttpError, body, methodNotAllowed, name, uuid, withAuth } from './_lib/http';
import { COLUMN_TYPES, validateOptions } from '../shared/validate';

const COLS = 'id, table_id, name, type, options, position';

export default withAuth(async (req, res) => {
  const id = req.query.id ? uuid(req.query.id, 'id') : null;

  switch (req.method) {
    case 'GET': {
      const tableId = uuid(req.query.tableId, 'tableId');
      const r = await db.query(`select ${COLS} from columns where table_id = $1 order by position, id`, [tableId]);
      return res.status(200).json(r.rows);
    }
    case 'POST': {
      const b = body(req);
      const tableId = uuid(b.tableId, 'tableId');
      if (!COLUMN_TYPES.includes(b.type)) throw new HttpError(400, `type must be one of ${COLUMN_TYPES.join(', ')}`);
      let options: string[] = [];
      if (b.type === 'select') {
        const o = validateOptions(b.options ?? []);
        if (!o) throw new HttpError(400, 'options must be up to 50 non-empty strings');
        options = o;
      }
      const exists = await db.query('select 1 from tables where id = $1', [tableId]);
      if (!exists.rows[0]) throw new HttpError(404, 'Table not found');
      const r = await db.query(
        `insert into columns (table_id, name, type, options, position)
         values ($1, $2, $3, $4::jsonb, (select coalesce(max(position), 0) + 1 from columns where table_id = $1))
         returning ${COLS}`,
        [tableId, name(b.name), b.type, JSON.stringify(options)],
      );
      return res.status(201).json(r.rows[0]);
    }
    case 'PATCH': {
      if (!id) throw new HttpError(400, 'id is required');
      const b = body(req);
      const current = await db.query('select type from columns where id = $1', [id]);
      if (!current.rows[0]) throw new HttpError(404, 'Column not found');
      let options: string | null = null;
      if (b.options !== undefined) {
        if (current.rows[0].type !== 'select') throw new HttpError(400, 'Only select columns have options');
        const o = validateOptions(b.options);
        if (!o) throw new HttpError(400, 'options must be up to 50 non-empty strings');
        options = JSON.stringify(o);
      }
      const r = await db.query(
        `update columns set name = coalesce($2, name), options = coalesce($3::jsonb, options) where id = $1 returning ${COLS}`,
        [id, b.name === undefined ? null : name(b.name), options],
      );
      return res.status(200).json(r.rows[0]);
    }
    case 'DELETE': {
      if (!id) throw new HttpError(400, 'id is required');
      await db.transaction(async (tx) => {
        const r = await tx.query('delete from columns where id = $1 returning table_id', [id]);
        if (!r.rows[0]) throw new HttpError(404, 'Column not found');
        await tx.query('update rows set data = data - $2 where table_id = $1', [r.rows[0].table_id, id]);
      });
      return res.status(200).json({ ok: true });
    }
    default:
      return methodNotAllowed();
  }
});
