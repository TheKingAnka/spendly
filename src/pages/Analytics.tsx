import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpRight,
  CalendarRange,
  PieChart as PieChartIcon,
  PiggyBank,
  Plus,
  Target,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart as RechartsPieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { api, queryString } from '../lib/api';
import { cn } from '../lib/cn';
import { formatMoney } from '../lib/currency';
import { formatDate, formatMonth, pluralize, todayIso } from '../lib/format';
import { useReducedMotion } from '../lib/preferences';
import { useAsync } from '../lib/hooks';
import type { AnalyticsData } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  PageHeader,
  Progress,
  SegmentedControl,
  Skeleton,
  StatCard,
  TableShell,
  Td,
  Th,
} from '../components/ui';
import { AXIS_PROPS, ChartCard, ChartLegend, ChartTooltip, GRID_PROPS } from '../components/ui/charts';

const INCOME_COLOR = '#C5A04B';
const EXPENSE_COLOR = '#7B93B8';
const NEGATIVE_COLOR = '#B4483C';
const NEUTRAL_COLOR = '#9C9A92';

const MAX_RANGE_DAYS = 366;

type Preset = '3m' | '6m' | '12m' | 'year' | 'custom';

const PRESET_OPTIONS: Array<{ value: Preset; label: string }> = [
  { value: '3m', label: '3M' },
  { value: '6m', label: '6M' },
  { value: '12m', label: '12M' },
  { value: 'year', label: 'Year' },
];

const dateInputClass =
  'h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] text-ink transition-colors hover:border-gold/60 focus:border-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20';

function localIso(date: Date): string {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return adjusted.toISOString().slice(0, 10);
}

function firstDayOfMonthBack(monthsBack: number): string {
  const now = new Date();
  return localIso(new Date(now.getFullYear(), now.getMonth() - monthsBack, 1));
}

