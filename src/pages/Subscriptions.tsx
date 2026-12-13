import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  CalendarRange,
  Check,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { formatMoney, minorToInput, parseToMinor } from '../lib/currency';
import { formatDate, pluralize, relativeDay } from '../lib/format';
import { cn } from '../lib/cn';
import { useAsync } from '../lib/hooks';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CategoryDot,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Progress,
  SegmentedControl,
  Select,
  Skeleton,
  StatCard,
  Textarea,
} from '../components/ui';
import type { BillingInterval, Category, Subscription } from '../lib/types';

type SubscriptionsResponse = {
  items: Subscription[];
  totals: {
    monthlyCents: number;
    yearlyCents: number;
    activeCount: number;
    upcomingCount: number;
  };
};

type CategoriesResponse = { items: Category[] };
type StatusFilter = 'all' | 'active' | 'paused';

const INTERVAL_LABEL: Record<BillingInterval, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
];

function defaultNextDate(): string {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function monthAndDay(iso: string): { month: string; day: string } {
  const [, month, day] = iso.split('-').map(Number);
  const label = new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2000, (month || 1) - 1, 1)));
  return { month: label, day: String(day ?? '') };
}

function SubscriptionAvatar({ subscription }: { subscription: Subscription }) {
  const color = subscription.category?.color ?? '#C5A04B';
  const letter = subscription.name.trim().charAt(0).toUpperCase() || 'S';
  return (
    <span
      className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[14px] font-semibold"
      style={{ backgroundColor: `${color}1F`, color }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

/* -------------------------------- Summary -------------------------------- */

function SummarySkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index} className="p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-4 h-8 w-32" />
          <Skeleton className="mt-4 h-3 w-20" />
        </Card>
      ))}
    </div>
  );
}

function NextPaymentCard({
  subscription,
  currency,
}: {
  subscription: Subscription | null;
  currency: string;
}) {
  const overdue = subscription ? subscription.daysUntil < 0 : false;
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
          {overdue ? 'Overdue payment' : 'Next payment'}
        </p>
        <span className="flex size-8 items-center justify-center rounded-full bg-gold-soft text-gold-dark">
          <BellRing className="size-4" aria-hidden />
        </span>
      </div>
      {subscription ? (
        <>
          <p className="mt-3 truncate text-[19px] font-medium leading-tight text-ink">
            {subscription.name}
          </p>
          <p className={cn('mt-1 text-[13px]', overdue ? 'text-negative' : 'text-muted')}>
            {formatDate(subscription.nextBillingDate, 'medium')} ·{' '}
            {overdue
              ? `Overdue by ${Math.abs(subscription.daysUntil)} ${pluralize(Math.abs(subscription.daysUntil), 'day')}`
              : relativeDay(subscription.nextBillingDate)}
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
            <span className="rounded-full bg-gold-soft px-2.5 py-0.5 text-[12px] font-medium text-gold-dark">
              {formatMoney(subscription.amountCents, currency)}
            </span>
            <span className="text-[12px] text-muted">{INTERVAL_LABEL[subscription.billingInterval].toLowerCase()}</span>
          </div>
        </>
      ) : (
        <>
          <p className="mt-3 font-display text-[26px] leading-tight text-ink">All clear</p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">
            No active charge is due in the next 30 days.
          </p>
        </>
      )}
    </Card>
  );
}

/* --------------------------------- Modal --------------------------------- */

