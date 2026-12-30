import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { FolderKanban, Plus, Search, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchWorkspaces } from '../api/workspaces.js';
import { AlertBanner } from '../components/FormField.jsx';
import { CreateWorkspaceDialog } from '../components/SharedModals.jsx';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
} from '../components/ui/primitives.jsx';
import { isPlatformAdmin } from '../constants/roles.js';
import { DOMAIN_LABELS, formatRelativeTime } from '../lib/utils.js';
import { useAuthStore } from '../stores/authStore.js';

export function WorkspacesPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [search, setSearch] = useState('');
  const [domain, setDomain] = useState('');
  const [scope, setScope] = useState('mine');
  const [createOpen, setCreateOpen] = useState(false);

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', { search, domain, scope }],
    queryFn: ({ signal }) =>
      fetchWorkspaces(
        {
          scope: isPlatformAdmin(user?.role) ? scope : 'mine',
          domain: domain || undefined,
          search: search.trim() || undefined,
        },
        signal,
      ),
  });

  const workspaces = workspacesQuery.data || [];

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Workspaces"
        title="My Workspaces"
        description="Collaborate with domain experts, manage problem statements, and gather verified evidence."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create workspace
          </Button>
        }
      />

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <Input
            type="search"
            placeholder="Search workspaces..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          aria-label="Filter by domain"
          value={domain}
          onChange={(event) => setDomain(event.target.value)}
          className="w-44"
        >
          <option value="">All domains</option>
          {Object.entries(DOMAIN_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
        {isPlatformAdmin(user?.role) ? (
          <Select
            aria-label="Workspace scope"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            className="w-40"
          >
            <option value="mine">My memberships</option>
            <option value="all">All workspaces</option>
          </Select>
        ) : null}
      </div>

      {workspacesQuery.isError ? (
        <AlertBanner tone="error">
          {workspacesQuery.error?.message || 'Unable to load workspaces.'}
        </AlertBanner>
      ) : null}

      {workspacesQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : workspaces.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No workspaces found"
          description="Create a workspace to organize problems, evidence, and team discussions."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create workspace
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {workspaces.map((ws) => (
            <Link key={ws.id} to={`/workspaces/${ws.id}`} className="group block">
              <Card className="flex h-full flex-col justify-between p-5 transition group-hover:border-accent/50 group-hover:shadow-sm">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Badge tone="accent">{DOMAIN_LABELS[ws.domain] || ws.domain}</Badge>
                    {ws.myRole ? (
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                        {ws.myRole}
                      </span>
                    ) : null}
                  </div>
                  <h2 className="mt-3 text-base font-semibold text-ink group-hover:text-accent">
                    {ws.name}
                  </h2>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted">
                    {ws.description || 'No description provided yet.'}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-line pt-3 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5" />
                    {ws.memberCount} member(s)
                  </span>
                  <span>{ws.problemCount} problem(s)</span>
                  <span className="font-mono text-[11px]">
                    {formatRelativeTime(ws.updatedAt)}
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <CreateWorkspaceDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(ws) => navigate(`/workspaces/${ws.id}`)}
      />
    </motion.main>
  );
}
