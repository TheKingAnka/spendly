import { Router } from 'express';
import { all, get, newId, nowIso, run, todayIso, transaction as withTransaction } from '../lib/db';
import { addInterval, type BillingInterval } from '../lib/dates';
import { ApiError, requireAuth, route } from '../lib/http';
import { dateOnly, int, oneOf, optionalStr, positiveMoney, str } from '../lib/validate';
import { categoryById } from './categories';

export const transactionsRouter = Router();

const TYPES = ['income', 'expense'] as const;
const RECURRENCES = ['weekly', 'monthly', 'yearly'] as const;
const SORTS = ['date_desc', 'date_asc', 'amount_desc', 'amount_asc'] as const;

type Type = (typeof TYPES)[number];
type Recurrence = (typeof RECURRENCES)[number];

type TransactionRow = {
  id: string;
  type: Type;
  amount_cents: number;
  description: string;
  notes: string | null;
  date: string;
  is_recurring: number;
  recurrence: string;
  recurrence_next_date: string | null;
  category_id: string | null;
  created_at: string;
  category_name: string | null;
  category_kind: string | null;
  category_color: string | null;
  category_icon: string | null;
};

const SELECT_TRANSACTION = `
  SELECT t.id, t.type, t.amount_cents, t.description, t.notes, t.date,
         t.is_recurring, t.recurrence, t.recurrence_next_date, t.category_id, t.created_at,
         c.name AS category_name, c.kind AS category_kind, c.color AS category_color,
         c.icon AS category_icon
  FROM transactions t
  LEFT JOIN categories c ON c.id = t.category_id AND c.user_id = t.user_id
`;

function mapTransaction(row: TransactionRow) {
  return {
    id: row.id,
    type: row.type,
    amountCents: row.amount_cents,
    description: row.description,
    notes: row.notes,
    date: row.date,
    isRecurring: row.is_recurring === 1,
    recurrence: row.recurrence as Recurrence | 'none',
    recurrenceNextDate: row.recurrence_next_date,
    categoryId: row.category_id,
    category: row.category_id
      ? {
          id: row.category_id,
          name: row.category_name ?? 'Uncategorised',
          kind: (row.category_kind as Type) ?? 'expense',
          color: row.category_color ?? '#9C9A92',
          icon: row.category_icon ?? 'tag',
        }
      : null,
    createdAt: row.created_at,
  };
}

async function transactionById(userId: string, id: string) {
  const row = await get<TransactionRow>(`${SELECT_TRANSACTION} WHERE t.id = ? AND t.user_id = ?`, id, userId);
  if (!row) throw new ApiError(404, 'Transaction not found.');
  return mapTransaction(row);
}

function readBoolean(value: unknown, field: string, label: string): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 0) return value === 1;
  if (value === 'true' || value === 'false') return value === 'true';
  throw new ApiError(400, `${label} must be true or false.`, { [field]: `${label} must be true or false.` });
}

