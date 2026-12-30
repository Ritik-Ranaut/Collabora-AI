import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { resetPassword } from '../api/auth.js';
import {
  AlertBanner,
  extractFieldErrors,
  Field,
  PasswordInput,
  PasswordStrength,
  TextInput,
} from '../components/FormField.jsx';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const initialToken = searchParams.get('token') || '';

  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const mutation = useMutation({
    mutationFn: resetPassword,
    onSuccess(data) {
      setSuccessMessage(
        data.message || 'Your password has been reset. You can now sign in.',
      );
      setErrorMessage('');
      setPassword('');
      setConfirmPassword('');
    },
    onError(error) {
      setFieldErrors(extractFieldErrors(error));
      setErrorMessage(error.message || 'Unable to reset password.');
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    setFieldErrors({});
    setErrorMessage('');
    setSuccessMessage('');

    const nextErrors = {};
    if (!token.trim()) nextErrors.token = 'Reset token is required.';
    if (password.length < 8)
      nextErrors.password = 'Password must be at least 8 characters.';
    if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    mutation.mutate({ token: token.trim(), password });
  }

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <section className="rounded-xl border border-line bg-panel p-7 shadow-xs">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">
          Reset password
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Choose a new password
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Resetting your password signs out all existing sessions.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          {errorMessage ? <AlertBanner tone="error">{errorMessage}</AlertBanner> : null}
          {successMessage ? (
            <AlertBanner tone="success">
              {successMessage}{' '}
              <Link to="/login" className="font-semibold underline">
                Sign in now
              </Link>
            </AlertBanner>
          ) : null}

          {!initialToken ? (
            <Field
              id="reset-token"
              label="Reset token"
              error={fieldErrors.token}
              hint="Paste the token from your password reset link."
            >
              <TextInput
                id="reset-token"
                type="text"
                placeholder="Paste reset token"
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
            </Field>
          ) : null}

          <Field id="reset-password" label="New password" error={fieldErrors.password}>
            <PasswordInput
              id="reset-password"
              autoComplete="new-password"
              placeholder="Create a new password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <PasswordStrength password={password} />
          </Field>

          <Field
            id="reset-confirm"
            label="Confirm new password"
            error={fieldErrors.confirmPassword}
          >
            <PasswordInput
              id="reset-confirm"
              autoComplete="new-password"
              placeholder="Repeat your new password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </Field>

          <button
            type="submit"
            disabled={mutation.isPending}
            className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:bg-accent/90 disabled:opacity-60"
          >
            {mutation.isPending ? 'Updating password...' : 'Reset password'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          <Link to="/login" className="font-medium text-accent hover:underline">
            Return to sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
