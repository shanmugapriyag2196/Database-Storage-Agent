import { HttpError } from './http.js';
import type { Column, ColumnType } from '../../shared/validate.js';

const API = 'https://api.airtable.com';

export type AtField = { id: string; name: string; type: string; options?: any };
export type AtTable = { id: string; name: string; primaryFieldId: string; fields: AtField[] };
export type AtRecord = { id: string; fields: Record<string, unknown> };
export type NamedColumn = Column & { name: string };

// ---- low-level request, with per-base spacing to stay under 5 requests per second ----

const nextSlot = new Map<string, number>();

async function pace(baseId: string): Promise<void> {
  const gap = Number(process.env.AIRTABLE_MIN_INTERVAL_MS ?? 210);
  if (!gap) return;
  const now = Date.now();
  const slot = Math.max(now, nextSlot.get(baseId) ?? 0);
  nextSlot.set(baseId, slot + gap);
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
}

type Query = [string, string][];

async function at<T>(path: string, init: { method?: string; query?: Query; body?: unknown } = {}): Promise<T> {
  const token = process.env.AIRTABLE_TOKEN;
  if (!token) throw new HttpError(500, 'Airtable is not configured (AIRTABLE_TOKEN is missing)');
  const baseId = path.match(/\/(app[A-Za-z0-9]+)/)?.[1] ?? 'meta';
  await pace(baseId);

  const qs = init.query?.length ? `?${new URLSearchParams(init.query)}` : '';
  const res = await fetch(`${API}${path}${qs}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    /* no body */
  }
  if (res.ok) return payload as T;

  const detail = typeof payload?.error === 'string' ? payload.error : payload?.error?.message;
  switch (res.status) {
    case 429:
      throw new HttpError(429, 'Airtable rate limit reached. Wait about 30 seconds and try again.');
    case 401:
    case 403:
      throw new HttpError(502, 'Airtable rejected the request. Check the token and its permissions.');
    case 404:
      throw new HttpError(404, 'Not found in Airtable');
    case 422:
      throw new HttpError(400, detail ? `Airtable: ${detail}` : 'Airtable rejected the data');
    default:
      throw new HttpError(502, 'Airtable is not responding correctly. Try again.');
  }
}

// ---- bases and schema ----

export async function listBases(): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  let offset: string | undefined;
  do {
    const r = await at<{ bases: { id: string; name: string }[]; offset?: string }>('/v0/meta/bases', {
      query: offset ? [['offset', offset]] : [],
    });
    out.push(...r.bases.map((b) => ({ id: b.id, name: b.name })));
    offset = r.offset;
  } while (offset);
  return out;
}

const PRIMARY = { name: 'Name', type: 'singleLineText' };

export async function createBase(name: string): Promise<{ id: string; name: string }> {
  const workspaceId = process.env.AIRTABLE_WORKSPACE_ID;
  if (!workspaceId) throw new HttpError(500, 'Airtable is not configured (AIRTABLE_WORKSPACE_ID is missing)');
  const r = await at<{ id: string }>('/v0/meta/bases', {
    method: 'POST',
    body: { name, workspaceId, tables: [{ name: 'Table 1', fields: [PRIMARY] }] },
  });
  return { id: r.id, name };
}

export async function getSchema(baseId: string): Promise<AtTable[]> {
  return (await at<{ tables: AtTable[] }>(`/v0/meta/bases/${baseId}/tables`)).tables;
}

export async function getTable(baseId: string, tableId: string): Promise<AtTable> {
  const t = (await getSchema(baseId)).find((x) => x.id === tableId);
  if (!t) throw new HttpError(404, 'Table not found');
  return t;
}

export async function createTable(baseId: string, name: string): Promise<AtTable> {
  return at<AtTable>(`/v0/meta/bases/${baseId}/tables`, { method: 'POST', body: { name, fields: [PRIMARY] } });
}

export function fieldSpec(name: string, type: ColumnType, options: string[]) {
  switch (type) {
    case 'text':
      return { name, type: 'singleLineText' };
    case 'number':
      return { name, type: 'number', options: { precision: 8 } };
    case 'date':
      return { name, type: 'date', options: { dateFormat: { name: 'iso' } } };
    case 'checkbox':
      return { name, type: 'checkbox', options: { icon: 'check', color: 'greenBright' } };
    case 'select':
      return { name, type: 'singleSelect', options: { choices: options.map((n) => ({ name: n })) } };
  }
}

export async function createField(baseId: string, tableId: string, name: string, type: ColumnType, options: string[]): Promise<AtField> {
  return at<AtField>(`/v0/meta/bases/${baseId}/tables/${tableId}/fields`, { method: 'POST', body: fieldSpec(name, type, options) });
}

const TYPE_MAP: Record<string, ColumnType> = {
  singleLineText: 'text',
  multilineText: 'text',
  number: 'number',
  date: 'date',
  checkbox: 'checkbox',
  singleSelect: 'select',
};

/** Columns this app can show and edit. Fields of other Airtable types are hidden. */
export function toColumns(table: AtTable): NamedColumn[] {
  return table.fields
    .filter((f) => TYPE_MAP[f.type])
    .map((f) => ({
      id: f.id,
      name: f.name,
      type: TYPE_MAP[f.type],
      options: f.type === 'singleSelect' ? (f.options?.choices ?? []).map((c: { name: string }) => c.name) : [],
    }));
}

// ---- records ----

export const PAGE_SIZE = 100;

export async function listRecords(
  baseId: string,
  tableId: string,
  opts: { offset?: string; sort?: { field: string; dir: 'asc' | 'desc' }; filter?: string; pageSize?: number } = {},
): Promise<{ records: AtRecord[]; offset?: string }> {
  const query: Query = [
    ['pageSize', String(opts.pageSize ?? PAGE_SIZE)],
    ['returnFieldsByFieldId', 'true'],
  ];
  if (opts.offset) query.push(['offset', opts.offset]);
  if (opts.filter) query.push(['filterByFormula', opts.filter]);
  if (opts.sort) {
    query.push(['sort[0][field]', opts.sort.field], ['sort[0][direction]', opts.sort.dir]);
  }
  return at(`/v0/${baseId}/${tableId}`, { query });
}

const MAX_PER_REQUEST = 10;

/** Creates records 10 at a time (Airtable's per-request limit). Returns how many were created. */
export async function createRecords(
  baseId: string,
  tableId: string,
  rows: Record<string, unknown>[],
  onProgress?: (created: number) => void,
): Promise<number> {
  let created = 0;
  for (let i = 0; i < rows.length; i += MAX_PER_REQUEST) {
    const chunk = rows.slice(i, i + MAX_PER_REQUEST);
    await at(`/v0/${baseId}/${tableId}`, {
      method: 'POST',
      body: { records: chunk.map((fields) => ({ fields })), returnFieldsByFieldId: true },
    });
    created += chunk.length;
    onProgress?.(created);
  }
  return created;
}

export async function createRecord(baseId: string, tableId: string, fields: Record<string, unknown>): Promise<AtRecord> {
  const r = await at<{ records: AtRecord[] }>(`/v0/${baseId}/${tableId}`, {
    method: 'POST',
    body: { records: [{ fields }], returnFieldsByFieldId: true },
  });
  return r.records[0];
}

export async function updateRecord(baseId: string, tableId: string, id: string, fields: Record<string, unknown>): Promise<AtRecord> {
  return at(`/v0/${baseId}/${tableId}/${id}`, { method: 'PATCH', body: { fields, returnFieldsByFieldId: true } });
}

export async function deleteRecord(baseId: string, tableId: string, id: string): Promise<void> {
  await at(`/v0/${baseId}/${tableId}/${id}`, { method: 'DELETE' });
}
