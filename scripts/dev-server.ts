// Local API server for development. Mirrors the Vercel functions in api/.
// Uses real Airtable when AIRTABLE_TOKEN is set, otherwise an in-memory fake.
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { installFakeAirtable } from '../tests/fakeAirtable';

if (existsSync('.env')) process.loadEnvFile('.env');

const routes: Record<string, () => Promise<{ default: (req: any, res: any) => unknown }>> = {
  'auth/login': () => import('../api/auth/login.js'),
  'auth/logout': () => import('../api/auth/logout.js'),
  'auth/me': () => import('../api/auth/me.js'),
  projects: () => import('../api/projects.js'),
  tables: () => import('../api/tables.js'),
  columns: () => import('../api/columns.js'),
  rows: () => import('../api/rows.js'),
  export: () => import('../api/export.js'),
};

async function main() {
  if (!process.env.AIRTABLE_TOKEN) {
    // No token: run against an in-memory stand-in so the app can be tried without Airtable. Data is lost on restart.
    process.env.AIRTABLE_MIN_INTERVAL_MS = '0';
    installFakeAirtable();
    console.log('AIRTABLE_TOKEN is not set: using an in-memory fake Airtable (data is lost on restart)');
  } else {
    console.log('Using the real Airtable API');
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
