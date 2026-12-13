import { createPortal } from 'react-dom';
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../../lib/cn';
import { useCountUp } from '../../lib/hooks';
import { formatMonth, shiftMonth } from '../../lib/format';
import { formatMoney } from '../../lib/currency';

/* ---------------------------------- Button --------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'soft' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-gold text-[#211d13] hover:bg-gold-dark hover:text-white shadow-[0_1px_2px_rgba(36,36,36,0.18)]',
  secondary:
    'bg-surface text-ink border border-line-strong hover:border-gold hover:bg-gold-soft/50',
  ghost: 'text-ink-soft hover:bg-surface-2 hover:text-ink',
  soft: 'bg-gold-soft text-gold-dark hover:bg-gold-soft-2',
  danger: 'bg-negative text-white hover:opacity-90 shadow-[0_1px_2px_rgba(36,36,36,0.14)]',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-[13px] rounded-[10px] gap-1.5',
  md: 'h-11 px-4 text-sm rounded-xl gap-2',
  lg: 'h-12 px-5 text-[15px] rounded-xl gap-2',
  icon: 'h-9 w-9 rounded-[10px] justify-center',
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon: Icon,
  iconRight: IconRight,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex select-none items-center justify-center font-medium transition-all duration-200 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50',
        variant === 'primary' && 'group/btn relative overflow-hidden',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      {...props}
    >
      {variant === 'primary' ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-white/25 blur-md transition-transform duration-700 ease-out group-hover/btn:translate-x-[420%]"
        />
      ) : null}
      {loading ? (
        <Loader2 className="size-4 animate-spin" aria-hidden />
      ) : Icon ? (
        <Icon className={cn(size === 'sm' ? 'size-3.5' : 'size-4')} aria-hidden />
      ) : null}
      {children}
      {IconRight && !loading ? <IconRight className="size-4" aria-hidden /> : null}
    </button>
  );
}

/* ----------------------------------- Card ---------------------------------- */

export function Card({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-[18px] border border-line bg-surface shadow-card', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-4', className)}>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
        {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

/* ---------------------------------- Fields --------------------------------- */

const controlBase =
  'w-full rounded-xl border border-line-strong bg-surface text-sm text-ink placeholder:text-muted/70 transition-all duration-200 hover:border-gold/60 focus:border-gold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gold/15 disabled:cursor-not-allowed disabled:opacity-60';

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label?: string;
  hint?: string;
  error?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label ? (
        <label htmlFor={htmlFor} className="block text-[13px] font-medium text-ink-soft">
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="text-[12px] font-medium text-negative">{error}</p>
      ) : hint ? (
        <p className="text-[12px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
  leadingIcon?: LucideIcon;
  trailing?: ReactNode;
};

export function Input({ className, invalid, leadingIcon: Icon, trailing, ...props }: InputProps) {
  return (
    <div className="relative">
      {Icon ? (
        <Icon
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
          aria-hidden
        />
      ) : null}
      <input
        className={cn(
          controlBase,
          'h-11 px-3.5',
          Icon ? 'pl-10' : null,
          trailing ? 'pr-10' : null,
          invalid && 'border-negative focus:border-negative focus-visible:ring-negative/15',
          className,
        )}
        {...props}
      />
      {trailing ? (
        <div className="absolute right-2 top-1/2 -translate-y-1/2">{trailing}</div>
      ) : null}
    </div>
  );
}

export function Select({
  className,
  invalid,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <div className="relative">
      <select
        className={cn(
          controlBase,
          'h-11 appearance-none px-3.5 pr-9',
          invalid && 'border-negative',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronRight
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 rotate-90 text-muted"
        aria-hidden
      />
    </div>
  );
}

export function Textarea({
  className,
  invalid,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      className={cn(controlBase, 'min-h-[88px] resize-y px-3.5 py-2.5', invalid && 'border-negative', className)}
      {...props}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200',
          checked ? 'bg-gold' : 'bg-surface-3',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 size-5 rounded-full bg-white shadow-sm transition-all duration-200',
            checked ? 'left-[22px]' : 'left-0.5',
          )}
        />
      </button>
    </div>
  );
}

/* ---------------------------------- Badge ---------------------------------- */

type BadgeTone = 'neutral' | 'gold' | 'positive' | 'negative' | 'warning';

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-ink-soft border-line',
  gold: 'bg-gold-soft text-gold-dark border-gold/25',
  positive: 'bg-positive-soft text-positive border-positive/20',
  negative: 'bg-negative-soft text-negative border-negative/20',
  warning: 'bg-warning-soft text-warning border-warning/25',
};

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide',
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function CategoryDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      className={cn('inline-block size-2.5 shrink-0 rounded-full', className)}
      style={{ backgroundColor: color }}
      aria-hidden
    />
  );
}

