import { useEffect, useState } from 'react';
import { getSystemHealth } from './api/client.js';
import { StatusCard } from './components/StatusCard.jsx';
import { clientRuntimeStatus } from './platform/libraries.js';
import { connectRealtime } from './realtime/socket.js';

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

export default function App() {
  const [health, setHealth] = useState(null);
  const [requestId, setRequestId] = useState('');
  const [apiError, setApiError] = useState('');
  const [realtime, setRealtime] = useState('checking');

  useEffect(() => {
    const controller = new AbortController();
    let timer;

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
    timer = setInterval(load, 10000);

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
    <div className="min-h-screen">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-5xl items-end justify-between gap-6 px-6 py-6">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-accent">
              COLLABORA AI
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              Collective Intelligence for Real-World Problem Solving
            </h1>
          </div>
          <p className="shrink-0 font-mono text-xs uppercase tracking-wider text-muted">
            Foundation
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-2xl text-base leading-7 text-muted">
            The client reports the live state of the API, database, queue, AI service, and
            realtime channel. Durable application state will be stored through the API.
          </p>
          <button
            type="button"
            className="rounded-md border border-line bg-panel px-3 py-2 text-sm text-ink"
            onClick={() => window.location.reload()}
          >
            Refresh
          </button>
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
    </div>
  );
}
