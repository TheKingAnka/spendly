import { todayIso } from './format';

export type FieldErrors = Record<string, string>;

export class ApiError extends Error {
  status: number;
  fields: FieldErrors;

  constructor(status: number, message: string, fields: FieldErrors = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
};

// Bumped whenever the signed-in identity changes. A request captures the
// value it started with, so a late 401 from an old session cannot sign out a
// newer session.
let authEpoch = 0;

export function setAuthEpoch(epoch: number): void {
  authEpoch = epoch;
}

export function currentAuthEpoch(): number {
  return authEpoch;
}

export function notifyUnauthorized(epoch: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('spendly:unauthorized', { detail: { epoch } }));
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const requestEpoch = authEpoch;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers: {
        'X-Spendly-Date': todayIso(),
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await response.json().catch(() => null) : null;

  if (response.status === 401 && typeof window !== 'undefined') {
    // A 401 from the sign-in endpoints is a normal wrong-password response.
    // A 401 from /auth/demo/reset means the current session is gone, so it
    // must sign the user out like any other protected request.
    const isAuthAttempt = ['/auth/login', '/auth/register', '/auth/demo'].includes(path);
    if (!isAuthAttempt) notifyUnauthorized(requestEpoch);
  }

  if (!response.ok) {
    const message =
      (payload && typeof payload.error === 'string' && payload.error) ||
      (response.status === 401 ? 'Please sign in again.' : 'Something went wrong. Please try again.');
    throw new ApiError(response.status, message, payload?.fields ?? {});
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string, body?: unknown) => request<T>(path, { method: 'DELETE', body }),
};

export function queryString(params: Record<string, string | number | null | undefined | boolean>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    search.set(key, String(value));
  }
  const result = search.toString();
  return result ? `?${result}` : '';
}
