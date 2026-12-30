import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSystemHealth } from '../api/client.js';
import { StatusCard } from '../components/StatusCard.jsx';
import { clientRuntimeStatus } from '../platform/libraries.js';
import { connectRealtime } from '../realtime/socket.js';
import { useAuthStore } from '../stores/authStore.js';

const libraries = clientRuntimeStatus();

function checkDetail(check) {
  if (!check) {
    return 'Waiting for the API.';
  }

  if (typeof check.latencyMs === 'number') {
    return `${check.latencyMs} ms`;
  }

  return check.message || check.state || '';
}

export function StatusPage() {
  const [health, setHealth] = useState(null);
  const [requestId, setRequestId] = useState('');
  const [apiError, setApiError] = useState('');
  const [realtime, setRealtime] = useState('checking');
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const result = await getSystemHealth(controller.signal);
        setHealth(result.health);
        setRequestId(result.requestId || '');
        setApiError('');
      } catch (error) {
        if (error.name === 'AbortError') {
          return;
        }
        setHealth(null);
        setApiError(error.message);
      }
    }

    load();
    const timer = setInterval(load, 10000);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const socket = connectRealtime();

    const markConnected = () => setRealtime('connected');
    const markDisconnected = () => setRealtime('disconnected');

    socket.on('connect', markConnected);
    socket.on('disconnect', markDisconnected);
    socket.on('connect_error', markDisconnected);

    return () => {
      socket.off('connect', markConnected);
      socket.off('disconnect', markDisconnected);
      socket.off('connect_error', markDisconnected);
      socket.disconnect();
    };
  }, []);

  const checks = health?.checks;
  const libraryState =
    libraries.reactFlow && libraries.recharts && libraries.yjs ? 'loaded' : 'down';

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-6 border-b border-line pb-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-accent">
            System status
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            Collective Intelligence for Real-World Problem Solving
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
            Live health of the API, database, queue, AI workflow service, and realtime
            channel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === 'authenticated' && user ? (
            <Link
              to="/dashboard"
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:opacity-90"
            >
              Open dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-md border border-line bg-panel px-4 py-2 text-sm text-ink transition hover:border-ink/40"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent/90"
              >
                Create account
              </Link>
            </>
          )}
          <button
            type="button"
            className="rounded-md border border-line bg-panel px-3 py-2 text-sm text-ink"
            onClick={() => window.location.reload()}
          >
            Refresh
          </button>
        </div>
      </div>

      <p className="mt-6 font-mono text-xs text-muted" aria-live="polite">
        {apiError
          ? apiError
          : `API ${health?.status || 'checking'}${requestId ? ` · ${requestId}` : ''}`}
      </p>

      <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatusCard
          label="Application API"
          status={apiError ? 'unreachable' : health?.status || 'checking'}
          detail={apiError || health?.version || 'Contacting the Node API.'}
        />
        <StatusCard
          label="MongoDB"
          status={checks?.mongodb?.status || 'checking'}
          detail={checkDetail(checks?.mongodb)}
        />
        <StatusCard
          label="Redis"
          status={checks?.redis?.status || 'checking'}
          detail={checkDetail(checks?.redis)}
        />
        <StatusCard
          label="Job queue"
          status={checks?.queue?.status || 'checking'}
          detail={checks?.queue?.name || 'BullMQ connection'}
        />
        <StatusCard
          label="AI service"
          status={checks?.aiService?.status || 'checking'}
          detail={checkDetail(checks?.aiService)}
        />
        <StatusCard
          label="Realtime channel"
          status={realtime}
          detail="Socket.IO is a hint channel. It is not the source of truth."
        />
        <StatusCard
          label="Client libraries"
          status={libraryState}
          detail="React Flow, Recharts, and Yjs are loaded."
        />
      </section>
    </main>
  );
}
