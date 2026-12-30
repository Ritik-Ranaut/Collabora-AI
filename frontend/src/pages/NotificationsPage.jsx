import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Bell, CheckCheck, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/workspaces.js';
import { AlertBanner } from '../components/FormField.jsx';
import { ActivityFeed } from '../components/SharedModals.jsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/primitives.jsx';
import { DOMAIN_LABELS, formatDate, formatRelativeTime } from '../lib/utils.js';

export function NotificationsPage() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) => fetchNotifications(signal),
  });

  const markReadMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const invitations = query.data?.invitations || [];
  const notifications = query.data?.notifications || [];
  const unreadCount = query.data?.unreadCount || 0;
  const activity = query.data?.activity || [];

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-5xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Updates"
        title="Notifications"
        description="Real-time mentions, replies, evidence updates, and workspace invitations."
        actions={
          unreadCount > 0 ? (
            <Button
              variant="outline"
              size="sm"
              disabled={markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read ({unreadCount})
            </Button>
          ) : null
        }
      />

      {query.isError ? (
        <AlertBanner tone="error">{query.error?.message}</AlertBanner>
      ) : null}

      {query.isLoading ? (
        <Skeleton className="h-40" />
      ) : invitations.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-accent" />
              Pending workspace invitations
            </CardTitle>
            <CardDescription>
              Open the invitation link from your email (or backend console logs in dev
              mode) to accept and join.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {invitations.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-paper/50 p-3.5"
              >
                <div>
                  <p className="text-sm font-medium text-ink">{inv.workspaceName}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {DOMAIN_LABELS[inv.workspaceDomain] || inv.workspaceDomain} · Role:{' '}
                    {inv.role} · Expires {formatDate(inv.expiresAt)}
                  </p>
                </div>
                <Badge tone="accent">Pending email link</Badge>
              </div>
            ))}
            <Button variant="outline" size="sm" asChild>
              <Link to="/invitations/accept">Paste invitation token</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-accent" />
              Inbox
            </CardTitle>
            <CardDescription>
              Persisted in MongoDB and pushed live via Socket.IO.
            </CardDescription>
          </div>
          {unreadCount > 0 ? <Badge tone="accent">{unreadCount} unread</Badge> : null}
        </CardHeader>
        <CardContent>
          {query.isLoading ? (
            <Skeleton className="h-40" />
          ) : notifications.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="No notifications yet"
              description="Mentions, replies, new evidence, and status changes will appear here in real time."
            />
          ) : (
            <ul className="divide-y divide-line">
              {notifications.map((item) => (
                <li
                  key={item.id}
                  className={`flex flex-wrap items-start justify-between gap-3 rounded-lg px-3 py-3 transition ${
                    item.isRead ? '' : 'bg-accent/5'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!item.isRead ? (
                        <span
                          className="h-2 w-2 rounded-full bg-accent"
                          aria-label="Unread"
                        />
                      ) : null}
                      {item.link ? (
                        <Link
                          to={item.link}
                          onClick={() => {
                            if (!item.isRead) markReadMutation.mutate(item.id);
                          }}
                          className="text-sm font-medium text-ink hover:text-accent"
                        >
                          {item.title}
                        </Link>
                      ) : (
                        <p className="text-sm font-medium text-ink">{item.title}</p>
                      )}
                      <Badge tone="neutral">{item.type}</Badge>
                    </div>
                    {item.body ? (
                      <p className="mt-1 text-xs leading-5 text-muted">{item.body}</p>
                    ) : null}
                    <p className="mt-1 font-mono text-[10px] text-muted">
                      {item.workspaceName ? `${item.workspaceName} · ` : ''}
                      {formatRelativeTime(item.createdAt)}
                    </p>
                  </div>

                  {!item.isRead ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => markReadMutation.mutate(item.id)}
                    >
                      Mark read
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent team activity</CardTitle>
          <CardDescription>Audited workspace events stored in MongoDB.</CardDescription>
        </CardHeader>
        <CardContent>
          {query.isLoading ? (
            <Skeleton className="h-40" />
          ) : (
            <ActivityFeed items={activity} emptyTitle="You're all caught up" />
          )}
        </CardContent>
      </Card>
    </motion.main>
  );
}
