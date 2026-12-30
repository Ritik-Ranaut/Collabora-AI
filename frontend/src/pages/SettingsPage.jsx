import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, ShieldCheck, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { logoutAllDevices } from '../api/auth.js';
import {
  changeMyPassword,
  fetchMyProfile,
  fetchMySessions,
  revokeOtherSessions,
  revokeSession,
  updateMyPreferences,
} from '../api/users.js';
import {
  AlertBanner,
  extractFieldErrors,
  Field,
  PasswordInput,
  PasswordStrength,
  TextInput,
} from '../components/FormField.jsx';
import { useAuthStore } from '../stores/authStore.js';

function formatTimestamp(value) {
  if (!value) return 'Unknown';
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

export function SettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setSession = useAuthStore((state) => state.setSession);
  const setUser = useAuthStore((state) => state.setUser);
  const clearSession = useAuthStore((state) => state.clearSession);

  const profileQuery = useQuery({
    queryKey: ['me', 'profile'],
    queryFn: ({ signal }) => fetchMyProfile(signal),
  });

  const sessionsQuery = useQuery({
    queryKey: ['me', 'sessions'],
    queryFn: ({ signal }) => fetchMySessions(signal),
  });

  const user = profileQuery.data?.user;

  const [theme, setTheme] = useState('system');
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [productUpdates, setProductUpdates] = useState(false);
  const [timezone, setTimezone] = useState('UTC');
  const [language, setLanguage] = useState('en');
  const [prefFeedback, setPrefFeedback] = useState(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwErrors, setPwErrors] = useState({});
  const [pwFeedback, setPwFeedback] = useState(null);

  const [sessionFeedback, setSessionFeedback] = useState(null);

  useEffect(() => {
    const prefs = user?.preferences;
    if (!prefs) return;
    setTheme(prefs.theme || 'system');
    setEmailNotifications(Boolean(prefs.emailNotifications));
    setProductUpdates(Boolean(prefs.productUpdates));
    setTimezone(prefs.timezone || 'UTC');
    setLanguage(prefs.language || 'en');
  }, [user]);

  const prefMutation = useMutation({
    mutationFn: updateMyPreferences,
    onSuccess(data) {
      setUser(data.user);
      queryClient.setQueryData(['me', 'profile'], (prev) => ({
        ...prev,
        user: data.user,
      }));
      setPrefFeedback({ tone: 'success', text: 'Preferences saved.' });
    },
    onError(error) {
      setPrefFeedback({
        tone: 'error',
        text: error.message || 'Unable to save preferences.',
      });
    },
  });

  const passwordMutation = useMutation({
    mutationFn: changeMyPassword,
    onSuccess(data) {
      if (data.accessToken && data.user) {
        setSession({
          user: data.user,
          accessToken: data.accessToken,
          sessionId: data.sessionId,
        });
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwErrors({});
      setPwFeedback({
        tone: 'success',
        text:
          data.revokedSessions > 0
            ? `Password updated and ${data.revokedSessions} other session(s) signed out.`
            : 'Password updated successfully.',
      });
      queryClient.invalidateQueries({ queryKey: ['me', 'sessions'] });
    },
    onError(error) {
      setPwErrors(extractFieldErrors(error));
      setPwFeedback({
        tone: 'error',
        text: error.message || 'Could not update password.',
      });
    },
  });

  const revokeOneMutation = useMutation({
    mutationFn: revokeSession,
    onSuccess() {
      setSessionFeedback({ tone: 'success', text: 'Session revoked.' });
      queryClient.invalidateQueries({ queryKey: ['me', 'sessions'] });
    },
    onError(error) {
      setSessionFeedback({
        tone: 'error',
        text: error.message || 'Could not revoke session.',
      });
    },
  });

  const revokeOthersMutation = useMutation({
    mutationFn: revokeOtherSessions,
    onSuccess(data) {
      setSessionFeedback({
        tone: 'success',
        text:
          data.revokedSessions > 0
            ? `Revoked ${data.revokedSessions} other active session(s).`
            : 'No other active sessions to revoke.',
      });
      queryClient.invalidateQueries({ queryKey: ['me', 'sessions'] });
    },
    onError(error) {
      setSessionFeedback({
        tone: 'error',
        text: error.message || 'Could not revoke other sessions.',
      });
    },
  });

  const logoutAllMutation = useMutation({
    mutationFn: logoutAllDevices,
    onSuccess() {
      clearSession();
      queryClient.clear();
      navigate('/login', { replace: true });
    },
  });

  function handlePreferencesSubmit(event) {
    event.preventDefault();
    setPrefFeedback(null);
    prefMutation.mutate({
      theme,
      emailNotifications,
      productUpdates,
      timezone: timezone.trim() || 'UTC',
      language: language.trim() || 'en',
    });
  }

  function handlePasswordSubmit(event) {
    event.preventDefault();
    setPwFeedback(null);
    setPwErrors({});

    const nextErrors = {};
    if (!currentPassword) nextErrors.currentPassword = 'Current password is required.';
    if (newPassword.length < 8) {
      nextErrors.newPassword = 'New password must be at least 8 characters.';
    }
    if (newPassword !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setPwErrors(nextErrors);
      return;
    }

    passwordMutation.mutate({ currentPassword, newPassword });
  }

  const sessions = sessionsQuery.data || [];

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-6 py-8">
      <div className="border-b border-line pb-5">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">
          Account settings
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Preferences & security
        </h1>
        <p className="mt-1 text-sm text-muted">
          Control how COLLABORA AI works for you and manage active sign-ins.
        </p>
      </div>

      {/* Account Preferences */}
      <form
        onSubmit={handlePreferencesSubmit}
        className="space-y-5 rounded-xl border border-line bg-panel p-6"
      >
        <div>
          <h2 className="text-lg font-semibold text-ink">Account preferences</h2>
          <p className="mt-1 text-sm text-muted">
            Personalize display defaults and notification settings.
          </p>
        </div>

        {prefFeedback ? (
          <AlertBanner tone={prefFeedback.tone}>{prefFeedback.text}</AlertBanner>
        ) : null}

        <div className="grid gap-5 sm:grid-cols-3">
          <Field id="pref-theme" label="Theme preference">
            <select
              id="pref-theme"
              value={theme}
              onChange={(event) => setTheme(event.target.value)}
              className="w-full rounded-md border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:bg-panel focus:outline-none"
            >
              <option value="system">System default</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </Field>

          <Field id="pref-timezone" label="Timezone">
            <TextInput
              id="pref-timezone"
              type="text"
              placeholder="UTC"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            />
          </Field>

          <Field id="pref-language" label="Language">
            <TextInput
              id="pref-language"
              type="text"
              placeholder="en"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
            />
          </Field>
        </div>

        <div className="space-y-3 pt-1">
          <label className="flex items-start gap-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={emailNotifications}
              onChange={(event) => setEmailNotifications(event.target.checked)}
              className="mt-1 h-4 w-4 rounded border-line accent-accent"
            />
            <span>
              <span className="font-medium">Email notifications</span>
              <span className="block text-xs text-muted">
                Receive security alerts and workflow status updates by email.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={productUpdates}
              onChange={(event) => setProductUpdates(event.target.checked)}
              className="mt-1 h-4 w-4 rounded border-line accent-accent"
            />
            <span>
              <span className="font-medium">Product updates</span>
              <span className="block text-xs text-muted">
                Hear occasionally about new COLLABORA AI capabilities.
              </span>
            </span>
          </label>
        </div>

        <div className="flex justify-end border-t border-line pt-4">
          <button
            type="submit"
            disabled={prefMutation.isPending}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent/90 disabled:opacity-60"
          >
            {prefMutation.isPending ? 'Saving...' : 'Save preferences'}
          </button>
        </div>
      </form>

      {/* Change Password */}
      <form
        onSubmit={handlePasswordSubmit}
        className="space-y-5 rounded-xl border border-line bg-panel p-6"
        noValidate
      >
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-accent" />
          <div>
            <h2 className="text-lg font-semibold text-ink">Change password</h2>
            <p className="mt-1 text-sm text-muted">
              Updating your password rotates this session and signs out your other
              devices.
            </p>
          </div>
        </div>

        {pwFeedback ? (
          <AlertBanner tone={pwFeedback.tone}>{pwFeedback.text}</AlertBanner>
        ) : null}

        <div className="grid gap-4 sm:max-w-md">
          <Field
            id="pw-current"
            label="Current password"
            error={pwErrors.currentPassword}
          >
            <PasswordInput
              id="pw-current"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </Field>

          <Field id="pw-new" label="New password" error={pwErrors.newPassword}>
            <PasswordInput
              id="pw-new"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <PasswordStrength password={newPassword} />
          </Field>

          <Field
            id="pw-confirm"
            label="Confirm new password"
            error={pwErrors.confirmPassword}
          >
            <PasswordInput
              id="pw-confirm"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </Field>
        </div>

        <div className="flex justify-end border-t border-line pt-4">
          <button
            type="submit"
            disabled={passwordMutation.isPending}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent/90 disabled:opacity-60"
          >
            {passwordMutation.isPending ? 'Updating...' : 'Update password'}
          </button>
        </div>
      </form>

      {/* Active Sessions */}
      <section className="space-y-5 rounded-xl border border-line bg-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-ink">Active sessions</h2>
            <p className="mt-1 text-sm text-muted">
              Review devices that currently hold a valid refresh session.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => revokeOthersMutation.mutate()}
              disabled={revokeOthersMutation.isPending}
              className="rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-medium text-ink transition hover:border-ink/40 disabled:opacity-60"
            >
              Sign out other devices
            </button>
            <button
              type="button"
              onClick={() => logoutAllMutation.mutate()}
              disabled={logoutAllMutation.isPending}
              className="rounded-md border border-down/30 bg-down/5 px-3 py-1.5 text-xs font-medium text-down transition hover:bg-down/10 disabled:opacity-60"
            >
              Sign out everywhere
            </button>
          </div>
        </div>

        {sessionFeedback ? (
          <AlertBanner tone={sessionFeedback.tone}>{sessionFeedback.text}</AlertBanner>
        ) : null}

        {sessionsQuery.isLoading ? (
          <p className="text-sm text-muted">Loading active sessions...</p>
        ) : sessionsQuery.isError ? (
          <AlertBanner tone="error">
            {sessionsQuery.error?.message || 'Unable to load active sessions.'}
          </AlertBanner>
        ) : sessions.length === 0 ? (
          <p className="text-sm text-muted">No active sessions found.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {sessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
              >
                <div className="flex items-start gap-3">
                  <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink">
                        {session.deviceLabel || 'Unknown device'}
                      </span>
                      {session.isCurrent ? (
                        <span className="rounded-full border border-ok/30 bg-ok/10 px-2 py-0.5 font-mono text-[10px] uppercase text-ok">
                          Current
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      {session.ipAddress || 'unknown IP'} · Last active{' '}
                      {formatTimestamp(session.lastUsedAt)}
                    </p>
                  </div>
                </div>

                {!session.isCurrent ? (
                  <button
                    type="button"
                    onClick={() => revokeOneMutation.mutate(session.id)}
                    disabled={revokeOneMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs text-muted transition hover:border-down/40 hover:text-down"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
