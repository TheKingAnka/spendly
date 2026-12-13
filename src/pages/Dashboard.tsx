import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ArrowUpRight,
  Landmark,
  Plus,
  Repeat2,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAsync } from '../lib/hooks';
import { api, queryString } from '../lib/api';
import type { DashboardData } from '../lib/types';
import { formatMoney } from '../lib/currency';
import { useReducedMotion } from '../lib/preferences';
import {
  currentMonth,
  formatDate,
  formatMonth,
  formatPercent,
  relativeDay,
  shiftMonth,
} from '../lib/format';
import { cn } from '../lib/cn';
import {
  AnimatedMoney,
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingBlock,
  MonthPicker,
  PageHeader,
  Progress,
  Skeleton,
  StatCard,
} from '../components/ui';
import {
  AXIS_PROPS,
  ChartCard,
  ChartLegend,
  ChartTooltip,
  GRID_PROPS,
} from '../components/ui/charts';

const INCOME_COLOR = '#C5A04B';
const EXPENSE_COLOR = '#8A9AA8';

function ViewLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="group inline-flex items-center gap-1 text-[12.5px] font-medium text-gold-dark transition-colors hover:text-ink"
    >
      {children}
      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

function ActionLink({
  to,
  icon: Icon,
  children,
}: {
  to: string;
  icon: typeof Target;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink transition-colors hover:border-gold hover:bg-gold-soft/50"
    >
      <Icon className="size-3.5 text-gold-dark" aria-hidden />
      {children}
    </Link>
  );
}

function deltaTone(
  value: number | null,
  goodWhenPositive = true,
): 'positive' | 'negative' | 'neutral' {
  if (value === null || value === 0) return 'neutral';
  return value > 0 === goodWhenPositive ? 'positive' : 'negative';
}

function StatGrid({
  data,
  currency,
  previousLabel,
}: {
  data: DashboardData;
  currency: string;
  previousLabel: string;
}) {
  const { totals, changes } = data;
  return (
    <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label="Total balance"
        value={<AnimatedMoney cents={totals.balanceCents} currency={currency} />}
        icon={Landmark}
        hint="Income minus spending, all time"
      />
      <StatCard
        label="Income"
        value={<AnimatedMoney cents={totals.incomeCents} currency={currency} />}
        icon={ArrowUpRight}
        delta={changes.incomePct === null ? undefined : formatPercent(changes.incomePct)}
        deltaTone={deltaTone(changes.incomePct)}
        hint={changes.incomePct === null ? 'No income last month' : `vs ${previousLabel}`}
      />
      <StatCard
        label="Expenses"
        value={<AnimatedMoney cents={totals.expenseCents} currency={currency} />}
        icon={Wallet}
        delta={changes.expensePct === null ? undefined : formatPercent(changes.expensePct)}
        deltaTone={deltaTone(changes.expensePct, false)}
        hint={changes.expensePct === null ? 'No spending last month' : `vs ${previousLabel}`}
      />
      <StatCard
        label="Net saved"
        value={<AnimatedMoney cents={totals.netCents} currency={currency} />}
        icon={TrendingUp}
        delta={changes.netPct === null ? undefined : formatPercent(changes.netPct)}
        deltaTone={deltaTone(changes.netPct)}
        hint={`${totals.savingsRate}% savings rate`}
      />
    </div>
  );
}

