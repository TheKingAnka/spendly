import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BadgeCheck,
  CalendarDays,
  Check,
  Coins,
  History,
  MoreHorizontal,
  Pencil,
  PiggyBank,
  Plus,
  Target,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { cn } from '../lib/cn';
import { formatMoney, getCurrency, minorToInput, parseToMinor } from '../lib/currency';
import { daysUntil, formatDate, pluralize, todayIso } from '../lib/format';
import { useAsync } from '../lib/hooks';
import type { Goal, GoalContribution } from '../lib/types';
import {
  AnimatedMoney,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Progress,
  SectionHeader,
  Skeleton,
  StatCard,
} from '../components/ui';
import { CoinBurst } from '../components/effects/CoinBurst';
import { playSound } from '../lib/sound';

const COLOR_CHOICES = [
  { value: '#C5A04B', label: 'Gold' },
  { value: '#7F9C6F', label: 'Sage' },
  { value: '#7B93B8', label: 'Slate' },
  { value: '#A67C9B', label: 'Plum' },
  { value: '#C98C5A', label: 'Terracotta' },
];

const PRESET_AMOUNTS = [25, 50, 100, 250];

type GoalFormState = {
  name: string;
  target: string;
  deadline: string;
  color: string;
};

const EMPTY_FORM: GoalFormState = {
  name: '',
  target: '',
  deadline: '',
  color: COLOR_CHOICES[0].value,
};

function deadlineInfo(goal: Goal): { text: string; tone: 'neutral' | 'warning' | 'negative' } | null {
  if (!goal.deadline) return null;
  const days = daysUntil(goal.deadline);
  if (days < 0) {
    const overdue = Math.abs(days);
    return { text: `${overdue} ${pluralize(overdue, 'day')} overdue`, tone: 'negative' };
  }
  if (days === 0) return { text: 'Due today', tone: 'warning' };
  if (days === 1) return { text: '1 day left', tone: 'warning' };
  return { text: `${days} days left`, tone: days <= 30 ? 'warning' : 'neutral' };
}

function GoalMenu({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Goal actions"
        aria-expanded={open}
        aria-haspopup="menu"
        className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
      >
        <MoreHorizontal className="size-4" />
      </button>
      {open ? (
        <div
          role="menu"
          className="animate-rise absolute right-0 top-9 z-20 w-40 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-float"
        >
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <Pencil className="size-3.5" aria-hidden />
            Edit goal
          </button>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-negative transition-colors hover:bg-negative-soft"
          >
            <Trash2 className="size-3.5" aria-hidden />
            Delete goal
          </button>
        </div>
      ) : null}
    </div>
  );
}

