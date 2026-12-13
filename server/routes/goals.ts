import { Router } from 'express';
import { all, get, newId, nowIso, run, todayIso, transaction } from '../lib/db';
import { ApiError, requireAuth, route } from '../lib/http';
import { dateOnly, hexColor, optionalStr, positiveMoney, str } from '../lib/validate';

export const goalsRouter = Router();

type GoalRow = {
  id: string;
  name: string;
  target_cents: number;
  deadline: string | null;
  color: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  saved_cents: number;
};

type ContributionRow = {
  id: string;
  goal_id: string;
  amount_cents: number;
  date: string;
  note: string | null;
  created_at: string;
};

const GOAL_SELECT = `
  SELECT g.id, g.name, g.target_cents, g.deadline, g.color, g.created_at, g.updated_at, g.completed_at,
         COALESCE((SELECT SUM(c.amount_cents) FROM goal_contributions c
                   WHERE c.goal_id = g.id AND c.user_id = g.user_id), 0) AS saved_cents
  FROM goals g
  WHERE g.user_id = ?`;

function serializeGoal(row: GoalRow) {
  const targetCents = Number(row.target_cents);
  const savedCents = Number(row.saved_cents);
  return {
    id: row.id,
    name: row.name,
    targetCents,
    savedCents,
    remainingCents: Math.max(0, targetCents - savedCents),
    percent: targetCents > 0 ? Math.min(100, Math.round((savedCents / targetCents) * 100)) : 0,
    deadline: row.deadline,
    color: row.color,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

async function goalRow(userId: string, id: string): Promise<GoalRow> {
  const row = await get<GoalRow>(`${GOAL_SELECT} AND g.id = ?`, userId, id);
  if (!row) throw new ApiError(404, 'This savings goal does not exist.');
  return row;
}

/** The date on which the running contribution total first reached the target. */
async function reachedOn(userId: string, goalId: string, targetCents: number): Promise<string | null> {
  const rows = await all<{ amount_cents: number; date: string }>(
    `SELECT amount_cents, date
     FROM goal_contributions
     WHERE goal_id = ? AND user_id = ?
     ORDER BY date ASC, created_at ASC`,
    goalId,
    userId,
  );
  let running = 0;
  for (const row of rows) {
    running += Number(row.amount_cents);
    if (running >= targetCents) return row.date;
  }
  return null;
}

/** Keep completed_at in step with the contribution total. */
async function syncCompletion(userId: string, goalId: string, today = todayIso()): Promise<void> {
  const row = await goalRow(userId, goalId);
  const saved = Number(row.saved_cents);
  const target = Number(row.target_cents);

  if (saved >= target && !row.completed_at) {
    const date = (await reachedOn(userId, goalId, target)) ?? today;
    await run(
      'UPDATE goals SET completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      date,
      nowIso(),
      goalId,
      userId,
    );
    return;
  }

  if (saved < target && row.completed_at) {
    await run(
      'UPDATE goals SET completed_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?',
      nowIso(),
      goalId,
      userId,
    );
  }
}

async function contributionForGoal(userId: string, goalId: string): Promise<GoalRow> {
  return goalRow(userId, goalId);
}

goalsRouter.get(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const rows = await all<GoalRow>(
      `${GOAL_SELECT}
       ORDER BY (g.completed_at IS NOT NULL) ASC, g.completed_at DESC, g.created_at DESC`,
      userId,
    );
    res.json({ items: rows.map(serializeGoal) });
  }),
);

goalsRouter.get(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    res.json({ goal: serializeGoal(await goalRow(req.user!.id, req.params.id)) });
  }),
);

