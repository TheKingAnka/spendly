import { all, get, newId, nowIso, run, seedCategories, transaction } from './db';
import { hashPassword } from './auth';

export const DEMO_EMAIL = 'demo@spendly.app';
const DEMO_PASSWORD = 'spendly-demo-2026';

/** Small deterministic PRNG so demo data is stable between runs. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let random = mulberry32(20261212);

function randInt(min: number, max: number): number {
  return Math.floor(random() * (max - min + 1)) + min;
}

function pick<T>(items: T[]): T {
  return items[Math.floor(random() * items.length)];
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** A date `monthOffset` months from today, clamped to the month and to today. */
function monthDate(monthOffset: number, day: number): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + monthOffset;
  const lastDay = daysInMonth(new Date(Date.UTC(year, month, 1)).getUTCFullYear(), new Date(Date.UTC(year, month, 1)).getUTCMonth());
  const safeDay = Math.min(day, lastDay);
  return new Date(Date.UTC(year, month, safeDay)).toISOString().slice(0, 10);
}

function subtractDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function addDays(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addMonths(months: number): string {
  const date = new Date();
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

type Category = { id: string; name: string; kind: string };

export async function seedDemoIfMissing(): Promise<boolean> {
  const existing = await get<{ id: string }>('SELECT id FROM users WHERE email = ?', DEMO_EMAIL);
  if (existing) return false;
  await seedDemoData();
  return true;
}

/**
 * Throw the demo workspace away and build a fresh one. Returns the new user id;
 * the caller must issue a new session because the old one dies with the user.
 */
export async function resetDemoData(userId: string): Promise<string> {
  const existing = await get<{ id: string; is_demo: number }>(
    'SELECT id, is_demo FROM users WHERE id = ?',
    userId,
  );
  if (!existing || existing.is_demo !== 1) {
    throw new Error('Only the demo account can be reset.');
  }
  await run('DELETE FROM users WHERE id = ?', userId);
  await seedDemoData();
  const fresh = await get<{ id: string }>('SELECT id FROM users WHERE email = ?', DEMO_EMAIL);
  if (!fresh) throw new Error('The demo data could not be recreated.');
  return fresh.id;
}

/**
 * Creates a fully populated demo account. Every row belongs to a user with
 * `is_demo = 1`, and the UI labels that account as demo data.
 */
export async function seedDemoData(): Promise<void> {
  // Start from the same seed every time so a reset rebuilds the same ledger.
  random = mulberry32(20261212);
  await transaction(async () => {
    const userId = newId();
    const now = nowIso();
    await run(
      `INSERT INTO users (id, email, name, password_hash, currency, theme, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'USD', 'light', 1, ?, ?)`,
      userId,
      DEMO_EMAIL,
      'Alex Morgan',
      hashPassword(DEMO_PASSWORD),
      now,
      now,
    );
    await seedCategories(userId);

    const categories = await all<Category>(
      'SELECT id, name, kind FROM categories WHERE user_id = ?',
      userId,
    );
    const cat = (name: string): string | null => categories.find((c) => c.name === name)?.id ?? null;

    const addTransaction = async (input: {
      type: 'income' | 'expense';
      category: string;
      amountCents: number;
      description: string;
      date: string;
      notes?: string;
      isRecurring?: boolean;
      recurrence?: 'none' | 'weekly' | 'monthly' | 'yearly';
      recurrenceNextDate?: string;
    }) => {
      const createdAt = nowIso();
      await run(
        `INSERT INTO transactions
          (id, user_id, category_id, type, amount_cents, description, notes, date, is_recurring, recurrence, recurrence_next_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        userId,
        cat(input.category),
        input.type,
        input.amountCents,
        input.description,
        input.notes ?? null,
        input.date,
        input.isRecurring ? 1 : 0,
        input.recurrence ?? 'none',
        input.recurrenceNextDate ?? null,
        createdAt,
        createdAt,
      );
    };

    const today = todayIso();
    const isPastOrToday = (date: string) => date <= today;

    const groceries = ['Waitrose weekly shop', 'Farmers market', 'Trader Joe\u2019s run', 'Whole Foods', 'Corner store top-up', 'Bakery and deli'];
    const dining = ['Bistro Lumi\u00e8re', 'Blue Bottle Coffee', 'Sushi Kaito', 'Pizzeria Nove', 'The Copper Pot', 'Caf\u00e9 Sol', 'Ramen Yokocho'];
    const transport = ['Metro card top-up', 'Uber ride home', 'Shell fuel', 'Downtown parking', 'Train ticket'];
    const shopping = ['Zara \u2014 winter coat', 'Muji home goods', 'Uniqlo basics', 'Independent bookshop', 'Kitchen supplies'];
    const diningRandom = ['Lunch with the team', 'Sunday brunch', 'Dinner out', 'Coffee and pastry'];

    for (let offset = -5; offset <= 0; offset += 1) {
      // Income
      const salaryDate = monthDate(offset, 1);
      if (isPastOrToday(salaryDate)) {
        await addTransaction({
          type: 'income',
          category: 'Salary',
          amountCents: 520000,
          description: 'Monthly salary \u2014 Northwind Studio',
          date: salaryDate,
          isRecurring: offset === 0,
          recurrence: offset === 0 ? 'monthly' : 'none',
          recurrenceNextDate: offset === 0 ? monthDate(1, 1) : undefined,
        });
      }

      if (offset !== -4 && offset !== -1) {
        const freelanceDate = monthDate(offset, 12 + randInt(0, 4));
        if (isPastOrToday(freelanceDate)) {
          await addTransaction({
            type: 'income',
            category: 'Freelance',
            amountCents: randInt(6, 14) * 10000 + 5000,
            description: 'Freelance \u2014 brand identity project',
            date: freelanceDate,
          });
        }
      }

      if (offset === -3 || offset === 0) {
        const dividendDate = monthDate(offset, 16);
        if (isPastOrToday(dividendDate)) {
          await addTransaction({
            type: 'income',
            category: 'Investments',
            amountCents: 14250,
            description: 'Dividend \u2014 index fund',
            date: dividendDate,
          });
        }
      }

      // Fixed costs
      const rentDate = monthDate(offset, 1);
      if (isPastOrToday(rentDate)) {
        await addTransaction({
          type: 'expense',
          category: 'Housing',
          amountCents: 185000,
          description: 'Monthly rent',
          date: rentDate,
          isRecurring: offset === 0,
          recurrence: offset === 0 ? 'monthly' : 'none',
          recurrenceNextDate: offset === 0 ? monthDate(1, 1) : undefined,
        });
      }

      const utilityDate = monthDate(offset, 8);
      if (isPastOrToday(utilityDate)) {
        await addTransaction({
          type: 'expense',
          category: 'Utilities',
          amountCents: randInt(11800, 18900),
          description: 'Electricity and water',
          date: utilityDate,
        });
      }

      const internetDate = monthDate(offset, 10);
      if (isPastOrToday(internetDate)) {
        await addTransaction({
          type: 'expense',
          category: 'Utilities',
          amountCents: 6000,
          description: 'Home internet',
          date: internetDate,
        });
      }

      // Day-to-day spending
      for (const day of [3, 9, 15, 21, 27]) {
        const date = monthDate(offset, day);
        if (!isPastOrToday(date)) continue;
        await addTransaction({
          type: 'expense',
          category: 'Groceries',
          amountCents: Math.round((randInt(4200, 14800) + random()) / 100) * 100,
          description: pick(groceries),
          date,
        });
      }

      for (const day of [2, 6, 11, 16, 22, 28]) {
        const date = monthDate(offset, day);
        if (!isPastOrToday(date)) continue;
        if (random() < 0.25) continue;
        await addTransaction({
          type: 'expense',
          category: 'Dining',
          amountCents: randInt(1200, 9200),
          description: random() < 0.5 ? pick(dining) : pick(diningRandom),
          date,
        });
      }

      for (const day of [4, 10, 17, 24]) {
        const date = monthDate(offset, day);
        if (!isPastOrToday(date)) continue;
        await addTransaction({
          type: 'expense',
          category: 'Transport',
          amountCents: randInt(1800, 7200),
          description: pick(transport),
          date,
        });
      }

      for (const day of [7, 19]) {
        const date = monthDate(offset, day);
        if (!isPastOrToday(date)) continue;
        if (random() < 0.35) continue;
        await addTransaction({
          type: 'expense',
          category: 'Shopping',
          amountCents: randInt(3200, 23500),
          description: pick(shopping),
          date,
        });
      }

      const healthDate = monthDate(offset, 13);
      if (isPastOrToday(healthDate)) {
        await addTransaction({
          type: 'expense',
          category: 'Health',
          amountCents: randInt(3800, 12400),
          description: random() < 0.5 ? 'Pharmacy \u2014 prescriptions' : 'Dental check-up',
          date: healthDate,
        });
      }

      for (const day of [5, 26]) {
        const date = monthDate(offset, day);
        if (!isPastOrToday(date)) continue;
        await addTransaction({
          type: 'expense',
          category: 'Entertainment',
          amountCents: randInt(1100, 4800),
          description: random() < 0.5 ? 'Cinema tickets' : 'Concert \u2014 jazz trio',
          date,
        });
      }

      const personalDate = monthDate(offset, 18);
      if (isPastOrToday(personalDate)) {
        await addTransaction({
          type: 'expense',
          category: 'Personal',
          amountCents: randInt(2200, 8500),
          description: random() < 0.5 ? 'Barber' : 'Skincare refill',
          date: personalDate,
        });
      }

      if (offset === -4 || offset === -2) {
        const travelDate = monthDate(offset, 20);
        if (isPastOrToday(travelDate)) {
          await addTransaction({
            type: 'expense',
            category: 'Travel',
            amountCents: randInt(38000, 62000),
            description: offset === -4 ? 'Flight to Lisbon' : 'Hotel \u2014 Porto',
            date: travelDate,
          });
        }
      }

      if (offset === -1) {
        const courseDate = monthDate(offset, 23);
        if (isPastOrToday(courseDate)) {
          await addTransaction({
            type: 'expense',
            category: 'Education',
            amountCents: 19900,
            description: 'Online course \u2014 design systems',
            date: courseDate,
          });
        }
      }
    }

    // Budgets for the current and previous month.
    const currentMonth = today.slice(0, 7);
    const previousMonthDate = new Date();
    previousMonthDate.setUTCMonth(previousMonthDate.getUTCMonth() - 1);
    const previousMonth = previousMonthDate.toISOString().slice(0, 7);

    const budgetPlan: Array<[string, number]> = [
      ['Housing', 200000],
      ['Groceries', 65000],
      ['Dining', 30000],
      ['Transport', 22000],
      ['Shopping', 35000],
      ['Utilities', 22000],
      ['Entertainment', 15000],
      ['Health', 15000],
    ];

    for (const month of [previousMonth, currentMonth]) {
      for (const [categoryName, limitCents] of budgetPlan) {
        const categoryId = cat(categoryName);
        if (!categoryId) continue;
        await run(
          `INSERT INTO budgets (id, user_id, category_id, month, limit_cents, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          newId(),
          userId,
          categoryId,
          month,
          limitCents,
          now,
          now,
        );
      }
    }

    // Savings goals and their contribution history.
    const goals: Array<{
      name: string;
      targetCents: number;
      savedCents: number;
      deadline: string | null;
      color: string;
      completed: boolean;
      contributions: Array<{ amountCents: number; date: string; note: string }>;
    }> = [
      {
        name: 'Emergency fund',
        targetCents: 1500000,
        savedCents: 925000,
        deadline: addMonths(8),
        color: '#C5A04B',
        completed: false,
        contributions: [
          { amountCents: 180000, date: monthDate(-5, 3), note: 'Monthly transfer' },
          { amountCents: 160000, date: monthDate(-4, 3), note: 'Monthly transfer' },
          { amountCents: 150000, date: monthDate(-3, 4), note: 'Monthly transfer' },
          { amountCents: 150000, date: monthDate(-2, 2), note: 'Monthly transfer' },
          { amountCents: 140000, date: monthDate(-1, 5), note: 'Bonus top-up' },
          { amountCents: 145000, date: monthDate(0, 2), note: 'Monthly transfer' },
        ],
      },
      {
        name: 'Japan in spring',
        targetCents: 450000,
        savedCents: 210000,
        deadline: addMonths(5),
        color: '#7B93B8',
        completed: false,
        contributions: [
          { amountCents: 70000, date: monthDate(-4, 9), note: 'Travel savings' },
          { amountCents: 70000, date: monthDate(-2, 9), note: 'Travel savings' },
          { amountCents: 70000, date: monthDate(0, 9), note: 'Travel savings' },
        ],
      },
      {
        name: 'Home studio',
        targetCents: 340000,
        savedCents: 340000,
        deadline: subtractDays(today, 21),
        color: '#7F9C6F',
        completed: true,
        contributions: [
          { amountCents: 180000, date: monthDate(-5, 14), note: 'Desk and chair' },
          { amountCents: 160000, date: monthDate(-1, 11), note: 'Audio interface' },
        ],
      },
      {
        name: 'New camera',
        targetCents: 240000,
        savedCents: 80000,
        deadline: addMonths(10),
        color: '#6E8CA0',
        completed: false,
        contributions: [
          { amountCents: 40000, date: monthDate(-2, 21), note: 'First deposit' },
          { amountCents: 40000, date: monthDate(0, 21), note: 'Second deposit' },
        ],
      },
    ];

    for (const goal of goals) {
      const goalId = newId();
      await run(
        `INSERT INTO goals (id, user_id, name, target_cents, deadline, color, created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        goalId,
        userId,
        goal.name,
        goal.targetCents,
        goal.deadline,
        goal.color,
        now,
        now,
        goal.completed ? subtractDays(today, 21) : null,
      );
      for (const contribution of goal.contributions) {
        await run(
          `INSERT INTO goal_contributions (id, goal_id, user_id, amount_cents, date, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          newId(),
          goalId,
          userId,
          contribution.amountCents,
          contribution.date,
          contribution.note,
          now,
        );
      }
    }

    const subscriptions: Array<{
      name: string;
      amountCents: number;
      interval: 'weekly' | 'monthly' | 'yearly';
      nextBillingDate: string;
      category: string | null;
      notes?: string;
    }> = [
      { name: 'Netflix', amountCents: 2299, interval: 'monthly', nextBillingDate: addDays(4), category: 'Entertainment' },
      { name: 'Spotify Premium', amountCents: 1199, interval: 'monthly', nextBillingDate: addDays(9), category: 'Entertainment' },
      { name: 'iCloud+ 200GB', amountCents: 299, interval: 'monthly', nextBillingDate: addDays(12), category: 'Utilities' },
      { name: 'Adobe Creative Cloud', amountCents: 5999, interval: 'monthly', nextBillingDate: addDays(17), category: 'Personal', notes: 'Annual plan, billed monthly' },
      { name: 'Fitness club', amountCents: 4500, interval: 'monthly', nextBillingDate: addDays(21), category: 'Health' },
      { name: 'Notion Plus', amountCents: 1000, interval: 'monthly', nextBillingDate: addDays(26), category: 'Utilities' },
      { name: 'Figma Professional', amountCents: 1500, interval: 'monthly', nextBillingDate: addDays(30), category: 'Utilities' },
      { name: 'Amazon Prime', amountCents: 13900, interval: 'yearly', nextBillingDate: addDays(45), category: 'Shopping' },
    ];

    for (const subscription of subscriptions) {
      await run(
        `INSERT INTO subscriptions
          (id, user_id, category_id, name, amount_cents, billing_interval, next_billing_date,
           billing_anchor_day, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        newId(),
        userId,
        subscription.category ? cat(subscription.category) : null,
        subscription.name,
        subscription.amountCents,
        subscription.interval,
        subscription.nextBillingDate,
        Number(subscription.nextBillingDate.slice(8, 10)),
        subscription.notes ?? null,
        now,
        now,
      );
    }
  });
}