async function validateCategory(userId: string, categoryId: unknown, type: Type): Promise<string | null> {
  if (categoryId === undefined || categoryId === null || categoryId === '') return null;
  if (typeof categoryId !== 'string') {
    throw new ApiError(400, 'Choose a valid category.', { categoryId: 'Choose a valid category.' });
  }
  let category;
  try {
    category = await categoryById(userId, categoryId);
  } catch {
    throw new ApiError(400, 'Choose a valid category.', { categoryId: 'This category does not exist.' });
  }
  if (category.kind !== type) {
    throw new ApiError(400, 'Category type does not match the transaction.', {
      categoryId: `Choose a${type === 'income' ? 'n income' : 'n expense'} category.`,
    });
  }
  return category.id;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

type Filters = {
  search: string | null;
  type: Type | null;
  categoryId: string | null;
  from: string | null;
  to: string | null;
};

function buildWhere(userId: string, filters: Filters): { sql: string; params: unknown[] } {
  const clauses = ['t.user_id = ?'];
  const params: unknown[] = [userId];

  if (filters.search) {
    const term = `%${escapeLike(filters.search)}%`;
    // ILIKE keeps the old case-insensitive search behaviour.
    clauses.push("(t.description ILIKE ? ESCAPE '\\' OR COALESCE(t.notes, '') ILIKE ? ESCAPE '\\')");
    params.push(term, term);
  }
  if (filters.type) {
    clauses.push('t.type = ?');
    params.push(filters.type);
  }
  if (filters.categoryId) {
    clauses.push('t.category_id = ?');
    params.push(filters.categoryId);
  }
  if (filters.from) {
    clauses.push('t.date >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    clauses.push('t.date <= ?');
    params.push(filters.to);
  }

  return { sql: clauses.join(' AND '), params };
}

transactionsRouter.get(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const query = req.query;

    const search = typeof query.search === 'string' && query.search.trim() !== ''
      ? query.search.trim().slice(0, 120)
      : null;
    const type = query.type && query.type !== 'all'
      ? oneOf(query.type, 'type', TYPES)
      : null;
    const from = dateOnly(query.from, 'from', false);
    const to = dateOnly(query.to, 'to', false);
    if (from && to && from > to) {
      throw new ApiError(400, 'The start date must be before the end date.', {
        from: 'The start date must be before the end date.',
      });
    }

    let categoryId: string | null = null;
    if (typeof query.categoryId === 'string' && query.categoryId !== '') {
      const category = await get<{ id: string }>(
        'SELECT id FROM categories WHERE id = ? AND user_id = ?',
        query.categoryId,
        userId,
      );
      if (!category) throw new ApiError(400, 'That category does not exist.');
      categoryId = category.id;
    }

    const page = query.page === undefined || query.page === '' ? 1 : int(query.page, 'page', { min: 1, max: 100000 });
    const pageSize = query.pageSize === undefined || query.pageSize === ''
      ? 25
      : int(query.pageSize, 'pageSize', { min: 1, max: 100 });
    const sort = query.sort === undefined || query.sort === ''
      ? 'date_desc'
      : oneOf(query.sort, 'sort', SORTS);

    const filters: Filters = { search, type, categoryId, from, to };
    const where = buildWhere(userId, filters);

    const orderBy = {
      date_desc: 't.date DESC, t.created_at DESC',
      date_asc: 't.date ASC, t.created_at ASC',
      amount_desc: 't.amount_cents DESC, t.date DESC, t.created_at DESC',
      amount_asc: 't.amount_cents ASC, t.date DESC, t.created_at DESC',
    }[sort];

    const stats = await get<{ total: number; income: number; expenses: number }>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) AS income,
              COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) AS expenses
       FROM transactions t
       WHERE ${where.sql}`,
      ...where.params,
    );

    const rows = await all<TransactionRow>(
      `${SELECT_TRANSACTION}
       WHERE ${where.sql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      ...where.params,
      pageSize,
      (page - 1) * pageSize,
    );

    const total = stats?.total ?? 0;
    const incomeCents = stats?.income ?? 0;
    const expenseCents = stats?.expenses ?? 0;

    res.json({
      items: rows.map(mapTransaction),
      total,
      page,
      pageSize,
      summary: {
        incomeCents,
        expenseCents,
        netCents: incomeCents - expenseCents,
      },
    });
  }),
);

transactionsRouter.post(
  '/run-recurring',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const today = req.clientToday ?? todayIso();
    const now = nowIso();

    const rules = await all<TransactionRow>(
      `SELECT t.id, t.type, t.amount_cents, t.description, t.notes, t.date,
              t.is_recurring, t.recurrence, t.recurrence_next_date, t.category_id, t.created_at,
              c.name AS category_name, c.kind AS category_kind, c.color AS category_color,
              c.icon AS category_icon
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id AND c.user_id = t.user_id
       WHERE t.user_id = ?
         AND t.is_recurring = 1
         AND t.recurrence <> 'none'
         AND t.recurrence_next_date IS NOT NULL
         AND t.recurrence_next_date <= ?
       ORDER BY t.recurrence_next_date ASC`,
      userId,
      today,
    );

    let created = 0;

    await withTransaction(async () => {
      for (const rule of rules) {
        const interval = rule.recurrence as BillingInterval;
        const anchorDay = Number(rule.date.slice(8, 10));
        let next: string | null = rule.recurrence_next_date;
        let guard = 0;

        while (next && next <= today && guard < 24) {
          const existing = await get<{ id: string }>(
            'SELECT id FROM transactions WHERE user_id = ? AND recurrence_parent_id = ? AND date = ?',
            userId,
            rule.id,
            next,
          );
          if (!existing) {
            await run(
              `INSERT INTO transactions
                (id, user_id, category_id, type, amount_cents, description, notes, date,
                 is_recurring, recurrence, recurrence_next_date, recurrence_parent_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'none', NULL, ?, ?, ?)`,
              newId(),
              userId,
              rule.category_id,
              rule.type,
              rule.amount_cents,
              rule.description,
              rule.notes,
              next,
              rule.id,
              now,
              now,
            );
            created += 1;
          }
          guard += 1;
          next = addInterval(next, interval, anchorDay);
        }

        if (next) {
          await run(
            'UPDATE transactions SET recurrence_next_date = ?, updated_at = ? WHERE id = ? AND user_id = ?',
            next,
            now,
            rule.id,
            userId,
          );
        }
      }
    });

    res.json({ created });
  }),
);

