import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { setDb } from '../api/_lib/db';
import { signSession } from '../api/_lib/auth';

export function mockReq(opts: {
  method?: string;
  body?: unknown;
  query?: Record<string, string>;
  cookie?: string;
  ip?: string;
}): VercelRequest {
  return {
    method: opts.method ?? 'GET',
    body: opts.body,
    query: opts.query ?? {},
    headers: { cookie: opts.cookie, 'x-forwarded-for': opts.ip ?? '127.0.0.1' },
  } as unknown as VercelRequest;
}

export type MockRes = VercelResponse & { statusCode: number; body: unknown; headers: Record<string, unknown>; text: string };

export function mockRes(): MockRes {
  const res: any = { statusCode: 200, body: undefined, headers: {}, text: '', ended: false };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.setHeader = (k: string, v: unknown) => ((res.headers[k.toLowerCase()] = v), res);
  res.json = (b: unknown) => ((res.body = b), (res.ended = true), res);
  res.write = (chunk: string) => ((res.text += chunk), true);
  res.send = (t: string) => ((res.text += t), (res.ended = true), res);
  res.end = (t?: string) => ((res.text += t ?? ''), (res.ended = true), res);
  return res as MockRes;
}

export function authedCookie(): string {
  return `session=${signSession(process.env.ADMIN_EMAIL!, process.env.SESSION_SECRET!)}`;
}

/** Calls a handler as the signed-in admin. */
export async function call(
  handler: (req: VercelRequest, res: VercelResponse) => unknown,
  opts: { method?: string; body?: unknown; query?: Record<string, string>; anonymous?: boolean } = {},
): Promise<MockRes> {
  const res = mockRes();
  await handler(mockReq({ ...opts, cookie: opts.anonymous ? undefined : authedCookie() }), res);
  return res;
}

/** Fresh in-process Postgres (PGlite) with the real schema, wired into the db layer. */
export async function freshDb(): Promise<PGlite> {
  const pg = new PGlite();
  await pg.exec(readFileSync('db/schema.sql', 'utf8'));
  setDb({
    async query(text, params) {
      const r = await pg.query(text, params as any[]);
      return { rows: r.rows as any[], rowCount: r.affectedRows ?? r.rows.length };
    },
    async transaction(fn) {
      return pg.transaction(async (tx) =>
        fn({
          async query(text, params) {
            const r = await tx.query(text, params as any[]);
            return { rows: r.rows as any[], rowCount: r.affectedRows ?? r.rows.length };
          },
        }),
      );
    },
  });
  return pg;
}
