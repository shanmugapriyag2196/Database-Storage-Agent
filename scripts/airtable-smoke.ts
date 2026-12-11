// Checks this app's Airtable assumptions against the REAL Airtable API using your own token.
//
//   npx tsx scripts/airtable-smoke.ts
//
// Needs AIRTABLE_TOKEN and AIRTABLE_WORKSPACE_ID (from .env or the environment).
// WARNING: it creates one base named "Dashboard smoke test ..." in your workspace. Airtable's API cannot
// delete bases, so delete that base by hand in Airtable afterwards.
import { existsSync } from 'node:fs';
import { createBase, createField, createRecords, createTable, deleteRecord, getTable, listRecords, toColumns, updateRecord } from '../api/_lib/airtable';

if (existsSync('.env')) process.loadEnvFile('.env');
process.env.AIRTABLE_MIN_INTERVAL_MS ??= '210';

let failures = 0;
async function check(label: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    console.log(`PASS  ${label}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${label}: ${(e as Error).message}`);
  }
}
const expectEq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

async function main() {
  if (!process.env.AIRTABLE_TOKEN || !process.env.AIRTABLE_WORKSPACE_ID) {
    console.error('Set AIRTABLE_TOKEN and AIRTABLE_WORKSPACE_ID first.');
    process.exit(1);
  }
  let base!: { id: string };
  let tableId = '';
  const ids: Record<string, string> = {};

  await check('create a base with a first table', async () => {
    base = await createBase(`Dashboard smoke test ${new Date().toISOString().slice(0, 19)}`);
  });
  if (!base) return;
  await check('create a second table', async () => {
    tableId = (await createTable(base.id, 'Smoke')).id;
  });
  for (const [name, type, options] of [
    ['Qty', 'number', []],
    ['When', 'date', []],
    ['Done', 'checkbox', []],
    ['Status', 'select', ['Open', 'Closed']],
  ] as const) {
    await check(`create ${type} field`, async () => {
      ids[name] = (await createField(base.id, tableId, name, type, [...options])).id;
    });
  }
  let cols: ReturnType<typeof toColumns> = [];
  await check('read the schema back and map the field types', async () => {
    cols = toColumns(await getTable(base.id, tableId));
    expectEq(cols.map((c) => c.type), ['text', 'number', 'date', 'checkbox', 'select']);
    expectEq(cols[4].options, ['Open', 'Closed']);
  });
  const name = cols[0]?.id;
  await check('create records, keyed by field id (batch of 12 = 2 requests)', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ [name]: `Row ${i}`, [ids.Qty]: i, [ids.When]: '2026-01-15', [ids.Done]: i % 2 === 0, [ids.Status]: 'Open' }));
    expectEq(await createRecords(base.id, tableId, rows), 12);
  });
  let first: { id: string; fields: Record<string, unknown> } | undefined;
  await check('list records by field id and see values in the formats this app expects', async () => {
    const r = await listRecords(base.id, tableId, {});
    expectEq(r.records.length, 12);
    first = r.records.find((x) => x.fields[name] === 'Row 1');
    expectEq([first?.fields[ids.Qty], first?.fields[ids.When], first?.fields[ids.Done], first?.fields[ids.Status]], [1, '2026-01-15', undefined, 'Open']);
  });
  await check('sort numbers descending on the server', async () => {
    const r = await listRecords(base.id, tableId, { sort: { field: ids.Qty, dir: 'desc' } });
    expectEq(r.records[0].fields[ids.Qty], 11);
  });
  await check('search with filterByFormula (the same formula shape the app builds)', async () => {
    const r = await listRecords(base.id, tableId, { filter: `OR(SEARCH(LOWER("row 11"), LOWER({${name}}&"")),SEARCH(LOWER("row 11"), LOWER({${ids.Qty}}&"")))` });
    expectEq(r.records.length, 1);
  });
  await check('page with a cursor (pageSize 5)', async () => {
    const p1 = await listRecords(base.id, tableId, { pageSize: 5 });
    if (!p1.offset) throw new Error('no offset returned');
    const p2 = await listRecords(base.id, tableId, { pageSize: 5, offset: p1.offset });
    expectEq(p2.records.length, 5);
  });
  await check('update, and clear a number with null', async () => {
    const u = await updateRecord(base.id, tableId, first!.id, { [ids.Qty]: null, [ids.Done]: true });
    expectEq([u.fields[ids.Qty], u.fields[ids.Done]], [undefined, true]);
  });
  await check('delete a record', async () => {
    await deleteRecord(base.id, tableId, first!.id);
  });

  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
  console.log(`Delete the test base by hand in Airtable: ${base.id}`);
  process.exit(failures ? 1 : 0);
}

main();
