// Local API server for development. Mirrors the Vercel functions in api/.
// Uses DATABASE_URL when set, otherwise a file-based Postgres (PGlite) in .data/.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { setDb } from '../api/_lib/db';
import { db } from '../api/_lib/db';

if (existsSync('.env')) process.loadEnvFile('.env');

const routes: Record<string, () => Promise<{ default: (req: any, res: any) => unknown }>> = {
  'auth/login': () => import('../api/auth/login'),
  'auth/logout': () => import('../api/auth/logout'),
  'auth/me': () => import('../api/auth/me'),
  projects: () => import('../api/projects'),
  tables: () => import('../api/tables'),
  columns: () => import('../api/columns'),
  rows: () => import('../api/rows'),
  export: () => import('../api/export'),
};

async function main() {
  const schema = readFileSync('db/schema.sql', 'utf8');
  if (!process.env.DATABASE_URL) {
    mkdirSync('.data', { recursive: true });
    const pg = new PGlite('.data/pglite');
    await pg.exec(schema);
    const wrap = (q: { query: PGlite['query'] }) => ({
      async query(text: string, params?: unknown[]) {
        const r = await q.query(text, params as any[]);
        return { rows: r.rows as any[], rowCount: r.affectedRows ?? r.rows.length };
      },
    });
    setDb({ ...wrap(pg), transaction: (fn) => pg.transaction((tx) => fn(wrap(tx as any))) });
    console.log('Using local file database in .data/pglite');
  } else {
    await db.query(schema); // idempotent (create ... if not exists)
    console.log('Using DATABASE_URL');
  }

  const port = Number(process.env.API_PORT ?? 3001);
  createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const key = url.pathname.replace(/^\/api\//, '');
    const load = routes[key];
    if (!load) {
      res.statusCode = 404;
      return res.end('{"error":"Not found"}');
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body: unknown;
    try {
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      body = raw;
    }
    const vreq: any = { method: req.method, headers: req.headers, body, query: Object.fromEntries(url.searchParams) };
    const vres: any = res;
    vres.status = (c: number) => ((res.statusCode = c), vres);
    vres.json = (b: unknown) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(b));
      return vres;
    };
    try {
      await (await load()).default(vreq, vres);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) vres.status(500).json({ error: 'Server error' });
    }
  }).listen(port, () => console.log(`API listening on http://localhost:${port}`));
}

main();
