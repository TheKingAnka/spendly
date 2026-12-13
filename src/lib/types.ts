export type User = {
  id: string;
  name: string;
  email: string;
  currency: string;
  theme: 'light' | 'dark' | 'system';
  isDemo: boolean;
  createdAt: string;
};

export type Category = {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  color: string;
  icon: string;
};

export type Recurrence = 'none' | 'weekly' | 'monthly' | 'yearly';

export type Transaction = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  description: string;
  notes: string | null;
  date: string;
  isRecurring: boolean;
  recurrence: Recurrence;
  recurrenceNextDate: string | null;
  categoryId: string | null;
  category: Category | null;
  createdAt: string;
};

export type Budget = {
  id: string;
  month: string;
  category: Category;
  limitCents: number;
  spentCents: number;
  remainingCents: number;
  percent: number;
  status: 'ok' | 'warning' | 'over';
};

export type Goal = {
  id: string;
  name: string;
  targetCents: number;
  savedCents: number;
  remainingCents: number;
  percent: number;
  deadline: string | null;
  color: string;
  createdAt: string;
  completedAt: string | null;
};

export type GoalContribution = {
  id: string;
  goalId: string;
  amountCents: number;
  date: string;
  note: string | null;
  createdAt: string;
};

export type BillingInterval = 'weekly' | 'monthly' | 'yearly';

export type Subscription = {
  id: string;
  name: string;
  amountCents: number;
  billingInterval: BillingInterval;
  nextBillingDate: string;
  status: 'active' | 'paused';
  notes: string | null;
  category: Category | null;
  monthlyCostCents: number;
  yearlyCostCents: number;
  daysUntil: number;
};

export type DashboardData = {
  month: string;
  totals: {
    balanceCents: number;
    incomeCents: number;
    expenseCents: number;
    netCents: number;
    savingsRate: number;
  };
  changes: {
    incomePct: number | null;
    expensePct: number | null;
    netPct: number | null;
  };
  budgets: { limitCents: number; spentCents: number; count: number };
  goals: {
    count: number;
    completedCount: number;
    totalSavedCents: number;
    totalTargetCents: number;
    items: Goal[];
  };
  subscriptions: {
    monthlyCents: number;
    activeCount: number;
    upcoming: Array<{ id: string; name: string; amountCents: number; nextBillingDate: string }>;
  };
  spendingByCategory: Array<{
    categoryId: string | null;
    name: string;
    color: string;
    amountCents: number;
    percent: number;
  }>;
  cashflow: Array<{ month: string; incomeCents: number; expenseCents: number }>;
  recentTransactions: Transaction[];
};

export type AnalyticsData = {
  from: string;
  to: string;
  totals: {
    incomeCents: number;
    expenseCents: number;
    netCents: number;
    averageMonthlyExpenseCents: number;
    transactionCount: number;
  };
  byCategory: Array<{
    categoryId: string | null;
    name: string;
    color: string;
    amountCents: number;
    percent: number;
    count: number;
  }>;
  monthly: Array<{ month: string; incomeCents: number; expenseCents: number; netCents: number }>;
  goals: Array<{
    id: string;
    name: string;
    color: string;
    targetCents: number;
    savedCents: number;
    percent: number;
  }>;
};
