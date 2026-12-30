import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CheckSquare,
  ChevronDown,
  Compass,
  FolderKanban,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search,
  Settings,
  Shield,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logoutAccount } from '../api/auth.js';
import { fetchNotifications, fetchWorkspaces } from '../api/workspaces.js';
import { isAdminRole } from '../constants/roles.js';
import { getInitials } from '../lib/utils.js';
import { useNotificationRealtime } from '../realtime/socket.js';
import { useAuthStore } from '../stores/authStore.js';
import { useUiStore } from '../stores/uiStore.js';
import { RoleBadge } from './FormField.jsx';
import { GlobalSearch } from './GlobalSearch.jsx';
import { Badge, Button } from './ui/primitives.jsx';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/workspaces', label: 'My Workspaces', icon: FolderKanban },
  { to: '/problems', label: 'Explore Problems', icon: Compass },
  { to: '/agents', label: 'Agent Control Room', icon: Bot },
  { to: '/knowledge', label: 'Knowledge Center', icon: BookOpen },
  { to: '/solutions', label: 'Solutions', icon: Lightbulb },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function sidebarLinkClass({ isActive }) {
  return `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
    isActive
      ? 'bg-accent/10 font-medium text-accent'
      : 'text-muted hover:bg-surface-2 hover:text-ink'
  }`;
}

