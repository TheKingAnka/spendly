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

function loadPublicUser(id: string) {
  const user = getUserById(id);
  if (!user) throw new ApiError(404, 'Account not found.');
  return publicUser(user);
}

authRouter.post(
  '/register',
  registerLimiter,
  route((req, res) => {
    const name = str(req.body?.name, 'name', { min: 2, max: 60, label: 'Name' });
    const address = validEmail(req.body?.email);
    const password = validPassword(req.body?.password);

    const existing = get<{ id: string }>('SELECT id FROM users WHERE email = ?', address);
    if (existing) {
      throw new ApiError(409, 'An account with this email already exists.', {
        email: 'This email is already registered.',
      });
    }

    const id = newId();
    const now = nowIso();
    transaction(() => {
      run(
        `INSERT INTO users (id, email, name, password_hash, currency, theme, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'USD', 'light', 0, ?, ?)`,
        id,
        address,
        name,
        hashPassword(password),
        now,
        now,
      );
      seedCategories(id);
    });

    createSession(req, res, id);
    res.status(201).json({ user: loadPublicUser(id) });
  }),
);

authRouter.post(
  '/login',
  loginLimiter,
  route((req, res) => {
    const address = validEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) throw new ApiError(400, 'Enter your password.', { password: 'Enter your password.' });

    const user = get<AuthUser & { password_hash: string }>(
      'SELECT id, email, name, currency, theme, is_demo, created_at, password_hash FROM users WHERE email = ?',
      address,
    );
    // Always run a hash comparison to keep timing similar for unknown emails.
    const stored = user?.password_hash ?? hashPassword('placeholder-password');
    const ok = verifyPassword(password, stored);
    if (!user || !ok) {
      throw new ApiError(401, 'Email or password is not correct.');
    }

    createSession(req, res, user.id);
    res.json({ user: loadPublicUser(user.id) });
  }),
);

authRouter.post(
  '/demo',
  demoLimiter,
  route((req, res) => {
    const demo = get<{ id: string }>('SELECT id FROM users WHERE email = ? AND is_demo = 1', DEMO_EMAIL);
    if (!demo) {
      throw new ApiError(503, 'The demo workspace is not available yet. Run "npm run seed" and try again.');
    }
    createSession(req, res, demo.id);
    res.json({ user: loadPublicUser(demo.id) });
  }),
);

authRouter.post(
  '/demo/reset',
  requireAuth,
  route((req, res) => {
    const user = requireUser(req);
    if (!user.is_demo) {
      throw new ApiError(403, 'Only the demo workspace can be reset.');
    }
    const freshId = resetDemoData(user.id);
    createSession(req, res, freshId);
    res.json({ user: loadPublicUser(freshId) });
  }),
);

authRouter.post(
  '/logout-others',
  requireAuth,
  route((req, res) => {
    const user = requireUser(req);
    const tokenHash = sessionTokenHash(req);
    if (!tokenHash) throw new ApiError(401, 'You need to sign in to continue.');
    const removed = deleteOtherSessionsForUser(user.id, tokenHash);
    res.json({ ok: true, removed });
  }),
);

authRouter.post('/logout', route((req, res) => {
  destroySession(req, res);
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
  route((req, res) => {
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
    run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, ...params);
    res.json({ user: loadPublicUser(user.id) });
  }),
);

authRouter.post(
  '/password',
  requireAuth,
  passwordLimiter,
  route((req, res) => {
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

    const row = get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id);
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      throw new ApiError(400, 'Your current password is not correct.', {
        currentPassword: 'Your current password is not correct.',
      });
    }

    run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(nextPassword), nowIso(), user.id);
    res.json({ ok: true });
  }),
);

authRouter.get(
  '/security',
  requireAuth,
  route((req, res) => {
    const user = requireUser(req);
    res.json({ activeSessions: countSessionsForUser(user.id) });
  }),
);

authRouter.get(
  '/export',
  requireAuth,
  route((req, res) => {
    const user = requireUser(req);
    const data = {
      exportedAt: nowIso(),
      app: 'Spendly',
      version: 1,
      profile: publicUser(user),
      categories: all('SELECT * FROM categories WHERE user_id = ?', user.id),
      transactions: all('SELECT * FROM transactions WHERE user_id = ? ORDER BY date', user.id),
      budgets: all('SELECT * FROM budgets WHERE user_id = ?', user.id),
      goals: all('SELECT * FROM goals WHERE user_id = ?', user.id),
      contributions: all('SELECT * FROM goal_contributions WHERE user_id = ?', user.id),
      subscriptions: all('SELECT * FROM subscriptions WHERE user_id = ?', user.id),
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
  route((req, res) => {
    const user = requireUser(req);
    if (user.is_demo) {
      throw new ApiError(403, 'The demo account cannot be deleted.');
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const row = get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id);
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new ApiError(400, 'Enter your password to confirm.', {
        password: 'Password is not correct.',
      });
    }
    deleteAllSessionsForUser(user.id);
    run('DELETE FROM users WHERE id = ?', user.id);
    destroySession(req, res);
    res.json({ ok: true });
  }),
);

