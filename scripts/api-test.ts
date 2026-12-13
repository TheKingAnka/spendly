/**
 * End-to-end API test for Spendly.
 * Starts a real server on a throwaway PGlite database (Postgres in WebAssembly,
 * no server to install), then checks every feature: auth, isolation,
 * transactions, recurring rules, budgets, goals, subscriptions, dashboard,
 * analytics and account data management.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseToMinor } from '../src/lib/currency';
import { formatMonth } from '../src/lib/format';

const PORT = 3188;
const BASE = `http://127.0.0.1:${PORT}/api`;
// A fresh directory per run. The server writes it; the test reads it back.
const DB_DIR = path.join(os.tmpdir(), `spendly-api-test-${process.pid}-${Date.now()}`);
const PASSWORD = 'testing-pass-1234';

let passed = 0;
let server: ChildProcess | null = null;

function cleanupDatabase(): void {
  try {
    fs.rmSync(DB_DIR, { recursive: true, force: true });
  } catch {
    // The directory may not exist.
  }
}

/** Stop the server so the test can read the database files it left behind. */
async function stopServer(): Promise<void> {
  const child = server;
  if (!child) return;
  server = null;
  await new Promise<void>((resolve) => {
    const done = () => resolve();
    child.once('exit', done);
    child.kill();
    setTimeout(done, 3000);
  });
}

/** Read one row straight from the test database, which no API exposes. */
async function countSubscriptionsWithoutAnchor(): Promise<number> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(DB_DIR);
  await db.waitReady;
  try {
    const result = await db.query(
      `SELECT COUNT(*) AS missing
       FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       WHERE u.email = $1 AND s.billing_anchor_day IS NULL`,
      ['demo@spendly.app'],
    );
    const row = result.rows[0] as { missing: number | string } | undefined;
    return Number(row?.missing ?? 0);
  } finally {
    await db.close();
  }
}

function check(condition: unknown, label: string): void {
  if (!condition) {
    throw new Error(`CHECK FAILED: ${label}`);
  }
  passed += 1;
}

type Json = any;

