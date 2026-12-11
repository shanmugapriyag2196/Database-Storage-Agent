export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type Project = { id: string; name: string };
export type TableInfo = { id: string; project_id: string; name: string };
export type ColumnType = 'text' | 'number' | 'date' | 'checkbox' | 'select';
export type Column = { id: string; name: string; type: ColumnType; options: string[] };
export type Row = { id: string; data: Record<string, unknown> };
export type RowPage = { rows: Row[]; nextOffset: string | null; pageSize: number };

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/login')) window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(res.status, payload?.error ?? `Request failed (${res.status})`);
  }
  return payload as T;
}

export const exportTableUrl = (projectId: string, tableId: string, format: 'csv' | 'json') =>
  `/api/export?scope=table&projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(tableId)}&format=${format}`;
export const exportProjectUrl = (projectId: string) => `/api/export?scope=project&id=${encodeURIComponent(projectId)}`;
