import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { verifyEmail } from '../api/auth.js';
import { AlertBanner } from '../components/FormField.jsx';
import { useAuthStore } from '../stores/authStore.js';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const queryClient = useQueryClient();
  const setUser = useAuthStore((state) => state.setUser);
  const currentUser = useAuthStore((state) => state.user);
  const attemptedRef = useRef(false);

  const [state, setState] = useState(token ? 'verifying' : 'missing');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token || attemptedRef.current) {
      return;
    }
    attemptedRef.current = true;

    verifyEmail(token)
      .then((data) => {
        setState('verified');
        setMessage('Your email address has been verified.');
        if (currentUser && currentUser.id === data.user?.id) {
          setUser(data.user);
        }
        queryClient.invalidateQueries({ queryKey: ['me', 'profile'] });
      })
      .catch((error) => {
        setState('error');
        setMessage(error.message || 'Verification link is invalid or has expired.');
      });
  }, [token, currentUser, setUser, queryClient]);

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <section className="rounded-xl border border-line bg-panel p-7 shadow-xs">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">
          Email verification
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          {state === 'verified'
            ? 'Email confirmed'
            : state === 'verifying'
              ? 'Verifying your email...'
              : 'Verification link issue'}
        </h1>

        <div className="mt-5">
          {state === 'verifying' ? (
            <p className="text-sm text-muted">Please wait while we confirm your token.</p>
          ) : null}
          {state === 'verified' ? (
            <AlertBanner tone="success">{message}</AlertBanner>
          ) : null}
          {state === 'error' ? <AlertBanner tone="error">{message}</AlertBanner> : null}
          {state === 'missing' ? (
            <AlertBanner tone="warn">
              No verification token was provided in the link.
            </AlertBanner>
          ) : null}
        </div>

        <div className="mt-6 flex gap-3">
          <Link
            to={currentUser ? '/profile' : '/login'}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent/90"
          >
            {currentUser ? 'Go to profile' : 'Sign in'}
          </Link>
        </div>
      </section>
    </main>
  );
}
