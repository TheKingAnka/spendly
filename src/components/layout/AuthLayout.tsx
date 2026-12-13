import type { ReactNode } from 'react';
import { Check, Volume2, VolumeX } from 'lucide-react';
import { Logo } from './Logo';
import { usePreferences } from '../../lib/preferences';
import { playSound } from '../../lib/sound';

const POINTS = [
  'Budgets that warn you before you overspend',
  'Savings goals with real contribution history',
  'Every subscription, totalled to the year',
];

export function AuthLayout({ children }: { children: ReactNode }) {
  const { sound, setSound } = usePreferences();

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.02fr_1fr]">
      <button
        type="button"
        onClick={() => {
          setSound(!sound);
          if (!sound) playSound('success');
        }}
        aria-label={sound ? 'Mute interface sounds' : 'Turn on interface sounds'}
        title={sound ? 'Mute interface sounds' : 'Turn on interface sounds'}
        className="fixed right-4 top-4 z-20 rounded-full border border-line bg-surface/85 p-2 text-ink-soft shadow-sm backdrop-blur transition-colors hover:bg-surface hover:text-ink sm:right-6 sm:top-6"
      >
        {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
      </button>
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-gold-soft/70 p-10 lg:flex xl:p-14">
        <div
          className="animate-drift pointer-events-none absolute -right-24 top-1/3 size-[420px] rounded-full border border-gold/20"
          style={{ animationDelay: '-4s' }}
          aria-hidden
        />
        <div
          className="animate-drift pointer-events-none absolute -right-10 top-[38%] size-[280px] rounded-full border border-gold/20"
          style={{ animationDelay: '-9s', animationDuration: '19s' }}
          aria-hidden
        />
        <Logo />

        <div className="relative max-w-md">
          <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.2em] text-gold-dark">
            Personal finance, refined
          </p>
          <h1 className="font-display text-[46px] leading-[1.06] text-ink xl:text-[54px]">
            Every dollar,
            <br />
            <span className="italic text-gold-dark">accounted for.</span>
          </h1>
          <p className="mt-4 max-w-sm text-[14px] leading-relaxed text-ink-soft">
            Spendly keeps your income, spending, budgets and goals in one calm place — so the
            numbers stop being a mystery.
          </p>
          <ul className="mt-8 space-y-2.5">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-[13px] text-ink-soft">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-surface text-gold-dark">
                  <Check className="size-2.5" strokeWidth={3} aria-hidden />
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[11.5px] text-muted">
          © {new Date().getFullYear()} Spendly. Built for one person: you.
        </p>
      </aside>

      <main className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
