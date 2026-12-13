import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { ApiError, clientDateFromRequest, route } from './lib/http';
import { userFromRequest } from './lib/auth';
import { nowIso } from './lib/db';
import { seedDemoIfMissing, DEMO_EMAIL } from './lib/demo';
import { authRouter } from './routes/auth';
import { categoriesRouter } from './routes/categories';
import { transactionsRouter } from './routes/transactions';
import { budgetsRouter } from './routes/budgets';
import { goalsRouter } from './routes/goals';
import { subscriptionsRouter } from './routes/subscriptions';
import { dashboardRouter } from './routes/dashboard';
import { analyticsRouter } from './routes/analytics';

const app = express();
app.disable('x-powered-by');
// Locally the API listens on loopback, so a local reverse proxy is the front door.
// Trusting loopback lets Express read X-Forwarded-For and X-Forwarded-Proto.
// A hosted platform adds one proxy hop, so production trusts exactly one.
app.set(
  'trust proxy',
  process.env.SPENDLY_TRUST_PROXY ?? (process.env.NODE_ENV === 'production' ? 1 : 'loopback'),
);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Account data and exports must not stay in a browser or proxy cache.
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use((req, _res, next) => {
  req.clientToday = clientDateFromRequest(req);
  userFromRequest(req)
    .then((user) => {
      req.user = user;
      next();
    })
    .catch(next);
});

app.get(
  '/api/health',
  route((_req, res) => {
    res.json({ ok: true, time: nowIso(), demoAccount: DEMO_EMAIL });
  }),
);

app.use('/api/auth', authRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/budgets', budgetsRouter);
app.use('/api/goals', goalsRouter);
app.use('/api/subscriptions', subscriptionsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/analytics', analyticsRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'This endpoint does not exist.' });
});

const distDir = path.join(process.cwd(), 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false }));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof ApiError) {
    res.status(error.status).json({ error: error.message, ...(error.fields ? { fields: error.fields } : {}) });
    return;
  }
  const status = (error as { status?: number } | null)?.status;
  if (status === 400) {
    res.status(400).json({ error: 'The request body is not valid JSON.' });
    return;
  }
  console.error('[spendly] unhandled error:', error);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

// Use a dedicated variable: some dev tools inject a generic PORT that another
// process already holds. SPENDLY_PORT lets a deployment override it on purpose.
const port = Number(process.env.SPENDLY_PORT ?? process.env.PORT ?? 3001);
// Hosting platforms must reach the app from outside the machine.
const host = process.env.SPENDLY_HOST ?? '127.0.0.1';

if (process.env.SPENDLY_SEED_DEMO !== '0') {
  seedDemoIfMissing()
    .then((created) => {
      if (created) console.log(`[spendly] demo account created: ${DEMO_EMAIL}`);
    })
    .catch((error: unknown) => {
      console.error('[spendly] could not seed the demo account:', error);
    });
}

app.listen(port, host, () => {
  console.log(`[spendly] API listening on http://${host}:${port}`);
});