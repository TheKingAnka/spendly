# Spendly — build contract

Read this before you write code. It is the source of truth for the API, the data
model, the UI kit and the file ownership. Do not change files you do not own.

## Stack

- Client: React 19 + Vite 6 + TypeScript, Tailwind CSS v4, Recharts, lucide-react.
- Server: Express 4 + TypeScript, run with `tsx`. All handlers are synchronous.
- Database: Postgres (`server/lib/db.ts`). `DATABASE_URL` selects a network server (Neon in production); without it the app runs embedded Postgres (PGlite) for local work and tests.
- Auth: HTTP-only session cookie, scrypt password hashing, server-side row scoping.
- Dev: `npm run dev` (API on 3001, Vite on 5173, `/api` is proxied).
- Typecheck: `npm run typecheck`. Build: `npm run build`. API test: `npm test`.

## Data conventions

- Money is an **integer number of minor units** (`amountCents`, `limitCents`,
  `targetCents`, `savedCents`, `monthlyCostCents`, `yearlyCostCents`). Never send
  floats or strings for money. Client helpers convert:
  - `formatMoney(cents, currency)` from `src/lib/currency.ts`
  - `parseToMinor(input, currency)` / `minorToInput(cents, currency)`
- Dates are `YYYY-MM-DD` strings. Months are `YYYY-MM` strings.
- Timestamps are ISO strings.
- All rows are scoped by `user_id`. Every query must include `WHERE user_id = ?`.
  A user must never see or change another user's row. A missing row returns 404.
- Categories belong to one user and have `kind` `income` or `expense`.

## API conventions

- Base path `/api`. All endpoints need a valid session unless noted.
- The browser sends `X-Spendly-Date: YYYY-MM-DD` with every request. When present,
  use `req.clientToday` for date defaults and date comparisons; it is within one
  day of UTC and invalid values are ignored.
- Success: plain JSON object, for example `{ items: [...] }` or a single resource.
- Validation failure: `400` with `{ error: string, fields?: { field: string } }`.
- Not signed in: `401`. Missing row: `404`. Duplicate: `409`.
- Use `route(handler)` from `server/lib/http.ts` and `requireAuth` middleware.
- Validate every input with helpers in `server/lib/validate.ts`
  (`str`, `optionalStr`, `money`, `positiveMoney`, `int`, `oneOf`, `dateOnly`,
  `month`, `hexColor`). Throw `new ApiError(status, message, fields)`.
- Helpers available: `all`, `get`, `run`, `newId`, `nowIso`, `transaction`
  from `server/lib/db.ts`; `listCategories` from `server/routes/categories.ts`.

### Shared row shapes

```ts
Category  { id, name, kind: 'income'|'expense', color, icon }
Transaction {
  id, type: 'income'|'expense', amountCents, description, notes: string|null,
  date: 'YYYY-MM-DD', isRecurring: boolean, recurrence: 'none'|'weekly'|'monthly'|'yearly',
  recurrenceNextDate: string|null, categoryId: string|null,
  category: Category|null, createdAt
}
```

## Database schema (already created)

```
users(id, email UNIQUE, name, password_hash, currency, theme, is_demo, created_at, updated_at)
sessions(id, user_id, token_hash UNIQUE, created_at, expires_at)
categories(id, user_id, name, kind, color, icon, created_at)
transactions(id, user_id, category_id, type, amount_cents, description, notes, date,
             is_recurring, recurrence, recurrence_next_date, recurrence_parent_id,
             created_at, updated_at)
budgets(id, user_id, category_id, month 'YYYY-MM', limit_cents, created_at, updated_at,
        UNIQUE(user_id, category_id, month))
goals(id, user_id, name, target_cents, deadline, color, created_at, updated_at, completed_at)
goal_contributions(id, goal_id, user_id, amount_cents, date, note, created_at)
subscriptions(id, user_id, category_id, name, amount_cents, billing_interval,
              next_billing_date, status, notes, created_at, updated_at)
```

`is_recurring` is stored as 1/0, `status` is `active` or `paused`.

## Endpoints

### Auth (built, do not change)

```
POST   /api/auth/register  { name, email, password } -> { user }
POST   /api/auth/login     { email, password } -> { user }
POST   /api/auth/demo      -> { user } (demo account, sample data)
POST   /api/auth/demo/reset -> { user } (rebuilds the demo data, new session)
POST   /api/auth/logout-others -> { ok, removed } (revokes other sessions)
POST   /api/auth/logout    -> { ok }
GET    /api/auth/me        -> { user | null }
PATCH  /api/auth/profile   { name?, currency?, theme? } -> { user }
POST   /api/auth/password  { currentPassword, newPassword } -> { ok }
GET    /api/auth/security  -> { activeSessions }
GET    /api/auth/export    -> downloadable JSON
DELETE /api/auth/account   { password } -> { ok }
```

### Categories (built, do not change)

