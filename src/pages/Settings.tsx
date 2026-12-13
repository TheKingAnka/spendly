import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  Download,
  KeyRound,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserRound,
  Volume2,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  Switch,
} from '../components/ui';
import { api, ApiError, currentAuthEpoch, notifyUnauthorized } from '../lib/api';
import { CURRENCIES, getCurrency } from '../lib/currency';
import { formatDate, todayIso } from '../lib/format';
import { usePreferences } from '../lib/preferences';
import { playSound } from '../lib/sound';
import type { User } from '../lib/types';

type ThemePreference = 'light' | 'dark' | 'system';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export default function SettingsPage() {
  const { user, patchUser, logout, setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { sound, motion, setSound, setReducedMotion } = usePreferences();

  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const [activeSessions, setActiveSessions] = useState<number | null>(null);
  const [sessionsError, setSessionsError] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (user) setName(user.name);
  }, [user?.name]);

  useEffect(() => {
    let active = true;
    api
      .get<{ activeSessions: number }>('/auth/security')
      .then((response) => {
        if (!active) return;
        setActiveSessions(response.activeSessions);
        setSessionsError(false);
      })
      .catch(() => {
        if (!active) return;
        setActiveSessions(null);
        setSessionsError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!user) return null;

  const readOnly = user.isDemo;
  const currencyInfo = getCurrency(user.currency);

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setNameError('Enter your name.');
      return;
    }
    setNameError(null);
    setSavingProfile(true);
    try {
      await patchUser({ name: name.trim() });
      toast.success('Profile updated.');
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not update your profile.';
      toast.error(message);
    } finally {
      setSavingProfile(false);
    }
  };

  const changeTheme = async (theme: ThemePreference) => {
    if (readOnly) return;
    try {
      await patchUser({ theme });
    } catch {
      toast.error('Could not save your theme preference.');
    }
  };

  const changeCurrency = async (code: string) => {
    if (readOnly) return;
    try {
      await patchUser({ currency: code });
      toast.success(`Currency switched to ${code}. All amounts are shown in that currency.`);
    } catch {
      toast.error('Could not save your currency.');
    }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError('Use at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    setChangingPassword(true);
    try {
      await api.post('/auth/password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed. Other sessions stay signed in.');
    } catch (cause) {
      if (cause instanceof ApiError) {
        setPasswordError(cause.fields.currentPassword ?? cause.fields.newPassword ?? cause.message);
      } else {
        setPasswordError('Could not change your password.');
      }
    } finally {
      setChangingPassword(false);
    }
  };

  const exportData = async () => {
    setExporting(true);
    const requestEpoch = currentAuthEpoch();
    try {
      const response = await fetch('/api/auth/export', {
        credentials: 'same-origin',
        headers: { 'X-Spendly-Date': todayIso() },
      });
      if (response.status === 401) {
        notifyUnauthorized(requestEpoch);
        throw new Error('Export failed');
      }
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `spendly-export-${todayIso()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success('Your data export is downloading.');
    } catch {
      toast.error('Could not export your data. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const signOutOtherSessions = async () => {
    setSigningOutOthers(true);
    try {
      const response = await api.post<{ removed: number }>('/auth/logout-others');
      setActiveSessions(1);
      setSessionsError(false);
      toast.success(
        response.removed > 0
          ? `${response.removed} other ${response.removed === 1 ? 'session' : 'sessions'} signed out.`
          : 'No other sessions were open.',
      );
    } catch {
      toast.error('Could not sign out the other sessions.');
    } finally {
      setSigningOutOthers(false);
    }
  };

  const resetDemo = async () => {
    setResetting(true);
    try {
      const response = await api.post<{ user: User }>('/auth/demo/reset');
      setUser(response.user);
      setResetOpen(false);
      toast.success('Demo workspace reset with fresh sample data.');
      navigate('/');
    } catch {
      toast.error('Could not reset the demo workspace.');
    } finally {
      setResetting(false);
    }
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteOpen(false);
    setDeletePassword('');
    setDeleteError(null);
  };

  const deleteAccount = async () => {
    setDeleteError(null);
    if (!deletePassword) {
      setDeleteError('Enter your password.');
      return;
    }
    setDeleting(true);
    try {
      await api.delete('/auth/account', { password: deletePassword });
      setDeleteOpen(false);
      setDeletePassword('');
      toast.success('Your account and all its data were deleted.');
      // Clear the signed-in state before showing the sign-in page, otherwise
      // the login route redirects back to the dashboard for one render.
      await logout().catch(() => undefined);
      navigate('/login', { replace: true });
    } catch (cause) {
      setDeleteError(cause instanceof ApiError ? cause.message : 'Could not delete your account.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage your profile, currency, appearance and account security."
      />

      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Profile"
              description="How your name appears inside Spendly."
              action={<UserRound className="size-4 text-muted" aria-hidden />}
            />
            <form onSubmit={saveProfile} className="space-y-4 px-5 pb-5">
              <Field label="Full name" htmlFor="profile-name" error={nameError ?? undefined}>
                <Input
                  id="profile-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={readOnly}
                  invalid={Boolean(nameError)}
                />
              </Field>
              <Field label="Email address" htmlFor="profile-email" hint="Your email is used to sign in.">
                <Input id="profile-email" value={user.email} disabled readOnly />
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[12px] text-muted">
                  Member since {formatDate(user.createdAt.slice(0, 10), 'long')}
                </p>
                <Button type="submit" loading={savingProfile} disabled={readOnly} icon={Check}>
                  Save changes
                </Button>
              </div>
              {readOnly ? (
                <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12px] text-muted">
                  You are in the shared demo workspace. Profile, appearance and security changes are disabled.
                </p>
              ) : null}
            </form>
          </Card>

          <Card>
            <CardHeader
              title="Security"
              description="Change the password used to sign in."
              action={<ShieldCheck className="size-4 text-muted" aria-hidden />}
            />
            <form onSubmit={changePassword} className="space-y-4 px-5 pb-5">
              <Field label="Current password" htmlFor="current-password">
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  disabled={readOnly}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="New password" htmlFor="new-password" hint="At least 8 characters.">
                  <Input
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    disabled={readOnly}
                  />
                </Field>
                <Field label="Confirm new password" htmlFor="confirm-password">
                  <Input
                    id="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    disabled={readOnly}
                  />
                </Field>
              </div>
              {passwordError ? (
                <p className="flex items-center gap-1.5 text-[12.5px] text-negative">
                  <AlertCircle className="size-3.5" aria-hidden />
                  {passwordError}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12px] text-muted">
                  The new password applies to every session.
                </p>
                <Button type="submit" variant="secondary" loading={changingPassword} disabled={readOnly} icon={KeyRound}>
                  Update password
                </Button>
              </div>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
              <p className={`text-[12px] ${sessionsError ? 'text-negative' : 'text-muted'}`}>
                {sessionsError
                  ? 'Could not check active sessions.'
                  : activeSessions === null
                    ? 'Checking active sessions…'
                    : `Signed in on ${activeSessions} active ${activeSessions === 1 ? 'session' : 'sessions'}.`}
              </p>
              <Button
                variant="ghost"
                size="sm"
                icon={LogOut}
                onClick={signOutOtherSessions}
                loading={signingOutOthers}
              >
                Sign out other sessions
              </Button>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Preferences"
              description="Currency and appearance."
              action={<Wallet className="size-4 text-muted" aria-hidden />}
            />
            <div className="space-y-5 px-5 pb-5">
              <Field
                label="Currency"
                htmlFor="currency"
                hint={`${currencyInfo.name} — ${currencyInfo.symbol}. This changes the display only; no conversion is applied.`}
              >
                <Select
                  id="currency"
                  value={user.currency}
                  onChange={(event) => changeCurrency(event.target.value)}
                  disabled={readOnly}
                >
                  {CURRENCIES.map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.code} — {currency.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <div>
                <p className="mb-1.5 text-[13px] font-medium text-ink-soft">Theme</p>
                <SegmentedControl
                  options={THEME_OPTIONS}
                  value={user.theme}
                  onChange={changeTheme}
                  ariaLabel="Theme preference"
                  className="w-full justify-between"
                  disabled={readOnly}
                />
                <p className="mt-1.5 text-[12px] text-muted">
                  {readOnly ? 'The theme is fixed in the shared demo.' : 'System follows your device setting.'}
                </p>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Sound & motion"
              description="Small feedback for everyday actions."
              action={<Volume2 className="size-4 text-muted" aria-hidden />}
            />
            <div className="space-y-5 px-5 pb-5">
              <Switch
                checked={sound}
                onChange={(next) => {
                  setSound(next);
                  if (next) playSound('success');
                }}
                label="Interface sounds"
                description="A soft chime on save, a coin drop for savings, a low note for errors."
              />
              <Switch
                checked={motion === 'full'}
                onChange={(next) => setReducedMotion(!next)}
                label="Animations"
                description="Entrance motion, counting totals and the gold coin celebration."
              />
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <p className="text-[12px] text-muted">Saved in this browser.</p>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Volume2}
                  onClick={() => playSound('success')}
                  disabled={!sound}
                >
                  Test sound
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Data management"
              description="Your records, in your hands."
              action={<Download className="size-4 text-muted" aria-hidden />}
            />
            <div className="space-y-4 px-5 pb-5">
              {readOnly ? (
                <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
                  <p className="text-[13px] font-medium text-ink">Reset demo workspace</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted">
                    Restore the original sample transactions, budgets, goals and subscriptions.
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-3"
                    icon={RotateCcw}
                    onClick={() => setResetOpen(true)}
                    loading={resetting}
                  >
                    Reset demo data
                  </Button>
                </div>
              ) : null}

              <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
                <p className="text-[13px] font-medium text-ink">Export everything</p>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">
                  Download a JSON file with your profile, transactions, budgets, goals and
                  subscriptions.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={exportData}
                  loading={exporting}
                  icon={Download}
                >
                  Download export
                </Button>
              </div>

              <div className="rounded-xl border border-negative/20 bg-negative-soft/50 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-medium text-ink">Delete account</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-muted">
                      This removes your account and every record in it. This cannot be undone.
                    </p>
                  </div>
                  <Badge tone="negative">Permanent</Badge>
                </div>
                <Button
                  variant="danger"
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    setDeletePassword('');
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                  disabled={readOnly}
                  icon={Trash2}
                >
                  Delete account
                </Button>
                {readOnly ? (
                  <p className="mt-2 text-[11.5px] text-muted">The demo account cannot be deleted.</p>
                ) : null}
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-start gap-3">
              <span className="flex size-9 items-center justify-center rounded-full bg-gold-soft text-gold-dark">
                <LogOut className="size-4" aria-hidden />
              </span>
              <div className="flex-1">
                <p className="text-[13px] font-medium text-ink">Finished for now?</p>
                <p className="mt-0.5 text-[12px] text-muted">
                  Signing out clears this browser session.
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-2 -ml-2"
                  onClick={async () => {
                    await logout();
                    navigate('/login', { replace: true });
                  }}
                >
                  Sign out
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={resetDemo}
        loading={resetting}
        title="Reset the demo workspace?"
        description="Every change made in this demo will be removed and the original sample data will be restored. You stay signed in."
        confirmLabel="Reset demo data"
        tone="primary"
      />

      <Modal
        open={deleteOpen}
        onClose={closeDeleteModal}
        title="Delete your account?"
        description="Every transaction, budget, goal and subscription will be removed."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={closeDeleteModal} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={deleteAccount} loading={deleting} icon={Trash2}>
              Delete permanently
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] leading-relaxed text-ink-soft">
            Type your password to confirm. There is no undo.
          </p>
          <Field label="Password" htmlFor="delete-password" error={deleteError ?? undefined}>
            <Input
              id="delete-password"
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
              invalid={Boolean(deleteError)}
            />
          </Field>
        </div>
      </Modal>

    </div>
  );
}
