export type ColumnType = 'text' | 'number' | 'date' | 'checkbox' | 'select';
export const COLUMN_TYPES: ColumnType[] = ['text', 'number', 'date', 'checkbox', 'select'];
export type Column = { id: string; type: ColumnType; options: string[] };

const MAX_TEXT = 10000;

function validDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Returns an error message, or null when every provided value fits its column. */
export function validateRow(columns: Column[], data: Record<string, unknown>): string | null {
  const byId = new Map(columns.map((c) => [c.id, c]));
  for (const [key, value] of Object.entries(data)) {
    const col = byId.get(key);
    if (!col) return `Unknown column ${key}`;
    if (value === null) continue;
    switch (col.type) {
      case 'text':
        if (typeof value !== 'string') return 'A text column needs text';
        if (value.length > MAX_TEXT) return `Text is limited to ${MAX_TEXT} characters`;
        if (value.includes('\u0000')) return 'Text cannot contain NUL characters';
        break;
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) return 'A number column needs a finite number';
        break;
      case 'date':
        if (typeof value !== 'string' || !validDate(value)) return 'A date column needs a real date as YYYY-MM-DD';
        break;
      case 'checkbox':
        if (typeof value !== 'boolean') return 'A checkbox column needs true or false';
        break;
      case 'select':
        if (typeof value !== 'string' || !col.options.includes(value)) return 'Value is not an option of this select column';
        break;
    }
  }
  return null;
}

export function validateOptions(options: unknown): string[] | null {
  if (!Array.isArray(options) || options.length > 50) return null;
  const out: string[] = [];
  for (const o of options) {
    if (typeof o !== 'string' || o.trim().length < 1 || o.length > 100) return null;
    out.push(o.trim());
  }
  return [...new Set(out)];
}