```
GET    /api/categories        -> { items: Category[] }
POST   /api/categories        { name, kind, color } -> { category }
PATCH  /api/categories/:id    { name?, color? } -> { category }
DELETE /api/categories/:id    -> { ok } (409 when transactions use it)
```

### Transactions — owner: `server/routes/transactions.ts`

```
GET    /api/transactions?search=&type=&categoryId=&from=&to=&page=&pageSize=&sort=
       -> { items: Transaction[], total, page, pageSize,
            summary: { incomeCents, expenseCents, netCents } }
```
- `search` matches description or notes, case-insensitive.
- `type` is `income` or `expense`; `from`/`to` are inclusive dates.
- `page` starts at 1, `pageSize` default 25, max 100. `sort` is `date_desc`
  (default), `date_asc`, `amount_desc`, `amount_asc`.
- `summary` covers **all** filtered rows, not just the page.
- Balance is never stored; it is computed.

```
GET    /api/transactions/:id   -> { transaction: Transaction }
POST   /api/transactions       { type, amountCents, description, categoryId?, date,
                                 notes?, isRecurring?, recurrence? } -> { transaction }
PATCH  /api/transactions/:id   any of the create fields -> { transaction }
DELETE /api/transactions/:id   -> { ok }
POST   /api/transactions/run-recurring -> { created: number }
```

- `amountCents` must be positive and integer.
- `categoryId` must belong to the user and match `type` (`kind`).
- A transaction with `isRecurring` true needs `recurrence` in
  `weekly|monthly|yearly`; store `recurrence_next_date` (default: one interval
  after `date`). Non-recurring rows use `recurrence = 'none'`.
- `run-recurring` creates **one copy per due occurrence up to today** (copy has
  `is_recurring = 0`, `recurrence_parent_id` set to the rule id), then advances
  the rule's `recurrence_next_date`. It must be safe to call more than once.
  Cap the loop at 24 occurrences per rule per call.

### Budgets — owner: `server/routes/budgets.ts`

```
GET    /api/budgets?month=YYYY-MM
       -> { month, items: Budget[], totals: { limitCents, spentCents, remainingCents } }
POST   /api/budgets        { month, categoryId, limitCents } -> { budget }
PATCH  /api/budgets/:id    { limitCents } -> { budget }
DELETE /api/budgets/:id    -> { ok }
GET    /api/budgets/history?months=6
       -> { items: [{ month, limitCents, spentCents }] }
```
- `spentCents` = expense transactions in that month for that category.
- `remainingCents` can be negative.
- `percent` = `round(spent / limit * 100)`.
- `status`: `over` when `spentCents > limitCents`, `warning` when percent >= 80
  (including a budget exactly at its limit), else `ok`. A value below the limit is
  never `over`, even when rounding displays it as 100%.
- One budget per category per month (409 on duplicate).
- `month` defaults to the current month when missing.
- Only `expense` categories can have budgets (400 otherwise).

### Savings goals — owner: `server/routes/goals.ts`

```
GET    /api/goals                     -> { items: Goal[] }
GET    /api/goals/:id                 -> { goal: Goal }
POST   /api/goals                     { name, targetCents, deadline?, color? } -> { goal }
PATCH  /api/goals/:id                 { name?, targetCents?, deadline?, color? } -> { goal }
DELETE /api/goals/:id                 -> { ok }
POST   /api/goals/:id/contributions   { amountCents, date?, note? } -> { goal }
GET    /api/goals/:id/contributions   -> { items: GoalContribution[] }
DELETE /api/goals/:goalId/contributions/:id -> { goal }
```
- `savedCents` = SUM of contributions. `remainingCents = max(0, target - saved)`.
- `percent` = `min(100, round(saved / target * 100))`, 0 when target is 0.
- `completedAt` is set to the date the target was reached; clear it when a
  contribution is removed and saved drops below the target.
- Contribution `amountCents` is positive. `date` defaults to today and must not
  be in the future.
- Contributions are ordered `date DESC, created_at DESC`.

### Subscriptions — owner: `server/routes/subscriptions.ts`

```
GET    /api/subscriptions -> { items: Subscription[],
                              totals: { monthlyCents, yearlyCents, activeCount, upcomingCount } }
POST   /api/subscriptions { name, amountCents, billingInterval, nextBillingDate,
                            categoryId?, status?, notes? } -> { subscription }
PATCH  /api/subscriptions/:id  any of the create fields -> { subscription }
POST   /api/subscriptions/:id/advance -> { subscription }
DELETE /api/subscriptions/:id  -> { ok }
```
- Cost by interval (integers):

  | billingInterval | monthlyCostCents | yearlyCostCents |
  | --- | --- | --- |
  | `monthly` | `amount` | `amount * 12` |
  | `yearly` | `round(amount / 12)` | `amount` |
  | `weekly` | `round(amount * 52 / 12)` | `amount * 52` |

  Yearly cost is the amount actually billed each year, not the monthly estimate
  multiplied by 12.
- `daysUntil` = whole days from today to `nextBillingDate` (negative when past).
- `activeCount` counts status `active`; `upcomingCount` counts active items due
  in the next 30 days, excluding overdue items.
