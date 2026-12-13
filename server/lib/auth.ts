import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { get, newId, nowIso, run } from './db';
import { parseCookies, type AuthUser } from './http';

const SESSION_COOKIE = 'spendly_session';
const SESSION_DAYS = 30;
const SCRYPT_KEYLEN = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

/** Hash a password with scrypt. Format: scrypt$N$r$p$salt$hash (base64url). */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  // crypto.scryptSync keeps registration/login synchronous, which matches the sync DB layer.
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64url'), derived.toString('base64url')].join('$');
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const salt = Buffer.from(saltB64, 'base64url');
  const expected = Buffer.from(hashB64, 'base64url');
  const derived = crypto.scryptSync(password, salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function sessionCookie(value: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function secureRequest(req: Request): boolean {
  return req.secure || process.env.NODE_ENV === 'production';
}

export async function createSession(req: Request, res: Response, userId: string): Promise<void> {
  const secure = secureRequest(req);
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400 * 1000);
  await run(
    'INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    newId(),
    userId,
    hashToken(token),
    now.toISOString(),
    expires.toISOString(),
  );
  await run('DELETE FROM sessions WHERE expires_at < ?', now.toISOString());
  res.setHeader('Set-Cookie', sessionCookie(token, SESSION_DAYS * 86400, secure));
}

export async function destroySession(req: Request, res: Response): Promise<void> {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) await run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
  res.setHeader('Set-Cookie', sessionCookie('', 0, secureRequest(req)));
}

export async function userFromRequest(req: Request): Promise<AuthUser | undefined> {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return undefined;
  const session = await get<{ user_id: string; expires_at: string }>(
    'SELECT user_id, expires_at FROM sessions WHERE token_hash = ?',
    hashToken(token),
  );
  if (!session) return undefined;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    await run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    return undefined;
  }
  const user = await get<AuthUser>(
    'SELECT id, email, name, currency, theme, is_demo, created_at FROM users WHERE id = ?',
    session.user_id,
  );
  return user;
}

export async function deleteAllSessionsForUser(userId: string): Promise<void> {
  await run('DELETE FROM sessions WHERE user_id = ?', userId);
}

export async function countSessionsForUser(userId: string): Promise<number> {
  const row = await get<{ count: number }>(
    'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND expires_at > ?',
    userId,
    nowIso(),
  );
  return row?.count ?? 0;
}

export function sessionTokenHash(req: Request): string | null {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  return token ? hashToken(token) : null;
}

/** Remove every session for a user except the one making the request. */
export async function deleteOtherSessionsForUser(userId: string, currentTokenHash: string): Promise<number> {
  const result = await run(
    'DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?',
    userId,
    currentTokenHash,
  );
  return result.changes;
}
