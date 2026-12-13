import type { NextFunction, Request, Response } from 'express';
import { get, todayIso } from './db';
import { addDays } from './dates';

export type FieldErrors = Record<string, string>;

export class ApiError extends Error {
  status: number;
  fields?: FieldErrors;

  constructor(status: number, message: string, fields?: FieldErrors) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  currency: string;
  theme: string;
  is_demo: number;
  created_at: string;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      clientToday?: string;
    }
  }
}

export type Handler = (req: Request, res: Response) => void | Promise<void>;

/** Wrap a handler so thrown and rejected errors reach the error middleware. */
export function route(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve()
      .then(() => handler(req, res))
      .catch(next);
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new ApiError(401, 'You need to sign in to continue.'));
    return;
  }
  next();
}

/**
 * The browser sends its local calendar date because the server cannot know the
 * user's timezone. Keep only a valid date within one day of UTC, the maximum
 * possible difference between any local date and UTC.
 */
export function clientDateFromRequest(req: Request): string {
  const utcToday = todayIso();
  const raw = req.get('x-spendly-date');
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return utcToday;
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
    return utcToday;
  }
  const earliest = addDays(utcToday, -1);
  const latest = addDays(utcToday, 1);
  return raw >= earliest && raw <= latest ? raw : utcToday;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

export async function getUserById(id: string): Promise<AuthUser | undefined> {
  return get<AuthUser>(
    'SELECT id, email, name, currency, theme, is_demo, created_at FROM users WHERE id = ?',
    id,
  );
}

export function publicUser(user: AuthUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    currency: user.currency,
    theme: user.theme,
    isDemo: Boolean(user.is_demo),
    createdAt: user.created_at,
  };
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function percentChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return round2(((current - previous) / Math.abs(previous)) * 100);
}