- The server stores a separate day-of-month anchor. `advance` moves
  `nextBillingDate` past today using that anchor, so 31 Jan -> 28 Feb -> 31 Mar.
  Changing `nextBillingDate` sets a new anchor; other edits keep it. Paused plans
  return 400.
- Paused items still appear in the list but do not count in totals.
- `nextBillingDate` must be a valid date. `billingInterval` is
  `weekly|monthly|yearly`; `status` is `active|paused`.

### Dashboard — owner: `server/routes/dashboard.ts`

```
GET /api/dashboard?month=YYYY-MM -> DashboardData (see src/lib/types.ts)
```
- `totals.balanceCents` = all-time income minus all-time expenses.
- `totals.incomeCents|expenseCents` cover the selected month only.
- `totals.netCents` = income - expense for the month; `savingsRate` =
  `round(net / income * 100)` or 0 when income is 0.
- `changes.*` compare the selected month with the previous month. `null` when
  the previous value is 0.
- `cashflow` covers six months ending with the selected month, oldest first.
- `spendingByCategory` is the selected month, expense only, descending, with
  `percent` of that month's expenses (0 rows excluded).
- `recentTransactions` is the latest 8 for the user (all dates).
- `budgets` totals for the selected month; `goals` is all-time goal progress.
- `subscriptions.monthlyCents` sums active subscriptions; `upcoming` lists the
  next 3 future active items ordered by `nextBillingDate`; overdue items are
  excluded.
- Compute with SUM/GROUP BY queries. Do not load every transaction into memory.

### Analytics — owner: `server/routes/analytics.ts`

```
GET /api/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD
    -> { from, to, totals, byCategory, monthly, goals }
```
- Default range: the last 6 calendar months ending today (from = first day).
- `totals.averageMonthlyExpenseCents` = expenses / number of calendar months in
  the range (at least 1).
- `byCategory` is expense only, descending, with `count` and `percent`.
- `monthly` includes every month in the range, even months with no rows.
- `goals` lists every goal with current progress.
- Validate: `from <= to`, range max 366 days (400 otherwise).

## Client conventions

- Routes and page files exist. Replace only your page file.
- `useAuth()` gives `{ user, currency, isDemo, patchUser, ... }`.
- `useToast()` gives `{ success, error, info }`.
- `useAsync(loader, deps, { enabled })` gives `{ data, loading, error, reload, setData }`.
- Import UI primitives from `../components/ui`:
  `Button, Card, CardHeader, Field, Input, Select, Textarea, Switch, Badge,
  CategoryDot, Spinner, Skeleton, LoadingBlock, EmptyState, ErrorState, Progress,
  StatCard, PageHeader, SectionHeader, Modal, ConfirmDialog, SegmentedControl,
  MonthPicker, SearchInput, Avatar, TableShell, Th, Td`.
- Chart helpers from `../components/ui/charts`:
  `ChartCard, ChartTooltip, ChartLegend, CHART_COLORS, AXIS_PROPS, GRID_PROPS`.
- Icons: `lucide-react` only.
- All money goes through `formatMoney(cents, currency)`. Never divide manually.
- Use `formatDate`, `formatMonth`, `todayIso`, `currentMonth`, `relativeDay`
  from `src/lib/format.ts` and `queryString` from `src/lib/api.ts`.

### Design rules

- Gold `#C5A04B` / dark gold `#96752F` are accents, not backgrounds. Restrained.
- Background `bg-canvas`, cards `bg-surface border border-line shadow-card`,
  radius 18px, muted text `text-muted`, body text `text-ink`.
- Numbers use `font-display` (serif) for large figures, sans for table cells.
- Every form field has a `<label>` (use `Field`), every icon-only button has
  `aria-label`.
- Responsive: single column below 640px, two columns at `sm`/`md` where useful.
  Tables scroll horizontally. No horizontal overflow at 360px.
- Every async area needs three states: loading (skeleton), empty (EmptyState
  with a real action), error (ErrorState with retry). Never show a fake "0" while
  loading.
- Buttons must do what they say. No dead controls, no invented metrics.

### Demo data

The demo account (`demo@spendly.app`) is seeded in `server/lib/demo.ts` and the
UI labels it as demo data. Never create placeholder rows for real users.

## File ownership

Only edit the files assigned to you. Shared files (this contract, `src/App.tsx`,
`src/components/ui/*`, `src/components/layout/*`, `src/lib/*`, `src/context/*`,
`server/lib/*`, `server/index.ts`, `server/routes/auth.ts`,
`server/routes/categories.ts`) are read-only for helper agents.

## Definition of done for a feature

1. Every listed endpoint implemented with validation and user scoping.
2. Page wired to real data with loading, empty and error states.
3. Create/edit/delete flows work end to end, with confirmations where needed.
4. Typecheck passes for your files (`npm run typecheck`).
5. Your endpoints respond correctly against a local server you started.
