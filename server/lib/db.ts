import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The app talks to Postgres. Two drivers use the same interface:
 * - `pg` (network) when DATABASE_URL is set — Neon in production.
 * - PGlite (Postgres in WebAssembly) otherwise — local dev and tests, no server.
 *
 * Call sites keep using `?` placeholders; the driver turns them into `$1..$n`.
 */
export type Row = Record<string, unknown>;

type QueryResult = { rows: unknown[]; rowCount: number };

type Runner = {
  query(text: string, values: unknown[]): Promise<QueryResult>;
  /** Run one or more statements with no parameters (DDL, migrations). */
  exec(sql: string): Promise<void>;
  begin(): Promise<TxRunner>;
  end(): Promise<void>;
};

type TxRunner = {
  query(text: string, values: unknown[]): Promise<QueryResult>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
};

const connectionString = process.env.DATABASE_URL?.trim() || '';
const useNetwork = /^postgres(ql)?:\/\//i.test(connectionString);

/** Swap `?` for `$n`, but never touch a `?` inside a quoted string. */
function placeholders(sql: string): string {
  let out = '';
  let index = 0;
  let n = 0;
  while (index < sql.length) {
    const char = sql[index];
    if (char === "'") {
      let end = index + 1;
      while (end < sql.length) {
        if (sql[end] === "'") {
          if (sql[end + 1] === "'") {
            end += 2;
            continue;
          }
          break;
        }
        end += 1;
      }
      out += sql.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (char === '?') {
      n += 1;
      out += `$${n}`;
      index += 1;
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

async function createNetworkRunner(): Promise<Runner> {
  // pg is CommonJS; read from either the namespace or its default export.
  const imported = (await import('pg')) as unknown as {
    Pool?: typeof import('pg').Pool;
    types?: typeof import('pg').types;
    default?: { Pool: typeof import('pg').Pool; types: typeof import('pg').types };
  };
  const Pool = imported.Pool ?? imported.default!.Pool;
  const types = imported.types ?? imported.default!.types;
  // COUNT(*) and SUM() come back as int8, and money columns are int8 sums of
  // integer cents. Read them as numbers so the JSON stays numeric.
  types.setTypeParser(20, (value: string) => Number(value));
  types.setTypeParser(1700, (value: string) => Number(value));

  const needsTls = !/localhost|127\.0\.0\.1/i.test(connectionString) || /sslmode=require/i.test(connectionString);
  const pool = new Pool({
    connectionString,
    max: Number(process.env.SPENDLY_DB_POOL ?? 5),
    ssl: needsTls ? { rejectUnauthorized: false } : undefined,
  });
  // A dropped idle connection must not crash the server.
  pool.on('error', (error) => console.error('[spendly] database connection error:', error.message));

  const query = async (text: string, values: unknown[]): Promise<QueryResult> => {
    const result = await pool.query(placeholders(text), values as unknown[]);
    return { rows: result.rows as unknown[], rowCount: result.rowCount ?? 0 };
  };

  return {
    query,
    exec: async (sql: string) => {
      await pool.query(sql);
    },
    begin: async () => {
      const client = await pool.connect();
      await client.query('BEGIN');
      return {
        query: async (text, values) => {
          const result = await client.query(placeholders(text), values as unknown[]);
          return { rows: result.rows as unknown[], rowCount: result.rowCount ?? 0 };
        },
        commit: async () => {
          await client.query('COMMIT');
          client.release();
        },
        rollback: async () => {
          await client.query('ROLLBACK');
          client.release();
        },
      };
    },
    end: () => pool.end(),
  };
}

async function createEmbeddedRunner(): Promise<Runner> {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.SPENDLY_PGLITE_DIR ?? path.join(process.cwd(), 'data', 'pglite');
  if (dir !== 'memory://' && dir !== ':memory:') {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new PGlite(dir === 'memory://' ? undefined : dir);
  await db.waitReady;

  const query = async (text: string, values: unknown[]): Promise<QueryResult> => {
    const result = await db.query(placeholders(text), values as unknown[]);
    return { rows: (result.rows ?? []) as unknown[], rowCount: result.affectedRows ?? 0 };
  };

  return {
    query,
    exec: async (sql: string) => {
      await db.exec(sql);
    },
    begin: async () => {
      await db.exec('BEGIN');
      return {
        query,
        commit: async () => {
          await db.exec('COMMIT');
        },
        rollback: async () => {
          await db.exec('ROLLBACK');
        },
      };
    },
    end: () => db.close(),
  };
}

const SCHEMA = `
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
`;

let runnerPromise: Promise<Runner> | null = null;
let schemaReady: Promise<void> | null = null;

function runner(): Promise<Runner> {
  if (!runnerPromise) {
    runnerPromise = useNetwork ? createNetworkRunner() : createEmbeddedRunner();
  }
  return runnerPromise;
}

/** Create the tables once, before the first query runs. */
export function initDb(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const active = await runner();
      // DDL goes through exec: Postgres refuses a multi-statement prepared query.
      await active.exec(SCHEMA);
      // Databases made before the billing anchor column keep their old day.
      await active.exec('ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_anchor_day INTEGER');
      await active.exec(
        `UPDATE subscriptions
         SET billing_anchor_day = CAST(substr(next_billing_date, 9, 2) AS INTEGER)
         WHERE billing_anchor_day IS NULL`,
      );
    })();
  }
  return schemaReady;
}

const txContext = new AsyncLocalStorage<TxRunner>();

async function query(text: string, values: unknown[]): Promise<QueryResult> {
  await initDb();
  const active = txContext.getStore();
  if (active) return active.query(text, values);
  return (await runner()).query(text, values);
}

export async function all<T = Row>(sql: string, ...params: unknown[]): Promise<T[]> {
  const result = await query(sql, params);
  return result.rows as T[];
}

export async function get<T = Row>(sql: string, ...params: unknown[]): Promise<T | undefined> {
  const result = await query(sql, params);
  return result.rows[0] as T | undefined;
}

export async function run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
  const result = await query(sql, params);
  return { changes: result.rowCount };
}

/** Run every query inside `fn` in one transaction, including nested helpers. */
export async function transaction<T>(fn: () => Promise<T>): Promise<T> {
  await initDb();
  if (txContext.getStore()) return fn();
  const active = await runner();
  const tx = await active.begin();
  try {
    const result = await txContext.run(tx, fn);
    await tx.commit();
    return result;
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function closeDb(): Promise<void> {
  if (!runnerPromise) return;
  const active = await runnerPromise;
  await active.end();
  runnerPromise = null;
  schemaReady = null;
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

export async function seedCategories(userId: string): Promise<void> {
  const createdAt = nowIso();
  for (const category of DEFAULT_CATEGORIES) {
    await run(
      `INSERT INTO categories (id, user_id, name, kind, color, icon, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, name, kind) DO NOTHING`,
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
