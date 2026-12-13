import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Repeat2, TrendingDown, TrendingUp } from 'lucide-react';
import type { Category, Recurrence, Transaction } from '../../lib/types';
import { api, ApiError } from '../../lib/api';
import { formatMoney, getCurrency, minorToInput, parseToMinor } from '../../lib/currency';
import { todayIso } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import {
  Button,
  Field,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from '../ui';

type TransactionType = 'expense' | 'income';

type FormState = {
  type: TransactionType;
  amount: string;
  description: string;
  categoryId: string;
  date: string;
  notes: string;
  isRecurring: boolean;
  recurrence: Exclude<Recurrence, 'none'>;
};

const RECURRENCE_OPTIONS: Array<{ value: Exclude<Recurrence, 'none'>; label: string }> = [
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
  { value: 'yearly', label: 'Every year' },
];

function emptyForm(type: TransactionType = 'expense'): FormState {
  return {
    type,
    amount: '',
    description: '',
    categoryId: '',
    date: todayIso(),
    notes: '',
    isRecurring: false,
    recurrence: 'monthly',
  };
}

function formFromTransaction(transaction: Transaction, currency: string): FormState {
  return {
    type: transaction.type,
    amount: minorToInput(transaction.amountCents, currency),
    description: transaction.description,
    categoryId: transaction.categoryId ?? '',
    date: transaction.date,
    notes: transaction.notes ?? '',
    isRecurring: transaction.isRecurring,
    recurrence: transaction.recurrence === 'none' ? 'monthly' : transaction.recurrence,
  };
}

export function TransactionFormModal({
  open,
  transaction,
  categories,
  currency,
  onClose,
  onSaved,
}: {
  open: boolean;
  transaction: Transaction | null;
  categories: Category[];
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => emptyForm());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(transaction ? formFromTransaction(transaction, currency) : emptyForm());
    setFieldErrors({});
    setFormError(null);
    setSaving(false);
    // Only re-initialise when the dialog opens or switches to another transaction.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, transaction?.id]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => {
      if (!current[key as string]) return current;
      const next = { ...current };
      delete next[key as string];
      return next;
    });
  };

  const changeType = (type: TransactionType) => {
    setForm((current) => {
      const category = categories.find((item) => item.id === current.categoryId);
      const categoryId = category && category.kind === type ? current.categoryId : '';
      return { ...current, type, categoryId };
    });
    setFieldErrors((current) => {
      const next = { ...current };
      delete next.categoryId;
      return next;
    });
  };

  const symbol = getCurrency(currency).symbol;
  const categoriesForType = categories.filter((category) => category.kind === form.type);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const amountCents = parseToMinor(form.amount, currency);
    const errors: Record<string, string> = {};
    if (amountCents === null || amountCents <= 0) {
      errors.amountCents = 'Enter an amount greater than zero.';
    }
    if (form.description.trim().length < 2) {
      errors.description = 'Enter a short description.';
    }
    if (!form.date) errors.date = 'Choose a date.';

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError('Check the highlighted fields.');
      return;
    }

    const payload = {
      type: form.type,
      amountCents,
      description: form.description.trim(),
      categoryId: form.categoryId || null,
      date: form.date,
      notes: form.notes.trim() ? form.notes.trim() : null,
      isRecurring: form.isRecurring,
      recurrence: form.isRecurring ? form.recurrence : 'none',
    };

    setSaving(true);
    try {
      if (transaction) {
        await api.patch(`/transactions/${transaction.id}`, payload);
        toast.success('Transaction updated.');
      } else {
        await api.post('/transactions', payload);
        toast.success('Transaction added.');
      }
      onSaved();
      onClose();
    } catch (cause) {
      if (cause instanceof ApiError) {
        setFieldErrors(cause.fields);
        setFormError(cause.message);
        toast.error(cause.message);
      } else {
        const message = 'Could not save this transaction. Please try again.';
        setFormError(message);
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const formId = 'transaction-form';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={transaction ? 'Edit transaction' : 'Add transaction'}
      description={
        transaction
          ? `Editing a ${formatMoney(transaction.amountCents, currency)} entry from ${transaction.date}.`
          : 'Record money coming in or going out.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={saving} icon={Check}>
            {transaction ? 'Save changes' : 'Add transaction'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-negative/25 bg-negative-soft px-3.5 py-2.5 text-[12.5px] text-negative"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{formError}</span>
          </div>
        ) : null}

        <SegmentedControl
          ariaLabel="Transaction type"
          options={[
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
          ]}
          value={form.type}
          onChange={changeType}
          className="w-full justify-between"
        />

        <Field label="Amount" htmlFor="tx-amount" error={fieldErrors.amountCents}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] text-muted">
              {symbol}
            </span>
            <Input
              id="tx-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={form.amount}
              onChange={(event) => update('amount', event.target.value)}
              invalid={Boolean(fieldErrors.amountCents)}
              className="h-12 pl-9 pr-3 text-[17px] font-medium"
            />
          </div>
        </Field>

        <Field label="Description" htmlFor="tx-description" error={fieldErrors.description}>
          <Input
            id="tx-description"
            placeholder={form.type === 'expense' ? 'Coffee with a friend' : 'Monthly salary'}
            value={form.description}
            onChange={(event) => update('description', event.target.value)}
            invalid={Boolean(fieldErrors.description)}
            maxLength={140}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Category"
            htmlFor="tx-category"
            error={fieldErrors.categoryId}
            hint={categoriesForType.length === 0 ? 'Create a category on the server first.' : undefined}
          >
            <Select
              id="tx-category"
              value={form.categoryId}
              onChange={(event) => update('categoryId', event.target.value)}
              invalid={Boolean(fieldErrors.categoryId)}
            >
              <option value="">No category</option>
              {categoriesForType.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Date" htmlFor="tx-date" error={fieldErrors.date}>
            <Input
              id="tx-date"
              type="date"
              value={form.date}
              onChange={(event) => update('date', event.target.value)}
              invalid={Boolean(fieldErrors.date)}
            />
          </Field>
        </div>

        <Field
          label="Notes"
          htmlFor="tx-notes"
          error={fieldErrors.notes}
          hint={`${form.notes.length}/500 characters`}
        >
          <Textarea
            id="tx-notes"
            placeholder="Optional details, reference numbers, or a reminder."
            value={form.notes}
            onChange={(event) => update('notes', event.target.value)}
            maxLength={500}
            rows={2}
          />
        </Field>

        <div className="space-y-3 rounded-xl border border-line bg-surface-2/50 p-3.5">
          <Switch
            checked={form.isRecurring}
            onChange={(checked) => update('isRecurring', checked)}
            label="Repeat this transaction"
            description="Spendly creates the next occurrence when it becomes due."
          />
          {form.isRecurring ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Repeat2 className="size-4 text-gold-dark" aria-hidden />
              <Select
                aria-label="Repeat interval"
                value={form.recurrence}
                onChange={(event) => update('recurrence', event.target.value as FormState['recurrence'])}
                className="h-9 w-auto min-w-[9rem] text-[13px]"
                invalid={Boolean(fieldErrors.recurrence)}
              >
                {RECURRENCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <span className="text-[12px] text-muted">
                The next occurrence is created from the chosen date.
              </span>
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-[12px] text-muted">
              {form.type === 'expense' ? (
                <TrendingDown className="size-3.5 text-gold-dark" aria-hidden />
              ) : (
                <TrendingUp className="size-3.5 text-gold-dark" aria-hidden />
              )}
              One-off {form.type === 'expense' ? 'expense' : 'income'}.
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}
