const toneClass = {
  up: 'text-ok',
  ok: 'text-ok',
  connected: 'text-ok',
  loaded: 'text-ok',
  degraded: 'text-warn',
  checking: 'text-warn',
  down: 'text-down',
  disconnected: 'text-down',
  unreachable: 'text-down',
};

export function StatusCard({ label, status, detail }) {
  const tone = toneClass[status] || 'text-muted';

  return (
    <article className="rounded-lg border border-line bg-panel px-4 py-4">
      <h2 className="text-sm font-medium text-muted">{label}</h2>
      <p className={`mt-2 font-mono text-sm uppercase tracking-wide ${tone}`}>{status}</p>
      {detail ? <p className="mt-2 text-sm leading-6 text-ink">{detail}</p> : null}
    </article>
  );
}
