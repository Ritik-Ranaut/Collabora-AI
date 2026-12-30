import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Settings, Shield, User as UserIcon } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logoutAccount } from '../api/auth.js';
import { isAdminRole } from '../constants/roles.js';
import { useAuthStore } from '../stores/authStore.js';
import { RoleBadge } from './FormField.jsx';

function navLinkClass({ isActive }) {
  return `rounded-md px-3 py-1.5 text-sm transition ${
    isActive
      ? 'bg-accent/10 font-medium text-accent'
      : 'text-muted hover:bg-paper hover:text-ink'
  }`;
}

export function AppLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const status = useAuthStore((state) => state.status);
  const clearSession = useAuthStore((state) => state.clearSession);

  async function handleLogout() {
    try {
      await logoutAccount();
    } catch {
      // Clear local session even if the server already revoked it.
    } finally {
      clearSession();
      queryClient.clear();
      navigate('/login');
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-panel/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-6">
            <Link to="/" className="shrink-0">
              <p className="text-xs font-semibold tracking-[0.2em] text-accent">
                COLLABORA AI
              </p>
              <p className="text-xs text-muted">Collective Intelligence</p>
            </Link>

            <nav aria-label="Primary" className="flex items-center gap-1">
              <NavLink to="/" end className={navLinkClass}>
                Status
              </NavLink>
              {status === 'authenticated' && user ? (
                <>
                  <NavLink to="/profile" className={navLinkClass}>
                    <span className="inline-flex items-center gap-1.5">
                      <UserIcon className="h-3.5 w-3.5" />
                      Profile
                    </span>
                  </NavLink>
                  <NavLink to="/settings" className={navLinkClass}>
                    <span className="inline-flex items-center gap-1.5">
                      <Settings className="h-3.5 w-3.5" />
                      Settings
                    </span>
                  </NavLink>
                  {isAdminRole(user.role) ? (
                    <NavLink to="/admin/users" className={navLinkClass}>
                      <span className="inline-flex items-center gap-1.5">
                        <Shield className="h-3.5 w-3.5" />
                        Users
                      </span>
                    </NavLink>
                  ) : null}
                </>
              ) : null}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {status === 'authenticated' && user ? (
              <>
                <div className="hidden items-center gap-2 sm:flex">
                  <RoleBadge role={user.role} />
                  <span className="text-sm text-ink">{user.fullName}</span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-sm text-ink transition hover:border-ink/40"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </>
            ) : status === 'unauthenticated' ? (
              <>
                <Link
                  to="/login"
                  className="rounded-md border border-line bg-panel px-3 py-1.5 text-sm text-ink transition hover:border-ink/40"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white transition hover:bg-accent/90"
                >
                  Create account
                </Link>
              </>
            ) : (
              <span className="font-mono text-xs text-muted">Loading...</span>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1">
        <Outlet />
      </div>
    </div>
  );
}
