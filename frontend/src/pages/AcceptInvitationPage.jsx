import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { acceptWorkspaceInvitation } from '../api/workspaces.js';
import { AlertBanner } from '../components/FormField.jsx';
import { Button, Card } from '../components/ui/primitives.jsx';

export function AcceptInvitationPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const token = searchParams.get('token') || '';
  const startedRef = useRef(false);

  const [state, setState] = useState(token ? 'working' : 'missing');
  const [message, setMessage] = useState('');
  const [workspaceId, setWorkspaceId] = useState('');

  useEffect(() => {
    if (!token || startedRef.current) return;
    startedRef.current = true;

    acceptWorkspaceInvitation(token)
      .then((ws) => {
        setState('accepted');
        setWorkspaceId(ws.id);
        setMessage(`You have joined "${ws.name}".`);
        queryClient.invalidateQueries({ queryKey: ['workspaces'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
      })
      .catch((error) => {
        setState('error');
        setMessage(error.message || 'Could not accept invitation.');
      });
  }, [token, queryClient]);

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <Card className="p-7">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">
          Workspace invitation
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-ink">
          {state === 'accepted'
            ? 'Invitation accepted'
            : state === 'working'
              ? 'Joining workspace...'
              : 'Invitation issue'}
        </h1>
        <div className="mt-4">
          {state === 'working' ? (
            <p className="text-sm text-muted">Verifying your invitation token...</p>
          ) : null}
          {state === 'accepted' ? (
            <AlertBanner tone="success">{message}</AlertBanner>
          ) : null}
          {state === 'error' ? <AlertBanner tone="error">{message}</AlertBanner> : null}
          {state === 'missing' ? (
            <AlertBanner tone="warn">No invitation token was supplied.</AlertBanner>
          ) : null}
        </div>
        <div className="mt-6 flex gap-2">
          {workspaceId ? (
            <Button onClick={() => navigate(`/workspaces/${workspaceId}`)}>
              Open workspace
            </Button>
          ) : (
            <Button asChild>
              <Link to="/workspaces">Go to workspaces</Link>
            </Button>
          )}
        </div>
      </Card>
    </main>
  );
}