function ThemeMenu() {
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const Icon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label="Change theme">
          <Icon className="h-4 w-4" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-36 rounded-xl border border-line bg-panel p-1.5 shadow-lg"
        >
          {[
            { value: 'light', label: 'Light', icon: Sun },
            { value: 'dark', label: 'Dark', icon: Moon },
            { value: 'system', label: 'System', icon: Monitor },
          ].map((option) => (
            <DropdownMenu.Item
              key={option.value}
              onSelect={() => setTheme(option.value)}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm outline-none ${
                theme === option.value
                  ? 'bg-accent/10 font-medium text-accent'
                  : 'text-ink hover:bg-surface-2'
              }`}
            >
              <option.icon className="h-3.5 w-3.5" />
              {option.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function GuestShell() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-panel/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
          <Link to="/" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent font-mono text-xs font-bold text-accent-foreground">
              CA
            </div>
            <div>
              <p className="text-xs font-bold tracking-[0.14em] text-ink">COLLABORA AI</p>
              <p className="hidden text-[11px] text-muted sm:block">
                Collective Intelligence
              </p>
            </div>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              to="/"
              className="hidden rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-ink sm:inline-flex"
            >
              System status
            </Link>
            <ThemeMenu />
            <Button variant="outline" size="sm" asChild className="px-2.5 sm:px-3">
              <Link to="/login">Sign in</Link>
            </Button>
            <Button size="sm" asChild className="px-2.5 sm:px-3">
              <Link to="/register">Register</Link>
            </Button>
          </div>
        </div>
      </header>
      <div className="flex-1">
        <Outlet />
      </div>
    </div>
  );
}

function SidebarContent({ user, pendingCount, onNavigate }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-4">
        <Link to="/dashboard" onClick={onNavigate} className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent font-mono text-xs font-bold text-accent-foreground">
            CA
          </div>
          <div>
            <p className="text-xs font-bold tracking-[0.14em] text-ink">COLLABORA AI</p>
            <p className="text-[10px] text-muted">Problem Solving Platform</p>
          </div>
        </Link>
      </div>

      <nav
        aria-label="Main navigation"
        className="flex-1 space-y-0.5 overflow-y-auto p-3"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              className={sidebarLinkClass}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.to === '/notifications' && pendingCount > 0 ? (
                <Badge tone="accent" className="ml-auto px-1.5 py-0 text-[10px]">
                  {pendingCount}
                </Badge>
              ) : null}
            </NavLink>
          );
        })}

        <div className="my-3 border-t border-line" />

        <NavLink to="/" end onClick={onNavigate} className={sidebarLinkClass}>
          <Activity className="h-4 w-4 shrink-0" />
          <span className="truncate">System Status</span>
        </NavLink>

        {isAdminRole(user.role) ? (
          <NavLink to="/admin/users" onClick={onNavigate} className={sidebarLinkClass}>
            <Shield className="h-4 w-4 shrink-0" />
            <span className="truncate">User Directory</span>
          </NavLink>
        ) : null}
      </nav>

      <div className="border-t border-line p-3">
        <Link
          to="/profile"
          onClick={onNavigate}
          className="flex items-center gap-2.5 rounded-lg p-2 transition hover:bg-surface-2"
        >
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.fullName}
              className="h-8 w-8 rounded-full border border-line object-cover"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-xs font-semibold text-accent">
              {getInitials(user.fullName)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-ink">{user.fullName}</p>
            <p className="truncate text-[11px] text-muted">{user.email}</p>
          </div>
        </Link>
      </div>
    </div>
  );
}

export function AppLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const status = useAuthStore((state) => state.status);
  const clearSession = useAuthStore((state) => state.clearSession);

  const sidebarOpen = useUiStore((state) => state.sidebarOpen);
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen);
  const setSearchOpen = useUiStore((state) => state.setSearchOpen);
  const activeWorkspaceId = useUiStore((state) => state.activeWorkspaceId);
  const setActiveWorkspaceId = useUiStore((state) => state.setActiveWorkspaceId);

  const isAuthenticated = status === 'authenticated' && Boolean(user);

  // Real-time push notifications via Socket.IO user room (no polling timer).
  useNotificationRealtime();

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', 'switcher'],
    queryFn: ({ signal }) => fetchWorkspaces({}, signal),
    enabled: isAuthenticated,
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications', 'count'],
    queryFn: ({ signal }) => fetchNotifications(signal),
    enabled: isAuthenticated,
  });

  async function handleLogout() {
    try {
      await logoutAccount();
    } catch {
      // Clear client state even if already revoked server-side.
    } finally {
      clearSession();
      queryClient.clear();
      navigate('/login');
    }
  }

  if (!isAuthenticated) {
    return <GuestShell />;
  }

  const workspaces = workspacesQuery.data || [];
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || null;
  const pendingCount =
    (notificationsQuery.data?.unreadCount || 0) +
    (notificationsQuery.data?.invitations?.length || 0);

  return (
    <div className="flex min-h-screen bg-paper text-ink">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-line bg-panel lg:block">
        <div className="sticky top-0 h-screen">
          <SidebarContent user={user} pendingCount={pendingCount} onNavigate={() => {}} />
        </div>
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {sidebarOpen ? (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/50 lg:hidden"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              className="fixed inset-y-0 left-0 z-50 w-72 border-r border-line bg-panel shadow-xl lg:hidden"
            >
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setSidebarOpen(false)}
                className="absolute right-3 top-4 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
              <SidebarContent
                user={user}
                pendingCount={pendingCount}
                onNavigate={() => setSidebarOpen(false)}
              />
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-line bg-panel/90 px-4 backdrop-blur lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-4 w-4" />
            </Button>

            {/* Workspace switcher */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="max-w-52 justify-between gap-2"
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <FolderKanban className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span className="truncate">
                      {activeWorkspace?.name || 'All workspaces'}
                    </span>
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={6}
                  className="z-50 max-h-80 w-64 overflow-y-auto rounded-xl border border-line bg-panel p-1.5 shadow-lg"
                >
                  <DropdownMenu.Item
                    onSelect={() => {
                      setActiveWorkspaceId(null);
                      navigate('/workspaces');
                    }}
                    className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-muted outline-none hover:bg-surface-2 hover:text-ink"
                  >
                    View all workspaces
                  </DropdownMenu.Item>
                  {workspaces.length > 0 ? (
                    <DropdownMenu.Separator className="my-1 h-px bg-line" />
                  ) : null}
                  {workspaces.map((ws) => (
                    <DropdownMenu.Item
                      key={ws.id}
                      onSelect={() => {
                        setActiveWorkspaceId(ws.id);
                        navigate(`/workspaces/${ws.id}`);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm text-ink outline-none hover:bg-surface-2"
                    >
                      <span className="truncate">{ws.name}</span>
                      <span className="text-[11px] text-muted">{ws.problemCount}</span>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>

            {/* Global search button */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden h-8 w-full max-w-xs items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/60 px-3 text-xs text-muted transition hover:border-muted/50 hover:text-ink sm:flex"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5" />
                Search workspaces & problems...
              </span>
              <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              className="sm:hidden"
              aria-label="Search"
              onClick={() => setSearchOpen(true)}
            >
              <Search className="h-4 w-4" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              aria-label="Notifications"
              asChild
              className="relative"
            >
              <Link to="/notifications">
                <Bell className="h-4 w-4" />
                {pendingCount > 0 ? (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent" />
                ) : null}
              </Link>
            </Button>

            <ThemeMenu />

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label="User menu"
                  className="ml-1 flex items-center gap-2 rounded-full border border-line bg-panel p-0.5 pr-2.5 text-sm transition hover:bg-surface-2"
                >
                  {user.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.fullName}
                      className="h-7 w-7 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-accent/15 font-mono text-[11px] font-semibold text-accent">
                      {getInitials(user.fullName)}
                    </div>
                  )}
                  <span className="hidden max-w-28 truncate text-xs font-medium text-ink md:inline">
                    {user.fullName}
                  </span>
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 w-60 rounded-xl border border-line bg-panel p-1.5 shadow-lg"
                >
                  <div className="px-2.5 py-2">
                    <p className="truncate text-sm font-medium text-ink">
                      {user.fullName}
                    </p>
                    <p className="truncate text-xs text-muted">{user.email}</p>
                    <div className="mt-2">
                      <RoleBadge role={user.role} />
                    </div>
                  </div>
                  <DropdownMenu.Separator className="my-1 h-px bg-line" />
                  <DropdownMenu.Item
                    onSelect={() => navigate('/profile')}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink outline-none hover:bg-surface-2"
                  >
                    <UserIcon className="h-3.5 w-3.5 text-muted" />
                    Profile
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => navigate('/settings')}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink outline-none hover:bg-surface-2"
                  >
                    <Settings className="h-3.5 w-3.5 text-muted" />
                    Account settings
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px bg-line" />
                  <DropdownMenu.Item
                    onSelect={handleLogout}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-down outline-none hover:bg-down/10"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </header>

        <div className="flex-1">
          <Outlet />
        </div>
      </div>

      <GlobalSearch />
    </div>
  );
}