function GoalCard({
  goal,
  currency,
  onAdd,
  onHistory,
  onEdit,
  onDelete,
}: {
  goal: Goal;
  currency: string;
  onAdd: () => void;
  onHistory: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const completed = Boolean(goal.completedAt);
  const deadline = deadlineInfo(goal);

  return (
    <Card className="relative flex flex-col p-5 transition-shadow duration-300 hover:shadow-float">
      <span
        className="absolute left-0 top-5 h-8 w-[3px] rounded-r-full"
        style={{ backgroundColor: goal.color }}
        aria-hidden
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: `${goal.color}1f`, color: goal.color }}
          >
            {completed ? (
              <Check className="size-5" strokeWidth={2.5} aria-hidden />
            ) : (
              <Target className="size-5" aria-hidden />
            )}
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-[14.5px] font-semibold text-ink" title={goal.name}>
              {goal.name}
            </h3>
            <p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted">
              <CalendarDays className="size-3" aria-hidden />
              {goal.deadline ? `Due ${formatDate(goal.deadline, 'medium')}` : 'No deadline'}
            </p>
          </div>
        </div>
        <GoalMenu onEdit={onEdit} onDelete={onDelete} />
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="font-display text-[28px] leading-none text-ink">
            {formatMoney(goal.savedCents, currency)}
          </span>
          <span className="text-[12px] text-muted">of {formatMoney(goal.targetCents, currency)}</span>
        </div>

        <Progress
          value={goal.percent}
          color={goal.color}
          label={`${goal.name} progress`}
          className="mt-3"
        />

        <div className="mt-2 flex items-center justify-between gap-2 text-[12px]">
          <span className="font-medium text-ink-soft">{goal.percent}% saved</span>
          <span className="text-muted">
            {completed ? 'Target reached' : `${formatMoney(goal.remainingCents, currency)} to go`}
          </span>
        </div>
      </div>

      <div className="mt-3 flex min-h-[22px] flex-wrap items-center gap-1.5">
        {completed ? (
          <Badge tone="positive">
            <BadgeCheck className="size-3" aria-hidden />
            Completed {goal.completedAt ? formatDate(goal.completedAt, 'short') : ''}
          </Badge>
        ) : deadline ? (
          <Badge tone={deadline.tone}>{deadline.text}</Badge>
        ) : (
          <span className="text-[11.5px] text-muted">Add money when it suits you.</span>
        )}
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-line pt-3.5">
        <Button size="sm" variant="soft" icon={Plus} className="flex-1" onClick={onAdd}>
          Add money
        </Button>
        <Button size="sm" variant="ghost" icon={History} onClick={onHistory}>
          History
        </Button>
      </div>
    </Card>
  );
}

function GoalsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <Card key={key} className="p-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-4 h-7 w-32" />
            <Skeleton className="mt-4 h-2 w-full" />
          </Card>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <Card key={key} className="p-5">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
            <Skeleton className="mt-5 h-7 w-1/2" />
            <Skeleton className="mt-4 h-2 w-full" />
            <Skeleton className="mt-4 h-9 w-full rounded-xl" />
          </Card>
        ))}
      </div>
    </div>
  );
}

