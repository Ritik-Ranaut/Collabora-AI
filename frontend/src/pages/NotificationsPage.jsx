import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchNotifications } from '../api/workspaces.js';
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
  PageHeader,
  Skeleton,
} from '../components/ui/primitives.jsx';
import { DOMAIN_LABELS, formatDate } from '../lib/utils.js';

export function NotificationsPage() {
  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) => fetchNotifications(signal),
  });

  const invitations = query.data?.invitations || [];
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
        description="Pending workspace invitations and recent activity across your teams."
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
        <CardHeader>
          <CardTitle>Recent team activity</CardTitle>
          <CardDescription>Durable events stored in MongoDB.</CardDescription>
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
