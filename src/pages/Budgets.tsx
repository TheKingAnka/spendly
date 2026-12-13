import { useMemo, useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip as RechartsTooltip, XAxis, YAxis } from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CategoryDot,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  MonthPicker,
  PageHeader,
  Progress,
  Select,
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
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { formatMoney, minorToInput, parseToMinor } from '../lib/currency';
import { currentMonth, formatMonth } from '../lib/format';
import { useReducedMotion } from '../lib/preferences';
import { useAsync } from '../lib/hooks';
import type { Budget, Category } from '../lib/types';
import { cn } from '../lib/cn';

type BudgetsResponse = {
  month: string;
  items: Budget[];
  totals: { limitCents: number; spentCents: number; remainingCents: number };
};

type HistoryResponse = {
  items: Array<{ month: string; limitCents: number; spentCents: number }>;
};

type CategoriesResponse = { items: Category[] };

const STATUS_META: Record<
  Budget['status'],
  {
    label: string;
    tone: 'positive' | 'warning' | 'negative';
    progress: 'gold' | 'warning' | 'negative';
    text: string;
  }
> = {
  ok: { label: 'On track', tone: 'positive', progress: 'gold', text: 'text-muted' },
  warning: {
    label: 'Close to limit',
    tone: 'warning',
    progress: 'warning',
    text: 'text-warning',
  },
  over: { label: 'Over limit', tone: 'negative', progress: 'negative', text: 'text-negative' },
};

const SORT_RANK: Record<Budget['status'], number> = { over: 0, warning: 1, ok: 2 };

function BudgetCard({
  budget,
  currency,
  onEdit,
  onDelete,
}: {
  budget: Budget;
  currency: string;
  onEdit: (budget: Budget) => void;
  onDelete: (budget: Budget) => void;
}) {
  const meta = STATUS_META[budget.status];
  const overBy = budget.spentCents - budget.limitCents;

  return (
    <Card className="group p-5 transition-colors duration-200 hover:border-line-strong">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: `${budget.category.color}1f` }}
          >
            <CategoryDot color={budget.category.color} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold text-ink">{budget.category.name}</p>
            <p className="mt-0.5 text-[12px] text-muted">
              {formatMoney(budget.spentCents, currency)} of{' '}
              {formatMoney(budget.limitCents, currency)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onEdit(budget)}
            aria-label={`Edit ${budget.category.name} budget`}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <Pencil className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onDelete(budget)}
            aria-label={`Delete ${budget.category.name} budget`}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-negative-soft hover:text-negative"
          >
            <Trash2 className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px]">
          <span className={cn('font-medium', budget.status === 'ok' ? 'text-ink-soft' : meta.text)}>
            {budget.percent}% used
          </span>
          <span className={cn(budget.remainingCents < 0 ? 'text-negative' : 'text-muted')}>
            {budget.remainingCents >= 0
              ? `${formatMoney(budget.remainingCents, currency)} left`
              : `Over by ${formatMoney(overBy, currency)}`}
          </span>
        </div>
        <Progress value={budget.percent} tone={meta.progress} />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <p className={cn('text-[12px] leading-snug', meta.text)}>
          {budget.status === 'over'
            ? `You are ${formatMoney(overBy, currency)} over this limit.`
            : budget.status === 'warning'
              ? 'You are close to this limit.'
              : 'Spending is within plan.'}
        </p>
        <Badge tone={meta.tone} className="shrink-0">
          {meta.label}
        </Badge>
      </div>
    </Card>
  );
}

function BudgetCardsSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index} className="p-5">
          <div className="flex items-center gap-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <Skeleton className="mt-5 h-1.5 w-full" />
          <Skeleton className="mt-3 h-3 w-2/3" />
        </Card>
      ))}
    </div>
  );
}

