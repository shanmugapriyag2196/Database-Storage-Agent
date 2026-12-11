import { createField, getTable, toColumns } from './_lib/airtable.js';
import { HttpError, atId, body, methodNotAllowed, name, withAuth } from './_lib/http.js';
import { COLUMN_TYPES, validateOptions } from '../shared/validate.js';

// A column is an Airtable field. Airtable has no API to delete a field or change its type, so neither is offered.
export default withAuth(async (req, res) => {
  switch (req.method) {
    case 'GET': {
      const table = await getTable(atId('app', req.query.projectId, 'project'), atId('tbl', req.query.tableId, 'table'));
      return res.status(200).json(toColumns(table));
    }
    case 'POST': {
      const b = body(req);
      const projectId = atId('app', b.projectId, 'project');
      const tableId = atId('tbl', b.tableId, 'table');
      if (!COLUMN_TYPES.includes(b.type)) throw new HttpError(400, `type must be one of ${COLUMN_TYPES.join(', ')}`);
      let options: string[] = [];
      if (b.type === 'select') {
        const o = validateOptions(b.options ?? []);
        if (!o || o.length < 1) throw new HttpError(400, 'A select column needs 1 to 50 options');
        options = o;
      }
      const field = await createField(projectId, tableId, name(b.name), b.type, options);
      const table = await getTable(projectId, tableId);
      const created = toColumns(table).find((c) => c.id === field.id);
      return res.status(201).json(created);
    }
    default:
      return methodNotAllowed();
  }
});
