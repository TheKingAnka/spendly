export type CurrencyInfo = {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
};

export const CURRENCIES: CurrencyInfo[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
  { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', decimals: 2 },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', decimals: 2 },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', decimals: 2 },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr', decimals: 2 },
  { code: 'PLN', name: 'Polish Zloty', symbol: 'zł', decimals: 2 },
  { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč', decimals: 2 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2 },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 2 },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 2 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2 },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', decimals: 2 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', decimals: 2 },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', decimals: 2 },
];

export function getCurrency(code: string | undefined): CurrencyInfo {
  return CURRENCIES.find((currency) => currency.code === code) ?? CURRENCIES[0];
}

/** Minor units (stored) to major units (displayed). */
export function toMajor(minorUnits: number, code: string): number {
  return minorUnits / 10 ** getCurrency(code).decimals;
}

/** User input in major units to integer minor units. Returns null when invalid. */
export function parseToMinor(value: string, code: string): number | null {
  let cleaned = value.replace(/\s/g, '').replace(/[^0-9.,-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === ',') return null;

  const negative = cleaned.startsWith('-');
  cleaned = cleaned.replace(/-/g, '');
  if (!cleaned) return null;

  const commaCount = (cleaned.match(/,/g) ?? []).length;
  const dotCount = (cleaned.match(/\./g) ?? []).length;

  if (commaCount > 0) {
    if (dotCount > 0) {
      // Both separators are present: the last one is the decimal separator.
      const decimalIndex = Math.max(cleaned.lastIndexOf(','), cleaned.lastIndexOf('.'));
      const integerPart = cleaned.slice(0, decimalIndex).replace(/[.,]/g, '');
      const fractionPart = cleaned.slice(decimalIndex + 1).replace(/[.,]/g, '');
      cleaned = `${integerPart}.${fractionPart}`;
    } else if (commaCount > 1) {
      // Several commas group thousands: 1,234,567.
      cleaned = cleaned.replace(/,/g, '');
    } else {
      const [whole, fraction] = cleaned.split(',');
      // One comma with one or two trailing digits is a decimal comma; three digits group thousands.
      cleaned = fraction.length > 0 && fraction.length <= 2
        ? `${whole}.${fraction}`
        : `${whole}${fraction}`;
    }
  }

  if ((cleaned.match(/\./g) ?? []).length > 1) return null;
  if (!cleaned || cleaned === '.') return null;

  const numeric = Number(`${negative ? '-' : ''}${cleaned}`);
  if (!Number.isFinite(numeric)) return null;
  const decimals = getCurrency(code).decimals;
  const factor = 10 ** decimals;
  return Math.round(numeric * factor);
}

export function minorToInput(minorUnits: number, code: string): string {
  const decimals = getCurrency(code).decimals;
  const major = minorUnits / 10 ** decimals;
  return decimals === 0 ? String(Math.round(major)) : major.toFixed(decimals);
}

const moneyFormatters = new Map<string, Intl.NumberFormat>();

/** Counted-up values call this many times a second, so keep each formatter once. */
function moneyFormatter(code: string, hideSymbol: boolean, compact: boolean): Intl.NumberFormat {
  const key = `${code}|${hideSymbol ? 'n' : 's'}|${compact ? 'c' : 'f'}`;
  const cached = moneyFormatters.get(key);
  if (cached) return cached;
  const currency = getCurrency(code);
  const formatter = new Intl.NumberFormat('en-US', {
    style: hideSymbol ? 'decimal' : 'currency',
    currency: currency.code,
    currencyDisplay: 'narrowSymbol',
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : currency.decimals,
    minimumFractionDigits: compact ? 0 : currency.decimals,
  });
  moneyFormatters.set(key, formatter);
  return formatter;
}

export function formatMoney(
  minorUnits: number,
  code: string,
  options: { compact?: boolean; signed?: boolean; hideSymbol?: boolean } = {},
): string {
  const currency = getCurrency(code);
  const value = Math.abs(minorUnits) / 10 ** currency.decimals;
  const formatted = moneyFormatter(
    currency.code,
    Boolean(options.hideSymbol),
    Boolean(options.compact),
  ).format(value);
  const sign = minorUnits < 0 ? '−' : options.signed ? '+' : '';
  return `${sign}${formatted}`;
}
