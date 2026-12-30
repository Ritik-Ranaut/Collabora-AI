import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { loginAccount } from '../api/auth.js';
import {
  AlertBanner,
  extractFieldErrors,
  Field,
  PasswordInput,
  TextInput,
} from '../components/FormField.jsx';
import { useAuthStore } from '../stores/authStore.js';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const setSession = useAuthStore((state) => state.setSession);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const from = location.state?.from || '/dashboard';

  const loginMutation = useMutation({
    mutationFn: loginAccount,
    onSuccess(data) {
      setSession({
        user: data.user,
        accessToken: data.accessToken,
        sessionId: data.sessionId,
      });
      queryClient.setQueryData(['me', 'profile'], {
        user: data.user,
        sessionId: data.sessionId,
      });
      navigate(from, { replace: true });
    },
    onError(error) {
      setFieldErrors(extractFieldErrors(error));
      setFormError(error.message || 'Unable to sign in. Please try again.');
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setFieldErrors({});

    const nextErrors = {};
    if (!email.trim()) nextErrors.email = 'Email is required.';
    if (!password) nextErrors.password = 'Password is required.';
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    loginMutation.mutate({ email: email.trim(), password });
  }

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <section className="rounded-xl border border-line bg-panel p-7 shadow-xs">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">Sign in</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Welcome back
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Sign in to manage your profile, preferences, and active sessions.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          {formError ? <AlertBanner tone="error">{formError}</AlertBanner> : null}

          <Field id="login-email" label="Email address" error={fieldErrors.email}>
            <TextInput
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.org"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>

          <Field id="login-password" label="Password" error={fieldErrors.password}>
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>

          <div className="flex justify-end">
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-accent hover:underline"
            >
              Forgot password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={loginMutation.isPending}
            className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:bg-accent/90 disabled:opacity-60"
          >
            {loginMutation.isPending ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          New to COLLABORA AI?{' '}
          <Link to="/register" className="font-medium text-accent hover:underline">
            Create an account
          </Link>
        </p>
      </section>
    </main>
  );
}
