import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ResponsiveContainer } from 'recharts';
import { EmptyState, ErrorState, Skeleton } from './index';
import { cn } from '../../lib/cn';

export const CHART_COLORS = [
  '#C5A04B',
  '#7B93B8',
  '#7F9C6F',
  '#B08968',
  '#A67C9B',
  '#7FA3A0',
  '#C98C5A',
  '#9A8AA6',
  '#9C9A92',
  '#B98A6A',
  '#6E8CA0',
  '#B4483C',
];

export const AXIS_PROPS = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 11 },
  tickMargin: 8,
} as const;

export const GRID_PROPS = {
  strokeDasharray: '2 6',
  vertical: false,
} as const;

export type TooltipEntry = {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
};

export function ChartTooltip({
  active,
  payload,
  label,
  currency,
  formatMoney,
  labelFormatter,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  currency: string;
  formatMoney: (cents: number, currency: string) => string;
  labelFormatter?: (label: string | number) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="min-w-[9rem] rounded-xl border border-line bg-surface/95 px-3 py-2.5 shadow-float backdrop-blur">
      {label !== undefined ? (
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-muted">
          {labelFormatter ? labelFormatter(label) : String(label)}
        </p>
      ) : null}
      <div className="space-y-1">
        {payload.map((entry, index) => {
          const numeric = typeof entry.value === 'number' ? entry.value : Number(entry.value ?? 0);
          return (
            <div key={`${entry.dataKey ?? index}`} className="flex items-center justify-between gap-4 text-[12px]">
              <span className="flex items-center gap-1.5 text-ink-soft">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: entry.color ?? CHART_COLORS[index % CHART_COLORS.length] }}
                />
                {entry.name}
              </span>
              <span className="font-medium text-ink">
                {Number.isFinite(numeric) ? formatMoney(numeric, currency) : '—'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ChartCard({
  title,
  description,
  action,
  children,
  height = 280,
  loading = false,
  error,
  onRetry,
  empty = false,
  emptyLabel = 'No data for this period yet.',
  emptyIcon,
  footer,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  height?: number;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  empty?: boolean;
  emptyLabel?: string;
  emptyIcon?: LucideIcon;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'rounded-[18px] border border-line bg-surface shadow-card',
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div>
          <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
          {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
        </div>
        {action ? <div className="flex items-center gap-2">{action}</div> : null}
      </header>
      <div className="px-2 pt-4 pb-2">
        {loading ? (
          <div className="flex items-center justify-center px-4" style={{ height }}>
            <div className="w-full space-y-3">
              <Skeleton className="h-[58%] w-full rounded-xl" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          </div>
        ) : error ? (
          <div className="px-3" style={{ minHeight: height }}>
            <ErrorState message={error} onRetry={onRetry} />
          </div>
        ) : empty ? (
          <div className="px-3" style={{ minHeight: height }}>
            <EmptyState icon={emptyIcon} title="Nothing here yet" description={emptyLabel} compact />
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={height}>
            {children as React.ReactElement}
          </ResponsiveContainer>
        )}
      </div>
      {footer ? <div className="border-t border-line px-5 py-3">{footer}</div> : null}
    </section>
  );
}

export function ChartLegend({
  items,
  className,
}: {
  items: Array<{ label: string; color: string; value?: string }>;
  className?: string;
}) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5 text-[12px] text-ink-soft">
          <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
          <span>{item.label}</span>
          {item.value ? <span className="font-medium text-ink">{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}