goalsRouter.post(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const name = str(req.body?.name, 'name', { min: 2, max: 60, label: 'Goal name' });
    const targetCents = positiveMoney(req.body?.targetCents, 'targetCents', 'Target amount');
    const deadline = dateOnly(req.body?.deadline, 'deadline', false);
    const color = hexColor(req.body?.color);
    const id = newId();
    const now = nowIso();

    await run(
      `INSERT INTO goals (id, user_id, name, target_cents, deadline, color, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      id,
      userId,
      name,
      targetCents,
      deadline,
      color,
      now,
      now,
    );

    res.status(201).json({ goal: serializeGoal(await goalRow(userId, id)) });
  }),
);

goalsRouter.patch(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const goal = await goalRow(userId, req.params.id);
    const body = req.body ?? {};
    const updates: string[] = [];
    const params: unknown[] = [];

    if (body.name !== undefined) {
      updates.push('name = ?');
      params.push(str(body.name, 'name', { min: 2, max: 60, label: 'Goal name' }));
    }
    if (body.targetCents !== undefined) {
      updates.push('target_cents = ?');
      params.push(positiveMoney(body.targetCents, 'targetCents', 'Target amount'));
    }
    if (Object.prototype.hasOwnProperty.call(body, 'deadline')) {
      updates.push('deadline = ?');
      params.push(body.deadline ? dateOnly(body.deadline, 'deadline', false) : null);
    }
    if (body.color !== undefined) {
      updates.push('color = ?');
      params.push(hexColor(body.color));
    }

    if (updates.length === 0) throw new ApiError(400, 'Nothing to update.');

    updates.push('updated_at = ?');
    params.push(nowIso(), goal.id, userId);
    await run(`UPDATE goals SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`, ...params);
    await syncCompletion(userId, goal.id, req.clientToday ?? todayIso());
    res.json({ goal: serializeGoal(await goalRow(userId, goal.id)) });
  }),
);

goalsRouter.delete(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const goal = await goalRow(userId, req.params.id);
    await run('DELETE FROM goals WHERE id = ? AND user_id = ?', goal.id, userId);
    res.json({ ok: true });
  }),
);

goalsRouter.post(
  '/:id/contributions',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const goal = await contributionForGoal(userId, req.params.id);
    const amountCents = positiveMoney(req.body?.amountCents, 'amountCents', 'Amount');
    const today = req.clientToday ?? todayIso();
    const date = dateOnly(req.body?.date, 'date', false) ?? today;
    if (date > today) {
      throw new ApiError(400, 'Choose today or an earlier date.', {
        date: 'Contributions cannot be in the future.',
      });
    }
    const note = optionalStr(req.body?.note, 'note', 200);
    const createdAt = nowIso();

    await transaction(async () => {
      await run(
        `INSERT INTO goal_contributions (id, goal_id, user_id, amount_cents, date, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        goal.id,
        userId,
        amountCents,
        date,
        note,
        createdAt,
      );
      await syncCompletion(userId, goal.id, today);
    });

    res.status(201).json({ goal: serializeGoal(await goalRow(userId, goal.id)) });
  }),
);

goalsRouter.get(
  '/:id/contributions',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const goal = await contributionForGoal(userId, req.params.id);
    const rows = await all<ContributionRow>(
      `SELECT id, goal_id, amount_cents, date, note, created_at
       FROM goal_contributions
       WHERE goal_id = ? AND user_id = ?
       ORDER BY date DESC, created_at DESC`,
      goal.id,
      userId,
    );
    res.json({
      items: rows.map((row) => ({
        id: row.id,
        goalId: row.goal_id,
        amountCents: Number(row.amount_cents),
        date: row.date,
        note: row.note,
        createdAt: row.created_at,
      })),
    });
  }),
);

goalsRouter.delete(
  '/:goalId/contributions/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const goal = await contributionForGoal(userId, req.params.goalId);
    const contribution = await get<{ id: string }>(
      'SELECT id FROM goal_contributions WHERE id = ? AND goal_id = ? AND user_id = ?',
      req.params.id,
      goal.id,
      userId,
    );
    if (!contribution) throw new ApiError(404, 'This contribution does not exist.');

    await run('DELETE FROM goal_contributions WHERE id = ? AND goal_id = ? AND user_id = ?', contribution.id, goal.id, userId);
    await syncCompletion(userId, goal.id, req.clientToday ?? todayIso());
    res.json({ goal: serializeGoal(await goalRow(userId, goal.id)) });
  }),
);
