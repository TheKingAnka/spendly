import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpDown,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Repeat2,
  SearchX,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, queryString } from '../lib/api';
import { formatMoney } from '../lib/currency';
import { formatDate, pluralize } from '../lib/format';
import { useAsync, useDebounced } from '../lib/hooks';
import type { Category, Recurrence, Transaction } from '../lib/types';
import { TransactionFormModal } from '../components/transactions/TransactionFormModal';
import {
  Badge,
  Button,
  Card,
  CategoryDot,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingBlock,
  PageHeader,
  SearchInput,
  SegmentedControl,
  Select,
  Skeleton,
  TableShell,
  Td,
  Th,
} from '../components/ui';

type SortOption = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
type TypeFilter = 'all' | 'income' | 'expense';

type TransactionsResponse = {
  items: Transaction[];
  total: number;
  page: number;
  pageSize: number;
  summary: { incomeCents: number; expenseCents: number; netCents: number };
};

const PAGE_SIZE = 12;

const SORT_LABELS: Record<SortOption, string> = {
  date_desc: 'Newest first',
  date_asc: 'Oldest first',
  amount_desc: 'Highest amount',
  amount_asc: 'Lowest amount',
};

const RECURRENCE_LABELS: Record<Exclude<Recurrence, 'none'>, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

function SummaryStrip({
  loading,
  summary,
  currency,
}: {
  loading: boolean;
  summary: TransactionsResponse['summary'] | null;
  currency: string;
}) {
  const items = [
    {
      label: 'Income',
      icon: ArrowUpRight,
      value: summary ? formatMoney(summary.incomeCents, currency) : null,
      hint: 'Money in, for these filters',
      tone: 'text-positive',
    },
    {
      label: 'Expenses',
      icon: ArrowDownLeft,
      value: summary ? formatMoney(-summary.expenseCents, currency) : null,
      hint: 'Money out, for these filters',
      tone: 'text-ink',
    },
    {
      label: 'Net',
      icon: Wallet,
      value: summary ? formatMoney(summary.netCents, currency, { signed: true }) : null,
      hint: 'Income minus expenses',
      tone: summary && summary.netCents < 0 ? 'text-negative' : 'text-ink',
    },
  ];

  return (
    <Card className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {items.map((item) => (
        <div key={item.label} className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
              {item.label}
            </p>
            <span className="flex size-8 items-center justify-center rounded-full bg-gold-soft text-gold-dark">
              <item.icon className="size-4" aria-hidden />
            </span>
          </div>
          {loading ? (
            <Skeleton className="mt-3 h-8 w-32" />
          ) : (
            <p className={`mt-3 font-display text-[27px] leading-none ${item.tone}`}>{item.value}</p>
          )}
          <p className="mt-2 text-[11.5px] text-muted">{item.hint}</p>
        </div>
      ))}
    </Card>
  );
}

function RecurringBadge({ transaction }: { transaction: Transaction }) {
  if (!transaction.isRecurring || transaction.recurrence === 'none') return null;
  return (
    <span title={`Next occurrence: ${transaction.recurrenceNextDate ?? 'not scheduled'}`}>
      <Badge tone="gold">
        <Repeat2 className="size-2.5" aria-hidden />
        {RECURRENCE_LABELS[transaction.recurrence]}
      </Badge>
    </span>
  );
}

