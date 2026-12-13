import { Router } from 'express';
import { all, get, newId, nowIso, run } from '../lib/db';
import { ApiError, requireAuth, route } from '../lib/http';
import { hexColor, oneOf, str } from '../lib/validate';

export type CategoryRow = {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  color: string;
  icon: string;
};

const KINDS = ['income', 'expense'] as const;

export async function listCategories(userId: string): Promise<CategoryRow[]> {
  return all<CategoryRow>(
    'SELECT id, name, kind, color, icon FROM categories WHERE user_id = ? ORDER BY LOWER(name)',
    userId,
  );
}

export async function categoryById(userId: string, id: string): Promise<CategoryRow> {
  const row = await get<CategoryRow>(
    'SELECT id, name, kind, color, icon FROM categories WHERE id = ? AND user_id = ?',
    id,
    userId,
  );
  if (!row) throw new ApiError(404, 'Category not found.');
  return row;
}

export const categoriesRouter = Router();

categoriesRouter.get(
  '/',
  requireAuth,
  route(async (req, res) => {
    res.json({ items: await listCategories(req.user!.id) });
  }),
);

categoriesRouter.post(
  '/',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const name = str(req.body?.name, 'name', { min: 2, max: 40, label: 'Category name' });
    const kind = oneOf(req.body?.kind, 'kind', KINDS);
    const color = hexColor(req.body?.color);
    const icon = typeof req.body?.icon === 'string' ? req.body.icon.slice(0, 40) : 'tag';

    const duplicate = await get<{ id: string }>(
      'SELECT id FROM categories WHERE user_id = ? AND LOWER(name) = LOWER(?) AND kind = ?',
      userId,
      name,
      kind,
    );
    if (duplicate) {
      throw new ApiError(409, 'You already have a category with this name.', {
        name: 'You already have a category with this name.',
      });
    }

    const id = newId();
    await run(
      'INSERT INTO categories (id, user_id, name, kind, color, icon, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      userId,
      name,
      kind,
      color,
      icon,
      nowIso(),
    );
    res.status(201).json({ category: await categoryById(userId, id) });
  }),
);

categoriesRouter.patch(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const category = await categoryById(userId, req.params.id);
    const updates: string[] = [];
    const params: unknown[] = [];

    if (req.body?.name !== undefined) {
      const name = str(req.body.name, 'name', { min: 2, max: 40, label: 'Category name' });
      const duplicate = await get<{ id: string }>(
        'SELECT id FROM categories WHERE user_id = ? AND LOWER(name) = LOWER(?) AND kind = ? AND id <> ?',
        userId,
        name,
        category.kind,
        category.id,
      );
      if (duplicate) {
        throw new ApiError(409, 'You already have a category with this name.', {
          name: 'You already have a category with this name.',
        });
      }
      updates.push('name = ?');
      params.push(name);
    }
    if (req.body?.color !== undefined) {
      updates.push('color = ?');
      params.push(hexColor(req.body.color));
    }
    if (updates.length === 0) throw new ApiError(400, 'Nothing to update.');

    params.push(category.id, userId);
    await run(`UPDATE categories SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`, ...params);
    res.json({ category: await categoryById(userId, category.id) });
  }),
);

categoriesRouter.delete(
  '/:id',
  requireAuth,
  route(async (req, res) => {
    const userId = req.user!.id;
    const category = await categoryById(userId, req.params.id);
    const usage = await get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM transactions WHERE user_id = ? AND category_id = ?',
      userId,
      category.id,
    );
    if ((usage?.count ?? 0) > 0) {
      throw new ApiError(
        409,
        'This category is used by transactions. Move or delete those transactions first.',
      );
    }
    await run('DELETE FROM budgets WHERE user_id = ? AND category_id = ?', userId, category.id);
    await run('DELETE FROM categories WHERE id = ? AND user_id = ?', category.id, userId);
    res.json({ ok: true });
  }),
);