function presetRange(preset: Preset): { from: string; to: string } {
  const today = new Date();
  const to = localIso(today);
  switch (preset) {
    case '3m':
      return { from: firstDayOfMonthBack(2), to };
    case '6m':
      return { from: firstDayOfMonthBack(5), to };
    case '12m': {
      const start = new Date(today);
      start.setDate(start.getDate() - 364);
      return { from: localIso(start), to };
    }
    case 'year':
      return { from: `${today.getFullYear()}-01-01`, to };
    default:
      return { from: firstDayOfMonthBack(5), to };
  }
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

function changePercent(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function donutData(categories: AnalyticsData['byCategory']): Array<{ name: string; amountCents: number; color: string }> {
  const top = categories.slice(0, 6).map((category) => ({
    name: category.name,
    amountCents: category.amountCents,
    color: category.color,
  }));
  const rest = categories.slice(6);
  if (rest.length === 0) return top;
  return [
    ...top,
    {
      name: `${rest.length} more ${pluralize(rest.length, 'category', 'categories')}`,
      amountCents: rest.reduce((sum, category) => sum + category.amountCents, 0),
      color: NEUTRAL_COLOR,
    },
  ];
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-live="polite">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Card key={index} className="p-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-4 h-8 w-32" />
            <Skeleton className="mt-4 h-3 w-24" />
          </Card>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Card className="p-5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="mt-1.5 h-3 w-52" />
          <Skeleton className="mt-5 h-[280px] w-full rounded-xl" />
        </Card>
        <Card className="p-5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-1.5 h-3 w-28" />
          <Skeleton className="mx-auto mt-5 h-[190px] w-[190px] rounded-full" />
          <Skeleton className="mt-5 h-3 w-full" />
          <Skeleton className="mt-2 h-3 w-2/3" />
        </Card>
      </div>
    </div>
  );
}

export default function AnalyticsPage() {
  const { currency } = useAuth();
  const reducedMotion = useReducedMotion();
  const initial = presetRange('6m');

  const [preset, setPreset] = useState<Preset>('6m');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [draftFrom, setDraftFrom] = useState(initial.from);
  const [draftTo, setDraftTo] = useState(initial.to);
  const [rangeError, setRangeError] = useState<string | null>(null);

  const analytics = useAsync<AnalyticsData>(
    (signal) => api.get<AnalyticsData>(`/analytics${queryString({ from, to })}`, signal),
    [from, to],
  );

  const data = analytics.data;
  const monthCount = data ? Math.max(1, data.monthly.length) : 0;
  const completedGoals = data
    ? data.goals.filter((goal) => goal.savedCents >= goal.targetCents).length
    : 0;

  const applyRange = (nextFrom: string, nextTo: string, nextPreset: Preset) => {
    setPreset(nextPreset);
    setDraftFrom(nextFrom);
    setDraftTo(nextTo);

    if (!nextFrom || !nextTo) {
      setRangeError('Choose both a start and an end date.');
      return;
    }
    if (nextFrom > nextTo) {
      setRangeError('The start date must be on or before the end date.');
      return;
    }
    if (daysBetween(nextFrom, nextTo) > MAX_RANGE_DAYS) {
      setRangeError('Choose a range of 366 days or less.');
      return;
    }
    setRangeError(null);
    setFrom(nextFrom);
    setTo(nextTo);
  };

  const choosePreset = (value: Preset) => {
    if (value === 'custom') return;
    const range = presetRange(value);
    applyRange(range.from, range.to, value);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Insights"
        title="Analytics"
        description="How money came in and went out over the selected period — by month, category and savings goal."
        actions={
          <Badge tone="neutral">
            <CalendarRange className="size-3" aria-hidden />
            {formatDate(from, 'medium')} – {formatDate(to, 'medium')}
          </Badge>
        }
      />

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <SegmentedControl<Preset>
            options={PRESET_OPTIONS}
            value={preset}
            onChange={choosePreset}
            ariaLabel="Date range preset"
          />

          <span className="hidden h-6 w-px bg-line sm:block" aria-hidden />

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="analytics-from" className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
              From
            </label>
            <input
              id="analytics-from"
              type="date"
              value={draftFrom}
              onChange={(event) => applyRange(event.target.value, draftTo, 'custom')}
              className={dateInputClass}
            />
            <label htmlFor="analytics-to" className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
              To
            </label>
            <input
              id="analytics-to"
              type="date"
              value={draftTo}
              onChange={(event) => applyRange(draftFrom, event.target.value, 'custom')}
              className={dateInputClass}
            />
          </div>

          <p className="ml-auto text-[11.5px] text-muted">
            {data ? `${data.totals.transactionCount} ${pluralize(data.totals.transactionCount, 'transaction')}` : 'Loading…'}
          </p>
        </div>
        {rangeError ? (
          <p className="mt-2 pl-1 text-[12px] font-medium text-negative" role="alert">
            {rangeError}
          </p>
        ) : null}
      </Card>

      {analytics.loading ? (
        <AnalyticsSkeleton />
      ) : analytics.error || !data ? (
        <Card className="p-5">
          <ErrorState message={analytics.error ?? 'Analytics could not be loaded.'} onRetry={analytics.reload} />
        </Card>
      ) : data.totals.transactionCount === 0 ? (
        <Card className="px-6 py-14">
          <EmptyState
            icon={PieChartIcon}
            title="Nothing to analyse in this range"
            description={`There are no transactions between ${formatDate(from, 'long')} and ${formatDate(to, 'long')}. Add a transaction or choose a wider range.`}
            action={
              <Link to="/transactions">
                <Button icon={Plus}>Add a transaction</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="space-y-5 animate-rise">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Income"
              value={formatMoney(data.totals.incomeCents, currency)}
              hint={`Over ${monthCount} ${pluralize(monthCount, 'month')}`}
              icon={ArrowDownLeft}
            />
            <StatCard
              label="Expenses"
              value={formatMoney(data.totals.expenseCents, currency)}
              hint={`${data.totals.transactionCount} ${pluralize(data.totals.transactionCount, 'transaction')}`}
              icon={ArrowUpRight}
            />
            <StatCard
              label="Net saved"
              value={formatMoney(data.totals.netCents, currency)}
              hint={data.totals.incomeCents > 0
                ? `${Math.round((data.totals.netCents / data.totals.incomeCents) * 100)}% of income`
                : 'Income minus expenses'}
              icon={PiggyBank}
            />
            <StatCard
              label="Average monthly spend"
              value={formatMoney(data.totals.averageMonthlyExpenseCents, currency)}
              hint="Calendar months in range"
              icon={CalendarRange}
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
            <ChartCard
              title="Income vs expenses"
              description="Monthly totals across the selected range"
              height={300}
              action={
                <ChartLegend
                  items={[
                    { label: 'Income', color: INCOME_COLOR },
                    { label: 'Expenses', color: EXPENSE_COLOR },
                  ]}
                />
              }
            >
              <BarChart data={data.monthly} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barGap={4}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis
                  dataKey="month"
                  tickFormatter={(value) => formatMonth(String(value), 'short')}
                  {...AXIS_PROPS}
                />
                <YAxis
                  tickFormatter={(value) => formatMoney(Number(value), currency, { compact: true })}
                  width={54}
                  {...AXIS_PROPS}
                />
                <Tooltip
                  cursor={{ fill: 'var(--surface-2)' }}
                  content={
                    <ChartTooltip
                      currency={currency}
                      formatMoney={formatMoney}
                      labelFormatter={(label) => formatMonth(String(label))}
                    />
                  }
                />
                <Bar dataKey="incomeCents" name="Income" fill={INCOME_COLOR} radius={[5, 5, 0, 0]} maxBarSize={26} isAnimationActive={!reducedMotion} />
                <Bar dataKey="expenseCents" name="Expenses" fill={EXPENSE_COLOR} radius={[5, 5, 0, 0]} maxBarSize={26} isAnimationActive={!reducedMotion} />
              </BarChart>
            </ChartCard>

            <Card className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-ink">Spending by category</h3>
                  <p className="mt-0.5 text-[13px] text-muted">Where the expenses went</p>
                </div>
                <Badge tone="gold">{data.byCategory.length} {pluralize(data.byCategory.length, 'category', 'categories')}</Badge>
              </div>

              {data.byCategory.length === 0 ? (
                <div className="mt-4 flex-1">
                  <EmptyState icon={Wallet} title="No expenses recorded" description="This range has income only." compact />
                </div>
              ) : (
                <>
                  <div className="relative mt-2 h-[212px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <RechartsPieChart>
                        <Tooltip
                          content={<ChartTooltip currency={currency} formatMoney={formatMoney} />}
                        />
                        <Pie
                          data={donutData(data.byCategory)}
                          dataKey="amountCents"
                          nameKey="name"
                          innerRadius="64%"
                          outerRadius="90%"
                          paddingAngle={2}
                          stroke="none"
                          startAngle={90}
                          endAngle={-270}
                          isAnimationActive={!reducedMotion}
                        >
                          {donutData(data.byCategory).map((slice) => (
                            <Cell key={slice.name} fill={slice.color} />
                          ))}
                        </Pie>
                      </RechartsPieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <p className="font-display text-[23px] leading-none text-ink">
                        {formatMoney(data.totals.expenseCents, currency, { compact: true })}
                      </p>
                      <p className="mt-1.5 text-[9px] font-medium uppercase tracking-[0.16em] text-muted">
                        Total spent
                      </p>
                    </div>
                  </div>

                  <ul className="mt-2 space-y-2.5">
                    {data.byCategory.slice(0, 6).map((category) => (
                      <li key={category.name + String(category.categoryId)} className="flex items-center gap-2.5">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: category.color }}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-soft">{category.name}</span>
                        <span className="w-9 text-right text-[11.5px] text-muted">{category.percent}%</span>
                        <span className="w-[4.75rem] text-right text-[12.5px] font-medium text-ink">
                          {formatMoney(category.amountCents, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {data.byCategory.length > 6 ? (
                    <p className="mt-3 text-[11.5px] text-muted">
                      {data.byCategory.length - 6} more {pluralize(data.byCategory.length - 6, 'category', 'categories')} below in the breakdown.
                    </p>
                  ) : null}
                </>
              )}
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
            <ChartCard
              title="Monthly net"
              description="Income minus expenses for each month"
              height={230}
              action={
                <Badge tone={data.totals.netCents >= 0 ? 'positive' : 'negative'}>
                  {data.totals.netCents >= 0 ? 'Surplus' : 'Deficit'} {formatMoney(Math.abs(data.totals.netCents), currency)}
                </Badge>
              }
            >
              <BarChart data={data.monthly} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis
                  dataKey="month"
                  tickFormatter={(value) => formatMonth(String(value), 'short')}
                  {...AXIS_PROPS}
                />
                <YAxis
                  tickFormatter={(value) => formatMoney(Number(value), currency, { compact: true })}
                  width={54}
                  {...AXIS_PROPS}
                />
                <ReferenceLine y={0} stroke="var(--line-strong)" />
                <Tooltip
                  cursor={{ fill: 'var(--surface-2)' }}
                  content={
                    <ChartTooltip
                      currency={currency}
                      formatMoney={formatMoney}
                      labelFormatter={(label) => formatMonth(String(label))}
                    />
                  }
                />
                <Bar dataKey="netCents" name="Net" radius={[4, 4, 4, 4]} maxBarSize={26} isAnimationActive={!reducedMotion}>
                  {data.monthly.map((month) => (
                    <Cell
                      key={month.month}
                      fill={month.netCents >= 0 ? INCOME_COLOR : NEGATIVE_COLOR}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ChartCard>

            <Card className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-ink">Savings progress</h3>
                  <p className="mt-0.5 text-[13px] text-muted">All-time progress toward each goal</p>
                </div>
                {data.goals.length > 0 ? (
                  <Badge tone="gold">
                    {completedGoals}/{data.goals.length} complete
                  </Badge>
                ) : null}
              </div>

              {data.goals.length === 0 ? (
                <div className="mt-4 flex-1">
                  <EmptyState
                    icon={Target}
                    title="No savings goals yet"
                    description="Create a goal to track progress toward it."
                    action={
                      <Link to="/goals">
                        <Button size="sm" variant="secondary" icon={Plus}>
                          Create a goal
                        </Button>
                      </Link>
                    }
                    compact
                  />
                </div>
              ) : (
                <ul className="mt-1 max-h-[268px] space-y-4 overflow-y-auto pr-1">
                  {data.goals.map((goal) => (
                    <li key={goal.id}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: goal.color }}
                            aria-hidden
                          />
                          <span className="truncate text-[13px] font-medium text-ink">{goal.name}</span>
                        </span>
                        <span className="shrink-0 text-[12px] text-muted">
                          <span className="font-medium text-ink">{goal.percent}%</span> funded
                        </span>
                      </div>
                      <Progress value={goal.percent} tone={goal.percent >= 100 ? 'positive' : 'gold'} className="mt-2" />
                      <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-muted">
                        <span>
                          {formatMoney(goal.savedCents, currency)} of {formatMoney(goal.targetCents, currency)}
                        </span>
                        <span>
                          {goal.savedCents >= goal.targetCents
                            ? 'Completed'
                            : `${formatMoney(goal.targetCents - goal.savedCents, currency)} to go`}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-4 border-t border-line pt-3">
                <Link
                  to="/goals"
                  className="text-[12.5px] font-medium text-gold-dark hover:underline"
                >
                  Manage savings goals →
                </Link>
              </div>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader
              title="Monthly breakdown"
              description="Every month in the range, with the change in net savings"
              action={<Badge tone="neutral">{data.monthly.length} {pluralize(data.monthly.length, 'month')}</Badge>}
            />
            <TableShell>
              <thead>
                <tr>
                  <Th>Month</Th>
                  <Th className="text-right">Income</Th>
                  <Th className="text-right">Expenses</Th>
                  <Th className="text-right">Net</Th>
                  <Th className="text-right">Change</Th>
                </tr>
              </thead>
              <tbody>
                {data.monthly.map((month, index) => {
                  const previous = index > 0 ? data.monthly[index - 1] : null;
                  const change = previous ? changePercent(month.netCents, previous.netCents) : null;
                  return (
                    <tr key={month.month} className="transition-colors hover:bg-surface-2/50">
                      <Td className="font-medium text-ink">
                        {formatMonth(month.month, 'short')} {month.month.slice(0, 4)}
                      </Td>
                      <Td className="text-right text-ink-soft">{formatMoney(month.incomeCents, currency)}</Td>
                      <Td className="text-right text-ink-soft">{formatMoney(month.expenseCents, currency)}</Td>
                      <Td
                        className={cn(
                          'text-right font-medium',
                          month.netCents > 0 && 'text-positive',
                          month.netCents < 0 && 'text-negative',
                          month.netCents === 0 && 'text-muted',
                        )}
                      >
                        {formatMoney(month.netCents, currency)}
                      </Td>
                      <Td className="text-right">
                        {change === null ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[12px] font-medium',
                              change >= 0 ? 'text-positive' : 'text-negative',
                            )}
                          >
                            {change >= 0 ? (
                              <ArrowUpRight className="size-3.5" aria-hidden />
                            ) : (
                              <ArrowDownRight className="size-3.5" aria-hidden />
                            )}
                            {Math.abs(change).toFixed(1)}%
                          </span>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-surface-2/40">
                  <Td className="font-semibold text-ink">Total</Td>
                  <Td className="text-right font-semibold text-ink">
                    {formatMoney(data.totals.incomeCents, currency)}
                  </Td>
                  <Td className="text-right font-semibold text-ink">
                    {formatMoney(data.totals.expenseCents, currency)}
                  </Td>
                  <Td
                    className={cn(
                      'text-right font-semibold',
                      data.totals.netCents >= 0 ? 'text-positive' : 'text-negative',
                    )}
                  >
                    {formatMoney(data.totals.netCents, currency)}
                  </Td>
                  <Td />
                </tr>
              </tfoot>
            </TableShell>
            <p className="border-t border-line px-5 py-2.5 text-[11.5px] text-muted">
              Change compares net savings with the previous month. A dash means the earlier month had no net.
            </p>
          </Card>

          <p className="pb-2 text-center text-[11px] text-muted">
            Figures use transactions dated {formatDate(from, 'long')} to {formatDate(to, 'long')} ·{" "}
            {todayIso() === to ? 'updated live' : 'historical range'}
          </p>
        </div>
      )}
    </div>
  );
}
