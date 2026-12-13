import { Router } from 'express';
import { all, get, newId, nowIso, run, seedCategories, transaction } from '../lib/db';
import {
  ApiError,
  publicUser,
  requireAuth,
  route,
  getUserById,
  type AuthUser,
} from '../lib/http';
import {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  deleteAllSessionsForUser,
  countSessionsForUser,
  sessionTokenHash,
  deleteOtherSessionsForUser,
} from '../lib/auth';
import { email as validEmail, password as validPassword, str, oneOf } from '../lib/validate';
import { CURRENCY_CODES } from '../lib/currencies';
import { DEMO_EMAIL, resetDemoData } from '../lib/demo';
import { rateLimit } from '../lib/rateLimit';

export const authRouter = Router();

const THEMES = ['light', 'dark', 'system'] as const;

const loginLimiter = rateLimit({ name: 'login', windowMs: 15 * 60 * 1000, max: 10 });
const registerLimiter = rateLimit({ name: 'register', windowMs: 60 * 60 * 1000, max: 10 });
const demoLimiter = rateLimit({ name: 'demo', windowMs: 60 * 60 * 1000, max: 60 });
const passwordLimiter = rateLimit({ name: 'password', windowMs: 15 * 60 * 1000, max: 10 });

function requireUser(req: { user?: AuthUser }): AuthUser {
  if (!req.user) throw new ApiError(401, 'You need to sign in to continue.');
  return req.user;
}

async function loadPublicUser(id: string) {
  const user = await getUserById(id);
  if (!user) throw new ApiError(404, 'Account not found.');
  return publicUser(user);
}

authRouter.post(
  '/register',
  registerLimiter,
  route(async (req, res) => {
    const name = str(req.body?.name, 'name', { min: 2, max: 60, label: 'Name' });
    const address = validEmail(req.body?.email);
    const password = validPassword(req.body?.password);

    const existing = await get<{ id: string }>('SELECT id FROM users WHERE email = ?', address);
    if (existing) {
      throw new ApiError(409, 'An account with this email already exists.', {
        email: 'This email is already registered.',
      });
    }

    const id = newId();
    const now = nowIso();
    await transaction(async () => {
      await run(
        `INSERT INTO users (id, email, name, password_hash, currency, theme, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'USD', 'light', 0, ?, ?)`,
        id,
        address,
        name,
        hashPassword(password),
        now,
        now,
      );
      await seedCategories(id);
    });

    await createSession(req, res, id);
    res.status(201).json({ user: await loadPublicUser(id) });
  }),
);

authRouter.post(
  '/login',
  loginLimiter,
  route(async (req, res) => {
    const address = validEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) throw new ApiError(400, 'Enter your password.', { password: 'Enter your password.' });

    const user = await get<AuthUser & { password_hash: string }>(
      'SELECT id, email, name, currency, theme, is_demo, created_at, password_hash FROM users WHERE email = ?',
      address,
    );
    // Always run a hash comparison to keep timing similar for unknown emails.
    const stored = user?.password_hash ?? hashPassword('placeholder-password');
    const ok = verifyPassword(password, stored);
    if (!user || !ok) {
      throw new ApiError(401, 'Email or password is not correct.');
    }

    await createSession(req, res, user.id);
    res.json({ user: await loadPublicUser(user.id) });
  }),
);

authRouter.post(
  '/demo',
  demoLimiter,
  route(async (req, res) => {
    const demo = await get<{ id: string }>('SELECT id FROM users WHERE email = ? AND is_demo = 1', DEMO_EMAIL);
    if (!demo) {
      throw new ApiError(503, 'The demo workspace is not available yet. Run "npm run seed" and try again.');
    }
    await createSession(req, res, demo.id);
    res.json({ user: await loadPublicUser(demo.id) });
  }),
);

authRouter.post(
  '/demo/reset',
  requireAuth,
  route(async (req, res) => {
    const user = requireUser(req);
    if (!user.is_demo) {
      throw new ApiError(403, 'Only the demo workspace can be reset.');
    }
    const freshId = await resetDemoData(user.id);
    await createSession(req, res, freshId);
    res.json({ user: await loadPublicUser(freshId) });
  }),
);

