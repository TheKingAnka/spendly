import { Router } from 'express';
import { all, get, newId, nowIso, run, todayIso } from '../lib/db';
import { advanceBillingDate, type BillingInterval } from '../lib/dates';
import { ApiError, requireAuth, route } from '../lib/http';
import { dateOnly, oneOf, optionalStr, positiveMoney, str } from '../lib/validate';
import type { CategoryRow } from './categories';

export const subscriptionsRouter = Router();

type SubscriptionStatus = 'active' | 'paused';

type SubscriptionRow = {
  id: string;
  category_id: string | null;
  name: string;
  amount_cents: number;
  billing_interval: BillingInterval;
  next_billing_date: string;
  status: SubscriptionStatus;
  notes: string | null;
  created_at: string;
  category_name: string | null;
  category_kind: 'income' | 'expense' | null;
  category_color: string | null;
  category_icon: string | null;
};

const INTERVALS = ['weekly', 'monthly', 'yearly'] as const;
const STATUSES = ['active', 'paused'] as const;

export function monthlyCostCents(amountCents: number, interval: BillingInterval): number {
  if (interval === 'weekly') return Math.round((amountCents * 52) / 12);
  if (interval === 'yearly') return Math.round(amountCents / 12);
  return amountCents;
}

function daysUntilDate(date: string, today: string): number {
  const todayUtc = Date.parse(`${today}T00:00:00Z`);
  const target = Date.parse(`${date}T00:00:00Z`);
  return Math.round((target - todayUtc) / 86400000);
}

function yearlyCostCents(amountCents: number, interval: BillingInterval): number {
  if (interval === 'weekly') return amountCents * 52;
  if (interval === 'yearly') return amountCents;
  return amountCents * 12;
}

function toSubscription(row: SubscriptionRow, today: string) {
  const category: CategoryRow | null =
    row.category_id && row.category_name && row.category_kind
      ? {
          id: row.category_id,
          name: row.category_name,
          kind: row.category_kind,
          color: row.category_color ?? '#9C9A92',
          icon: row.category_icon ?? 'tag',
        }
      : null;
  const monthly = monthlyCostCents(row.amount_cents, row.billing_interval);
  const yearly = yearlyCostCents(row.amount_cents, row.billing_interval);
  return {
    id: row.id,
    name: row.name,
    amountCents: row.amount_cents,
    billingInterval: row.billing_interval,
    nextBillingDate: row.next_billing_date,
    status: row.status,
    notes: row.notes,
    category,
    monthlyCostCents: monthly,
    yearlyCostCents: yearly,
    daysUntil: daysUntilDate(row.next_billing_date, today),
    createdAt: row.created_at,
  };
}

const SELECT_ROW = `
  SELECT s.id, s.category_id, s.name, s.amount_cents, s.billing_interval,
         s.next_billing_date, s.status, s.notes, s.created_at,
         c.name AS category_name, c.kind AS category_kind,
         c.color AS category_color, c.icon AS category_icon
  FROM subscriptions s
  LEFT JOIN categories c ON c.id = s.category_id AND c.user_id = s.user_id
`;

async function loadSubscription(userId: string, id: string, today: string) {
  const row = await get<SubscriptionRow>(`${SELECT_ROW} WHERE s.user_id = ? AND s.id = ?`, userId, id);
  if (!row) throw new ApiError(404, 'Subscription not found.');
  return toSubscription(row, today);
}

async function requireCategory(userId: string, value: unknown): Promise<string> {
  if (typeof value !== 'string' || !value) {
    throw new ApiError(400, 'Choose a valid category.', { categoryId: 'Choose a category.' });
  }
  const row = await get<{ id: string }>(
    'SELECT id FROM categories WHERE id = ? AND user_id = ?',
    value,
    userId,
  );
  if (!row) {
    throw new ApiError(400, 'Choose a valid category.', { categoryId: 'Category not found.' });
  }
  return row.id;
}

function totalsFor(items: Array<ReturnType<typeof toSubscription>>) {
  const active = items.filter((item) => item.status === 'active');
  return {
    monthlyCents: active.reduce((sum, item) => sum + item.monthlyCostCents, 0),
    yearlyCents: active.reduce((sum, item) => sum + item.yearlyCostCents, 0),
    activeCount: active.length,
    upcomingCount: active.filter((item) => item.daysUntil >= 0 && item.daysUntil <= 30).length,
  };
}

subscriptionsRouter.get(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const today = req.clientToday ?? todayIso();
    const rows = await all<SubscriptionRow>(
      `${SELECT_ROW}
       WHERE s.user_id = ?
       ORDER BY CASE s.status WHEN 'active' THEN 0 ELSE 1 END,
                s.next_billing_date ASC,
                LOWER(s.name) ASC`,
      userId,
    );
    const items = rows.map((row) => toSubscription(row, today));
    res.json({ items, totals: totalsFor(items) });
  }),
);

