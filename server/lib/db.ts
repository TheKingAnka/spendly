import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dbPath = process.env.SPENDLY_DB ?? path.join(process.cwd(), 'data', 'spendly.db');

if (dbPath !== ':memory:') {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
}

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    theme TEXT NOT NULL DEFAULT 'light',
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
    color TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'tag',
    created_at TEXT NOT NULL,
    UNIQUE (user_id, name, kind)
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('income','expense')),
    amount_cents INTEGER NOT NULL,
    description TEXT NOT NULL,
    notes TEXT,
    date TEXT NOT NULL,
    is_recurring INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','weekly','monthly','yearly')),
    recurrence_next_date TEXT,
    recurrence_parent_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, date DESC);
  CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);

  CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    limit_cents INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, category_id, month)
  );

  CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    target_cents INTEGER NOT NULL,
    deadline TEXT,
    color TEXT NOT NULL DEFAULT '#C5A04B',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS goal_contributions (
    id TEXT PRIMARY KEY,
    goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL,
    date TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    billing_interval TEXT NOT NULL CHECK (billing_interval IN ('weekly','monthly','yearly')),
    next_billing_date TEXT NOT NULL,
    billing_anchor_day INTEGER,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_subs_user ON subscriptions(user_id);
`);

// Keep the original billing day for databases created before the anchor column.
const subscriptionColumns = db.prepare('PRAGMA table_info(subscriptions)').all() as Array<{
  name: string;
}>;
if (!subscriptionColumns.some((column) => column.name === 'billing_anchor_day')) {
  db.exec('ALTER TABLE subscriptions ADD COLUMN billing_anchor_day INTEGER');
}
db.exec(`
  UPDATE subscriptions
  SET billing_anchor_day = CAST(substr(next_billing_date, 9, 2) AS INTEGER)
  WHERE billing_anchor_day IS NULL
`);

export type Row = Record<string, unknown>;

export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[];
}

export function get<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as never[])) as T | undefined;
}

export function run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
  return db.prepare(sql).run(...(params as never[])) as {
    changes: number;
    lastInsertRowid: number | bigint;
  };
}

export function transaction<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const DEFAULT_CATEGORIES: Array<{
  name: string;
  kind: 'income' | 'expense';
  color: string;
  icon: string;
}> = [
  { name: 'Housing', kind: 'expense', color: '#B08968', icon: 'home' },
  { name: 'Groceries', kind: 'expense', color: '#7F9C6F', icon: 'shopping-basket' },
  { name: 'Dining', kind: 'expense', color: '#C98C5A', icon: 'utensils' },
  { name: 'Transport', kind: 'expense', color: '#6E8CA0', icon: 'car' },
  { name: 'Shopping', kind: 'expense', color: '#A67C9B', icon: 'shopping-bag' },
  { name: 'Utilities', kind: 'expense', color: '#8C8C8C', icon: 'plug' },
  { name: 'Health', kind: 'expense', color: '#7FA3A0', icon: 'heart-pulse' },
  { name: 'Entertainment', kind: 'expense', color: '#B98A6A', icon: 'clapperboard' },
  { name: 'Travel', kind: 'expense', color: '#7B93B8', icon: 'plane' },
  { name: 'Education', kind: 'expense', color: '#9A8AA6', icon: 'graduation-cap' },
  { name: 'Personal', kind: 'expense', color: '#C2A27A', icon: 'sparkles' },
  { name: 'Other', kind: 'expense', color: '#9C9A92', icon: 'tag' },
  { name: 'Salary', kind: 'income', color: '#5F8B6A', icon: 'briefcase' },
  { name: 'Freelance', kind: 'income', color: '#6E8CA0', icon: 'laptop' },
  { name: 'Investments', kind: 'income', color: '#8C7BA6', icon: 'trending-up' },
  { name: 'Other income', kind: 'income', color: '#9C9A92', icon: 'plus-circle' },
];

export function seedCategories(userId: string): void {
  const createdAt = nowIso();
  for (const category of DEFAULT_CATEGORIES) {
    run(
      `INSERT OR IGNORE INTO categories (id, user_id, name, kind, color, icon, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      newId(),
      userId,
      category.name,
      category.kind,
      category.color,
      category.icon,
      createdAt,
    );
  }
}