transactionsRouter.get(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    res.json({ transaction: await transactionById(req.user!.id, req.params.id) });
  }),
);

transactionsRouter.post(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const body = req.body ?? {};

    const type = oneOf(body.type, 'type', TYPES);
    const amountCents = positiveMoney(body.amountCents, 'amountCents', 'Amount');
    const description = str(body.description, 'description', { min: 2, max: 140, label: 'Description' });
    const date = dateOnly(body.date, 'date') as string;
    const notes = optionalStr(body.notes, 'notes', 500);
    const categoryId = await validateCategory(userId, body.categoryId, type);

    const isRecurring =
      body.isRecurring === undefined ? false : readBoolean(body.isRecurring, 'isRecurring', 'Recurring');
    const recurrence: Recurrence | 'none' = isRecurring
      ? oneOf(body.recurrence ?? 'monthly', 'recurrence', RECURRENCES)
      : 'none';
    const recurrenceNextDate = isRecurring ? addInterval(date, recurrence as BillingInterval) : null;

    const id = newId();
    const now = nowIso();

    await run(
      `INSERT INTO transactions
        (id, user_id, category_id, type, amount_cents, description, notes, date,
         is_recurring, recurrence, recurrence_next_date, recurrence_parent_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      id,
      userId,
      categoryId,
      type,
      amountCents,
      description,
      notes,
      date,
      isRecurring ? 1 : 0,
      recurrence,
      recurrenceNextDate,
      now,
      now,
    );

    res.status(201).json({ transaction: await transactionById(userId, id) });
  }),
);

transactionsRouter.patch(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const body = req.body ?? {};
    const current = await get<TransactionRow>(
      `SELECT t.id, t.type, t.amount_cents, t.description, t.notes, t.date,
              t.is_recurring, t.recurrence, t.recurrence_next_date, t.category_id, t.created_at,
              c.name AS category_name, c.kind AS category_kind, c.color AS category_color,
              c.icon AS category_icon
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id AND c.user_id = t.user_id
       WHERE t.id = ? AND t.user_id = ?`,
      req.params.id,
      userId,
    );
    if (!current) throw new ApiError(404, 'Transaction not found.');

    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

    const finalType: Type = has('type') ? oneOf(body.type, 'type', TYPES) : current.type;
    const amountCents = has('amountCents')
      ? positiveMoney(body.amountCents, 'amountCents', 'Amount')
      : current.amount_cents;
    const description = has('description')
      ? str(body.description, 'description', { min: 2, max: 140, label: 'Description' })
      : current.description;
    const date = has('date') ? (dateOnly(body.date, 'date') as string) : current.date;
    const notes = has('notes') ? optionalStr(body.notes, 'notes', 500) : current.notes;

    let categoryId = current.category_id;
    if (has('categoryId')) {
      categoryId = await validateCategory(userId, body.categoryId, finalType);
    } else if (categoryId && finalType !== current.type) {
      categoryId = await validateCategory(userId, categoryId, finalType);
    }

    const isRecurring = has('isRecurring')
      ? readBoolean(body.isRecurring, 'isRecurring', 'Recurring')
      : current.is_recurring === 1;

    let recurrence: Recurrence | 'none';
    if (!isRecurring) {
      recurrence = 'none';
    } else if (has('recurrence')) {
      recurrence = oneOf(body.recurrence, 'recurrence', RECURRENCES);
    } else {
      recurrence = current.recurrence === 'none' ? 'monthly' : (current.recurrence as Recurrence);
    }

    let recurrenceNextDate: string | null = null;
    if (isRecurring) {
      const scheduleChanged =
        (has('date') && date !== current.date) ||
        (has('recurrence') && recurrence !== current.recurrence) ||
        current.is_recurring !== 1;
      const needsNewDate = !current.recurrence_next_date || scheduleChanged;
      recurrenceNextDate = needsNewDate
        ? addInterval(date, recurrence as BillingInterval)
        : current.recurrence_next_date;
    }

    await run(
      `UPDATE transactions
       SET category_id = ?, type = ?, amount_cents = ?, description = ?, notes = ?, date = ?,
           is_recurring = ?, recurrence = ?, recurrence_next_date = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      categoryId,
      finalType,
      amountCents,
      description,
      notes,
      date,
      isRecurring ? 1 : 0,
      recurrence,
      recurrenceNextDate,
      nowIso(),
      current.id,
      userId,
    );

    res.json({ transaction: await transactionById(userId, current.id) });
  }),
);

transactionsRouter.delete(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const result = await run(
      'DELETE FROM transactions WHERE id = ? AND user_id = ?',
      req.params.id,
      req.user!.id,
    );
    if (result.changes === 0) throw new ApiError(404, 'Transaction not found.');
    res.json({ ok: true });
  }),
);
