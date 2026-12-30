import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { requestPasswordReset } from '../api/auth.js';
import {
  AlertBanner,
  extractFieldErrors,
  Field,
  TextInput,
} from '../components/FormField.jsx';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const mutation = useMutation({
    mutationFn: requestPasswordReset,
    onSuccess(data) {
      setSuccessMessage(
        data.message ||
          'If an account exists for that email, a password reset link has been sent.',
      );
      setErrorMessage('');
    },
    onError(error) {
      setFieldErrors(extractFieldErrors(error));
      setErrorMessage(error.message || 'Could not process your request.');
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    setFieldErrors({});
    setErrorMessage('');
    setSuccessMessage('');

    if (!email.trim()) {
      setFieldErrors({ email: 'Email is required.' });
      return;
    }

    mutation.mutate(email.trim());
  }

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <section className="rounded-xl border border-line bg-panel p-7 shadow-xs">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">
          Account recovery
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Forgot your password?
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Enter your email address and we will send a single-use reset link if an account
          matches.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          {errorMessage ? <AlertBanner tone="error">{errorMessage}</AlertBanner> : null}
          {successMessage ? (
            <AlertBanner tone="success">{successMessage}</AlertBanner>
          ) : null}

          <Field id="forgot-email" label="Email address" error={fieldErrors.email}>
            <TextInput
              id="forgot-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.org"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>

          <button
            type="submit"
            disabled={mutation.isPending}
            className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:bg-accent/90 disabled:opacity-60"
          >
            {mutation.isPending ? 'Sending link...' : 'Send reset link'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          Remembered your password?{' '}
          <Link to="/login" className="font-medium text-accent hover:underline">
            Back to sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
