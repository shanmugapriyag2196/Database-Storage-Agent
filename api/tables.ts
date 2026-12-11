import { db } from './_lib/db';
import { HttpError, body, methodNotAllowed, name, uuid, withAuth } from './_lib/http';

export default withAuth(async (req, res) => {
  const id = req.query.id ? uuid(req.query.id, 'id') : null;

  switch (req.method) {
    case 'GET': {
      if (id) {
        const r = await db.query(
          `select t.id, t.project_id, t.name, p.name as project_name
             from tables t join projects p on p.id = t.project_id where t.id = $1`,
          [id],
        );
        if (!r.rows[0]) throw new HttpError(404, 'Table not found');
        return res.status(200).json(r.rows[0]);
      }
      const projectId = uuid(req.query.projectId, 'projectId');
      const r = await db.query(
        `select t.id, t.project_id, t.name, t.position,
                (select count(*)::int from rows r where r.table_id = t.id) as row_count
           from tables t where t.project_id = $1 order by t.position, t.created_at`,
        [projectId],
      );
      return res.status(200).json(r.rows);
    }
    case 'POST': {
      const b = body(req);
      const projectId = uuid(b.projectId, 'projectId');
      const exists = await db.query('select 1 from projects where id = $1', [projectId]);
      if (!exists.rows[0]) throw new HttpError(404, 'Project not found');
      const r = await db.query(
        `insert into tables (project_id, name, position)
         values ($1, $2, (select coalesce(max(position), 0) + 1 from tables where project_id = $1))
         returning id, project_id, name, position`,
        [projectId, name(b.name)],
      );
      return res.status(201).json(r.rows[0]);
    }
    case 'PATCH': {
      if (!id) throw new HttpError(400, 'id is required');
      const r = await db.query('update tables set name = $2 where id = $1 returning id, project_id, name, position', [
        id,
        name(body(req).name),
      ]);
      if (!r.rows[0]) throw new HttpError(404, 'Table not found');
      return res.status(200).json(r.rows[0]);
    }
    case 'DELETE': {
      if (!id) throw new HttpError(400, 'id is required');
      const r = await db.query('delete from tables where id = $1', [id]);
      if (!r.rowCount) throw new HttpError(404, 'Table not found');
      return res.status(200).json({ ok: true });
    }
    default:
      return methodNotAllowed();
  }
});
