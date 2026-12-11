import type { Column } from './api';
import { validateRow } from '../../shared/validate';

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
      let value: unknown = line[i];
      switch (col.type) {
        case 'number':
          value = Number(raw);
          if (!Number.isFinite(value)) return plan.errors.push(`Row ${n + 2}, "${col.name}": "${raw}" is not a number.`);
          break;
        case 'checkbox':
          if (/^(true|yes|1|y)$/i.test(raw)) value = true;
          else if (/^(false|no|0|n)$/i.test(raw)) value = false;
          else return plan.errors.push(`Row ${n + 2}, "${col.name}": "${raw}" is not true or false.`);
          break;
        case 'select':
        case 'date':
          value = raw;
          break;
      }
      // Same rules the server applies, so a file that passes here will not be rejected part-way through.
      const problem = validateRow([col], { [col.id]: value });
      if (problem) plan.errors.push(`Row ${n + 2}, "${col.name}": ${problem}`);
      else row[col.id] = value;
    });
    plan.rows.push(row);
  });
  if (plan.errors.length > 10) plan.errors.splice(10, plan.errors.length, `…and more problems. Fix the first ones and try again.`);
  return plan;
}
