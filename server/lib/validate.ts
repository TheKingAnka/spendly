import { ApiError } from './http';

/** Normalise field errors into an ApiError with a `fields` map. */
function fail(field: string, message: string): never {
  throw new ApiError(400, message, { [field]: message });
}

export function str(
  value: unknown,
  field: string,
  options: { min?: number; max?: number; label?: string; optional?: boolean } = {},
): string {
  const label = options.label ?? field;
  const min = options.min ?? 1;
  const max = options.max ?? 200;
  if (value === undefined || value === null || value === '') {
    if (options.optional) return '';
    fail(field, `${label} is required.`);
  }
  if (typeof value !== 'string') fail(field, `${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length < min) fail(field, `${label} must be at least ${min} characters.`);
  if (trimmed.length > max) fail(field, `${label} must be at most ${max} characters.`);
  return trimmed;
}

export function optionalStr(value: unknown, field: string, max = 500): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') fail(field, `${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) fail(field, `${field} must be at most ${max} characters.`);
  return trimmed === '' ? null : trimmed;
}

export function email(value: unknown): string {
  const address = str(value, 'email', { max: 254, label: 'Email' }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address)) fail('email', 'Enter a valid email address.');
  return address;
}

export function password(value: unknown, field = 'password'): string {
  if (typeof value !== 'string') fail(field, 'Password must be text.');
  if (value.length < 8) fail(field, 'Password must be at least 8 characters.');
  if (value.length > 200) fail(field, 'Password must be at most 200 characters.');
  return value;
}

/** Integer amount in minor units (cents). */
export function money(value: unknown, field = 'amountCents', label = 'Amount'): number {
  if (value === undefined || value === null || value === '') fail(field, `${label} is required.`);
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) fail(field, `Enter a valid ${label.toLowerCase()}.`);
  if (!Number.isInteger(numeric)) fail(field, `${label} must be a whole number of cents.`);
  if (Math.abs(numeric) > 10_000_000_000) fail(field, `${label} is too large.`);
  return numeric;
}

export function positiveMoney(value: unknown, field = 'amountCents', label = 'Amount'): number {
  const numeric = money(value, field, label);
  if (numeric <= 0) fail(field, `${label} must be greater than zero.`);
  return numeric;
}

export function int(value: unknown, field: string, options: { min?: number; max?: number } = {}): number {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric) || !Number.isInteger(numeric)) {
    fail(field, `${field} must be a whole number.`);
  }
  if (options.min !== undefined && numeric < options.min) fail(field, `${field} must be at least ${options.min}.`);
  if (options.max !== undefined && numeric > options.max) fail(field, `${field} must be at most ${options.max}.`);
  return numeric;
}

export function oneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    fail(field, `${field} must be one of: ${allowed.join(', ')}.`);
  }
  return value as T;
}

export function dateOnly(value: unknown, field = 'date', required = true): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) fail(field, 'Date is required.');
    return null;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    fail(field, 'Use a date in the format YYYY-MM-DD.');
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail(field, 'Enter a valid date.');
  }
  return value;
}

export function month(value: unknown, field = 'month'): string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    fail(field, 'Choose a valid month.');
  }
  return value;
}

export function hexColor(value: unknown, field = 'color'): string {
  if (value === undefined || value === null || value === '') return '#C5A04B';
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    fail(field, 'Choose a valid colour.');
  }
  return value.toUpperCase();
}
