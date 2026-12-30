import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchUsersDirectory, updateUserRole, updateUserStatus } from '../api/users.js';
import { AlertBanner, RoleBadge, TextInput } from '../components/FormField.jsx';
import { isPlatformAdmin, ROLE_LABELS, ROLES } from '../constants/roles.js';
import { useAuthStore } from '../stores/authStore.js';

export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((state) => state.user);
  const canManage = isPlatformAdmin(currentUser?.role);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState(null);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', { search, role: roleFilter, page }],
    queryFn: () =>
      fetchUsersDirectory({
        search: search.trim() || undefined,
        role: roleFilter || undefined,
        page,
        limit: 20,
      }),
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }) => updateUserRole(userId, role),
    onSuccess(data) {
      setFeedback({
        tone: 'success',
        text: `Updated ${data.user.fullName}'s role to ${data.user.roleLabel}.`,
      });
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError(error) {
      setFeedback({ tone: 'error', text: error.message || 'Could not update role.' });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, status }) => updateUserStatus(userId, status),
    onSuccess(data) {
      setFeedback({
        tone: 'success',
        text: `${data.user.fullName} is now ${data.user.status}.`,
      });
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError(error) {
      setFeedback({ tone: 'error', text: error.message || 'Could not update status.' });
    },
  });

  const users = usersQuery.data?.users || [];
  const pagination = usersQuery.data?.pagination;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="border-b border-line pb-5">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">
          Administration
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          User directory
        </h1>
        <p className="mt-1 text-sm text-muted">
          {canManage
            ? 'Review accounts, assign roles, and suspend compromised accounts.'
            : 'Read-only directory view for Workspace Admins.'}
        </p>
      </div>

      {feedback ? <AlertBanner tone={feedback.tone}>{feedback.text}</AlertBanner> : null}

      <div className="flex flex-wrap gap-3">
        <div className="min-w-60 flex-1">
          <TextInput
            type="search"
            placeholder="Search by name, email, or discipline..."
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(event) => {
            setRoleFilter(event.target.value);
            setPage(1);
          }}
          className="rounded-md border border-line bg-panel px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
        >
          <option value="">All roles</option>
          {Object.values(ROLES).map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </div>

      {usersQuery.isLoading ? (
        <div className="rounded-lg border border-line bg-panel p-6 text-sm text-muted">
          Loading users...
        </div>
      ) : usersQuery.isError ? (
        <AlertBanner tone="error">
          {usersQuery.error?.message || 'Unable to load users.'}
        </AlertBanner>
      ) : users.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel p-6 text-sm text-muted">
          No users match the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-panel">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-line bg-paper/60 text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Verified</th>
                {canManage ? <th className="px-4 py-3 font-medium">Actions</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((entry) => {
                const isSelf = entry.id === currentUser?.id;
                return (
                  <tr key={entry.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{entry.fullName}</p>
                      <p className="font-mono text-xs text-muted">{entry.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      {canManage && !isSelf ? (
                        <select
                          aria-label={`Role for ${entry.fullName}`}
                          value={entry.role}
                          onChange={(event) =>
                            roleMutation.mutate({
                              userId: entry.id,
                              role: event.target.value,
                            })
                          }
                          disabled={roleMutation.isPending}
                          className="rounded-md border border-line bg-paper/50 px-2.5 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                        >
                          {Object.values(ROLES).map((role) => (
                            <option key={role} value={role}>
                              {ROLE_LABELS[role]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <RoleBadge role={entry.role} />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-mono text-xs uppercase ${
                          entry.status === 'active' ? 'text-ok' : 'text-down'
                        }`}
                      >
                        {entry.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {entry.isEmailVerified ? 'Yes' : 'Pending'}
                    </td>
                    {canManage ? (
                      <td className="px-4 py-3">
                        {isSelf ? (
                          <span className="text-xs text-muted">Current account</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              statusMutation.mutate({
                                userId: entry.id,
                                status:
                                  entry.status === 'active' ? 'suspended' : 'active',
                              })
                            }
                            disabled={statusMutation.isPending}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                              entry.status === 'active'
                                ? 'border-down/30 text-down hover:bg-down/5'
                                : 'border-ok/30 text-ok hover:bg-ok/5'
                            }`}
                          >
                            {entry.status === 'active' ? 'Suspend' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} users)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-line bg-panel px-3 py-1 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-line bg-panel px-3 py-1 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
