import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from './auth';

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new HttpError(400, `Invalid ${label}`);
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
