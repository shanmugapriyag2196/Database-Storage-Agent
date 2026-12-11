/**
 * In-memory stand-in for the parts of the Airtable Web API this app uses, written from Airtable's
 * public documentation. It is NOT the real service: run scripts/airtable-smoke.ts with a real token
 * to check the assumptions encoded here. No test framework imports, so the dev server can use it too.
 */
export type FakeField = { id: string; name: string; type: string; options?: any };
export type FakeTable = { id: string; name: string; primaryFieldId: string; fields: FakeField[]; records: { id: string; createdTime: string; fields: Record<string, unknown> }[] };
export type FakeBase = { id: string; name: string; tables: FakeTable[] };

export const FAKE_TOKEN = 'pat-test-token';

let counter = 0;
function newId(prefix: string): string {
  counter++;
  return prefix + counter.toString(36).padStart(14, '0');
}

const PRIMARY_OK = ['singleLineText', 'multilineText', 'number', 'date'];
const FIELD_TYPES = ['singleLineText', 'multilineText', 'number', 'date', 'checkbox', 'singleSelect'];

export class FakeAirtable {
  bases: FakeBase[] = [];
  calls: { method: string; path: string; body?: any }[] = [];
  rateLimitNext = 0; // answer the next N requests with 429
  workspaceIds = ['wspTEST000000001'];
  unsupportedFieldNames = new Set<string>();

