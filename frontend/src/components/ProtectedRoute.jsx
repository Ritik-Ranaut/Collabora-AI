import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore.js';

export function FullPageLoader({ label = 'Checking your session...' }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <div className="rounded-lg border border-line bg-panel px-6 py-4 text-sm text-muted">
        {label}
      </div>
    </div>
  );
}

export function ProtectedRoute({ children, roles }) {
  const location = useLocation();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);

  if (status === 'initializing') {
    return <FullPageLoader />;
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (Array.isArray(roles) && roles.length > 0 && !roles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <section className="rounded-lg border border-down/30 bg-panel p-6">
          <p className="font-mono text-xs uppercase tracking-wider text-down">
            Access restricted
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-ink">
            You do not have permission to view this page
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Your current role ({user.roleLabel || user.role}) does not include access to
            this resource. Contact a Platform Admin if you need elevated permissions.
          </p>
        </section>
      </div>
    );
  }

  return children;
}

export function GuestOnlyRoute({ children }) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);

  if (status === 'initializing') {
    return <FullPageLoader />;
  }

  if (status === 'authenticated' && user) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}
