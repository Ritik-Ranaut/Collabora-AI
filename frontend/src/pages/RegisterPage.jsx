import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { registerAccount } from '../api/auth.js';
import {
  AlertBanner,
  extractFieldErrors,
  Field,
  PasswordInput,
  PasswordStrength,
  TextInput,
} from '../components/FormField.jsx';
import { useAuthStore } from '../stores/authStore.js';

export function RegisterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setSession = useAuthStore((state) => state.setSession);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const registerMutation = useMutation({
    mutationFn: registerAccount,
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
      navigate('/dashboard', {
        replace: true,
        state: { welcomeBanner: true },
      });
    },
    onError(error) {
      setFieldErrors(extractFieldErrors(error));
      setFormError(error.message || 'Unable to create your account.');
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setFieldErrors({});

    const nextErrors = {};
    if (fullName.trim().length < 2) {
      nextErrors.fullName = 'Full name must be at least 2 characters.';
    }
    if (!email.trim()) {
      nextErrors.email = 'Email is required.';
    }
    if (password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters.';
    }
    if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    registerMutation.mutate({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
    });
  }

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <section className="rounded-xl border border-line bg-panel p-7 shadow-xs">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">Register</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Create your account
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Join COLLABORA AI as a Workspace Member. Admins can update roles later.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          {formError ? <AlertBanner tone="error">{formError}</AlertBanner> : null}

          <Field id="reg-name" label="Full name" error={fieldErrors.fullName}>
            <TextInput
              id="reg-name"
              type="text"
              autoComplete="name"
              placeholder="Avery Chen"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </Field>

          <Field id="reg-email" label="Email address" error={fieldErrors.email}>
            <TextInput
              id="reg-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.org"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>

          <Field id="reg-password" label="Password" error={fieldErrors.password}>
            <PasswordInput
              id="reg-password"
              autoComplete="new-password"
              placeholder="Create a strong password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <PasswordStrength password={password} />
          </Field>

          <Field
            id="reg-confirm"
            label="Confirm password"
            error={fieldErrors.confirmPassword}
          >
            <PasswordInput
              id="reg-confirm"
              autoComplete="new-password"
              placeholder="Repeat your password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </Field>

          <button
            type="submit"
            disabled={registerMutation.isPending}
            className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:bg-accent/90 disabled:opacity-60"
          >
            {registerMutation.isPending ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