authRouter.post(
  '/logout-others',
  requireAuth,
  route(async (req, res) => {
    const user = requireUser(req);
    const tokenHash = sessionTokenHash(req);
    if (!tokenHash) throw new ApiError(401, 'You need to sign in to continue.');
    const removed = await deleteOtherSessionsForUser(user.id, tokenHash);
    res.json({ ok: true, removed });
  }),
);

authRouter.post('/logout', route(async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
}));

authRouter.get('/me', route((req, res) => {
  if (!req.user) {
    res.json({ user: null });
    return;
  }
  res.json({ user: publicUser(req.user) });
}));

authRouter.patch(
  '/profile',
  requireAuth,
  route(async (req, res) => {
    const user = requireUser(req);
    if (user.is_demo) {
      throw new ApiError(403, 'The demo workspace cannot be changed.');
    }
    const updates: string[] = [];
    const params: unknown[] = [];

    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(str(req.body.name, 'name', { min: 2, max: 60, label: 'Name' }));
    }
    if (req.body?.currency !== undefined) {
      updates.push('currency = ?');
      params.push(oneOf(req.body.currency, 'currency', CURRENCY_CODES as readonly string[]));
    }
    if (req.body?.theme !== undefined) {
      updates.push('theme = ?');
      params.push(oneOf(req.body.theme, 'theme', THEMES));
    }

    if (updates.length === 0) throw new ApiError(400, 'Nothing to update.');

    updates.push('updated_at = ?');
    params.push(nowIso(), user.id);
    await run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, ...params);
    res.json({ user: await loadPublicUser(user.id) });
  }),
);

authRouter.post(
  '/password',
  requireAuth,
  passwordLimiter,
  route(async (req, res) => {
    const user = requireUser(req);
    if (user.is_demo) {
      throw new ApiError(403, 'The demo workspace cannot be changed.');
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    if (!currentPassword) {
      throw new ApiError(400, 'Enter your current password.', {
        currentPassword: 'Enter your current password.',
      });
    }
    const nextPassword = validPassword(req.body?.newPassword, 'newPassword');
    if (nextPassword === currentPassword) {
      throw new ApiError(400, 'Choose a different password.', {
        newPassword: 'Choose a password you have not used here before.',
      });
    }

    const row = await get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id);
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      throw new ApiError(400, 'Your current password is not correct.', {
        currentPassword: 'Your current password is not correct.',
      });
    }

    await run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(nextPassword), nowIso(), user.id);
    res.json({ ok: true });
  }),
);

authRouter.get(
  '/security',
  requireAuth,
  route(async (req, res) => {
    const user = requireUser(req);
    res.json({ activeSessions: await countSessionsForUser(user.id) });
  }),
);

authRouter.get(
  '/export',
  requireAuth,
  route(async (req, res) => {
    const user = requireUser(req);
    const data = {
      exportedAt: nowIso(),
      app: 'Spendly',
      version: 1,
      profile: publicUser(user),
      categories: await all('SELECT * FROM categories WHERE user_id = ?', user.id),
      transactions: await all('SELECT * FROM transactions WHERE user_id = ? ORDER BY date', user.id),
      budgets: await all('SELECT * FROM budgets WHERE user_id = ?', user.id),
      goals: await all('SELECT * FROM goals WHERE user_id = ?', user.id),
      contributions: await all('SELECT * FROM goal_contributions WHERE user_id = ?', user.id),
      subscriptions: await all('SELECT * FROM subscriptions WHERE user_id = ?', user.id),
    };
    const stamp = req.clientToday ?? nowIso().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="spendly-export-${stamp}.json"`);
    res.send(JSON.stringify(data, null, 2));
  }),
);

authRouter.delete(
  '/account',
  requireAuth,
  route(async (req, res) => {
    const user = requireUser(req);
    if (user.is_demo) {
      throw new ApiError(403, 'The demo account cannot be deleted.');
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const row = await get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id);
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new ApiError(400, 'Enter your password to confirm.', {
        password: 'Password is not correct.',
      });
    }
    await deleteAllSessionsForUser(user.id);
    await run('DELETE FROM users WHERE id = ?', user.id);
    await destroySession(req, res);
    res.json({ ok: true });
  }),
);