/* ---------------------------------- States --------------------------------- */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-5 animate-spin text-gold-dark', className)} aria-hidden />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-4 w-full', className)} aria-hidden />;
}

export function LoadingBlock({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-4">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  compact = false,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-[14px] border border-dashed border-line-strong/80 bg-surface-2/40 text-center',
        compact ? 'px-4 py-6' : 'px-6 py-12',
        className,
      )}
    >
      {Icon ? (
        <span className="mb-3 flex size-11 items-center justify-center rounded-full bg-surface text-gold-dark shadow-sm">
          <Icon className="size-5" aria-hidden />
        </span>
      ) : null}
      <p className="text-sm font-medium text-ink">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-[14px] border border-negative/20 bg-negative-soft/60 px-6 py-10 text-center',
        className,
      )}
    >
      <AlertCircle className="mb-2 size-5 text-negative" aria-hidden />
      <p className="text-sm font-medium text-ink">Could not load this data</p>
      <p className="mt-1 max-w-md text-[13px] text-muted">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function Progress({
  value,
  tone = 'gold',
  color,
  label,
  className,
}: {
  value: number;
  tone?: 'gold' | 'positive' | 'negative' | 'warning';
  /** A custom accent, used by savings goals. */
  color?: string;
  label?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const tones = {
    gold: 'bg-gold',
    positive: 'bg-positive',
    negative: 'bg-negative',
    warning: 'bg-warning',
  } as const;
  return (
    <div
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-surface-3', className)}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn(
          'animate-bar h-full rounded-full transition-[width] duration-700 ease-out',
          !color && tones[tone],
        )}
        style={{ width: `${clamped}%`, backgroundColor: color }}
      />
    </div>
  );
}

