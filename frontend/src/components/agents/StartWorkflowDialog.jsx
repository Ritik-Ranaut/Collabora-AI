import { useState } from 'react';
import { Play, X } from 'lucide-react';
import { Button } from '../ui/primitives.jsx';

export function StartWorkflowDialog({
  open,
  problems = [],
  onClose,
  onStart,
  isPending,
}) {
  const [problemId, setProblemId] = useState(problems[0]?.id || '');
  const [provider, setProvider] = useState('');
  const [maxResearchIterations, setMaxResearchIterations] = useState(2);
  const [rawCsvData, setRawCsvData] = useState('');
  const [csvFilename, setCsvFilename] = useState('');

  if (!open) return null;

  const effectiveProblemId = problemId || problems[0]?.id || '';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!effectiveProblemId) return;
    onStart({
      problemId: effectiveProblemId,
      provider: provider || undefined,
      maxResearchIterations: Number(maxResearchIterations),
      rawCsvData: rawCsvData.trim() || undefined,
      csvFilename: rawCsvData.trim()
        ? csvFilename.trim() || 'inline_data.csv'
        : undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <h2 className="text-base font-semibold text-ink">
            Launch Multi-Agent Workflow
          </h2>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close dialog">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="text-xs font-medium text-ink">Problem</label>
            <select
              value={effectiveProblemId}
              onChange={(e) => setProblemId(e.target.value)}
              required
              className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-xs text-ink outline-none focus:border-accent"
            >
              {problems.length === 0 && (
                <option value="">No problems in workspace</option>
              )}
              {problems.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-ink">LLM Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-xs text-ink outline-none focus:border-accent"
              >
                <option value="">Service Default</option>
                <option value="gemini">Google Gemini (free tier)</option>
                <option value="ollama">Ollama (free local)</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-ink">Max Research Loops</label>
              <input
                type="number"
                min={0}
                max={3}
                value={maxResearchIterations}
                onChange={(e) => setMaxResearchIterations(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-xs text-ink outline-none focus:border-accent"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-ink">
              Optional CSV Data (auto-loads latest CSV evidence if blank)
            </label>
            <input
              type="text"
              value={csvFilename}
              onChange={(e) => setCsvFilename(e.target.value)}
              placeholder="metrics.csv"
              className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-1.5 text-xs text-ink outline-none focus:border-accent"
            />
            <textarea
              value={rawCsvData}
              onChange={(e) => setRawCsvData(e.target.value)}
              rows={3}
              placeholder="day,metric&#10;1,120&#10;2,145"
              className="mt-2 w-full rounded-lg border border-line bg-paper px-3 py-2 font-mono text-[11px] text-ink outline-none focus:border-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!effectiveProblemId || isPending}>
              <Play className="h-3.5 w-3.5" />
              {isPending ? 'Launching…' : 'Start Workflow'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
