import { readFileSync } from 'node:fs';

describe('db/schema.sql', () => {
  const sql = readFileSync('db/schema.sql', 'utf8');
  it('creates the four tables', () => {
    for (const t of ['projects', 'tables', 'columns', 'rows']) {
      expect(sql).toMatch(new RegExp(`create table if not exists ${t} \\(`));
    }
  });
  it('cascades deletes to children', () => {
    expect(sql.match(/on delete cascade/g)?.length).toBe(3);
  });
  it('enables row level security on every table', () => {
    expect(sql.match(/enable row level security/g)?.length).toBe(4);
  });
});