/* ----------------------------------- Stat ---------------------------------- */

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  delta,
  deltaTone = 'neutral',
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  delta?: string;
  deltaTone?: 'neutral' | 'positive' | 'negative';
  className?: string;
}) {
  return (
    <Card className={cn('relative overflow-hidden p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{label}</p>
        {Icon ? (
          <span className="flex size-8 items-center justify-center rounded-full bg-gold-soft text-gold-dark">
            <Icon className="size-4" aria-hidden />
          </span>
        ) : null}
      </div>
      <p className="mt-3 font-display text-[30px] leading-none text-ink">{value}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-muted">
        {delta ? (
          <span
            className={cn(
              'inline-flex items-center rounded-full px-2 py-0.5 font-medium',
              deltaTone === 'positive' && 'bg-positive-soft text-positive',
              deltaTone === 'negative' && 'bg-negative-soft text-negative',
              deltaTone === 'neutral' && 'bg-surface-2 text-ink-soft',
            )}
          >
            {delta}
          </span>
        ) : null}
        {hint ? <span className="min-w-0">{hint}</span> : null}
      </div>
    </Card>
  );
}

/* --------------------------------- Headings -------------------------------- */

/** Money that counts up from its previous value when new data arrives. */
export function AnimatedMoney({
  cents,
  currency,
  className,
}: {
  cents: number;
  currency: string;
  className?: string;
}) {
  const display = useCountUp(cents);
  return <span className={className}>{formatMoney(display, currency)}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-gold-dark">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-display text-[32px] leading-[1.1] text-ink sm:text-[36px]">{title}</h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionHeader({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-3 flex flex-wrap items-end justify-between gap-2', className)}>
      <div>
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/* ---------------------------------- Modal ---------------------------------- */

// Only the topmost dialog may trap focus or close on Escape.
const modalStack: Array<{ id: symbol; panel: HTMLDivElement | null }> = [];

// Several dialogs can overlap, so the scroll lock needs a shared owner.
let bodyLockCount = 0;
let bodyOverflowBeforeLock = '';

function lockBodyScroll(): void {
  bodyLockCount += 1;
  if (bodyLockCount === 1) {
    bodyOverflowBeforeLock = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
}

function unlockBodyScroll(): void {
  bodyLockCount = Math.max(0, bodyLockCount - 1);
  if (bodyLockCount === 0) {
    document.body.style.overflow = bodyOverflowBeforeLock;
    bodyOverflowBeforeLock = '';
  }
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const modalId = useRef(Symbol('spendly-modal')).current;

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    modalStack.push({ id: modalId, panel });
    lockBodyScroll();
    const isTop = () => modalStack[modalStack.length - 1]?.id === modalId;
    const selector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusable = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(selector) ?? []).filter(
        (element) => element.offsetParent !== null,
      );

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === 'Escape') {
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;

      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const timer = window.setTimeout(() => {
      if (!isTop()) return;
      const preferred = panel?.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([data-close]):not([data-autofocus-skip])',
      );
      (preferred ?? focusable()[0])?.focus();
    }, 60);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
      const index = modalStack.findIndex((item) => item.id === modalId);
      if (index >= 0) modalStack.splice(index, 1);
      unlockBodyScroll();

      const top = modalStack[modalStack.length - 1];
      if (!top) {
        if (previousFocus?.isConnected) previousFocus.focus();
        return;
      }
      if (previousFocus?.isConnected && top.panel?.contains(previousFocus)) {
        previousFocus.focus();
        return;
      }
      // The opener can disappear (for example, a removed contribution row).
      const fallback = top.panel?.querySelector<HTMLElement>(selector);
      (fallback ?? top.panel)?.focus();
    };
  }, [open]);

  if (!open) return null;

  const widths = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' } as const;

  return createPortal(
    <div
      className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-[#12100b]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'animate-rise max-h-[92vh] w-full overflow-y-auto rounded-t-[22px] border border-line bg-surface shadow-float sm:rounded-[20px]',
          widths[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
            {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
          </div>
          <button
            type="button"
            data-close
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-full p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2/40 px-5 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  tone = 'danger',
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-ink-soft">{description}</p>
    </Modal>
  );
}

/* --------------------------------- Controls -------------------------------- */

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  className,
  ariaLabel,
  disabled = false,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const groupRef = useRef<HTMLDivElement>(null);

  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = Math.max(0, options.findIndex((option) => option.value === value));
    const lastIndex = options.length - 1;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') nextIndex = currentIndex === lastIndex ? 0 : currentIndex + 1;
    if (event.key === 'ArrowLeft') nextIndex = currentIndex === 0 ? lastIndex : currentIndex - 1;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = lastIndex;
    const next = options[nextIndex];
    if (!next) return;
    onChange(next.value);
    groupRef.current
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [nextIndex]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="tablist"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      onKeyDown={move}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl bg-surface-2 p-1',
        disabled && 'opacity-50',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded-[9px] font-medium transition-all duration-200',
              size === 'sm' ? 'px-2.5 py-1 text-[12px]' : 'px-3 py-1.5 text-[12.5px]',
              active
                ? 'bg-surface text-ink shadow-sm'
                : 'text-muted hover:text-ink-soft',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function MonthPicker({
  value,
  onChange,
  allowNext = true,
  className,
}: {
  value: string;
  onChange: (month: string) => void;
  allowNext?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex items-center rounded-xl border border-line-strong bg-surface p-0.5',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onChange(shiftMonth(value, -1))}
        aria-label="Previous month"
        className="rounded-[9px] p-2 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
      >
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-[7.5rem] px-1 text-center text-[13px] font-medium text-ink">
        {formatMonth(value)}
      </span>
      <button
        type="button"
        onClick={() => onChange(shiftMonth(value, 1))}
        aria-label="Next month"
        disabled={!allowNext}
        className="rounded-[9px] p-2 text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-35"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search',
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cn(controlBase, 'h-10 pl-9 pr-9 text-[13px]')}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:bg-surface-2 hover:text-ink"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
  return (
    <span
      className={cn(
        'flex size-9 items-center justify-center rounded-full bg-gold-soft text-[12px] font-semibold text-gold-dark',
        className,
      )}
      aria-hidden
    >
      {letters}
    </span>
  );
}

export function TableShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('w-full overflow-x-auto', className)}>
      <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">{children}</table>
    </div>
  );
}

export function Th({ children, className, ...props }: HTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        'border-b border-line px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.1em] text-muted',
        className,
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, ...props }: HTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn('border-b border-line/70 px-4 py-3 align-middle', className)} {...props}>
      {children}
    </td>
  );
}
