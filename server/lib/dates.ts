export type BillingInterval = 'weekly' | 'monthly' | 'yearly';

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Add one calendar interval to a YYYY-MM-DD date, clamping to the month end.
 * `anchorDay` keeps the original day of the month, so a rule that starts on the
 * 31st goes 31 Jan -> 28 Feb -> 31 Mar instead of drifting to the 28th for ever.
 */
export function addInterval(
  date: string,
  interval: BillingInterval,
  anchorDay = Number(date.slice(8, 10)),
): string {
  const [year, month, day] = date.split('-').map(Number);
  if (interval === 'weekly') {
    const next = new Date(Date.UTC(year, month - 1, day + 7));
    return next.toISOString().slice(0, 10);
  }
  const monthsToAdd = interval === 'monthly' ? 1 : 12;
  const targetMonthIndex = month - 1 + monthsToAdd;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const safeDay = Math.min(anchorDay, lastDay);
  return new Date(Date.UTC(targetYear, targetMonth, safeDay)).toISOString().slice(0, 10);
}

/** Advance a billing date past today without losing a month-end anchor. */
export function advanceBillingDate(
  date: string,
  interval: BillingInterval,
  anchorDay: number,
  today: string,
): string {
  let next = addInterval(date, interval, anchorDay);
  let guard = 0;
  // The bound only protects against bad data. A weekly date can be many years
  // overdue, so keep it high enough to always finish with a future date.
  while (next <= today && guard < 10_000) {
    next = addInterval(next, interval, anchorDay);
    guard += 1;
  }
  return next;
}
