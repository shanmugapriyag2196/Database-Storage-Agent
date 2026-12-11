import { createTable, getSchema } from './_lib/airtable.js';
import { HttpError, atId, body, methodNotAllowed, name, withAuth } from './_lib/http.js';

// A table is an Airtable table. Airtable has no API to delete one, so none is offered.
export default withAuth(async (req, res) => {
  switch (req.method) {
    case 'GET': {
      const projectId = atId('app', req.query.projectId, 'project');
      const tables = await getSchema(projectId);
      if (req.query.id) {
        const id = atId('tbl', req.query.id);
        const t = tables.find((x) => x.id === id);
        if (!t) throw new HttpError(404, 'Table not found');
        return res.status(200).json({ id: t.id, project_id: projectId, name: t.name });
      }
      return res.status(200).json(tables.map((t) => ({ id: t.id, project_id: projectId, name: t.name })));
    }
    case 'POST': {
      const b = body(req);
      const t = await createTable(atId('app', b.projectId, 'project'), name(b.name));
      return res.status(201).json({ id: t.id, project_id: b.projectId, name: t.name });
    }
    default:
      return methodNotAllowed();
  }
});