  private respond(status: number, body: unknown) {
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) } as Response;
  }
  private err(status: number, type: string, message = type) {
    return this.respond(status, { error: { type, message } });
  }

  fetch = async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    this.calls.push({ method, path: url.pathname, body });

    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    if (auth !== `Bearer ${FAKE_TOKEN}`) return this.err(401, 'AUTHENTICATION_REQUIRED');
    if (this.rateLimitNext > 0) {
      this.rateLimitNext--;
      return this.err(429, 'RATE_LIMIT_REACHED');
    }
    const parts = url.pathname.split('/').filter(Boolean); // v0, ...
    const q = url.searchParams;

    // ---- meta ----
    if (parts[1] === 'meta' && parts[2] === 'bases') {
      if (parts.length === 3 && method === 'GET') {
        return this.respond(200, { bases: this.bases.map((b) => ({ id: b.id, name: b.name, permissionLevel: 'create' })) });
      }
      if (parts.length === 3 && method === 'POST') {
        if (!body?.name || !this.workspaceIds.includes(body.workspaceId)) return this.err(422, 'INVALID_REQUEST_BODY', 'workspaceId');
        if (!Array.isArray(body.tables) || !body.tables.length) return this.err(422, 'INVALID_REQUEST_BODY', 'tables');
        const base: FakeBase = { id: newId('app'), name: body.name, tables: [] };
        for (const t of body.tables) {
          const made = this.makeTable(t);
          if (typeof made === 'string') return this.err(422, 'INVALID_REQUEST_BODY', made);
          base.tables.push(made);
        }
        this.bases.push(base);
        return this.respond(200, { id: base.id, tables: base.tables.map(strip) });
      }
      const base = this.bases.find((b) => b.id === parts[3]);
      if (!base) return this.err(404, 'NOT_FOUND');
      if (parts[4] === 'tables' && parts.length === 5 && method === 'GET') return this.respond(200, { tables: base.tables.map(strip) });
      if (parts[4] === 'tables' && parts.length === 5 && method === 'POST') {
        if (base.tables.some((t) => t.name.toLowerCase() === String(body?.name).toLowerCase())) return this.err(422, 'DUPLICATE_TABLE_NAME');
        const made = this.makeTable(body);
        if (typeof made === 'string') return this.err(422, 'INVALID_REQUEST_BODY', made);
        base.tables.push(made);
        return this.respond(200, strip(made));
      }
      if (parts[4] === 'tables' && parts[6] === 'fields' && method === 'POST') {
        const table = base.tables.find((t) => t.id === parts[5]);
        if (!table) return this.err(404, 'NOT_FOUND');
        const f = this.makeField(body, table);
        if (typeof f === 'string') return this.err(422, 'INVALID_REQUEST_BODY', f);
        table.fields.push(f);
        return this.respond(200, f);
      }
      return this.err(404, 'NOT_FOUND');
    }

    // ---- records: /v0/{base}/{table}[/{record}] ----
    const base = this.bases.find((b) => b.id === parts[1]);
    const table = base?.tables.find((t) => t.id === parts[2]);
    if (!base || !table) return this.err(404, 'NOT_FOUND');
    const byId = q.get('returnFieldsByFieldId') === 'true' || body?.returnFieldsByFieldId === true;
    const shape = (r: FakeTable['records'][number]) => ({
      id: r.id,
      createdTime: r.createdTime,
      fields: byId ? r.fields : Object.fromEntries(Object.entries(r.fields).map(([k, v]) => [table.fields.find((f) => f.id === k)!.name, v])),
    });

    if (parts.length === 3 && method === 'GET') return this.list(table, q, shape);

    if (parts.length === 3 && method === 'POST') {
      const recs = body?.records;
      if (!Array.isArray(recs) || recs.length < 1 || recs.length > 10) return this.err(422, 'INVALID_REQUEST', 'records must contain 1 to 10 items');
      const made = [];
      for (const r of recs) {
        const fields = this.cleanFields(table, r.fields ?? {});
        if (typeof fields === 'string') return this.err(422, 'INVALID_VALUE_FOR_COLUMN', fields);
        made.push({ id: newId('rec'), createdTime: new Date().toISOString(), fields });
      }
      table.records.push(...made);
      return this.respond(200, { records: made.map(shape) });
    }

    const rec = table.records.find((r) => r.id === parts[3]);
    if (!rec) return this.err(404, 'NOT_FOUND');
    if (method === 'PATCH') {
      const fields = this.cleanFields(table, body?.fields ?? {});
      if (typeof fields === 'string') return this.err(422, 'INVALID_VALUE_FOR_COLUMN', fields);
      for (const [k, v] of Object.entries(body.fields ?? {})) if (v === null || v === false) delete rec.fields[k];
      Object.assign(rec.fields, fields);
      return this.respond(200, shape(rec));
    }
    if (method === 'DELETE') {
      table.records.splice(table.records.indexOf(rec), 1);
      return this.respond(200, { id: rec.id, deleted: true });
    }
    return this.err(404, 'NOT_FOUND');
  };

  private makeField(f: any, table?: FakeTable): FakeField | string {
    if (!f?.name || !FIELD_TYPES.includes(f.type)) return 'field';
    if (table?.fields.some((x) => x.name.toLowerCase() === f.name.toLowerCase())) return 'DUPLICATE_FIELD_NAME';
    if (f.type === 'singleSelect' && !Array.isArray(f.options?.choices)) return 'choices';
    if (f.type === 'number' && !(f.options?.precision >= 0 && f.options.precision <= 8)) return 'precision';
    if (f.type === 'date' && !f.options?.dateFormat?.name) return 'dateFormat';
    return { id: newId('fld'), name: f.name, type: f.type, ...(f.options ? { options: f.type === 'singleSelect' ? { choices: f.options.choices.map((c: any) => ({ id: newId('sel'), ...c })) } : f.options } : {}) };
  }

  private makeTable(t: any): FakeTable | string {
    if (!t?.name || !Array.isArray(t.fields) || !t.fields.length) return 'table';
    if (!PRIMARY_OK.includes(t.fields[0].type)) return 'primary field type';
    const fields: FakeField[] = [];
    for (const f of t.fields) {
      const made = this.makeField(f, { fields } as FakeTable);
      if (typeof made === 'string') return made;
      fields.push(made);
    }
    return { id: newId('tbl'), name: t.name, primaryFieldId: fields[0].id, fields, records: [] };
  }

  /** Validates writes the way Airtable does without typecast; false and null clear a cell. */
  private cleanFields(table: FakeTable, input: Record<string, unknown>): Record<string, unknown> | string {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      const f = table.fields.find((x) => x.id === key || x.name === key);
      if (!f) return `Unknown field name: "${key}"`;
      if (value === null || (f.type === 'checkbox' && value === false)) continue;
      const bad = () => `Field "${f.name}" cannot accept the provided value`;
      switch (f.type) {
        case 'number':
          if (typeof value !== 'number') return bad();
          break;
        case 'checkbox':
          if (typeof value !== 'boolean') return bad();
          break;
        case 'date':
          if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return bad();
          break;
        case 'singleSelect':
          if (typeof value !== 'string' || !f.options.choices.some((c: any) => c.name === value)) return bad();
          break;
        default:
          if (typeof value !== 'string') return bad();
      }
      out[f.id] = value;
    }
    return out;
  }

  private list(table: FakeTable, q: URLSearchParams, shape: (r: FakeTable['records'][number]) => unknown) {
    const pageSize = Number(q.get('pageSize') ?? 100);
    if (pageSize > 100) return this.err(422, 'INVALID_REQUEST', 'pageSize');
    let recs = [...table.records];

    const formula = q.get('filterByFormula');
    if (formula) {
      const m = formula.match(/SEARCH\(LOWER\("((?:[^"\\]|\\.)*)"\)/);
      if (!m) return this.err(422, 'INVALID_FILTER_BY_FORMULA');
      const needle = m[1].replace(/\\(.)/g, '$1').toLowerCase();
      recs = recs.filter((r) => Object.values(r.fields).some((v) => String(v).toLowerCase().includes(needle)));
    }
    const sortField = q.get('sort[0][field]');
    if (sortField) {
      const f = table.fields.find((x) => x.id === sortField || x.name === sortField);
      if (!f) return this.err(422, 'INVALID_SORT');
      const dir = q.get('sort[0][direction]') === 'desc' ? -1 : 1;
      recs.sort((a, b) => {
        const x = a.fields[f.id] as any;
        const y = b.fields[f.id] as any;
        if (x === undefined && y === undefined) return 0;
        if (x === undefined) return 1; // empty last
        if (y === undefined) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * dir;
      });
    }
    const start = Number(q.get('offset') ?? 0);
    const page = recs.slice(start, start + pageSize);
    return this.respond(200, { records: page.map(shape), ...(start + pageSize < recs.length ? { offset: String(start + pageSize) } : {}) });
  }
}

function strip(t: FakeTable) {
  const { records: _records, ...rest } = t;
  return { ...rest, views: [] };
}

export function installFakeAirtable(): FakeAirtable {
  const fake = new FakeAirtable();
  (globalThis as any).fetch = fake.fetch;
  process.env.AIRTABLE_TOKEN = FAKE_TOKEN;
  process.env.AIRTABLE_WORKSPACE_ID = fake.workspaceIds[0];
  return fake;
}