export default function BudgetsPage() {
  const { currency } = useAuth();
  const toast = useToast();
  const reducedMotion = useReducedMotion();

  const [month, setMonth] = useState(currentMonth());
  const [version, setVersion] = useState(0);

  const budgets = useAsync(
    (signal) => api.get<BudgetsResponse>(`/budgets?month=${month}`, signal),
    [month, version],
  );
  const categories = useAsync((signal) => api.get<CategoriesResponse>('/categories', signal), [version]);
  const history = useAsync(
    (signal) => api.get<HistoryResponse>('/budgets/history?months=6', signal),
    [version],
  );

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [formCategoryId, setFormCategoryId] = useState('');
  const [limitInput, setLimitInput] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Budget | null>(null);
  const [deleting, setDeleting] = useState(false);

  const view = budgets.data && budgets.data.month === month ? budgets.data : null;
  const items = view?.items ?? [];

  const sortedItems = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          SORT_RANK[a.status] - SORT_RANK[b.status] ||
          a.category.name.localeCompare(b.category.name),
      ),
    [items],
  );

  const overCount = items.filter((budget) => budget.status === 'over').length;
  const warningCount = items.filter((budget) => budget.status === 'warning').length;

  const usedCategoryIds = useMemo(
    () => new Set(items.map((budget) => budget.category.id)),
    [items],
  );
  const expenseCategories = useMemo(
    () => (categories.data?.items ?? []).filter((category) => category.kind === 'expense'),
    [categories.data],
  );
  const availableCategories = useMemo(
    () => expenseCategories.filter((category) => !usedCategoryIds.has(category.id)),
    [expenseCategories, usedCategoryIds],
  );

  const chartData = history.data?.items ?? [];
  const chartEmpty = chartData.every((entry) => entry.limitCents === 0 && entry.spentCents === 0);

  const previewMinor = parseToMinor(limitInput, currency);
  const selectedCategoryName = editing
    ? editing.category.name
    : availableCategories.find((category) => category.id === formCategoryId)?.name;

  const spentPercent =
    view && view.totals.limitCents > 0
      ? Math.round((view.totals.spentCents / view.totals.limitCents) * 100)
      : 0;

  const changeMonth = (next: string) => {
    setMonth(next);
    setFormOpen(false);
    setEditing(null);
  };

  const openCreate = () => {
    setEditing(null);
    setFormCategoryId('');
    setLimitInput('');
    setFormErrors({});
    setFormMessage(null);
    setFormOpen(true);
  };

  const openEdit = (budget: Budget) => {
    setEditing(budget);
    setFormCategoryId(budget.category.id);
    setLimitInput(minorToInput(budget.limitCents, currency));
    setFormErrors({});
    setFormMessage(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    if (saving) return;
    setFormOpen(false);
    setEditing(null);
    setFormErrors({});
    setFormMessage(null);
  };

  const submitForm = async (event: FormEvent) => {
    event.preventDefault();
    setFormMessage(null);

    const errors: Record<string, string> = {};
    if (!editing && !formCategoryId) errors.categoryId = 'Choose a category.';
    if (previewMinor === null || previewMinor <= 0) {
      errors.limitCents = 'Enter a limit greater than zero.';
    }
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setSaving(true);
    setFormErrors({});
    try {
      if (editing) {
        await api.patch(`/budgets/${editing.id}`, { limitCents: previewMinor });
        toast.success(`${editing.category.name} budget updated.`);
      } else {
        await api.post('/budgets', {
          month,
          categoryId: formCategoryId,
          limitCents: previewMinor,
        });
        toast.success('Budget created.');
      }
      setFormOpen(false);
      setEditing(null);
      setVersion((value) => value + 1);
    } catch (cause) {
      if (cause instanceof ApiError) {
        setFormErrors(cause.fields);
        setFormMessage(cause.message);
      } else {
        setFormMessage('Could not save this budget. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/budgets/${deleteTarget.id}`);
      toast.success(`${deleteTarget.category.name} budget deleted.`, { sound: 'delete' });
      setDeleteTarget(null);
      setVersion((value) => value + 1);
    } catch (cause) {
      toast.error(cause instanceof ApiError ? cause.message : 'Could not delete this budget.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Planning"
        title="Budgets"
        description="Set a monthly ceiling for each category and see how much is left before the month ends."
        actions={
          <>
            {month !== currentMonth() ? (
              <Button variant="ghost" size="md" onClick={() => changeMonth(currentMonth())}>
                This month
              </Button>
            ) : null}
            <MonthPicker value={month} onChange={changeMonth} />
            <Button icon={Plus} onClick={openCreate}>
              Create budget
            </Button>
          </>
        }
      />

      {overCount > 0 && view ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-negative/25 bg-negative-soft px-4 py-3 text-[13px] text-negative"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <span className="font-semibold">
              {overCount} {overCount === 1 ? 'category is' : 'categories are'} over the limit
            </span>{' '}
            for {formatMonth(month)}. Review the cards marked “Over limit”.
          </p>
        </div>
      ) : null}

      {budgets.error && !view ? (
        <Card className="p-5">
          <ErrorState message={budgets.error} onRetry={budgets.reload} />
        </Card>
      ) : !view ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Card key={index} className="p-5">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="mt-4 h-7 w-2/3" />
              <Skeleton className="mt-3 h-3 w-1/2" />
            </Card>
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total budgeted"
              value={formatMoney(view.totals.limitCents, currency)}
              hint={`${items.length} ${items.length === 1 ? 'category' : 'categories'} this month`}
              icon={Wallet}
            />
            <StatCard
              label="Spent"
              value={formatMoney(view.totals.spentCents, currency)}
              hint={view.totals.limitCents > 0 ? `${spentPercent}% of your plan` : 'No limit set yet'}
              icon={ArrowDownRight}
            />
            <StatCard
              label="Remaining"
              value={
                <span className={view.totals.remainingCents < 0 ? 'text-negative' : undefined}>
                  {formatMoney(view.totals.remainingCents, currency)}
                </span>
              }
              hint={view.totals.remainingCents < 0 ? 'Over the monthly plan' : 'Left to spend'}
              icon={PiggyBank}
            />
            <StatCard
              label="Need attention"
              value={String(overCount + warningCount)}
              hint={
                overCount + warningCount === 0
                  ? 'Every budget is comfortable'
                  : `${overCount} over · ${warningCount} close to the limit`
              }
              icon={AlertTriangle}
            />
          </div>

          <ChartCard
            title="Budget vs spending"
            description="Last six months, limited to categories that have a budget."
            height={260}
            loading={history.loading && !history.data}
            error={history.error ?? undefined}
            onRetry={history.reload}
            empty={chartEmpty}
            emptyLabel="Create a budget this month to start the comparison."
            emptyIcon={Wallet}
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ChartLegend
                  items={[
                    { label: 'Budget', color: '#C5A04B' },
                    { label: 'Spent', color: '#5F6B7A' },
                  ]}
                />
                <p className="text-[11.5px] text-muted">Totals across budgeted categories</p>
              </div>
            }
          >
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis
                dataKey="month"
                {...AXIS_PROPS}
                tickFormatter={(value: string) => formatMonth(value, 'short')}
              />
              <YAxis
                width={54}
                {...AXIS_PROPS}
                tickFormatter={(value: number) => formatMoney(value, currency, { compact: true })}
              />
              <RechartsTooltip
                cursor={{ fill: 'var(--surface-2)', opacity: 0.6 }}
                content={
                  <ChartTooltip
                    currency={currency}
                    formatMoney={formatMoney}
                    labelFormatter={(label) => formatMonth(String(label))}
                  />
                }
              />
              <Bar dataKey="limitCents" name="Budget" fill="#C5A04B" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={!reducedMotion} />
              <Bar dataKey="spentCents" name="Spent" fill="#5F6B7A" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={!reducedMotion} />
            </BarChart>
          </ChartCard>

          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Category budgets</h2>
                <p className="mt-0.5 text-[13px] text-muted">
                  {formatMonth(month)} · {items.length}{' '}
                  {items.length === 1 ? 'budget' : 'budgets'}
                </p>
              </div>
              <Button variant="secondary" size="sm" icon={Plus} onClick={openCreate}>
                Add category budget
              </Button>
            </div>

            {budgets.loading && items.length === 0 ? (
              <BudgetCardsSkeleton />
            ) : items.length === 0 ? (
              <Card className="p-5">
                <EmptyState
                  icon={Wallet}
                  title={`No budgets for ${formatMonth(month)}`}
                  description="Pick a category and set a monthly ceiling. Spendly will track the spending and warn you before you go past it."
                  action={
                    <Button icon={Plus} onClick={openCreate}>
                      Create your first budget
                    </Button>
                  }
                />
              </Card>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {sortedItems.map((budget) => (
                  <BudgetCard
                    key={budget.id}
                    budget={budget}
                    currency={currency}
                    onEdit={openEdit}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editing ? 'Edit budget' : 'Create a budget'}
        description={
          editing
            ? `Adjust the monthly limit for ${editing.category.name}.`
            : `Set a ceiling for ${formatMonth(month)}.`
        }
        footer={
          <>
            <Button variant="ghost" onClick={closeForm} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="budget-form" loading={saving}>
              {editing ? 'Save changes' : 'Create budget'}
            </Button>
          </>
        }
      >
        <form id="budget-form" onSubmit={submitForm} className="space-y-4" noValidate>
          {formMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-negative/25 bg-negative-soft px-3 py-2.5 text-[12.5px] text-negative"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{formMessage}</span>
            </div>
          ) : null}

          {editing ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-2/50 px-3.5 py-3">
              <CategoryDot color={editing.category.color} />
              <span className="text-[13.5px] font-medium text-ink">{editing.category.name}</span>
              <span className="ml-auto text-[12px] text-muted">
                {formatMoney(editing.spentCents, currency)} spent
              </span>
            </div>
          ) : (
            <Field
              label="Category"
              htmlFor="budget-category"
              error={formErrors.categoryId}
              hint={
                categories.loading
                  ? 'Loading your categories…'
                  : availableCategories.length === 0
                    ? 'Every expense category already has a budget this month.'
                    : undefined
              }
            >
              <Select
                id="budget-category"
                value={formCategoryId}
                onChange={(event) => setFormCategoryId(event.target.value)}
                invalid={Boolean(formErrors.categoryId)}
                disabled={categories.loading || availableCategories.length === 0}
              >
                <option value="">Choose a category</option>
                {availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <Field
            label="Monthly limit"
            htmlFor="budget-limit"
            error={formErrors.limitCents}
            hint={
              previewMinor !== null && previewMinor > 0
                ? `${formatMoney(previewMinor, currency)}${
                    selectedCategoryName ? ` for ${selectedCategoryName}` : ''
                  } per month`
                : `Amount in ${currency}.`
            }
          >
            <Input
              id="budget-limit"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={limitInput}
              onChange={(event) => setLimitInput(event.target.value)}
              invalid={Boolean(formErrors.limitCents)}
            />
          </Field>

          {!editing && !categories.loading && categories.data && expenseCategories.length === 0 ? (
            <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-[12.5px] leading-relaxed text-muted">
              You have no expense categories yet. Add one from the Transactions page, then come back
              to set a budget.
            </p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => (deleting ? undefined : setDeleteTarget(null))}
        onConfirm={confirmDelete}
        title="Delete this budget?"
        description={
          deleteTarget
            ? `The ${deleteTarget.category.name} budget for ${formatMonth(month)} will be removed. Its transactions stay untouched.`
            : ''
        }
        confirmLabel="Delete budget"
        loading={deleting}
      />
    </div>
  );
}