export default function GoalsPage() {
  const { currency } = useAuth();
  const toast = useToast();
  const goalsState = useAsync(
    (signal) => api.get<{ items: Goal[] }>('/goals', signal),
    [],
  );

  const items = goalsState.data?.items ?? [];
  const activeGoals = items.filter((goal) => !goal.completedAt);
  const completedGoals = items.filter((goal) => goal.completedAt);
  const totalSaved = items.reduce((sum, goal) => sum + goal.savedCents, 0);
  const totalTarget = items.reduce((sum, goal) => sum + goal.targetCents, 0);
  const combinedPercent = totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;
  const symbol = getCurrency(currency).symbol;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [form, setForm] = useState<GoalFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [moneyGoal, setMoneyGoal] = useState<Goal | null>(null);
  const [amount, setAmount] = useState('');
  const [moneyDate, setMoneyDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [moneyError, setMoneyError] = useState<string | null>(null);
  const [moneyDateError, setMoneyDateError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [historyGoal, setHistoryGoal] = useState<Goal | null>(null);
  const [historyItems, setHistoryItems] = useState<GoalContribution[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<GoalContribution | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Goal | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [celebration, setCelebration] = useState(0);

  const historyRequest = useRef(0);
  const loadHistory = useCallback(async (goalId: string) => {
    const requestId = historyRequest.current + 1;
    historyRequest.current = requestId;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = await api.get<{ items: GoalContribution[] }>(`/goals/${goalId}/contributions`);
      if (requestId === historyRequest.current) setHistoryItems(response.items);
    } catch (cause) {
      if (requestId === historyRequest.current) {
        setHistoryError(cause instanceof ApiError ? cause.message : 'Could not load contributions.');
      }
    } finally {
      if (requestId === historyRequest.current) setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!historyGoal) {
      // Invalidate any request for a dialog the user already left.
      historyRequest.current += 1;
      setHistoryItems([]);
      setHistoryLoading(false);
      setHistoryError(null);
      return;
    }
    void loadHistory(historyGoal.id);
  }, [historyGoal, loadHistory]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormOpen(true);
  };

  const openEdit = (goal: Goal) => {
    setEditing(goal);
    setForm({
      name: goal.name,
      target: minorToInput(goal.targetCents, currency),
      deadline: goal.deadline ?? '',
      color: goal.color,
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  const startAddMoney = (goal: Goal) => {
    setHistoryGoal(null);
    setMoneyGoal(goal);
    setAmount('');
    setNote('');
    setMoneyDate(todayIso());
    setMoneyError(null);
    setMoneyDateError(null);
  };

  const closeAddMoney = () => {
    setMoneyGoal(null);
    setAmount('');
    setNote('');
    setMoneyError(null);
    setMoneyDateError(null);
  };

  const submitGoal = async (event: FormEvent) => {
    event.preventDefault();
    const targetCents = parseToMinor(form.target, currency);
    const nextErrors: Record<string, string> = {};
    if (form.name.trim().length < 2) nextErrors.name = 'Give your goal a name (at least 2 characters).';
    if (targetCents === null || targetCents <= 0) {
      nextErrors.targetCents = 'Enter a target amount greater than zero.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }

    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        targetCents,
        deadline: form.deadline || null,
        color: form.color,
      };
      if (editing) {
        const response = await api.patch<{ goal: Goal }>(`/goals/${editing.id}`, body);
        const completedNow = !editing.completedAt && Boolean(response.goal.completedAt);
        toast.success('Goal updated.', completedNow ? { sound: false } : undefined);
        if (completedNow) {
          setCelebration((count) => count + 1);
          playSound('celebrate');
        }
      } else {
        await api.post('/goals', body);
        toast.success('Goal created. Add money whenever you like.');
      }
      closeForm();
      goalsState.reload();
    } catch (cause) {
      if (cause instanceof ApiError) {
        setFormErrors(cause.fields);
        if (Object.keys(cause.fields).length === 0) toast.error(cause.message);
      } else {
        toast.error('Could not save your goal. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const submitContribution = async (event: FormEvent) => {
    event.preventDefault();
    if (!moneyGoal) return;
    setMoneyError(null);
    setMoneyDateError(null);
    const today = todayIso();
    if (!moneyDate) {
      setMoneyDateError('Choose a date.');
      return;
    }
    if (moneyDate > today) {
      setMoneyDateError('Choose today or an earlier date.');
      return;
    }
    const cents = parseToMinor(amount, currency);
    if (cents === null || cents <= 0) {
      setMoneyError('Enter an amount greater than zero.');
      return;
    }
    setAdding(true);
    try {
      const wasComplete = Boolean(moneyGoal.completedAt);
      const response = await api.post<{ goal: Goal }>(`/goals/${moneyGoal.id}/contributions`, {
        amountCents: cents,
        date: moneyDate,
        note: note.trim() || null,
      });
      if (!wasComplete && response.goal.completedAt) {
        setCelebration((count) => count + 1);
        playSound('celebrate');
        toast.success(`${moneyGoal.name} is fully funded.`, { sound: false });
      } else {
        playSound('coin');
        toast.success(`${formatMoney(cents, currency)} added to ${moneyGoal.name}.`, {
          sound: false,
        });
      }
      closeAddMoney();
      goalsState.reload();
    } catch (cause) {
      if (cause instanceof ApiError && Object.keys(cause.fields).length > 0) {
        setMoneyDateError(cause.fields.date ?? null);
        setMoneyError(
          cause.fields.amountCents ?? cause.fields.note ?? (cause.fields.date ? null : cause.message),
        );
      } else {
        setMoneyError(cause instanceof ApiError ? cause.message : 'Could not add this contribution.');
      }
    } finally {
      setAdding(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/goals/${deleteTarget.id}`);
      if (historyGoal?.id === deleteTarget.id) setHistoryGoal(null);
      toast.success('Goal deleted.', { sound: 'delete' });
      setDeleteTarget(null);
      goalsState.reload();
    } catch (cause) {
      toast.error(cause instanceof ApiError ? cause.message : 'Could not delete this goal.');
    } finally {
      setDeleting(false);
    }
  };

  const confirmRemoveContribution = async () => {
    if (!removing || !historyGoal) return;
    setRemovingBusy(true);
    try {
      const response = await api.delete<{ goal: Goal }>(
        `/goals/${historyGoal.id}/contributions/${removing.id}`,
      );
      setRemoving(null);
      setHistoryGoal(response.goal);
      toast.success('Contribution removed.', { sound: 'delete' });
      goalsState.reload();
    } catch (cause) {
      toast.error(cause instanceof ApiError ? cause.message : 'Could not remove this contribution.');
    } finally {
      setRemovingBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Planning"
        title="Savings goals"
        description="Give every saved dollar a job. Set a target, add money as you go, and let the balance climb."
        actions={
          <Button icon={Plus} onClick={openCreate}>
            New goal
          </Button>
        }
      />

      {goalsState.loading ? (
        <GoalsSkeleton />
      ) : goalsState.error ? (
        <ErrorState message={goalsState.error} onRetry={goalsState.reload} />
      ) : items.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={Target}
            title="No savings goals yet"
            description="Start with something you actually want — a trip, a new sofa, a calmer emergency fund. You can change the target at any time."
            action={
              <Button icon={Plus} onClick={openCreate}>
                Create your first goal
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="stagger grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Total saved"
              value={<AnimatedMoney cents={totalSaved} currency={currency} />}
              icon={PiggyBank}
              hint={`across ${items.length} ${pluralize(items.length, 'goal')}`}
            />
            <StatCard
              label="Combined target"
              value={<AnimatedMoney cents={totalTarget} currency={currency} />}
              icon={Target}
              hint={`${completedGoals.length} of ${items.length} completed`}
            />
            <Card className="p-5">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
                Overall progress
              </p>
              <p className="mt-3 font-display text-[30px] leading-none text-ink">{combinedPercent}%</p>
              <Progress value={combinedPercent} className="mt-4" />
              <p className="mt-2 text-[12px] text-muted">
                {formatMoney(Math.max(0, totalTarget - totalSaved), currency)} left to save
              </p>
            </Card>
          </div>

          <section aria-labelledby="active-goals">
            <SectionHeader
              title="Active goals"
              description={
                activeGoals.length === 0
                  ? 'Nothing in progress right now.'
                  : `${activeGoals.length} ${pluralize(activeGoals.length, 'goal')} in progress`
              }
            />
            {activeGoals.length > 0 ? (
              <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {activeGoals.map((goal) => (
                  <GoalCard
                    key={goal.id}
                    goal={goal}
                    currency={currency}
                    onAdd={() => startAddMoney(goal)}
                    onHistory={() => setHistoryGoal(goal)}
                    onEdit={() => openEdit(goal)}
                    onDelete={() => setDeleteTarget(goal)}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                compact
                icon={Check}
                title="Every goal is complete"
                description="Nice work. Start a new goal when you have your next thing in mind."
                action={
                  <Button size="sm" variant="secondary" icon={Plus} onClick={openCreate}>
                    Add a goal
                  </Button>
                }
              />
            )}
          </section>

          {completedGoals.length > 0 ? (
            <section aria-labelledby="completed-goals">
              <SectionHeader
                title="Completed goals"
                description={`${completedGoals.length} ${pluralize(completedGoals.length, 'goal')} finished`}
              />
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {completedGoals.map((goal) => (
                  <GoalCard
                    key={goal.id}
                    goal={goal}
                    currency={currency}
                    onAdd={() => startAddMoney(goal)}
                    onHistory={() => setHistoryGoal(goal)}
                    onEdit={() => openEdit(goal)}
                    onDelete={() => setDeleteTarget(goal)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editing ? 'Edit goal' : 'New savings goal'}
        description={
          editing
            ? 'Adjust the target or the date. Your contributions stay as they are.'
            : 'Pick a target amount and, if you like, a date to aim for.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={closeForm} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="goal-form" loading={saving}>
              {editing ? 'Save changes' : 'Create goal'}
            </Button>
          </>
        }
      >
        <form id="goal-form" onSubmit={submitGoal} className="space-y-4" noValidate>
          <Field label="Goal name" htmlFor="goal-name" error={formErrors.name}>
            <Input
              id="goal-name"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              placeholder="e.g. Emergency fund"
              invalid={Boolean(formErrors.name)}
              autoComplete="off"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={`Target amount (${currency})`}
              htmlFor="goal-target"
              error={formErrors.targetCents}
              hint={formErrors.targetCents ? undefined : 'How much you want to have saved.'}
            >
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">
                  {symbol}
                </span>
                <Input
                  id="goal-target"
                  className="pl-8"
                  inputMode="decimal"
                  value={form.target}
                  onChange={(event) => setForm((current) => ({ ...current, target: event.target.value }))}
                  placeholder="5,000"
                  invalid={Boolean(formErrors.targetCents)}
                />
              </div>
            </Field>

            <Field
              label="Target date"
              htmlFor="goal-deadline"
              hint="Optional"
              error={formErrors.deadline}
            >
              <Input
                id="goal-deadline"
                type="date"
                value={form.deadline}
                onChange={(event) => setForm((current) => ({ ...current, deadline: event.target.value }))}
                invalid={Boolean(formErrors.deadline)}
              />
            </Field>
          </div>

          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-soft">Accent colour</p>
            <div className="flex flex-wrap gap-2.5">
              {COLOR_CHOICES.map((choice) => {
                const selected = form.color === choice.value;
                return (
                  <button
                    key={choice.value}
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, color: choice.value }))}
                    aria-label={`${choice.label} accent`}
                    aria-pressed={selected}
                    className={cn(
                      'flex size-9 items-center justify-center rounded-full border-2 transition-transform duration-200 hover:scale-105',
                      selected ? 'border-ink' : 'border-transparent',
                    )}
                    style={{ backgroundColor: choice.value }}
                  >
                    {selected ? <Check className="size-4 text-white" strokeWidth={3} aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
            {formErrors.color ? (
              <p className="mt-1.5 text-[12px] font-medium text-negative">{formErrors.color}</p>
            ) : null}
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(moneyGoal)}
        onClose={closeAddMoney}
        title="Add money"
        description={moneyGoal ? `Log a transfer toward ${moneyGoal.name}.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={closeAddMoney} disabled={adding}>
              Cancel
            </Button>
            <Button type="submit" form="add-money-form" loading={adding} icon={Plus}>
              Add money
            </Button>
          </>
        }
      >
        <form id="add-money-form" onSubmit={submitContribution} className="space-y-4" noValidate>
          <div className="rounded-xl border border-line bg-surface-2/50 p-4">
            <div className="flex items-center justify-between gap-3 text-[12.5px]">
              <span className="text-muted">
                {moneyGoal ? formatMoney(moneyGoal.savedCents, currency) : formatMoney(0, currency)} saved
              </span>
              <span className="font-medium text-ink-soft">
                of {moneyGoal ? formatMoney(moneyGoal.targetCents, currency) : formatMoney(0, currency)}
              </span>
            </div>
            <Progress
              value={moneyGoal?.percent ?? 0}
              color={moneyGoal?.color ?? '#C5A04B'}
              className="mt-2"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {PRESET_AMOUNTS.map((preset) => {
              const cents = parseToMinor(String(preset), currency);
              if (cents === null) return null;
              const value = minorToInput(cents, currency);
              const active = amount === value;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setAmount(value);
                    setMoneyError(null);
                  }}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-all duration-200',
                    active
                      ? 'border-gold bg-gold-soft text-gold-dark'
                      : 'border-line-strong bg-surface text-ink-soft hover:border-gold/60 hover:text-ink',
                  )}
                >
                  {formatMoney(cents, currency)}
                </button>
              );
            })}
          </div>

          <Field label={`Amount (${currency})`} htmlFor="contribution-amount" error={moneyError ?? undefined}>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">
                {symbol}
              </span>
              <Input
                id="contribution-amount"
                className="pl-8"
                inputMode="decimal"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setMoneyError(null);
                }}
                placeholder="0.00"
                invalid={Boolean(moneyError)}
              />
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" htmlFor="contribution-date" error={moneyDateError ?? undefined}>
              <Input
                id="contribution-date"
                type="date"
                value={moneyDate}
                max={todayIso()}
                invalid={Boolean(moneyDateError)}
                onChange={(event) => {
                  setMoneyDate(event.target.value);
                  setMoneyDateError(null);
                }}
              />
            </Field>
            <Field label="Note" htmlFor="contribution-note" hint="Optional">
              <Input
                id="contribution-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="e.g. Monthly transfer"
                maxLength={200}
              />
            </Field>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historyGoal)}
        onClose={() => setHistoryGoal(null)}
        title={historyGoal ? `${historyGoal.name} history` : 'Goal history'}
        description="Every contribution made to this goal, newest first."
        footer={
          <>
            <Button variant="ghost" onClick={() => setHistoryGoal(null)}>
              Close
            </Button>
            <Button
              icon={Plus}
              onClick={() => {
                if (historyGoal) startAddMoney(historyGoal);
              }}
            >
              Add money
            </Button>
          </>
        }
      >
        {historyGoal ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-surface-2/50 p-4">
              <div className="flex items-center justify-between gap-3 text-[12.5px]">
                <span className="text-muted">
                  {formatMoney(historyGoal.savedCents, currency)} of{' '}
                  {formatMoney(historyGoal.targetCents, currency)}
                </span>
                <span className="font-medium text-ink-soft">{historyGoal.percent}%</span>
              </div>
              <Progress
                value={historyGoal.percent}
                color={historyGoal.color}
                className="mt-2"
              />
            </div>

            {historyLoading ? (
              <LoadingBlock rows={3} />
            ) : historyError ? (
              <ErrorState
                message={historyError}
                onRetry={() => {
                  if (historyGoal) void loadHistory(historyGoal.id);
                }}
              />
            ) : historyItems.length === 0 ? (
              <EmptyState
                compact
                icon={Coins}
                title="No contributions yet"
                description="Add your first contribution to start tracking progress."
                action={
                  <Button size="sm" variant="secondary" icon={Plus} onClick={() => startAddMoney(historyGoal)}>
                    Add money
                  </Button>
                }
              />
            ) : (
              <ul className="max-h-72 divide-y divide-line overflow-y-auto pr-1">
                {historyItems.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink">
                        {item.note ?? 'Contribution'}
                      </p>
                      <p className="text-[11.5px] text-muted">{formatDate(item.date, 'medium')}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[13px] font-medium text-positive">
                        +{formatMoney(item.amountCents, currency)}
                      </span>
                      <button
                        type="button"
                        aria-label="Remove contribution"
                        data-autofocus-skip
                        onClick={() => setRemoving(item)}
                        className="rounded-md p-1 text-muted transition-colors hover:bg-negative-soft hover:text-negative"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete this goal?"
        description={
          deleteTarget
            ? `"${deleteTarget.name}" and its ${formatMoney(deleteTarget.savedCents, currency)} of contributions will be removed. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete goal"
        loading={deleting}
      />

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemoveContribution}
        title="Remove this contribution?"
        description={
          removing
            ? `${formatMoney(removing.amountCents, currency)} from ${formatDate(removing.date, 'medium')} will be taken out of this goal. Progress updates immediately.`
            : ''
        }
        confirmLabel="Remove"
        loading={removingBusy}
      />

      <CoinBurst trigger={celebration} />
    </div>
  );
}
