import { Router } from 'express';
import { all, get, newId, nowIso, run, todayIso } from '../lib/db';
import { ApiError, requireAuth, route } from '../lib/http';
import { int, month as validMonth, positiveMoney, str } from '../lib/validate';

export const budgetsRouter = Router();

type BudgetRow = {
  id: string;
  month: string;
  limit_cents: number;
  category_id: string;
  name: string;
  color: string;
  icon: string;
  kind: 'income' | 'expense';
  spent_cents: number;
};

const SELECT_BUDGETS = `
  SELECT
    b.id,
    b.month,
    b.limit_cents,
    c.id AS category_id,
    c.name,
    c.color,
    c.icon,
    c.kind,
    COALESCE((
      SELECT SUM(t.amount_cents)
      FROM transactions t
      WHERE t.user_id = b.user_id
        AND t.category_id = b.category_id
        AND t.type = 'expense'
        AND substr(t.date, 1, 7) = b.month
    ), 0) AS spent_cents
  FROM budgets b
  JOIN categories c ON c.id = b.category_id AND c.user_id = b.user_id
  WHERE b.user_id = ?
`;

function currentMonth(today: string): string {
  return today.slice(0, 7);
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split('-').map(Number);
  return new Date(Date.UTC(year, monthIndex - 1 + delta, 1)).toISOString().slice(0, 7);
}

function serializeBudget(row: BudgetRow) {
  const spentCents = row.spent_cents ?? 0;
  // Compare money, not the rounded percentage: 99.5% must not count as over.
  const percent = row.limit_cents > 0 ? Math.round((spentCents / row.limit_cents) * 100) : 0;
  const status =
    row.limit_cents > 0 && spentCents > row.limit_cents
      ? ('over' as const)
      : row.limit_cents > 0 && spentCents * 5 >= row.limit_cents * 4
        ? ('warning' as const)
        : ('ok' as const);
  return {
    id: row.id,
    month: row.month,
    limitCents: row.limit_cents,
    spentCents,
    remainingCents: row.limit_cents - spentCents,
    percent,
    status,
    category: {
      id: row.category_id,
      name: row.name,
      kind: row.kind,
      color: row.color,
      icon: row.icon,
    },
  };
}

async function listBudgets(userId: string, month: string) {
  const rows = await all<BudgetRow>(
    `${SELECT_BUDGETS} AND b.month = ? ORDER BY LOWER(c.name)`,
    userId,
    month,
  );
  return rows.map(serializeBudget);
}

async function budgetById(userId: string, id: string) {
  const row = await get<BudgetRow>(`${SELECT_BUDGETS} AND b.id = ?`, userId, id);
  if (!row) throw new ApiError(404, 'Budget not found.');
  return serializeBudget(row);
}

function monthTotals(items: Array<{ limitCents: number; spentCents: number }>) {
  const limitCents = items.reduce((total, item) => total + item.limitCents, 0);
  const spentCents = items.reduce((total, item) => total + item.spentCents, 0);
  return { limitCents, spentCents, remainingCents: limitCents - spentCents };
}

/** Resolve a month from the query/body, defaulting to the user's current month. */
function resolveMonth(value: unknown, today: string): string {
  if (value === undefined || value === null || value === '') return currentMonth(today);
  return validMonth(value);
}

budgetsRouter.get(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const month = resolveMonth(req.query.month, req.clientToday ?? todayIso());
    const items = await listBudgets(userId, month);
    res.json({ month, items, totals: monthTotals(items) });
  }),
);

budgetsRouter.get(
  '/history',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const months = int(req.query.months ?? 6, 'months', { min: 1, max: 24 });
    const end = currentMonth(req.clientToday ?? todayIso());
    const items: Array<{ month: string; limitCents: number; spentCents: number }> = [];

    for (let offset = months - 1; offset >= 0; offset -= 1) {
      const month = shiftMonth(end, -offset);
      const row = await get<{ limit_cents: number; spent_cents: number }>(
        `SELECT
           COALESCE((SELECT SUM(limit_cents) FROM budgets WHERE user_id = ? AND month = ?), 0) AS limit_cents,
           COALESCE((
             SELECT SUM(t.amount_cents)
             FROM transactions t
             WHERE t.user_id = ?
               AND t.type = 'expense'
               AND substr(t.date, 1, 7) = ?
               AND t.category_id IN (SELECT category_id FROM budgets WHERE user_id = ? AND month = ?)
           ), 0) AS spent_cents`,
        userId,
        month,
        userId,
        month,
        userId,
        month,
      );
      items.push({
        month,
        limitCents: row?.limit_cents ?? 0,
        spentCents: row?.spent_cents ?? 0,
      });
    }

    res.json({ items });
  }),
);

budgetsRouter.post(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const month = resolveMonth(req.body?.month, req.clientToday ?? todayIso());
    const categoryId = str(req.body?.categoryId, 'categoryId', { max: 64, label: 'Category' });
    const limitCents = positiveMoney(req.body?.limitCents, 'limitCents', 'Limit');

    const category = await get<{ id: string; kind: string }>(
      'SELECT id, kind FROM categories WHERE id = ? AND user_id = ?',
      categoryId,
      userId,
    );
    if (!category) {
      throw new ApiError(404, 'Category not found.', { categoryId: 'Choose one of your categories.' });
    }
    if (category.kind !== 'expense') {
      throw new ApiError(400, 'Budgets apply to expense categories only.', {
        categoryId: 'Choose an expense category.',
      });
    }

    const duplicate = await get<{ id: string }>(
      'SELECT id FROM budgets WHERE user_id = ? AND category_id = ? AND month = ?',
      userId,
      categoryId,
      month,
    );
    if (duplicate) {
      throw new ApiError(409, 'This category already has a budget for that month.', {
        categoryId: 'This category already has a budget for this month.',
      });
    }

    const id = newId();
    const now = nowIso();
    await run(
      `INSERT INTO budgets (id, user_id, category_id, month, limit_cents, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      userId,
      categoryId,
      month,
      limitCents,
      now,
      now,
    );

    res.status(201).json({ budget: await budgetById(userId, id) });
  }),
);

budgetsRouter.patch(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const id = str(req.params.id, 'id', { max: 64, label: 'Budget' });
    const existing = await get<{ id: string }>(
      'SELECT id FROM budgets WHERE id = ? AND user_id = ?',
      id,
      userId,
    );
    if (!existing) throw new ApiError(404, 'Budget not found.');

    const limitCents = positiveMoney(req.body?.limitCents, 'limitCents', 'Limit');
    await run(
      'UPDATE budgets SET limit_cents = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      limitCents,
      nowIso(),
      id,
      userId,
    );

    res.json({ budget: await budgetById(userId, id) });
  }),
);

budgetsRouter.delete(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const id = str(req.params.id, 'id', { max: 64, label: 'Budget' });
    const result = await run('DELETE FROM budgets WHERE id = ? AND user_id = ?', id, userId);
    if (result.changes === 0) throw new ApiError(404, 'Budget not found.');
    res.json({ ok: true });
  }),
);
