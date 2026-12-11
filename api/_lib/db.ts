import { Pool } from 'pg';

export type Result = { rows: any[]; rowCount: number };
export type Queryable = { query(text: string, params?: unknown[]): Promise<Result> };
export type Db = Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> };

let override: Db | null = null;
let pool: Pool | null = null;

/** Replaces the database (used by tests and the local dev server). */
export function setDb(db: Db | null): void {
  override = db;
}

function getPool(): Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  }
  return pool;
}

export const db: Db = {
  async query(text, params) {
    if (override) return override.query(text, params);
    const r = await getPool().query(text, params as any[]);
    return { rows: r.rows, rowCount: r.rowCount ?? 0 };
  },
  async transaction(fn) {
    if (override) return override.transaction(fn);
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const out = await fn({
        async query(text, params) {
          const r = await client.query(text, params as any[]);
          return { rows: r.rows, rowCount: r.rowCount ?? 0 };
        },
      });
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  },
};

export const query = db.query.bind(db);