function SubscriptionModal({
  open,
  subscription,
  categories,
  currency,
  onClose,
  onSaved,
}: {
  open: boolean;
  subscription: Subscription | null;
  categories: Category[];
  currency: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [billingInterval, setBillingInterval] = useState<BillingInterval>('monthly');
  const [nextBillingDate, setNextBillingDate] = useState(defaultNextDate());
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<'active' | 'paused'>('active');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(subscription?.name ?? '');
    setAmount(subscription ? minorToInput(subscription.amountCents, currency) : '');
    setBillingInterval(subscription?.billingInterval ?? 'monthly');
    setNextBillingDate(subscription?.nextBillingDate ?? defaultNextDate());
    setCategoryId(subscription?.category?.id ?? '');
    setStatus(subscription?.status ?? 'active');
    setNotes(subscription?.notes ?? '');
    setErrors({});
    setSubmitting(false);
  }, [open, subscription, currency]);

  const expenseCategories = useMemo(() => {
    const list = categories.filter((category) => category.kind === 'expense');
    const current = subscription?.category;
    if (current && !list.some((category) => category.id === current.id)) {
      return [...list, current];
    }
    return list;
  }, [categories, subscription]);

  const submit = async () => {
    const nextErrors: Record<string, string> = {};
    if (name.trim().length < 2) nextErrors.name = 'Enter a name with at least 2 characters.';
    const amountCents = parseToMinor(amount, currency);
    if (amountCents === null || amountCents <= 0) {
      nextErrors.amountCents = 'Enter an amount greater than zero.';
    }
    if (!nextBillingDate) nextErrors.nextBillingDate = 'Choose the next billing date.';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        amountCents,
        billingInterval,
        nextBillingDate,
        categoryId: categoryId || null,
        status,
        notes: notes.trim() || null,
      };
      if (subscription) {
        await api.patch<{ subscription: Subscription }>(`/subscriptions/${subscription.id}`, payload);
      } else {
        await api.post<{ subscription: Subscription }>('/subscriptions', payload);
      }
      onSaved(subscription ? 'Subscription updated.' : 'Subscription added.');
    } catch (cause) {
      if (cause instanceof ApiError) {
        setErrors(cause.fields);
        toast.error(cause.message);
      } else {
        toast.error('Could not save this subscription. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={subscription ? 'Edit subscription' : 'Add subscription'}
      description={
        subscription
          ? 'Update the plan, amount or billing date.'
          : 'Track a recurring charge and what it costs each month.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} loading={submitting}>
            {subscription ? 'Save changes' : 'Add subscription'}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        noValidate
      >
        <Field label="Service name" htmlFor="sub-name" error={errors.name}>
          <Input
            id="sub-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Netflix, Spotify, gym…"
            invalid={Boolean(errors.name)}
            autoComplete="off"
            required
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" htmlFor="sub-amount" error={errors.amountCents}>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] text-muted">
                {currency}
              </span>
              <Input
                id="sub-amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                className="pl-12"
                invalid={Boolean(errors.amountCents)}
                required
              />
            </div>
          </Field>

          <Field label="Billing interval" htmlFor="sub-interval">
            <Select
              id="sub-interval"
              value={billingInterval}
              onChange={(event) => setBillingInterval(event.target.value as BillingInterval)}
            >
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
              <option value="weekly">Weekly</option>
            </Select>
          </Field>

          <Field label="Next billing date" htmlFor="sub-date" error={errors.nextBillingDate}>
            <Input
              id="sub-date"
              type="date"
              value={nextBillingDate}
              onChange={(event) => setNextBillingDate(event.target.value)}
              invalid={Boolean(errors.nextBillingDate)}
              required
            />
          </Field>

          <Field label="Category" htmlFor="sub-category" error={errors.categoryId}>
            <Select
              id="sub-category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">No category</option>
              {expenseCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label="Status" htmlFor="sub-status" hint="Paused plans stay listed but do not count in totals.">
          <Select
            id="sub-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as 'active' | 'paused')}
          >
            <option value="active">Active</option>
            <option value="paused">Paused</option>
          </Select>
        </Field>

        <Field label="Notes" htmlFor="sub-notes" error={errors.notes} hint="Optional. 300 characters or fewer.">
          <Textarea
            id="sub-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Shared family plan, annual renewal, cancellation date…"
            maxLength={300}
            rows={3}
          />
        </Field>
      </form>
    </Modal>
  );
}

/* --------------------------------- Page ---------------------------------- */

export default function SubscriptionsPage() {
  const { currency } = useAuth();
  const toast = useToast();

  const subscriptions = useAsync<SubscriptionsResponse>(
    (signal) => api.get<SubscriptionsResponse>('/subscriptions', signal),
    [],
  );
  const categoriesQuery = useAsync<CategoriesResponse>(
    (signal) => api.get<CategoriesResponse>('/categories', signal),
    [],
  );

  const [filter, setFilter] = useState<StatusFilter>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Subscription | null>(null);
  const [deleting, setDeleting] = useState<Subscription | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [advancingId, setAdvancingId] = useState<string | null>(null);

  const items = subscriptions.data?.items ?? [];
  const totals = subscriptions.data?.totals;

  const refresh = useCallback(async () => {
    try {
      const fresh = await api.get<SubscriptionsResponse>('/subscriptions');
      subscriptions.setData(fresh);
    } catch {
      // Keep the current list; the next action or reload retries.
    }
  }, [subscriptions.setData]);

  const active = useMemo(() => items.filter((item) => item.status === 'active'), [items]);
  const paused = useMemo(() => items.filter((item) => item.status === 'paused'), [items]);
  const upcoming = useMemo(
    () =>
      active
        .filter((item) => item.daysUntil <= 30)
        .sort((a, b) => a.daysUntil - b.daysUntil),
    [active],
  );
  const upcomingTotal = upcoming.reduce((sum, item) => sum + item.amountCents, 0);

  const visible = useMemo(() => {
    if (filter === 'active') return active;
    if (filter === 'paused') return paused;
    return items;
  }, [filter, items, active, paused]);

  const breakdown = useMemo(() => {
    const cycles: BillingInterval[] = ['monthly', 'yearly', 'weekly'];
    return cycles.map((cycle) => {
      const group = active.filter((item) => item.billingInterval === cycle);
      return {
        cycle,
        count: group.length,
        monthlyCents: group.reduce((sum, item) => sum + item.monthlyCostCents, 0),
      };
    });
  }, [active]);

  const breakdownTotal = breakdown.reduce((sum, row) => sum + row.monthlyCents, 0);
  const visibleBreakdown = breakdown.filter((row) => row.count > 0);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (subscription: Subscription) => {
    setEditing(subscription);
    setFormOpen(true);
  };

  const handleSaved = async (message: string) => {
    setFormOpen(false);
    setEditing(null);
    toast.success(message);
    await refresh();
  };

  const toggleStatus = async (subscription: Subscription) => {
    const nextStatus = subscription.status === 'active' ? 'paused' : 'active';
    setBusyId(subscription.id);
    try {
      await api.patch(`/subscriptions/${subscription.id}`, { status: nextStatus });
      toast.success(
        nextStatus === 'paused'
          ? `${subscription.name} is paused. It no longer counts in your totals.`
          : `${subscription.name} is active again.`,
      );
      await refresh();
    } catch (cause) {
      toast.error(cause instanceof ApiError ? cause.message : 'Could not update this subscription.');
    } finally {
      setBusyId(null);
    }
  };

  const markPaid = async (subscription: Subscription) => {
    setAdvancingId(subscription.id);
    try {
      const response = await api.post<{ subscription: Subscription }>(
        `/subscriptions/${subscription.id}/advance`,
      );
      toast.success(
        `${subscription.name} marked paid. Next charge ${formatDate(
          response.subscription.nextBillingDate,
          'medium',
        )}.`,
      );
      await refresh();
    } catch (cause) {
      toast.error(cause instanceof ApiError ? cause.message : 'Could not mark this plan paid.');
    } finally {
      setAdvancingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api.delete(`/subscriptions/${deleting.id}`);
      toast.success(`${deleting.name} was deleted.`, { sound: 'delete' });
      setDeleting(null);
      await refresh();
    } catch (cause) {
      toast.error(cause instanceof ApiError ? cause.message : 'Could not delete this subscription.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const loading = subscriptions.loading;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Recurring payments"
        title="Subscriptions"
        description="Every plan you pay for, what it costs you each month, and when the next charge lands."
        actions={
          <Button icon={Plus} onClick={openCreate}>
            Add subscription
          </Button>
        }
      />

      {loading ? (
        <SummarySkeleton />
      ) : subscriptions.error ? (
        <ErrorState message={subscriptions.error} onRetry={subscriptions.reload} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Monthly cost"
              value={formatMoney(totals?.monthlyCents ?? 0, currency)}
              icon={CalendarClock}
              hint={`${active.length} active ${pluralize(active.length, 'plan')}`}
            />
            <StatCard
              label="Yearly cost"
              value={formatMoney(totals?.yearlyCents ?? 0, currency)}
              icon={CalendarRange}
              hint="If every active plan renews"
            />
            <StatCard
              label="Active plans"
              value={String(totals?.activeCount ?? active.length)}
              icon={Repeat2}
              hint={paused.length > 0 ? `${paused.length} paused` : 'No paused plans'}
            />
            <NextPaymentCard subscription={upcoming[0] ?? null} currency={currency} />
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4 pt-5">
                <div>
                  <h2 className="text-[15px] font-semibold text-ink">All subscriptions</h2>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {items.length} {pluralize(items.length, 'plan')}
                    {paused.length > 0 ? ` · ${paused.length} paused` : ''}
                  </p>
                </div>
                <SegmentedControl
                  options={STATUS_FILTERS}
                  value={filter}
                  onChange={setFilter}
                  ariaLabel="Filter subscriptions"
                  size="sm"
                />
              </div>

              {subscriptions.error ? (
                <div className="px-5 pb-5">
                  <ErrorState message={subscriptions.error} onRetry={subscriptions.reload} />
                </div>
              ) : loading ? (
                <div className="space-y-4 px-5 pb-6">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div key={index} className="flex items-center gap-3">
                      <Skeleton className="size-10 rounded-xl" />
                      <div className="flex-1 space-y-2">
                        <Skeleton className="h-3 w-2/5" />
                        <Skeleton className="h-3 w-1/4" />
                      </div>
                      <Skeleton className="h-4 w-20" />
                    </div>
                  ))}
                </div>
              ) : visible.length === 0 ? (
                <div className="px-5 pb-6">
                  {items.length === 0 ? (
                    <EmptyState
                      icon={Repeat2}
                      title="No subscriptions yet"
                      description="Add Netflix, your gym, or that annual plan you always forget. Spendly adds it up for you."
                      action={
                        <Button icon={Plus} onClick={openCreate}>
                          Add your first subscription
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={Repeat2}
                      title={filter === 'paused' ? 'Nothing paused' : 'No active subscriptions'}
                      description={
                        filter === 'paused'
                          ? 'Plans you pause stay here, out of your totals.'
                          : 'All of your subscriptions are paused right now.'
                      }
                      action={
                        <Button variant="secondary" size="sm" onClick={() => setFilter('all')}>
                          Show all plans
                        </Button>
                      }
                      compact
                    />
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-line border-t border-line" role="list">
                  {visible.map((subscription) => {
                    const isPaused = subscription.status === 'paused';
                    const overdue = subscription.daysUntil < 0;
                    const soon = subscription.daysUntil >= 0 && subscription.daysUntil <= 3;
                    const busy = busyId === subscription.id || advancingId === subscription.id;
                    return (
                      <li
                        key={subscription.id}
                        className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-surface-2/40 sm:flex-row sm:items-center sm:gap-4"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <SubscriptionAvatar subscription={subscription} />
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-medium text-ink">
                              {subscription.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted">
                              {subscription.category ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <CategoryDot color={subscription.category.color} />
                                  {subscription.category.name}
                                </span>
                              ) : (
                                <span>Uncategorised</span>
                              )}
                              <span aria-hidden>·</span>
                              <span>{INTERVAL_LABEL[subscription.billingInterval]}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line/60 pt-3 sm:border-0 sm:pt-0">
                          <div className="min-w-[4.5rem] text-left sm:text-right">
                            <p className="text-[13px] font-medium text-ink">
                              {formatMoney(subscription.amountCents, currency)}
                            </p>
                            <p className="text-[11px] text-muted">
                              {formatMoney(subscription.monthlyCostCents, currency)}/mo
                            </p>
                          </div>

                          <div className="min-w-[6.5rem]">
                            <p className="text-[12px] text-ink-soft">
                              {formatDate(subscription.nextBillingDate, 'short')}
                            </p>
                            <p
                              className={cn(
                                'text-[11px]',
                                overdue ? 'text-negative' : soon ? 'text-warning' : 'text-muted',
                              )}
                            >
                              {overdue ? 'Overdue' : relativeDay(subscription.nextBillingDate)}
                            </p>
                          </div>

                          <Badge tone={isPaused ? 'neutral' : 'positive'}>
                            {isPaused ? 'Paused' : 'Active'}
                          </Badge>

                          <div className="ml-auto flex items-center gap-0.5 sm:ml-0">
                            <button
                              type="button"
                              onClick={() => void toggleStatus(subscription)}
                              disabled={busy}
                              aria-label={
                                isPaused
                                  ? `Resume ${subscription.name}`
                                  : `Pause ${subscription.name}`
                              }
                              title={isPaused ? 'Resume' : 'Pause'}
                              className="rounded-lg p-2 text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                            >
                              {isPaused ? <Play className="size-4" /> : <Pause className="size-4" />}
                            </button>
                            {!isPaused ? (
                              <button
                                type="button"
                                onClick={() => void markPaid(subscription)}
                                disabled={busy}
                                aria-label={`Mark ${subscription.name} paid`}
                                title="Mark paid"
                                className="rounded-lg p-2 text-muted transition-colors hover:bg-gold-soft hover:text-gold-dark disabled:opacity-40"
                              >
                                <Check className="size-4" />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => openEdit(subscription)}
                              aria-label={`Edit ${subscription.name}`}
                              title="Edit"
                              className="rounded-lg p-2 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                            >
                              <Pencil className="size-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(subscription)}
                              aria-label={`Delete ${subscription.name}`}
                              title="Delete"
                              className="rounded-lg p-2 text-muted transition-colors hover:bg-negative-soft hover:text-negative"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <div className="space-y-5">
              <Card className="overflow-hidden">
                <CardHeader
                  title="Due soon or overdue"
                  description="Active charges in the next 30 days, plus any overdue."
                  action={<Badge tone="gold">{upcoming.length}</Badge>}
                />
                {loading ? (
                  <div className="space-y-3 px-5 pb-5">
                    {Array.from({ length: 3 }).map((_, index) => (
                      <div key={index} className="flex items-center gap-3">
                        <Skeleton className="size-10 rounded-lg" />
                        <div className="flex-1 space-y-2">
                          <Skeleton className="h-3 w-2/5" />
                          <Skeleton className="h-3 w-1/4" />
                        </div>
                        <Skeleton className="h-4 w-14" />
                      </div>
                    ))}
                  </div>
                ) : upcoming.length === 0 ? (
                  <div className="px-5 pb-5">
                    <EmptyState
                      icon={BellRing}
                      title="Nothing due soon"
                      description="No active charge is due soon or overdue."
                      compact
                    />
                  </div>
                ) : (
                  <>
                    <ul className="divide-y divide-line border-t border-line" role="list">
                      {upcoming.slice(0, 5).map((subscription) => {
                        const label = monthAndDay(subscription.nextBillingDate);
                        const overdue = subscription.daysUntil < 0;
                        return (
                          <li key={subscription.id} className="flex items-center gap-3 px-4 py-3">
                            <div className="flex size-10 shrink-0 flex-col items-center justify-center rounded-lg border border-line bg-surface-2/60">
                              <span className="text-[9px] font-medium uppercase tracking-[0.08em] text-muted">
                                {label.month}
                              </span>
                              <span className="text-[13px] font-semibold leading-none text-ink">
                                {label.day}
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-medium text-ink">
                                {subscription.name}
                              </p>
                              <p className={cn('text-[11.5px]', overdue ? 'text-negative' : 'text-muted')}>
                                {overdue ? 'Overdue' : relativeDay(subscription.nextBillingDate)}
                              </p>
                            </div>
                            <span className="text-[13px] font-medium text-ink">
                              {formatMoney(subscription.amountCents, currency)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="flex items-center justify-between border-t border-line bg-surface-2/30 px-4 py-3 text-[12px]">
                      <span className="text-muted">Total due</span>
                      <span className="font-medium text-ink">{formatMoney(upcomingTotal, currency)}</span>
                    </div>
                  </>
                )}
              </Card>

              <Card>
                <CardHeader
                  title="Billing cycles"
                  description="How your active monthly cost splits by cycle."
                />
                <div className="space-y-4 px-5 pb-5">
                  {loading ? (
                    <div className="space-y-3">
                      <Skeleton className="h-3 w-full" />
                      <Skeleton className="h-3 w-3/4" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  ) : breakdownTotal === 0 ? (
                    <p className="text-[13px] text-muted">
                      Add an active subscription to see the split.
                    </p>
                  ) : (
                    visibleBreakdown.map((row) => {
                      const percent = Math.round((row.monthlyCents / breakdownTotal) * 100);
                      return (
                        <div key={row.cycle}>
                          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12.5px]">
                            <span className="font-medium text-ink">{INTERVAL_LABEL[row.cycle]}</span>
                            <span className="text-muted">
                              {row.count} {pluralize(row.count, 'plan')} ·{' '}
                              <span className="text-ink">{formatMoney(row.monthlyCents, currency)}</span>/mo
                            </span>
                          </div>
                          <Progress value={percent} />
                        </div>
                      );
                    })
                  )}
                  {!loading && breakdownTotal > 0 ? (
                    <p className="border-t border-line pt-3 text-[11.5px] leading-relaxed text-muted">
                      Monthly equivalents are normalised: weekly × 52 ÷ 12, yearly ÷ 12.
                    </p>
                  ) : null}
                </div>
              </Card>
            </div>
          </div>
        </>
      )}

      <SubscriptionModal
        open={formOpen}
        subscription={editing}
        categories={categoriesQuery.data?.items ?? []}
        currency={currency}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        title={deleting ? `Delete ${deleting.name}?` : 'Delete subscription?'}
        description="This removes the plan and its cost from your totals. Past transactions that came from it stay in your records."
        confirmLabel="Delete subscription"
        loading={deleteBusy}
      />
    </div>
  );
}

