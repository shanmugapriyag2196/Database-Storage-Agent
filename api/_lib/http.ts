import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from './auth.js';

export type Handler = (req: VercelRequest, res: VercelResponse) => unknown;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Rejects unauthenticated requests and turns thrown HttpErrors into JSON responses. */
export function withAuth(handler: Handler): Handler {
  return async (req, res) => {
    if (!requireAuth(req)) {
      res.status(401).json({ error: 'Not signed in' });
      return;
    }
    try {
      await handler(req, res);
    } catch (e) {
      if (res.headersSent) {
        // A streamed download already started: make it fail visibly rather than look complete.
        console.error(e);
        (res as any).destroy?.();
        return;
      }
      if (e instanceof HttpError) {
        res.status(e.status).json({ error: e.message });
      } else {
        console.error(e);
        res.status(500).json({ error: 'Server error' });
      }
    }
  };
}

export function body(req: VercelRequest): Record<string, any> {
  let b: unknown = req.body;
  if (typeof b === 'string') {
    try {
      b = JSON.parse(b);
    } catch {
      throw new HttpError(400, 'Invalid JSON');
    }
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'Expected a JSON object');
  return b as Record<string, any>;
}

const PREFIX = { app: 'project', tbl: 'table', fld: 'column', rec: 'row' } as const;

/** Validates an Airtable id such as appXXXXXXXXXXXXXX, tblXXXXXXXXXXXXXX, fldXXXXXXXXXXXXXX or recXXXXXXXXXXXXXX. */
export function atId(kind: keyof typeof PREFIX, value: unknown, label: string = PREFIX[kind]): string {
  if (typeof value !== 'string' || !new RegExp(`^${kind}[A-Za-z0-9]{10,20}$`).test(value)) throw new HttpError(400, `Invalid ${label} id`);
  return value;
}

export function name(value: unknown, label = 'name'): string {
  if (typeof value !== 'string') throw new HttpError(400, `${label} is required`);
  const v = value.trim();
  if (v.length < 1 || v.length > 100) throw new HttpError(400, `${label} must be 1 to 100 characters`);
  return v;
}

export function methodNotAllowed(): never {
  throw new HttpError(405, 'Method not allowed');
}