function createClient() {
  let cookie = '';
  async function call(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    endpoint: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<{ status: number; body: Json; headers: Headers }> {
    const response = await fetch(BASE + endpoint, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { cookie } : {}),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const setCookies = response.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const pair = raw.split(';')[0];
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (name === 'spendly_session') cookie = value ? `${name}=${value}` : '';
    }

    const text = await response.text();
    let parsed: Json = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    return { status: response.status, body: parsed, headers: response.headers };
  }

  return { call, get cookie() { return cookie; } };
}

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/health`);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Server did not become ready in time.');
}

const today = new Date().toISOString().slice(0, 10);
const currentMonth = today.slice(0, 7);

function monthsAgo(months: number): string {
  const date = new Date();
  date.setUTCDate(15);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 10);
}

async function run(): Promise<void> {
  cleanupDatabase();
  fs.mkdirSync(DB_DIR, { recursive: true });
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: {
      ...process.env,
      // The child keeps its own copy of DATABASE_URL out of the run.
      DATABASE_URL: '',
      SPENDLY_PGLITE_DIR: DB_DIR,
      SPENDLY_PORT: String(PORT),
      SPENDLY_SEED_DEMO: '1',
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr?.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));
  await waitForServer();

  check(parseToMinor('5,000', 'USD') === 500_000, 'parser reads grouped thousands');
  check(parseToMinor('1,234.56', 'USD') === 123_456, 'parser reads thousands and a decimal point');
  check(parseToMinor('1.234,56', 'EUR') === 123_456, 'parser reads European separators');
  check(parseToMinor('12,50', 'EUR') === 1_250, 'parser reads a decimal comma');
  check(formatMonth('2026-01') === 'January 2026', 'month labels use the UTC calendar month');
  check(formatMonth('2026-12', 'short') === 'Dec', 'short month labels stay in UTC');

  const anonymous = createClient();
  const alice = createClient();
  const health = await anonymous.call('GET', '/health');
  check(
    health.status === 200 && health.headers.get('cache-control') === 'no-store',
    'API responses disable browser caching',
  );
  const anonymousTx = await anonymous.call('GET', '/transactions');
  check(anonymousTx.status === 401, 'anonymous users cannot read transactions');

  const register = await alice.call('POST', '/auth/register', {
    name: 'Alice Tester',
    email: `alice-${Date.now()}@spendly.test`,
    password: PASSWORD,
  });
  check(register.status === 201, 'register returns 201');
  check(register.body.user.name === 'Alice Tester', 'register returns the user name');
  check(alice.cookie.startsWith('spendly_session='), 'register sets a session cookie');
  const aliceId = register.body.user.id;
  check(Boolean(aliceId), 'register returns a user id');

  const unsupportedCurrency = await alice.call('PATCH', '/auth/profile', { currency: 'JPY' });
  check(unsupportedCurrency.status === 400, 'currencies with a different minor unit are rejected');

  const weak = await createClient().call('POST', '/auth/register', {
    name: 'Weak Password',
    email: `weak-${Date.now()}@spendly.test`,
    password: 'short',
  });
  check(weak.status === 400, 'short passwords are rejected');

  const categories = await alice.call('GET', '/categories');
  check(categories.status === 200, 'categories load');
  check(categories.body.items.length === 16, 'new accounts get 16 default categories');
  const categoryByName = (name: string) =>
    categories.body.items.find((category: Json) => category.name === name);

  const salary = categoryByName('Salary');
  const groceries = categoryByName('Groceries');
  const dining = categoryByName('Dining');
  check(Boolean(salary && groceries && dining), 'default categories include Salary, Groceries, Dining');

  // ---------------------------------------------------------------- Transactions
  const income = await alice.call('POST', '/transactions', {
    type: 'income',
    amountCents: 500_000,
    description: 'Salary payment',
    categoryId: salary.id,
    date: today,
  });
  check(income.status === 201, 'create income transaction');
  check(income.body.transaction.amountCents === 500_000, 'income amount is stored in cents');

  const expense = await alice.call('POST', '/transactions', {
    type: 'expense',
    amountCents: 120_000,
    description: 'Weekly groceries',
    categoryId: groceries.id,
    date: today,
    notes: 'Big shop',
  });
  check(expense.status === 201, 'create expense transaction');

  const mismatch = await alice.call('POST', '/transactions', {
    type: 'expense',
    amountCents: 1000,
    description: 'Wrong category kind',
    categoryId: salary.id,
    date: today,
  });
  check(mismatch.status === 400, 'category kind must match the transaction type');

  const badDate = await alice.call('POST', '/transactions', {
    type: 'expense',
    amountCents: 1000,
    description: 'Bad date',
    date: '2026-02-30',
  });
  check(badDate.status === 400, 'invalid dates are rejected');

  const negative = await alice.call('POST', '/transactions', {
    type: 'expense',
    amountCents: -500,
    description: 'Negative amount',
    date: today,
  });
  check(negative.status === 400, 'negative amounts are rejected');

  const list = await alice.call('GET', '/transactions');
  check(list.status === 200, 'transactions list loads');
  check(list.body.total === 2, 'list totals two transactions');
  check(list.body.summary.incomeCents === 500_000, 'summary income is correct');
  check(list.body.summary.expenseCents === 120_000, 'summary expense is correct');
  check(list.body.summary.netCents === 380_000, 'summary net is correct');

  const search = await alice.call('GET', '/transactions?search=groceries');
  check(search.body.total === 1, 'search matches descriptions');
  check(search.body.items[0].id === expense.body.transaction.id, 'search returns the right row');

  const filtered = await alice.call('GET', '/transactions?type=income');
  check(filtered.body.total === 1 && filtered.body.items[0].type === 'income', 'type filter works');

  const ranged = await alice.call('GET', `/transactions?from=${currentMonth}-01&to=${currentMonth}-28`);
  check(ranged.status === 200 && ranged.body.total >= 1, 'date range filter works');

  const sorted = await alice.call('GET', '/transactions?sort=amount_desc');
  check(sorted.body.items[0].amountCents === 500_000, 'amount sort works descending');

  const paged = await alice.call('GET', '/transactions?page=1&pageSize=1');
  check(paged.body.items.length === 1 && paged.body.total === 2, 'pagination keeps the full total');

  const patched = await alice.call('PATCH', `/transactions/${expense.body.transaction.id}`, {
    description: 'Groceries and household',
    amountCents: 135_000,
  });
  check(patched.status === 200, 'patch transaction');
  check(patched.body.transaction.description === 'Groceries and household', 'patch updates the description');

  const afterPatch = await alice.call('GET', '/transactions');
  check(afterPatch.body.summary.expenseCents === 135_000, 'summary updates after a patch');

  const recurring = await alice.call('POST', '/transactions', {
    type: 'expense',
    amountCents: 4_500,
    description: 'Music streaming',
    categoryId: dining.id,
    date: monthsAgo(3),
    isRecurring: true,
    recurrence: 'monthly',
  });
  check(recurring.status === 201, 'create recurring transaction');
  check(recurring.body.transaction.isRecurring === true, 'recurring flag is returned');

  const runRecurring = await alice.call('POST', '/transactions/run-recurring');
  check(runRecurring.status === 200, 'run-recurring succeeds');
  check(runRecurring.body.created >= 1, 'run-recurring materialises due occurrences');
  const runRecurringAgain = await alice.call('POST', '/transactions/run-recurring');
  check(runRecurringAgain.body.created === 0, 'run-recurring is idempotent');

  // Editing an unrelated field must not rewind the schedule or recreate rows.
  const recurringBeforeEdit = await alice.call(
    'GET',
    '/transactions?search=Music%20streaming&pageSize=100',
  );
  const recurringParent = recurringBeforeEdit.body.items.find(
    (item: Json) => item.id === recurring.body.transaction.id,
  );
  const scheduleBeforeEdit = recurringParent.recurrenceNextDate;
  const editedRecurring = await alice.call(
    'PATCH',
    `/transactions/${recurring.body.transaction.id}`,
    {
      description: 'Music streaming edited',
      date: recurring.body.transaction.date,
      isRecurring: true,
      recurrence: 'monthly',
    },
  );
  check(
    editedRecurring.body.transaction.recurrenceNextDate === scheduleBeforeEdit,
    'editing a recurring rule keeps its next date',
  );
  await alice.call('POST', '/transactions/run-recurring');
  const recurringAfterEdit = await alice.call(
    'GET',
    '/transactions?search=Music%20streaming&pageSize=100',
  );
  check(
    recurringAfterEdit.body.total === recurringBeforeEdit.body.total,
    'editing a recurring rule does not recreate occurrences',
  );

  // A rule anchored on the 31st must return to the 31st after a short month.
  if (new Date().getUTCMonth() >= 2) {
    const anchorYear = new Date().getUTCFullYear();
    const anchorRule = await alice.call('POST', '/transactions', {
      type: 'expense',
      amountCents: 1_234,
      description: 'Anchor rule check',
      categoryId: dining.id,
      date: `${anchorYear}-01-31`,
      isRecurring: true,
      recurrence: 'monthly',
    });
    check(anchorRule.status === 201, 'create an end-of-month recurring rule');
    await alice.call('POST', '/transactions/run-recurring');
    const anchorRows = await alice.call(
      'GET',
      '/transactions?search=Anchor%20rule%20check&pageSize=100',
    );
    const copies = anchorRows.body.items.filter((item: Json) => !item.isRecurring);
    const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
    const anchorsHold = copies.every((item: Json) => {
      const [year, month, day] = item.date.split('-').map(Number);
      return day === Math.min(31, lastDayOf(year, month));
    });
    check(copies.length > 0, 'end-of-month rule materialises its occurrences');
    check(anchorsHold, 'monthly rules keep their anchor day after a short month');
  }

  // -------------------------------------------------------------------- Budgets
  const budget = await alice.call('POST', '/budgets', {
    month: currentMonth,
    categoryId: groceries.id,
    limitCents: 200_000,
  });
  check(budget.status === 201, 'create a budget');
  check(budget.body.budget.spentCents === 135_000, 'budget spent uses the month transactions');
  check(budget.body.budget.remainingCents === 65_000, 'budget remaining is correct');
  check(budget.body.budget.percent === 68, 'budget percent is rounded correctly');
  check(budget.body.budget.status === 'ok', 'budget under 80% is ok');

  const duplicateBudget = await alice.call('POST', '/budgets', {
    month: currentMonth,
    categoryId: groceries.id,
    limitCents: 50_000,
  });
  check(duplicateBudget.status === 409, 'duplicate budget for the same month is rejected');

  const incomeBudget = await alice.call('POST', '/budgets', {
    month: currentMonth,
    categoryId: salary.id,
    limitCents: 10_000,
  });
  check(incomeBudget.status === 400, 'income categories cannot have budgets');

  const patchedBudget = await alice.call('PATCH', `/budgets/${budget.body.budget.id}`, {
    limitCents: 100_000,
  });
  check(patchedBudget.status === 200, 'patch a budget');
  check(patchedBudget.body.budget.status === 'over', 'budget over 100% is marked over');
  check(patchedBudget.body.budget.remainingCents === -35_000, 'overspent budgets have a negative remainder');

  const budgetList = await alice.call('GET', `/budgets?month=${currentMonth}`);
  check(budgetList.body.items.length === 1, 'budget list returns the row');
  check(budgetList.body.totals.limitCents === 100_000, 'budget totals add up');

  const budgetHistory = await alice.call('GET', '/budgets/history?months=6');
  check(budgetHistory.status === 200 && Array.isArray(budgetHistory.body.items), 'budget history loads');

  // 99.5% of the limit rounds to 100%, but it is not over budget yet.
  const boundaryTx = await alice.call('POST', '/transactions', {
    type: 'expense',
    amountCents: 19_900,
    description: 'Boundary spend',
    categoryId: dining.id,
    date: today,
  });
  const boundaryBudget = await alice.call('POST', '/budgets', {
    month: currentMonth,
    categoryId: dining.id,
    limitCents: 20_000,
  });
  check(boundaryBudget.body.budget.percent === 100, 'budget percent rounds to 100 near the limit');
  check(
    boundaryBudget.body.budget.status === 'warning',
    'a budget is only over when spending passes the limit',
  );
  check(boundaryBudget.body.budget.remainingCents === 100, 'a budget under the limit still has a remainder');
  await alice.call('DELETE', `/budgets/${boundaryBudget.body.budget.id}`);
  await alice.call('DELETE', `/transactions/${boundaryTx.body.transaction.id}`);

  // ---------------------------------------------------------------------- Goals
  const goal = await alice.call('POST', '/goals', {
    name: 'New laptop',
    targetCents: 100_000,
    deadline: monthsAgo(-6),
    color: '#7B93B8',
  });
  check(goal.status === 201, 'create a goal');
  const goalId = goal.body.goal.id;

  const futureContribution = await alice.call('POST', `/goals/${goalId}/contributions`, {
    amountCents: 1_000,
    date: '2999-01-01',
  });
  check(futureContribution.status === 400, 'future goal contributions are rejected');

  const headerGoal = await alice.call('POST', '/goals', {
    name: 'Header goal',
    targetCents: 1_000,
    color: '#C5A04B',
  });
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const headerContribution = await alice.call(
    'POST',
    `/goals/${headerGoal.body.goal.id}/contributions`,
    { amountCents: 1_000, date: tomorrow },
    { 'X-Spendly-Date': tomorrow },
  );
  check(headerContribution.status === 201, 'the browser local date allows a local-today contribution');
  await alice.call('DELETE', `/goals/${headerGoal.body.goal.id}`);

  const firstContribution = await alice.call('POST', `/goals/${goalId}/contributions`, {
    amountCents: 40_000,
    note: 'First deposit',
  });
  check(firstContribution.status === 201, 'add a contribution');
  check(firstContribution.body.goal.savedCents === 40_000, 'goal saved amount grows');
  check(firstContribution.body.goal.percent === 40, 'goal percent is correct');
  check(firstContribution.body.goal.completedAt === null, 'goal is not complete yet');

  const secondContribution = await alice.call('POST', `/goals/${goalId}/contributions`, {
    amountCents: 60_000,
  });
  check(secondContribution.body.goal.percent === 100, 'goal percent caps at 100');
  check(Boolean(secondContribution.body.goal.completedAt), 'goal is completed at the target');

  const contributions = await alice.call('GET', `/goals/${goalId}/contributions`);
  check(contributions.body.items.length === 2, 'contribution history lists both payments');

  const removed = await alice.call(
    'DELETE',
    `/goals/${goalId}/contributions/${secondContribution.body.goal.id ? contributions.body.items[0].id : ''}`,
  );
  check(removed.status === 200, 'remove a contribution');
  check(removed.body.goal.completedAt === null, 'completion clears when below the target');
  check(removed.body.goal.percent === 40, 'saved amount drops after removal');

  // ------------------------------------------------------------- Subscriptions
  const monthlySub = await alice.call('POST', '/subscriptions', {
    name: 'Streaming service',
    amountCents: 1_000,
    billingInterval: 'monthly',
    nextBillingDate: today,
  });
  check(monthlySub.status === 201, 'create a monthly subscription');
  check(monthlySub.body.subscription.monthlyCostCents === 1_000, 'monthly cost matches');

  const weeklySub = await alice.call('POST', '/subscriptions', {
    name: 'Coffee club',
    amountCents: 500,
    billingInterval: 'weekly',
    nextBillingDate: today,
  });
  check(weeklySub.body.subscription.monthlyCostCents === 2_167, 'weekly cost normalises to a month');
  check(weeklySub.body.subscription.yearlyCostCents === 26_000, 'weekly yearly cost uses 52 payments');

  const subList = await alice.call('GET', '/subscriptions');
  check(subList.body.items.length === 2, 'subscriptions list');
  check(subList.body.totals.monthlyCents === 3_167, 'subscription monthly total');
  check(subList.body.totals.yearlyCents === 38_000, 'subscription yearly total');

  const paused = await alice.call('PATCH', `/subscriptions/${weeklySub.body.subscription.id}`, {
    status: 'paused',
  });
  check(paused.body.subscription.status === 'paused', 'pause a subscription');
  const afterPause = await alice.call('GET', '/subscriptions');
  check(afterPause.body.totals.monthlyCents === 1_000, 'paused subscriptions leave the totals');

  const annualSub = await alice.call('POST', '/subscriptions', {
    name: 'Annual plan',
    amountCents: 13_900,
    billingInterval: 'yearly',
    nextBillingDate: today,
  });
  check(annualSub.body.subscription.yearlyCostCents === 13_900, 'yearly plans use their billed yearly amount');
  await alice.call('DELETE', `/subscriptions/${annualSub.body.subscription.id}`);

  const advanceSub = await alice.call('POST', '/subscriptions', {
    name: 'Advance plan',
    amountCents: 1_000,
    billingInterval: 'monthly',
    nextBillingDate: `${currentMonth}-15`,
  });
  const advanced = await alice.call('POST', `/subscriptions/${advanceSub.body.subscription.id}/advance`);
  const todayDate = new Date(`${today}T00:00:00Z`);
  const expectedNext = new Date(Date.UTC(todayDate.getUTCFullYear(), todayDate.getUTCMonth() + 1, 15))
    .toISOString()
    .slice(0, 10);
  check(advanced.status === 200, 'mark a subscription paid');
  check(advanced.body.subscription.nextBillingDate === expectedNext, 'marking paid advances the billing date');
  await alice.call('DELETE', `/subscriptions/${advanceSub.body.subscription.id}`);

  // A plan anchored on the 31st must return to the 31st after a short month.
  const anchorStart = `${new Date().getUTCFullYear() - 1}-01-31`;
  const anchorSub = await alice.call('POST', '/subscriptions', {
    name: 'Month-end anchor plan',
    amountCents: 1_000,
    billingInterval: 'monthly',
    nextBillingDate: anchorStart,
  });
  const anchorFirst = await alice.call('POST', `/subscriptions/${anchorSub.body.subscription.id}/advance`);
  const anchorSecond = await alice.call('POST', `/subscriptions/${anchorSub.body.subscription.id}/advance`);
  const isMonthEnd = (date: string) => {
    const [year, month, day] = date.split('-').map(Number);
    return day === new Date(Date.UTC(year, month, 0)).getUTCDate();
  };
  check(isMonthEnd(anchorFirst.body.subscription.nextBillingDate), 'marking paid keeps a month-end anchor');
  check(isMonthEnd(anchorSecond.body.subscription.nextBillingDate), 'a second payment keeps the month-end anchor');
  await alice.call('DELETE', `/subscriptions/${anchorSub.body.subscription.id}`);

  // A long-overdue weekly plan must still move beyond today in one action.
  const fiveYearsAgo = new Date(`${today}T00:00:00Z`);
  fiveYearsAgo.setUTCFullYear(fiveYearsAgo.getUTCFullYear() - 5);
  const oldWeekly = await alice.call('POST', '/subscriptions', {
    name: 'Old weekly plan',
    amountCents: 500,
    billingInterval: 'weekly',
    nextBillingDate: fiveYearsAgo.toISOString().slice(0, 10),
  });
  const oldWeeklyAdvance = await alice.call(
    'POST',
    `/subscriptions/${oldWeekly.body.subscription.id}/advance`,
  );
  check(
    oldWeeklyAdvance.body.subscription.nextBillingDate > today,
    'a long-overdue weekly plan advances beyond today',
  );
  await alice.call('DELETE', `/subscriptions/${oldWeekly.body.subscription.id}`);

  const badSub = await alice.call('POST', '/subscriptions', {
    name: 'Bad interval',
    amountCents: 500,
    billingInterval: 'daily',
    nextBillingDate: today,
  });
  check(badSub.status === 400, 'invalid billing intervals are rejected');

  // ---------------------------------------------------------------- Dashboard
  const allTime = await alice.call('GET', '/transactions?pageSize=1');
  const monthExpenses = await alice.call(
    'GET',
    `/transactions?type=expense&from=${currentMonth}-01&to=${currentMonth}-31&pageSize=1`,
  );
  const monthIncome = await alice.call(
    'GET',
    `/transactions?type=income&from=${currentMonth}-01&to=${currentMonth}-31&pageSize=1`,
  );

  const dashboard = await alice.call('GET', `/dashboard?month=${currentMonth}`);
  check(dashboard.status === 200, 'dashboard loads');
  check(
    dashboard.body.totals.balanceCents === allTime.body.summary.netCents,
    'dashboard balance equals the all-time income minus expenses',
  );
  check(
    dashboard.body.totals.incomeCents === monthIncome.body.summary.incomeCents,
    'dashboard month income matches the ledger',
  );
  check(
    dashboard.body.totals.expenseCents === monthExpenses.body.summary.expenseCents,
    'dashboard month expenses match the ledger',
  );
  check(dashboard.body.cashflow.length === 6, 'dashboard cashflow has six months');
  check(
    dashboard.body.recentTransactions.length === Math.min(8, allTime.body.total),
    'dashboard recent activity shows the latest rows, capped at eight',
  );
  check(dashboard.body.budgets.count === 1, 'dashboard budget summary');

  const badMonth = await alice.call('GET', '/dashboard?month=2026-13');
  check(badMonth.status === 400, 'invalid dashboard months are rejected');

  // ---------------------------------------------------------------- Analytics
  const analytics = await alice.call('GET', '/analytics');
  check(analytics.status === 200, 'analytics loads with defaults');
  const categorySum = analytics.body.byCategory.reduce(
    (sum: number, row: { amountCents: number }) => sum + row.amountCents,
    0,
  );
  check(categorySum === analytics.body.totals.expenseCents, 'category amounts sum to total expenses');
  check(analytics.body.monthly.length >= 1, 'analytics returns monthly buckets');
  const monthlyExpenseSum = analytics.body.monthly.reduce(
    (sum: number, row: { expenseCents: number }) => sum + row.expenseCents,
    0,
  );
  check(monthlyExpenseSum === analytics.body.totals.expenseCents, 'monthly expenses sum to the total');

  const explicitRange = await alice.call(
    'GET',
    `/analytics?from=${monthsAgo(2)}&to=${today}`,
  );
  check(explicitRange.status === 200, 'analytics accepts a custom range');

  const reversedRange = await alice.call(
    'GET',
    `/analytics?from=${today}&to=${monthsAgo(2)}`,
  );
  check(reversedRange.status === 400, 'analytics rejects a reversed range');

  const exportResponse = await alice.call('GET', '/auth/export');
  check(exportResponse.status === 200, 'data export downloads');
  check(Array.isArray(exportResponse.body.transactions), 'export includes transactions');

  // ------------------------------------------------------------------ Isolation
  const bob = createClient();
  const bobRegister = await bob.call('POST', '/auth/register', {
    name: 'Bob Tester',
    email: `bob-${Date.now()}@spendly.test`,
    password: PASSWORD,
  });
  check(bobRegister.status === 201, 'second user registers');

  const bobTx = await bob.call('GET', '/transactions');
  check(bobTx.body.total === 0, 'second user sees no transactions');
  const bobBudget = await bob.call('GET', `/budgets?month=${currentMonth}`);
  check(bobBudget.body.items.length === 0, 'second user sees no budgets');
  const bobGoals = await bob.call('GET', '/goals');
  check(bobGoals.body.items.length === 0, 'second user sees no goals');
  const bobSubs = await bob.call('GET', '/subscriptions');
  check(bobSubs.body.items.length === 0, 'second user sees no subscriptions');
  const bobDashboard = await bob.call('GET', `/dashboard?month=${currentMonth}`);
  check(bobDashboard.body.totals.balanceCents === 0, 'second user dashboard starts at zero');

  const foreignRead = await bob.call('GET', `/transactions/${income.body.transaction.id}`);
  check(foreignRead.status === 404, 'a user cannot read another user transaction');
  const foreignPatch = await bob.call('PATCH', `/transactions/${income.body.transaction.id}`, {
    description: 'Stolen',
  });
  check(foreignPatch.status === 404, 'a user cannot edit another user transaction');
  const foreignDelete = await bob.call('DELETE', `/transactions/${income.body.transaction.id}`);
  check(foreignDelete.status === 404, 'a user cannot delete another user transaction');
  const foreignGoal = await bob.call('GET', `/goals/${goalId}`);
  check(foreignGoal.status === 404, 'a user cannot read another user goal');

  // -------------------------------------------------------- Password and account
  const wrongPassword = await alice.call('POST', '/auth/password', {
    currentPassword: 'not-the-password',
    newPassword: 'brand-new-pass-123',
  });
  check(wrongPassword.status === 400, 'password change needs the current password');

  const changedPassword = await alice.call('POST', '/auth/password', {
    currentPassword: PASSWORD,
    newPassword: 'brand-new-pass-123',
  });
  check(changedPassword.status === 200, 'password change succeeds');

  const aliceAgain = createClient();
  const oldLogin = await aliceAgain.call('POST', '/auth/login', {
    email: register.body.user.email,
    password: PASSWORD,
  });
  check(oldLogin.status === 401, 'the old password no longer works');
  const newLogin = await aliceAgain.call('POST', '/auth/login', {
    email: register.body.user.email,
    password: 'brand-new-pass-123',
  });
  check(newLogin.status === 200, 'the new password works');

  const aliceSecond = createClient();
  const secondLogin = await aliceSecond.call('POST', '/auth/login', {
    email: register.body.user.email,
    password: 'brand-new-pass-123',
  });
  check(secondLogin.status === 200, 'a second session can sign in');
  const signedOut = await aliceAgain.call('POST', '/auth/logout-others');
  check(signedOut.status === 200 && signedOut.body.removed >= 1, 'other sessions can be signed out');
  const secondSessionDead = await aliceSecond.call('GET', '/transactions');
  check(secondSessionDead.status === 401, 'signing out other sessions revokes them');
  const currentSessionAlive = await aliceAgain.call('GET', '/transactions');
  check(currentSessionAlive.status === 200, 'the current session stays signed in');

  // ------------------------------------------------------------------- Demo user
  const demo = createClient();
  const demoLogin = await demo.call('POST', '/auth/demo');
  check(demoLogin.status === 200, 'demo login works');
  check(demoLogin.body.user.isDemo === true, 'demo account is flagged as demo');
  const demoProfile = await demo.call('PATCH', '/auth/profile', { name: 'Changed demo' });
  check(demoProfile.status === 403, 'demo profile changes are rejected by the API');
  const demoPassword = await demo.call('POST', '/auth/password', {
    currentPassword: 'spendly-demo-2026',
    newPassword: 'demo-changed-123',
  });
  check(demoPassword.status === 403, 'demo password changes are rejected by the API');
  const demoDashboard = await demo.call('GET', `/dashboard?month=${currentMonth}`);
  check(demoDashboard.body.recentTransactions.length > 0, 'demo account has sample transactions');
  const demoBefore = await demo.call('GET', '/transactions');
  await demo.call('POST', '/transactions/run-recurring');
  const demoAfter = await demo.call('GET', '/transactions');
  check(
    demoAfter.body.total === demoBefore.body.total,
    'demo recurring rules do not create duplicate rows',
  );

  const demoReset = await demo.call('POST', '/auth/demo/reset');
  check(demoReset.status === 200, 'the demo workspace can be reset');
  check(demoReset.body.user.isDemo === true, 'the reset account is still the demo account');
  const demoRestored = await demo.call('GET', '/transactions');
  check(
    demoRestored.body.total === demoBefore.body.total,
    'resetting the demo restores the original sample ledger',
  );
  const demoDelete = await demo.call('DELETE', '/auth/account', { password: 'spendly-demo-2026' });
  check(demoDelete.status === 403, 'the demo account cannot be deleted');

  // ------------------------------------------------------------------- Delete account
  const deleteWrong = await bob.call('DELETE', '/auth/account', { password: 'wrong-pass' });
  check(deleteWrong.status === 400, 'account deletion needs the password');
  const deleteOk = await bob.call('DELETE', '/auth/account', { password: PASSWORD });
  check(deleteOk.status === 200, 'account deletion succeeds');
  const bobAfter = await bob.call('GET', '/auth/me');
  check(bobAfter.body.user === null, 'deleted account has no session');

  const logout = await aliceAgain.call('POST', '/auth/logout');
  check(logout.status === 200, 'logout succeeds');
  const afterLogout = await aliceAgain.call('GET', '/transactions');
  check(afterLogout.status === 401, 'logged-out sessions are rejected');

  // Repeated wrong passwords must stop being answered with a hash comparison.
  const brute = createClient();
  let throttled = false;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const response = await brute.call('POST', '/auth/login', {
      email: 'nobody@spendly.test',
      password: `wrong-password-${attempt}`,
    });
    if (response.status === 429) throttled = true;
  }
  check(throttled, 'repeated failed logins are rate limited');

  // The billing anchor is a database column with no API route, so read it after
  // the server stops. Every other check has already run at this point.
  await stopServer();
  check(
    (await countSubscriptionsWithoutAnchor()) === 0,
    'demo subscriptions keep their billing anchor',
  );

  console.log(`\n✓ ${passed} API checks passed`);
}

run()
  .catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}`);
    console.error(`Passed before failure: ${passed}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await stopServer();
    cleanupDatabase();
  });
