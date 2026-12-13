import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { playSound, type SoundName } from '../lib/sound';

type ToastTone = 'success' | 'error' | 'info';

type ToastOptions = {
  /** Override the default tone sound, or silence it when the action plays its own. */
  sound?: SoundName | false;
};

type Toast = {
  id: number;
  message: string;
  tone: ToastTone;
};

type ToastContextValue = {
  success: (message: string, options?: ToastOptions) => void;
  error: (message: string, options?: ToastOptions) => void;
  info: (message: string, options?: ToastOptions) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const TOAST_LIFETIME = 4500;

const toneStyles: Record<ToastTone, string> = {
  success: 'border-positive/25 bg-surface text-ink',
  error: 'border-negative/30 bg-surface text-ink',
  info: 'border-line-strong bg-surface text-ink',
};

const toneIcons: Record<ToastTone, typeof Info> = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
};

const toneIconColors: Record<ToastTone, string> = {
  success: 'text-positive',
  error: 'text-negative',
  info: 'text-gold-dark',
};

const toneBars: Record<ToastTone, string> = {
  success: 'bg-positive/50',
  error: 'bg-negative/50',
  info: 'bg-gold/60',
};

const toneSounds: Record<ToastTone, SoundName> = {
  success: 'success',
  error: 'error',
  info: 'tap',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const remove = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (message: string, tone: ToastTone, options?: ToastOptions) => {
      const id = Date.now() + Math.random();
      setToasts((current) => [...current.slice(-2), { id, message, tone }]);
      if (options?.sound !== false) playSound(options?.sound ?? toneSounds[tone]);
      window.setTimeout(() => remove(id), TOAST_LIFETIME);
    },
    [remove],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      success: (message: string, options?: ToastOptions) => push(message, 'success', options),
      error: (message: string, options?: ToastOptions) => push(message, 'error', options),
      info: (message: string, options?: ToastOptions) => push(message, 'info', options),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-6 sm:items-end">
        {toasts.map((toast) => {
          const Icon = toneIcons[toast.tone];
          return (
            <div
              key={toast.id}
              role="status"
              className={cn(
                'animate-rise pointer-events-auto relative flex w-full max-w-sm items-start gap-2.5 overflow-hidden rounded-xl border px-3.5 py-3 shadow-float',
                toneStyles[toast.tone],
              )}
            >
              <Icon className={cn('mt-0.5 size-4 shrink-0', toneIconColors[toast.tone])} aria-hidden />
              <p className="flex-1 text-[13px] leading-snug">{toast.message}</p>
              <button
                type="button"
                onClick={() => remove(toast.id)}
                aria-label="Dismiss notification"
                className="rounded-full p-0.5 text-muted transition-colors hover:text-ink"
              >
                <X className="size-3.5" />
              </button>
              <span
                aria-hidden
                className={cn('animate-toast-timer absolute inset-x-0 bottom-0 h-[2px]', toneBars[toast.tone])}
                style={{ animationDuration: `${TOAST_LIFETIME}ms` }}
              />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