subscriptionsRouter.post(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const name = str(req.body?.name, 'name', { min: 2, max: 60, label: 'Name' });
    const amountCents = positiveMoney(req.body?.amountCents, 'amountCents', 'Amount');
    const billingInterval = oneOf(req.body?.billingInterval, 'billingInterval', INTERVALS);
    const nextBillingDate = dateOnly(req.body?.nextBillingDate) as string;
    const status: SubscriptionStatus = oneOf(req.body?.status ?? 'active', 'status', STATUSES);
    const categoryId =
      req.body?.categoryId === undefined || req.body?.categoryId === null || req.body?.categoryId === ''
        ? null
        : await requireCategory(userId, req.body.categoryId);
    const notes = optionalStr(req.body?.notes, 'notes', 300);

    const id = newId();
    const now = nowIso();
    await run(
      `INSERT INTO subscriptions
        (id, user_id, category_id, name, amount_cents, billing_interval,
         next_billing_date, billing_anchor_day, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      userId,
      categoryId,
      name,
      amountCents,
      billingInterval,
      nextBillingDate,
      Number(nextBillingDate.slice(8, 10)),
      status,
      notes,
      now,
      now,
    );

    res.status(201).json({ subscription: await loadSubscription(userId, id, req.clientToday ?? todayIso()) });
  }),
);

subscriptionsRouter.patch(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const today = req.clientToday ?? todayIso();
    const existing = await loadSubscription(userId, req.params.id, today);
    const updates: string[] = [];
    const params: unknown[] = [];

    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(str(req.body.name, 'name', { min: 2, max: 60, label: 'Name' }));
    }
    if (req.body?.amountCents !== undefined) {
      updates.push('amount_cents = ?');
      params.push(positiveMoney(req.body.amountCents, 'amountCents', 'Amount'));
    }
    if (req.body?.billingInterval !== undefined) {
      updates.push('billing_interval = ?');
      params.push(oneOf(req.body.billingInterval, 'billingInterval', INTERVALS));
    }
    if (req.body?.nextBillingDate !== undefined) {
      const nextDate = dateOnly(req.body.nextBillingDate) as string;
      updates.push('next_billing_date = ?');
      params.push(nextDate);
      if (nextDate !== existing.nextBillingDate) {
        updates.push('billing_anchor_day = ?');
        params.push(Number(nextDate.slice(8, 10)));
      }
    }
    if (req.body?.status !== undefined) {
      updates.push('status = ?');
      params.push(oneOf(req.body.status, 'status', STATUSES));
    }
    if (req.body?.categoryId !== undefined) {
      updates.push('category_id = ?');
      params.push(
        req.body.categoryId === null || req.body.categoryId === ''
          ? null
          : await requireCategory(userId, req.body.categoryId),
      );
    }
    if (req.body?.notes !== undefined) {
      updates.push('notes = ?');
      params.push(optionalStr(req.body.notes, 'notes', 300));
    }

    if (updates.length === 0) throw new ApiError(400, 'Nothing to update.');

    updates.push('updated_at = ?');
    params.push(nowIso(), existing.id, userId);
    await run(`UPDATE subscriptions SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`, ...params);

    res.json({ subscription: await loadSubscription(userId, existing.id, today) });
  }),
);

subscriptionsRouter.post(
  '/:id/advance',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const today = req.clientToday ?? todayIso();
    const existing = await loadSubscription(userId, req.params.id, today);
    if (existing.status !== 'active') {
      throw new ApiError(400, 'Resume this plan before marking it paid.');
    }

    const anchorRow = await get<{ billing_anchor_day: number | null }>(
      'SELECT billing_anchor_day FROM subscriptions WHERE id = ? AND user_id = ?',
      existing.id,
      userId,
    );
    const anchorDay = Number(
      anchorRow?.billing_anchor_day ?? existing.nextBillingDate.slice(8, 10),
    );
    const next = advanceBillingDate(
      existing.nextBillingDate,
      existing.billingInterval,
      anchorDay,
      today,
    );

    await run(
      'UPDATE subscriptions SET next_billing_date = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      next,
      nowIso(),
      existing.id,
      userId,
    );
    res.json({ subscription: await loadSubscription(userId, existing.id, today) });
  }),
);

subscriptionsRouter.delete(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const today = req.clientToday ?? todayIso();
    const existing = await loadSubscription(userId, req.params.id, today);
    await run('DELETE FROM subscriptions WHERE id = ? AND user_id = ?', existing.id, userId);
    res.json({ ok: true });
  }),
);
