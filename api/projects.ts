import { db } from './_lib/db';
import { HttpError, body, methodNotAllowed, name, uuid, withAuth } from './_lib/http';

export default withAuth(async (req, res) => {
  const id = req.query.id ? uuid(req.query.id, 'id') : null;

  switch (req.method) {
    case 'GET': {
      if (id) {
        const r = await db.query('select id, name, description, created_at from projects where id = $1', [id]);
        if (!r.rows[0]) throw new HttpError(404, 'Project not found');
        return res.status(200).json(r.rows[0]);
      }
      const r = await db.query(
        `select p.id, p.name, p.description, p.created_at,
                (select count(*)::int from tables t where t.project_id = p.id) as table_count
           from projects p order by p.created_at desc`,
      );
      return res.status(200).json(r.rows);
    }
    case 'POST': {
      const b = body(req);
      const description = typeof b.description === 'string' ? b.description.slice(0, 1000) : '';
      const r = await db.query('insert into projects (name, description) values ($1, $2) returning id, name, description, created_at', [
        name(b.name),
        description,
      ]);
      return res.status(201).json(r.rows[0]);
    }
    case 'PATCH': {
      if (!id) throw new HttpError(400, 'id is required');
      const b = body(req);
      const r = await db.query(
        `update projects set name = coalesce($2, name), description = coalesce($3, description)
          where id = $1 returning id, name, description, created_at`,
        [id, b.name === undefined ? null : name(b.name), typeof b.description === 'string' ? b.description.slice(0, 1000) : null],
      );
      if (!r.rows[0]) throw new HttpError(404, 'Project not found');
      return res.status(200).json(r.rows[0]);
    }
    case 'DELETE': {
      if (!id) throw new HttpError(400, 'id is required');
      const r = await db.query('delete from projects where id = $1', [id]);
      if (!r.rowCount) throw new HttpError(404, 'Project not found');
      return res.status(200).json({ ok: true });
    }
    default:
      return methodNotAllowed();
  }
});
