import { Router } from 'express';
import { all, get, todayIso } from '../lib/db';
import { ApiError, requireAuth, route } from '../lib/http';
import { dateOnly } from '../lib/validate';

export const analyticsRouter = Router();

const MAX_RANGE_DAYS = 366;

type TotalsRow = { income: number | null; expense: number | null; count: number };
type CategoryRow = {
  categoryId: string | null;
  name: string;
  color: string;
  amountCents: number;
  count: number;
};
type MonthRow = { month: string; income: number; expense: number };
type GoalRow = {
  id: string;
  name: string;
  color: string;
  targetCents: number;
  savedCents: number;
};

function toDate(value: unknown, field: 'from' | 'to'): string {
  const parsed = dateOnly(value, field, true);
  // dateOnly throws for invalid values when the field is required.
  return parsed as string;
}

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86400000) + 1;
}

/** First day of the month, six months back, through the user's today. */
function defaultRange(today: string): { from: string; to: string } {
  const date = new Date(`${today}T00:00:00Z`);
  const from = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 5, 1))
    .toISOString()
    .slice(0, 10);
  return { from, to: today };
}

/** Every calendar month touched by the range, oldest first. */
function monthsInRange(from: string, to: string): string[] {
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  const months: string[] = [];
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  const lastYear = end.getUTCFullYear();
  const lastMonth = end.getUTCMonth();

  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    months.push(`${year}-${String(month + 1).padStart(2, '0')}`);
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return months;
}

function percent(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

analyticsRouter.get(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const defaults = defaultRange(req.clientToday ?? todayIso());

    const from = req.query.from === undefined || req.query.from === '' ? defaults.from : toDate(req.query.from, 'from');
    const to = req.query.to === undefined || req.query.to === '' ? defaults.to : toDate(req.query.to, 'to');

    if (from > to) {
      throw new ApiError(400, 'The start date must be on or before the end date.', {
        from: 'The start date must be on or before the end date.',
      });
    }

    const days = daysBetween(from, to);
    if (days > MAX_RANGE_DAYS) {
      throw new ApiError(400, 'Choose a date range of 366 days or less.', {
        from: 'Choose a range of 366 days or less.',
      });
    }

    const monthKeys = monthsInRange(from, to);
    const monthCount = Math.max(1, monthKeys.length);

    const totalsRow = await get<TotalsRow>(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END), 0) AS expense,
         COUNT(*) AS count
       FROM transactions
       WHERE user_id = ? AND date >= ? AND date <= ?`,
      userId,
      from,
      to,
    );

    const incomeCents = Number(totalsRow?.income ?? 0);
    const expenseCents = Number(totalsRow?.expense ?? 0);
    const transactionCount = Number(totalsRow?.count ?? 0);
    const netCents = incomeCents - expenseCents;

    const categoryRows = await all<CategoryRow>(
      `SELECT
         t.category_id AS "categoryId",
         COALESCE(c.name, 'Uncategorised') AS name,
         COALESCE(c.color, '#9C9A92') AS color,
         SUM(t.amount_cents) AS "amountCents",
         COUNT(*) AS count
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id AND c.user_id = t.user_id
       WHERE t.user_id = ? AND t.type = 'expense' AND t.date >= ? AND t.date <= ?
       GROUP BY t.category_id, c.name, c.color
       ORDER BY "amountCents" DESC, lower(name)`,
      userId,
      from,
      to,
    );

    const byCategory = categoryRows.map((row) => ({
      categoryId: row.categoryId ?? null,
      name: row.name,
      color: row.color,
      amountCents: Number(row.amountCents),
      percent: percent(Number(row.amountCents), expenseCents),
      count: Number(row.count),
    }));

    const monthRows = await all<MonthRow>(
      `SELECT
         substr(date, 1, 7) AS month,
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE user_id = ? AND date >= ? AND date <= ?
       GROUP BY substr(date, 1, 7)
       ORDER BY month`,
      userId,
      from,
      to,
    );

    const monthMap = new Map(
      monthRows.map((row) => [row.month, { income: Number(row.income), expense: Number(row.expense) }]),
    );

    const monthly = monthKeys.map((month) => {
      const entry = monthMap.get(month);
      const monthIncome = entry?.income ?? 0;
      const monthExpense = entry?.expense ?? 0;
      return {
        month,
        incomeCents: monthIncome,
        expenseCents: monthExpense,
        netCents: monthIncome - monthExpense,
      };
    });

    const goalRows = await all<GoalRow>(
      `SELECT
         g.id,
         g.name,
         g.color,
         g.target_cents AS "targetCents",
         COALESCE(SUM(gc.amount_cents), 0) AS "savedCents"
       FROM goals g
       LEFT JOIN goal_contributions gc ON gc.goal_id = g.id AND gc.user_id = g.user_id
       WHERE g.user_id = ?
       GROUP BY g.id
       ORDER BY g.created_at ASC, lower(g.name)`,
      userId,
    );

    const goals = goalRows.map((row) => {
      const targetCents = Number(row.targetCents);
      const savedCents = Number(row.savedCents);
      return {
        id: row.id,
        name: row.name,
        color: row.color,
        targetCents,
        savedCents,
        percent: targetCents > 0 ? Math.min(100, Math.round((savedCents / targetCents) * 100)) : 0,
      };
    });

    res.json({
      from,
      to,
      totals: {
        incomeCents,
        expenseCents,
        netCents,
        averageMonthlyExpenseCents: Math.round(expenseCents / monthCount),
        transactionCount,
      },
      byCategory,
      monthly,
      goals,
    });
  }),
);
