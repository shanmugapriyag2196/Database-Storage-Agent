import type { VercelRequest, VercelResponse } from '@vercel/node';
import { signSession } from '../api/_lib/auth';
import { FakeAirtable, installFakeAirtable } from './fakeAirtable';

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

/** Installs a fresh fake Airtable (no real network) with request pacing switched off. */
export function freshAirtable(): FakeAirtable {
  process.env.AIRTABLE_MIN_INTERVAL_MS = '0';
  return installFakeAirtable();
}
