import type { Column } from './api';

export type ImportPlan = {
  rows: Record<string, unknown>[];
  matched: string[]; // CSV headers that map to a column
  ignored: string[]; // CSV headers with no matching column
  errors: string[]; // problems that stop the import
};

/** Converts parsed CSV (first row = headers) into row objects keyed by column id. */
export function planImport(csv: string[][], columns: Column[]): ImportPlan {
  const plan: ImportPlan = { rows: [], matched: [], ignored: [], errors: [] };
  if (csv.length < 2) {
    plan.errors.push('The file needs a header row and at least one data row.');
    return plan;
  }
  const [header, ...body] = csv;
  const byName = new Map(columns.map((c) => [c.name.trim().toLowerCase(), c]));
  const mapping = header.map((h) => byName.get(h.trim().toLowerCase()) ?? null);
  header.forEach((h, i) => (mapping[i] ? plan.matched.push(h) : plan.ignored.push(h)));
  if (!plan.matched.length) {
    plan.errors.push('No CSV column matches a column in this table. Create the columns first, using the same names.');
    return plan;
  }

  body.forEach((line, n) => {
    const row: Record<string, unknown> = {};
    mapping.forEach((col, i) => {
      if (!col) return;
      const raw = (line[i] ?? '').trim();
      if (raw === '') return;
      switch (col.type) {
        case 'number': {
          const v = Number(raw);
          if (!Number.isFinite(v)) return plan.errors.push(`Row ${n + 2}, "${col.name}": "${raw}" is not a number.`);
          row[col.id] = v;
          break;
        }
        case 'checkbox':
          if (/^(true|yes|1|y)$/i.test(raw)) row[col.id] = true;
          else if (/^(false|no|0|n)$/i.test(raw)) row[col.id] = false;
          else plan.errors.push(`Row ${n + 2}, "${col.name}": "${raw}" is not true or false.`);
          break;
        case 'select':
          if (col.options.includes(raw)) row[col.id] = raw;
          else plan.errors.push(`Row ${n + 2}, "${col.name}": "${raw}" is not one of the options.`);
          break;
        case 'date':
          if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) row[col.id] = raw;
          else plan.errors.push(`Row ${n + 2}, "${col.name}": "${raw}" is not a date (YYYY-MM-DD).`);
          break;
        default:
          row[col.id] = line[i];
      }
    });
    plan.rows.push(row);
  });
  if (plan.errors.length > 10) plan.errors.splice(10, plan.errors.length, `…and more problems. Fix the first ones and try again.`);
  return plan;
}