function CashflowPanel({
  data,
  currency,
  loading,
}: {
  data: DashboardData;
  currency: string;
  loading: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const chartData = data.cashflow.map((point) => ({
    label: formatMonth(point.month, 'short'),
    month: point.month,
    incomeCents: point.incomeCents,
    expenseCents: point.expenseCents,
  }));
  const hasActivity = data.cashflow.some((point) => point.incomeCents > 0 || point.expenseCents > 0);

  return (
    <ChartCard
      title="Cash flow"
      description="Income against spending over the last six months"
      loading={loading}
      empty={!hasActivity}
      emptyIcon={TrendingUp}
      emptyLabel="Add transactions and your income and spending will appear here."
      height={288}
      className="h-full"
      footer={
        <ChartLegend
          items={[
            { label: 'Income', color: INCOME_COLOR },
            { label: 'Expenses', color: EXPENSE_COLOR },
          ]}
        />
      }
    >
      <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="spendly-income" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={INCOME_COLOR} stopOpacity={0.24} />
            <stop offset="100%" stopColor={INCOME_COLOR} stopOpacity={0} />
          </linearGradient>
          <linearGradient id="spendly-expense" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={EXPENSE_COLOR} stopOpacity={0.18} />
            <stop offset="100%" stopColor={EXPENSE_COLOR} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="label" {...AXIS_PROPS} />
        <YAxis
          {...AXIS_PROPS}
          width={56}
          tickFormatter={(value: number) => formatMoney(value, currency, { compact: true })}
        />
        <Tooltip
          content={
            <ChartTooltip
              currency={currency}
              formatMoney={formatMoney}
              labelFormatter={(label) => String(label)}
            />
          }
        />
        <Area
          type="monotone"
          dataKey="incomeCents"
          name="Income"
          stroke={INCOME_COLOR}
          strokeWidth={2}
          fill="url(#spendly-income)"
          activeDot={{ r: 4, strokeWidth: 0 }}
          isAnimationActive={!reducedMotion}
        />
        <Area
          type="monotone"
          dataKey="expenseCents"
          name="Expenses"
          stroke={EXPENSE_COLOR}
          strokeWidth={2}
          fill="url(#spendly-expense)"
          activeDot={{ r: 4, strokeWidth: 0 }}
          isAnimationActive={!reducedMotion}
        />
      </AreaChart>
    </ChartCard>
  );
}

function SpendingPanel({
  data,
  currency,
  loading,
  month,
}: {
  data: DashboardData;
  currency: string;
  loading: boolean;
  month: string;
}) {
  const reducedMotion = useReducedMotion();
  const categories = data.spendingByCategory.slice(0, 5);
  const remaining = data.spendingByCategory.length - categories.length;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Spending by category"
        description={formatMonth(month)}
        action={<ViewLink to="/analytics">Analytics</ViewLink>}
      />
      <div className="flex flex-1 flex-col px-5 pb-5">
        {loading ? (
          <div className="space-y-4">
            <Skeleton className="mx-auto size-40 rounded-full" />
            <LoadingBlock rows={3} />
          </div>
        ) : data.spendingByCategory.length === 0 ? (
          <div className="flex flex-1 items-center">
            <EmptyState
              compact
              icon={Wallet}
              title="No spending this month"
              description="Nothing recorded yet. Add a transaction to see the breakdown."
              className="w-full"
              action={<ActionLink to="/transactions" icon={Plus}>Add transaction</ActionLink>}
            />
          </div>
        ) : (
          <>
            <div className="relative mx-auto h-[184px] w-full max-w-[230px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.spendingByCategory}
                    dataKey="amountCents"
                    nameKey="name"
                    innerRadius={56}
                    outerRadius={86}
                    paddingAngle={2}
                    stroke="none"
                    startAngle={90}
                    endAngle={-270}
                    isAnimationActive={!reducedMotion}
                  >
                    {data.spendingByCategory.map((entry, index) => (
                      <Cell
                        key={entry.categoryId ?? `${entry.name}-${index}`}
                        fill={entry.color}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    content={
                      <ChartTooltip
                        currency={currency}
                        formatMoney={formatMoney}
                      />
                    }
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
                  Spent
                </span>
                <span className="mt-0.5 font-display text-[22px] leading-none text-ink">
                  {formatMoney(data.totals.expenseCents, currency, { compact: true })}
                </span>
              </div>
            </div>

            <ul className="mt-4 space-y-2.5">
              {categories.map((category) => (
                <li key={category.categoryId ?? category.name} className="flex items-center gap-2.5 text-[12.5px]">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: category.color }}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate text-ink-soft">{category.name}</span>
                  <span className="w-8 text-right text-muted">{Math.round(category.percent)}%</span>
                  <span className="w-20 text-right font-medium text-ink">
                    {formatMoney(category.amountCents, currency)}
                  </span>
                </li>
              ))}
            </ul>
            {remaining > 0 ? (
              <p className="mt-3 text-[11.5px] text-muted">
                +{remaining} more {remaining === 1 ? 'category' : 'categories'} in Analytics
              </p>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}

function GoalsPanel({ data, currency }: { data: DashboardData; currency: string }) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Savings goals"
        description={
          data.goals.count > 0
            ? `${data.goals.count} ${data.goals.count === 1 ? 'goal' : 'goals'} · ${data.goals.completedCount} completed`
            : 'Your targets in one place'
        }
        action={<ViewLink to="/goals">Manage</ViewLink>}
      />
      <div className="flex flex-1 flex-col px-5 pb-5">
        {data.goals.items.length === 0 ? (
          <EmptyState
            compact
            icon={Target}
            title="No active goals"
            description="Set a target for something worth saving for."
            action={<ActionLink to="/goals" icon={Plus}>New goal</ActionLink>}
          />
        ) : (
          <ul className="space-y-4">
            {data.goals.items.map((goal) => (
              <li key={goal.id}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-[13px] font-medium text-ink">{goal.name}</p>
                  <p className="shrink-0 text-[12px] font-medium text-ink">
                    {formatMoney(goal.savedCents, currency)}
                  </p>
                </div>
                <Progress
                  value={goal.percent}
                  tone={goal.percent >= 100 ? 'positive' : 'gold'}
                  className="mt-2"
                />
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] text-muted">
                  <span>
                    {goal.percent}% of {formatMoney(goal.targetCents, currency)}
                  </span>
                  <span>{goal.deadline ? `Due ${relativeDay(goal.deadline)}` : 'No deadline'}</span>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto pt-4">
          <div className="rounded-xl border border-line/80 bg-surface-2/50 px-3.5 py-3">
            <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
              Total saved
            </p>
            <p className="mt-1 font-display text-[22px] leading-none text-ink">
              {formatMoney(data.goals.totalSavedCents, currency)}
            </p>
            <p className="mt-1 text-[11.5px] text-muted">
              of {formatMoney(data.goals.totalTargetCents, currency)} across {data.goals.count}{' '}
              {data.goals.count === 1 ? 'goal' : 'goals'}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}

function BudgetsPanel({ data, currency, month }: { data: DashboardData; currency: string; month: string }) {
  const { limitCents, spentCents, count } = data.budgets;
  const percent = limitCents > 0 ? Math.round((spentCents / limitCents) * 100) : 0;
  const over = spentCents - limitCents;

  // Compare money, not the rounded percentage: 99.5% can display as 100%
  // while still being under the limit.
  const status =
    over > 0
      ? { label: 'Over budget', tone: 'negative' as const }
      : percent >= 80
        ? { label: 'Close to limit', tone: 'warning' as const }
        : { label: 'On track', tone: 'positive' as const };
  const progressTone = over > 0 ? ('negative' as const) : percent >= 80 ? ('warning' as const) : ('gold' as const);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Budgets"
        description={formatMonth(month)}
        action={<ViewLink to="/budgets">Manage</ViewLink>}
      />
      <div className="flex flex-1 flex-col px-5 pb-5">
        {count === 0 ? (
          <EmptyState
            compact
            icon={Wallet}
            title="No budgets yet"
            description="Set a monthly limit for the categories you care about."
            action={<ActionLink to="/budgets" icon={Plus}>Create budget</ActionLink>}
          />
        ) : (
          <>
            <p className="font-display text-[28px] leading-none text-ink">
              {formatMoney(spentCents, currency)}
            </p>
            <p className="mt-1 text-[12px] text-muted">
              of {formatMoney(limitCents, currency)} planned
            </p>
            <Progress className="mt-3" value={percent} tone={progressTone} />
            <div className="mt-2 flex items-center justify-between gap-2 text-[11.5px] text-muted">
              <span>{percent}% used</span>
              <span>
                {over > 0
                  ? `${formatMoney(over, currency)} over`
                  : `${formatMoney(limitCents - spentCents, currency)} left`}
              </span>
            </div>
            <div className="mt-3">
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
          </>
        )}

        <div className="mt-auto pt-4">
          <p className="text-[11.5px] text-muted">
            {count === 0
              ? 'Budgets warn you before you overspend.'
              : `${count} ${count === 1 ? 'category' : 'categories'} tracked this month`}
          </p>
        </div>
      </div>
    </Card>
  );
}

function SubscriptionsPanel({ data, currency }: { data: DashboardData; currency: string }) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Upcoming payments"
        description={`${formatMoney(data.subscriptions.monthlyCents, currency)} per month`}
        action={<ViewLink to="/subscriptions">All</ViewLink>}
      />
      <div className="flex flex-1 flex-col px-5 pb-5">
        {data.subscriptions.upcoming.length === 0 ? (
          <EmptyState
            compact
            icon={Repeat2}
            title="Nothing upcoming"
            description="No future charges are scheduled."
            action={<ActionLink to="/subscriptions" icon={Plus}>Add one</ActionLink>}
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.subscriptions.upcoming.map((subscription) => (
              <li key={subscription.id} className="flex items-center gap-3 py-3 first:pt-0">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gold-soft text-gold-dark">
                  <Repeat2 className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">{subscription.name}</p>
                  <p className="text-[11.5px] text-muted">{relativeDay(subscription.nextBillingDate)}</p>
                </div>
                <p className="shrink-0 text-[13px] font-medium text-ink">
                  {formatMoney(subscription.amountCents, currency)}
                </p>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto pt-4">
          <p className="text-[11.5px] text-muted">
            {data.subscriptions.activeCount} active{' '}
            {data.subscriptions.activeCount === 1 ? 'subscription' : 'subscriptions'}
          </p>
        </div>
      </div>
    </Card>
  );
}

function InsightStrip({ data, currency, month }: { data: DashboardData; currency: string; month: string }) {
  const { changes, totals, budgets } = data;
  const previousLabel = formatMonth(shiftMonth(month, -1), 'long');
  const expenseChange = changes.expensePct;

  const title =
    expenseChange === null
      ? 'A fresh month on the books'
      : expenseChange === 0
        ? `Spending is level with ${previousLabel}`
        : expenseChange < 0
          ? `Spending is ${Math.abs(expenseChange)}% lower than ${previousLabel}`
          : `Spending is ${expenseChange}% higher than ${previousLabel}`;

  const detail =
    totals.incomeCents > 0
      ? `You kept ${formatMoney(totals.netCents, currency)} of ${formatMoney(totals.incomeCents, currency)} this month — a ${totals.savingsRate}% savings rate.`
      : 'No income recorded this month yet. Add a transaction to get a full picture.';

  const Icon = expenseChange !== null && expenseChange > 0 ? TrendingUp : TrendingDown;
  const budgetPercent = budgets.limitCents > 0 ? Math.round((budgets.spentCents / budgets.limitCents) * 100) : 0;

  return (
    <Card className="animate-rise p-5">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-gold-soft text-gold-dark">
            <Icon className="size-4" aria-hidden />
          </span>
          <div>
            <p className="text-[13.5px] font-medium text-ink">{title}</p>
            <p className="mt-0.5 max-w-xl text-[12.5px] leading-relaxed text-muted">{detail}</p>
          </div>
        </div>
        <dl className="grid shrink-0 grid-cols-3 gap-5 sm:gap-8">
          <div>
            <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
              Savings rate
            </dt>
            <dd className="mt-1 font-display text-[22px] leading-none text-ink">{totals.savingsRate}%</dd>
          </div>
          <div>
            <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
              Budget used
            </dt>
            <dd className="mt-1 font-display text-[22px] leading-none text-ink">{budgetPercent}%</dd>
          </div>
          <div>
            <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
              Subs / month
            </dt>
            <dd className="mt-1 font-display text-[22px] leading-none text-ink">
              {formatMoney(data.subscriptions.monthlyCents, currency, { compact: true })}
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

function RecentActivity({ data, currency }: { data: DashboardData; currency: string }) {
  return (
    <Card className="animate-rise">
      <CardHeader
        title="Recent activity"
        description="Your latest transactions"
        action={<ViewLink to="/transactions">View all</ViewLink>}
      />
      {data.recentTransactions.length === 0 ? (
        <div className="px-5 pb-5">
          <EmptyState
            icon={Sparkles}
            title="No transactions yet"
            description="Add your first income or expense to bring Spendly to life."
            action={<ActionLink to="/transactions" icon={Plus}>Add a transaction</ActionLink>}
          />
        </div>
      ) : (
        <ul className="divide-y divide-line/70">
          {data.recentTransactions.map((transaction) => (
            <li key={transaction.id} className="flex items-center gap-3 px-5 py-3">
              <span
                className="flex size-9 shrink-0 items-center justify-center rounded-full"
                style={{ backgroundColor: `${transaction.category?.color ?? '#9C9A92'}1F` }}
              >
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: transaction.category?.color ?? '#9C9A92' }}
                  aria-hidden
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink">{transaction.description}</p>
                <p className="truncate text-[11.5px] text-muted">
                  {transaction.category?.name ?? 'Uncategorised'} · {formatDate(transaction.date, 'short')}
                </p>
              </div>
              <p
                className={cn(
                  'shrink-0 text-[13px] font-medium tabular-nums',
                  transaction.type === 'income' ? 'text-positive' : 'text-ink',
                )}
              >
                {transaction.type === 'income' ? '+' : '−'}
                {formatMoney(transaction.amountCents, currency)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Card key={index} className="p-5">
            <div className="flex items-center justify-between">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="size-8 rounded-full" />
            </div>
            <Skeleton className="mt-4 h-7 w-32" />
            <Skeleton className="mt-3 h-3 w-24" />
          </Card>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <ChartCard title="Cash flow" description="Income against spending" loading height={288}>
          <div />
        </ChartCard>
        <Card className="p-5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="mx-auto mt-8 size-40 rounded-full" />
          <LoadingBlock rows={3} className="mt-8" />
        </Card>
      </div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <Card key={index} className="p-5">
            <Skeleton className="h-4 w-28" />
            <div className="mt-5 space-y-4">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            <Skeleton className="mt-6 h-16 w-full rounded-xl" />
          </Card>
        ))}
      </div>
      <Card className="p-5">
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      </Card>
      <Card>
        <div className="p-5">
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="px-5 pb-5">
          <LoadingBlock rows={4} />
        </div>
      </Card>
    </div>
  );
}

export default function DashboardPage() {
  const { user, currency } = useAuth();
  const [month, setMonth] = useState(currentMonth());
  const state = useAsync(
    (signal) => api.get<DashboardData>(`/dashboard${queryString({ month })}`, signal),
    [month],
  );

  const firstName = user?.name?.trim().split(/\s+/)[0] ?? 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const data = state.data;
  const previousLabel = formatMonth(shiftMonth(month, -1), 'short');

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title={`${greeting}, ${firstName}`}
        description={
          data && !state.loading
            ? `Here is how ${formatMonth(month)} is going so far.`
            : 'Your money at a glance.'
        }
        actions={
          <MonthPicker
            value={month}
            onChange={setMonth}
            allowNext={month < currentMonth()}
          />
        }
      />

      {state.loading && !data ? (
        <DashboardSkeleton />
      ) : state.error ? (
        <ErrorState message={state.error} onRetry={state.reload} />
      ) : data ? (
        <div
          className={cn('space-y-5 transition-opacity duration-300', state.loading && 'opacity-60')}
          aria-busy={state.loading}
        >
          <StatGrid data={data} currency={currency} previousLabel={previousLabel} />

          <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
            <CashflowPanel data={data} currency={currency} loading={false} />
            <SpendingPanel data={data} currency={currency} loading={false} month={month} />
          </div>

          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            <GoalsPanel data={data} currency={currency} />
            <BudgetsPanel data={data} currency={currency} month={month} />
            <SubscriptionsPanel data={data} currency={currency} />
          </div>

          <InsightStrip data={data} currency={currency} month={month} />

          <RecentActivity data={data} currency={currency} />
        </div>
      ) : null}
    </div>
  );
}
