import { createBase, listBases } from './_lib/airtable.js';
import { HttpError, atId, body, methodNotAllowed, name, withAuth } from './_lib/http.js';

// A project is an Airtable base. Airtable has no API to delete or rename a base, so neither is offered.
export default withAuth(async (req, res) => {
  switch (req.method) {
    case 'GET': {
      const id = req.query.id ? atId('app', req.query.id) : null;
      const bases = await listBases();
      if (id) {
        const found = bases.find((b) => b.id === id);
        if (!found) throw new HttpError(404, 'Project not found');
        return res.status(200).json(found);
      }
      return res.status(200).json(bases);
    }
    case 'POST':
      return res.status(201).json(await createBase(name(body(req).name)));
    default:
      return methodNotAllowed();
  }
});
