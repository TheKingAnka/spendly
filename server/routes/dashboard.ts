import { Router } from 'express';
import { all, get, todayIso } from '../lib/db';
import { percentChange, requireAuth, route } from '../lib/http';
import { month as parseMonth } from '../lib/validate';

export const dashboardRouter = Router();

type TransactionRow = {
  id: string;
  type: 'income' | 'expense';
  amount_cents: number;
  description: string;
  notes: string | null;
  date: string;
  is_recurring: number;
  recurrence: 'none' | 'weekly' | 'monthly' | 'yearly';
  recurrence_next_date: string | null;
  category_id: string | null;
  category_name: string | null;
  category_kind: 'income' | 'expense' | null;
  category_color: string | null;
  category_icon: string | null;
  created_at: string;
};

type GoalRow = {
  id: string;
  name: string;
  target_cents: number;
  deadline: string | null;
  color: string;
  created_at: string;
  completed_at: string | null;
  saved_cents: number;
};

function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthIndex - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

function monthBounds(month: string): { from: string; to: string } {
  const [year, monthIndex] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
}

function toNumber(value: unknown): number {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

function goalPercent(savedCents: number, targetCents: number): number {
  if (targetCents <= 0) return 0;
  return Math.min(100, Math.round((savedCents / targetCents) * 100));
}

function mapTransaction(row: TransactionRow) {
  return {
    id: row.id,
    type: row.type,
    amountCents: toNumber(row.amount_cents),
    description: row.description,
    notes: row.notes,
    date: row.date,
    isRecurring: Boolean(row.is_recurring),
    recurrence: row.recurrence,
    recurrenceNextDate: row.recurrence_next_date,
    categoryId: row.category_id,
    category: row.category_id
      ? {
          id: row.category_id,
          name: row.category_name ?? 'Uncategorised',
          kind: row.category_kind ?? row.type,
          color: row.category_color ?? '#9C9A92',
          icon: row.category_icon ?? 'tag',
        }
      : null,
    createdAt: row.created_at,
  };
}

dashboardRouter.get(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const today = req.clientToday ?? todayIso();
    const month = req.query.month === undefined ? today.slice(0, 7) : parseMonth(req.query.month);
    const previousMonth = shiftMonth(month, -1);
    const bounds = monthBounds(month);
    const previousBounds = monthBounds(previousMonth);
    const windowStart = `${shiftMonth(month, -5)}-01`;

    const allTime = await get<{ income: number; expense: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE user_id = ?`,
      userId,
    ) ?? { income: 0, expense: 0 };

    const monthTotals = await get<{ income: number; expense: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE user_id = ? AND date BETWEEN ? AND ?`,
      userId,
      bounds.from,
      bounds.to,
    ) ?? { income: 0, expense: 0 };

    const previousTotals = await get<{ income: number; expense: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE user_id = ? AND date BETWEEN ? AND ?`,
      userId,
      previousBounds.from,
      previousBounds.to,
    ) ?? { income: 0, expense: 0 };

    const incomeCents = toNumber(monthTotals.income);
    const expenseCents = toNumber(monthTotals.expense);
    const netCents = incomeCents - expenseCents;
    const previousNet = toNumber(previousTotals.income) - toNumber(previousTotals.expense);

    const cashflowRows = await all<{ month: string; income: number; expense: number }>(
      `SELECT
         substr(date, 1, 7) AS month,
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE user_id = ? AND date BETWEEN ? AND ?
       GROUP BY substr(date, 1, 7)`,
      userId,
      windowStart,
      bounds.to,
    );
    const cashflowLookup = new Map(cashflowRows.map((row) => [row.month, row]));
    const cashflow = Array.from({ length: 6 }, (_, index) => {
      const key = shiftMonth(month, index - 5);
      const row = cashflowLookup.get(key);
      return {
        month: key,
        incomeCents: toNumber(row?.income),
        expenseCents: toNumber(row?.expense),
      };
    });

    const budgetRow = await get<{ limitCents: number; spentCents: number; count: number }>(
      `SELECT
         COALESCE(SUM(b.limit_cents), 0) AS "limitCents",
         COALESCE(SUM(COALESCE(spending.spent, 0)), 0) AS "spentCents",
         COUNT(b.id) AS count
       FROM budgets b
       LEFT JOIN (
         SELECT category_id, SUM(amount_cents) AS spent
         FROM transactions
         WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ?
         GROUP BY category_id
       ) AS spending ON spending.category_id = b.category_id
       WHERE b.user_id = ? AND b.month = ?`,
      userId,
      bounds.from,
      bounds.to,
      userId,
      month,
    ) ?? { limitCents: 0, spentCents: 0, count: 0 };

    const goalTotals = await get<{ count: number; totalTarget: number; completedCount: number }>(
      `SELECT
         COUNT(*) AS count,
         COALESCE(SUM(target_cents), 0) AS "totalTarget",
         COALESCE(SUM(CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS "completedCount"
       FROM goals
       WHERE user_id = ?`,
      userId,
    ) ?? { count: 0, totalTarget: 0, completedCount: 0 };

    const savedTotals = await get<{ totalSaved: number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS "totalSaved"
       FROM goal_contributions
       WHERE user_id = ?`,
      userId,
    ) ?? { totalSaved: 0 };

    const activeGoals = await all<GoalRow>(
      `SELECT
         g.id,
         g.name,
         g.target_cents,
         g.deadline,
         g.color,
         g.created_at,
         g.completed_at,
         COALESCE(saved.saved_cents, 0) AS saved_cents
       FROM goals g
       LEFT JOIN (
         SELECT goal_id, SUM(amount_cents) AS saved_cents
         FROM goal_contributions
         WHERE user_id = ?
         GROUP BY goal_id
       ) AS saved ON saved.goal_id = g.id
       WHERE g.user_id = ? AND g.completed_at IS NULL
       ORDER BY (g.deadline IS NULL) ASC, g.deadline ASC, g.created_at ASC
       LIMIT 3`,
      userId,
      userId,
    );

    const goals = activeGoals.map((row) => {
      const savedCents = toNumber(row.saved_cents);
      const targetCents = toNumber(row.target_cents);
      return {
        id: row.id,
        name: row.name,
        targetCents,
        savedCents,
        remainingCents: Math.max(0, targetCents - savedCents),
        percent: goalPercent(savedCents, targetCents),
        deadline: row.deadline,
        color: row.color,
        createdAt: row.created_at,
        completedAt: row.completed_at,
      };
    });

    const subscriptionMonthly = await get<{ monthlyCents: number; activeCount: number }>(
      `SELECT
         COALESCE(SUM(
           CASE billing_interval
             WHEN 'monthly' THEN amount_cents
             WHEN 'yearly' THEN CAST(ROUND(amount_cents / 12.0) AS INTEGER)
             ELSE CAST(ROUND(amount_cents * 52.0 / 12.0) AS INTEGER)
           END
         ), 0) AS "monthlyCents",
         COUNT(*) AS "activeCount"
       FROM subscriptions
       WHERE user_id = ? AND status = 'active'`,
      userId,
    ) ?? { monthlyCents: 0, activeCount: 0 };

    const upcoming = (await all<{ id: string; name: string; amount_cents: number; next_billing_date: string }>(
      `SELECT id, name, amount_cents, next_billing_date
       FROM subscriptions
       WHERE user_id = ? AND status = 'active' AND next_billing_date >= ?
       ORDER BY next_billing_date ASC, name ASC
       LIMIT 3`,
      userId,
      today,
    )).map((row) => ({
      id: row.id,
      name: row.name,
      amountCents: toNumber(row.amount_cents),
      nextBillingDate: row.next_billing_date,
    }));

    const categoryRows = await all<{
      categoryId: string | null;
      name: string;
      color: string;
      amountCents: number;
    }>(
      `SELECT
         t.category_id AS "categoryId",
         COALESCE(c.name, 'Uncategorised') AS name,
         COALESCE(c.color, '#9C9A92') AS color,
         SUM(t.amount_cents) AS "amountCents"
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id AND c.user_id = t.user_id
       WHERE t.user_id = ? AND t.type = 'expense' AND t.date BETWEEN ? AND ?
       GROUP BY t.category_id, c.name, c.color
       ORDER BY "amountCents" DESC`,
      userId,
      bounds.from,
      bounds.to,
    );
    const categoryTotal = categoryRows.reduce((sum, row) => sum + toNumber(row.amountCents), 0);
    const spendingByCategory = categoryRows.map((row) => {
      const amountCents = toNumber(row.amountCents);
      return {
        categoryId: row.categoryId,
        name: row.name,
        color: row.color,
        amountCents,
        percent: categoryTotal > 0 ? Math.round((amountCents / categoryTotal) * 1000) / 10 : 0,
      };
    });

    const recentTransactions = (await all<TransactionRow>(
      `SELECT
         t.id, t.type, t.amount_cents, t.description, t.notes, t.date,
         t.is_recurring, t.recurrence, t.recurrence_next_date,
         t.category_id, c.name AS category_name, c.kind AS category_kind,
         c.color AS category_color, c.icon AS category_icon,
         t.created_at
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id AND c.user_id = t.user_id
       WHERE t.user_id = ?
       ORDER BY t.date DESC, t.created_at DESC
       LIMIT 8`,
      userId,
    )).map(mapTransaction);

    res.json({
      month,
      totals: {
        balanceCents: toNumber(allTime.income) - toNumber(allTime.expense),
        incomeCents,
        expenseCents,
        netCents,
        savingsRate: incomeCents > 0 ? Math.round((netCents / incomeCents) * 100) : 0,
      },
      changes: {
        incomePct: percentChange(incomeCents, toNumber(previousTotals.income)),
        expensePct: percentChange(expenseCents, toNumber(previousTotals.expense)),
        netPct: percentChange(netCents, previousNet),
      },
      budgets: {
        limitCents: toNumber(budgetRow.limitCents),
        spentCents: toNumber(budgetRow.spentCents),
        count: toNumber(budgetRow.count),
      },
      goals: {
        count: toNumber(goalTotals.count),
        completedCount: toNumber(goalTotals.completedCount),
        totalSavedCents: toNumber(savedTotals.totalSaved),
        totalTargetCents: toNumber(goalTotals.totalTarget),
        items: goals,
      },
      subscriptions: {
        monthlyCents: toNumber(subscriptionMonthly.monthlyCents),
        activeCount: toNumber(subscriptionMonthly.activeCount),
        upcoming,
      },
      spendingByCategory,
      cashflow,
      recentTransactions,
    });
  }),
);