export default function TransactionsPage() {
  const { currency } = useAuth();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search, 300);
  const [type, setType] = useState<TypeFilter>('all');
  const [categoryId, setCategoryId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<SortOption>('date_desc');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);

  const query = queryString({
    search: debouncedSearch,
    type: type === 'all' ? undefined : type,
    categoryId: categoryId || undefined,
    from: from || undefined,
    to: to || undefined,
    sort,
    page,
    pageSize: PAGE_SIZE,
  });

  const list = useAsync<TransactionsResponse>(
    (signal) => api.get(`/transactions${query}`, signal),
    [query],
  );

  const categories = useAsync<{ items: Category[] }>(
    (signal) => api.get('/categories', signal),
    [],
  );

  const ranRecurring = useRef(false);
  const reloadRef = useRef(list.reload);
  reloadRef.current = list.reload;

  useEffect(() => {
    if (ranRecurring.current) return;
    ranRecurring.current = true;
    api
      .post<{ created: number }>('/transactions/run-recurring')
      .then((response) => {
        if (response.created > 0) {
          toast.info(
            `${response.created} scheduled ${pluralize(response.created, 'transaction')} added to your ledger.`,
          );
          reloadRef.current();
        }
      })
      .catch(() => {
        // Recurring rules are optional; a failure here must not block the ledger.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const hasFilters = Boolean(
    debouncedSearch || type !== 'all' || categoryId || from || to,
  );
  const activeFilterCount = [debouncedSearch, type !== 'all', categoryId, from, to].filter(
    Boolean,
  ).length;

  const categoriesForFilter = useMemo(
    () => (categories.data?.items ?? []).filter((category) => type === 'all' || category.kind === type),
    [categories.data, type],
  );

  const clearFilters = () => {
    setSearch('');
    setType('all');
    setCategoryId('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (transaction: Transaction) => {
    setEditing(transaction);
    setFormOpen(true);
  };

  const toggleSort = (field: 'date' | 'amount') => {
    const order: Record<string, SortOption> = {
      date_desc: 'date_asc',
      date_asc: 'date_desc',
      amount_desc: 'amount_asc',
      amount_asc: 'amount_desc',
    };
    setSort((current) => {
      if (field === 'date' && (current === 'date_desc' || current === 'date_asc')) {
        return order[current];
      }
      if (field === 'amount' && (current === 'amount_desc' || current === 'amount_asc')) {
        return order[current];
      }
      return field === 'date' ? 'date_desc' : 'amount_desc';
    });
    setPage(1);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/transactions/${deleteTarget.id}`);
      toast.success('Transaction deleted.', { sound: 'delete' });
      setDeleteTarget(null);
      if (list.data && list.data.items.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        list.reload();
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Could not delete this transaction.');
    } finally {
      setDeleting(false);
    }
  };

  const data = list.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const firstRow = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastRow = Math.min(total, (page - 1) * PAGE_SIZE + items.length);

  const sortAria = (field: 'date' | 'amount') => {
    if (field === 'date' && sort.startsWith('date')) {
      return sort === 'date_asc' ? 'ascending' : 'descending';
    }
    if (field === 'amount' && sort.startsWith('amount')) {
      return sort === 'amount_asc' ? 'ascending' : 'descending';
    }
    return 'none';
  };

  const renderSortButton = (field: 'date' | 'amount', label: string) => (
    <button
      type="button"
      onClick={() => toggleSort(field)}
      className="inline-flex items-center gap-1 uppercase tracking-[0.1em] transition-colors hover:text-ink"
    >
      {label}
      <ArrowUpDown className="size-3" aria-hidden />
    </button>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Ledger"
        title="Transactions"
        description="Every payment and every paycheque, kept in one tidy place."
        actions={
          <Button icon={Plus} onClick={openCreate}>
            Add transaction
          </Button>
        }
      />

      <SummaryStrip loading={!data && list.loading} summary={data?.summary ?? null} currency={currency} />

      <Card className="p-4">
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search descriptions and notes"
              className="sm:flex-1"
            />
            <SegmentedControl<TypeFilter>
              ariaLabel="Filter by type"
              options={[
                { value: 'all', label: 'All' },
                { value: 'income', label: 'Income' },
                { value: 'expense', label: 'Expenses' },
              ]}
              value={type}
              onChange={(value) => {
                setType(value);
                setCategoryId('');
                setPage(1);
              }}
            />
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <Select
              aria-label="Filter by category"
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                setPage(1);
              }}
              className="h-10 w-full text-[12.5px] sm:w-48"
            >
              <option value="">All categories</option>
              {categoriesForFilter.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>

            <div className="flex flex-1 items-center gap-2 sm:flex-none">
              <Input
                type="date"
                aria-label="Start date"
                value={from}
                max={to || undefined}
                onChange={(event) => {
                  setFrom(event.target.value);
                  setPage(1);
                }}
                className="h-10 w-full text-[12.5px] sm:w-[9.5rem]"
              />
              <span className="text-[12px] text-muted">to</span>
              <Input
                type="date"
                aria-label="End date"
                value={to}
                min={from || undefined}
                onChange={(event) => {
                  setTo(event.target.value);
                  setPage(1);
                }}
                className="h-10 w-full text-[12.5px] sm:w-[9.5rem]"
              />
            </div>

            <Select
              aria-label="Sort transactions"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as SortOption);
                setPage(1);
              }}
              className="h-10 w-full text-[12.5px] sm:w-44"
            >
              {(Object.keys(SORT_LABELS) as SortOption[]).map((option) => (
                <option key={option} value={option}>
                  {SORT_LABELS[option]}
                </option>
              ))}
            </Select>

            {hasFilters ? (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="h-10">
                Clear {activeFilterCount > 1 ? `${activeFilterCount} filters` : 'filter'}
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">All transactions</h2>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {list.loading && !data
                ? 'Loading your ledger…'
                : `${total} ${pluralize(total, 'transaction')}${hasFilters ? ' match these filters' : ''}`}
            </p>
          </div>
          <p className="text-[11.5px] text-muted">{SORT_LABELS[sort]}</p>
        </div>

        {list.error ? (
          <div className="p-5">
            <ErrorState message={list.error} onRetry={list.reload} />
          </div>
        ) : list.loading && !data ? (
          <div className="p-5">
            <LoadingBlock rows={6} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-5">
            {hasFilters ? (
              <EmptyState
                icon={SearchX}
                title="No transactions match"
                description="Try a different search, widen the date range, or clear the filters."
                action={
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={ArrowLeftRight}
                title="Your ledger is empty"
                description="Add your first transaction to start seeing where your money goes."
                action={
                  <Button size="sm" icon={Plus} onClick={openCreate}>
                    Add transaction
                  </Button>
                }
              />
            )}
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <TableShell>
                <thead>
                  <tr>
                    <Th>Description</Th>
                    <Th aria-sort={sortAria('date')} className="w-[9rem]">
                      {renderSortButton('date', 'Date')}
                    </Th>
                    <Th aria-sort={sortAria('amount')} className="w-[9.5rem] text-right">
                      <span className="flex justify-end">{renderSortButton('amount', 'Amount')}</span>
                    </Th>
                    <Th className="w-[7.5rem] text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((transaction) => (
                    <tr key={transaction.id} className="group transition-colors hover:bg-surface-2/60">
                      <Td>
                        <div className="flex items-start gap-3">
                          <CategoryDot
                            color={transaction.category?.color ?? '#9C9A92'}
                            className="mt-1.5"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-[13.5px] font-medium text-ink">
                                {transaction.description}
                              </span>
                              <RecurringBadge transaction={transaction} />
                            </div>
                            <p className="mt-0.5 truncate text-[11.5px] text-muted">
                              {transaction.category?.name ?? 'Uncategorised'}
                              {transaction.notes ? ` · ${transaction.notes}` : ''}
                            </p>
                          </div>
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap text-[12.5px] text-ink-soft">
                        {formatDate(transaction.date)}
                      </Td>
                      <Td
                        className={`whitespace-nowrap text-right text-[13px] font-medium ${
                          transaction.type === 'income' ? 'text-positive' : 'text-ink'
                        }`}
                      >
                        {formatMoney(
                          transaction.type === 'income'
                            ? transaction.amountCents
                            : -transaction.amountCents,
                          currency,
                          { signed: transaction.type === 'income' },
                        )}
                      </Td>
                      <Td className="text-right">
                        <div className="flex justify-end gap-1 opacity-70 transition-opacity group-hover:opacity-100">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${transaction.description}`}
                            onClick={() => openEdit(transaction)}
                          >
                            <Pencil className="size-3.5" aria-hidden />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${transaction.description}`}
                            className="hover:bg-negative-soft hover:text-negative"
                            onClick={() => setDeleteTarget(transaction)}
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </div>

            <ul className="divide-y divide-line md:hidden">
              {items.map((transaction) => (
                <li key={transaction.id} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <CategoryDot
                        color={transaction.category?.color ?? '#9C9A92'}
                        className="mt-1.5"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-ink">
                          {transaction.description}
                        </p>
                        <p className="mt-0.5 truncate text-[11.5px] text-muted">
                          {formatDate(transaction.date, 'short')} ·{' '}
                          {transaction.category?.name ?? 'Uncategorised'}
                        </p>
                        <div className="mt-1.5">
                          <RecurringBadge transaction={transaction} />
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`whitespace-nowrap text-[13.5px] font-medium ${
                          transaction.type === 'income' ? 'text-positive' : 'text-ink'
                        }`}
                      >
                        {formatMoney(
                          transaction.type === 'income'
                            ? transaction.amountCents
                            : -transaction.amountCents,
                          currency,
                          { signed: transaction.type === 'income' },
                        )}
                      </span>
                      <div className="flex gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${transaction.description}`}
                          onClick={() => openEdit(transaction)}
                        >
                          <Pencil className="size-3.5" aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${transaction.description}`}
                          className="hover:bg-negative-soft hover:text-negative"
                          onClick={() => setDeleteTarget(transaction)}
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
              <p className="text-[12px] text-muted">
                Showing {firstRow}–{lastRow} of {total}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={ChevronLeft}
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </Button>
                <span className="px-1 text-[12px] text-muted">
                  Page {page} of {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  iconRight={ChevronRight}
                  disabled={page >= totalPages}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <TransactionFormModal
        open={formOpen}
        transaction={editing}
        categories={categories.data?.items ?? []}
        currency={currency}
        onClose={() => setFormOpen(false)}
        onSaved={list.reload}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Delete this transaction?"
        description={
          deleteTarget
            ? `“${deleteTarget.description}” (${formatMoney(deleteTarget.amountCents, currency)}) will be removed from your ledger. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete transaction"
      />
    </div>
  );
}
