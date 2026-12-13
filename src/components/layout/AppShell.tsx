import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  ChevronDown,
  LayoutDashboard,
  LineChart,
  LogOut,
  Menu,
  Moon,
  PiggyBank,
  Repeat2,
  Settings as SettingsIcon,
  Sparkles,
  Sun,
  Target,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/cn';
import { usePreferences } from '../../lib/preferences';
import { playSound } from '../../lib/sound';
import { Avatar, Badge } from '../ui';

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
};

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Workspace',
    items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true }],
  },
  {
    label: 'Manage',
    items: [
      { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
      { to: '/budgets', label: 'Budgets', icon: Wallet },
      { to: '/goals', label: 'Savings goals', icon: Target },
      { to: '/subscriptions', label: 'Subscriptions', icon: Repeat2 },
    ],
  },
  {
    label: 'Insights',
    items: [{ to: '/analytics', label: 'Analytics', icon: LineChart }],
  },
];

const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/transactions': 'Transactions',
  '/budgets': 'Budgets',
  '/goals': 'Savings goals',
  '/subscriptions': 'Subscriptions',
  '/analytics': 'Analytics',
  '/settings': 'Settings',
};

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-6">
        <Logo />
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4" aria-label="Main">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted/80">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-all duration-200',
                        isActive
                          ? 'bg-gold-soft text-gold-dark'
                          : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon className="size-[18px] shrink-0" aria-hidden />
                        <span className="truncate">{item.label}</span>
                        {isActive ? (
                          <span className="ml-auto size-1.5 rounded-full bg-gold" aria-hidden />
                        ) : null}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="mt-auto space-y-2 px-3 pb-5">
        <NavLink
          to="/settings"
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors',
              isActive ? 'bg-gold-soft text-gold-dark' : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
            )
          }
        >
          <SettingsIcon className="size-[18px]" aria-hidden />
          Settings
        </NavLink>
        <div className="mx-1 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink">
            <Sparkles className="size-3 text-gold-dark" aria-hidden />
            Private by design
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Only you can see your accounts and transactions.
          </p>
        </div>
      </div>
    </div>
  );
}

export function AppShell() {
  const { user, logout, patchUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const { sound, setSound } = usePreferences();

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const panel = drawerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();

    const focusable = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.offsetParent !== null);

    const desktop = window.matchMedia('(min-width: 1024px)');
    const onDesktop = () => {
      if (desktop.matches) setMobileOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        panel.focus();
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
    desktop.addEventListener('change', onDesktop);
    window.addEventListener('resize', onDesktop);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      desktop.removeEventListener('change', onDesktop);
      window.removeEventListener('resize', onDesktop);
      document.body.style.overflow = previousOverflow;
      if (mobileButtonRef.current?.isConnected) mobileButtonRef.current.focus();
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const title = PAGE_TITLES[location.pathname] ?? 'Spendly';
  const resolvedDark =
    user?.theme === 'dark' ||
    (user?.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const toggleTheme = async () => {
    if (user?.isDemo) return;
    try {
      await patchUser({ theme: resolvedDark ? 'light' : 'dark' });
    } catch {
      // Theme is a preference; ignore a failed save and let the next load retry.
    }
  };

  const toggleSound = () => {
    setSound(!sound);
    if (!sound) playSound('success');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] border-r border-line bg-surface lg:block">
        <SidebarContent />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-[#12100b]/40 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div
            id="mobile-navigation"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            className="animate-drawer absolute inset-y-0 left-0 w-[272px] border-r border-line bg-surface shadow-float"
          >
            <button
              ref={drawerCloseRef}
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-ink"
              aria-label="Close menu"
            >
              <X className="size-4" />
            </button>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-20 border-b border-line bg-canvas/85 backdrop-blur-md">
          <div className="flex h-16 items-center gap-3 px-5 md:px-8">
            <button
              ref={mobileButtonRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-ink-soft hover:bg-surface-2 lg:hidden"
              aria-label="Open menu"
              aria-expanded={mobileOpen}
              aria-controls="mobile-navigation"
            >
              <Menu className="size-5" />
            </button>
            <div className="min-w-0">
              <p className="hidden text-[10px] font-medium uppercase tracking-[0.16em] text-muted sm:block">
                Spendly workspace
              </p>
              <p className="truncate text-[14px] font-medium text-ink">{title}</p>
            </div>

            <div className="ml-auto flex items-center gap-2">
              {user?.isDemo ? (
                <span className="hidden sm:block">
                  <Badge tone="gold">
                    <Sparkles className="size-3" aria-hidden />
                    Demo data
                  </Badge>
                </span>
              ) : null}
              <button
                type="button"
                onClick={toggleSound}
                className="rounded-lg p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
                aria-label={sound ? 'Mute interface sounds' : 'Turn on interface sounds'}
                title={sound ? 'Mute interface sounds' : 'Turn on interface sounds'}
              >
                {sound ? <Volume2 className="size-[18px]" /> : <VolumeX className="size-[18px]" />}
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                disabled={Boolean(user?.isDemo)}
                className="rounded-lg p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-35"
                aria-label={resolvedDark ? 'Switch to light theme' : 'Switch to dark theme'}
                title={user?.isDemo ? 'Theme is fixed in the shared demo' : undefined}
              >
                {resolvedDark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
              </button>

              <div className="relative" ref={menuRef}>
                <button
                  ref={menuButtonRef}
                  type="button"
                  onClick={() => setMenuOpen((open) => !open)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-2 transition-colors hover:border-gold/50"
                >
                  <Avatar name={user?.name ?? 'Spendly'} className="size-8" />
                  <span className="hidden max-w-[9rem] truncate text-[13px] font-medium text-ink sm:block">
                    {user?.name ?? 'Account'}
                  </span>
                  <ChevronDown className={cn('size-3.5 text-muted transition-transform', menuOpen && 'rotate-180')} />
                </button>

                {menuOpen ? (
                  <div
                    role="menu"
                    className="animate-rise absolute right-0 top-[calc(100%+8px)] w-60 overflow-hidden rounded-xl border border-line bg-surface shadow-float"
                  >
                    <div className="border-b border-line px-4 py-3">
                      <p className="truncate text-[13px] font-medium text-ink">{user?.name}</p>
                      <p className="truncate text-[12px] text-muted">{user?.email}</p>
                    </div>
                    <div className="p-1.5">
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          navigate('/settings');
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
                      >
                        <SettingsIcon className="size-4" aria-hidden />
                        Settings
                      </button>
                      <button
                        role="menuitem"
                        type="button"
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-ink-soft transition-colors hover:bg-negative-soft hover:text-negative"
                      >
                        <LogOut className="size-4" aria-hidden />
                        Sign out
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1240px] px-5 py-6 md:px-8 md:py-8">
          <div key={location.pathname} className="animate-rise">
            {user?.isDemo ? (
              <div className="mb-5 flex items-start gap-2 rounded-xl border border-gold/30 bg-gold-soft px-3.5 py-2.5 text-[12.5px] leading-relaxed text-gold-dark">
                <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <p>
                  <span className="font-semibold">Demo workspace.</span> All accounts, transactions and
                  goals below are sample data for a fictional user. Nothing here is real money.
                </p>
              </div>
            ) : null}
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
