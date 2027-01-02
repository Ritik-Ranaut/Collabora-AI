import { useState } from 'react';
import { CheckCircle2, RotateCcw, ShieldCheck, XCircle } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../ui/primitives.jsx';

export function ApprovalPanel({ workflow, onDecision, isSubmitting }) {
  const options = workflow?.proposedSolutions?.options || [];
  const recommendedId = workflow?.proposedSolutions?.recommended_option_id;
  const [selectedOptionId, setSelectedOptionId] = useState(
    recommendedId || options[0]?.option_id || '',
  );
  const [comment, setComment] = useState('');

  if (workflow?.status !== 'awaiting_approval') return null;

  const submit = (decision) => {
    onDecision({
      decision,
      comment: comment.trim() || undefined,
      selectedOptionId: selectedOptionId || undefined,
    });
  };

  return (
    <Card className="border-warn/50 bg-warn/5">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-warn" />
            Human Approval Checkpoint
          </CardTitle>
          <Badge tone="warn">Action Required</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted">
          AI agents have paused before finalizing. Review the comparative options, risks,
          and verified evidence before approving, requesting a revision, or rejecting. No
          real-world action executes autonomously.
        </p>

        {options.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2">
            {options.map((opt) => {
              const active = opt.option_id === selectedOptionId;
              return (
                <button
                  key={opt.option_id}
                  type="button"
                  onClick={() => setSelectedOptionId(opt.option_id)}
                  className={`rounded-xl border p-3 text-left transition-all ${
                    active
                      ? 'border-accent bg-surface ring-2 ring-accent/20'
                      : 'border-line bg-surface/70 hover:border-accent/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">{opt.title}</span>
                    {opt.recommended && <Badge tone="ok">Recommended</Badge>}
                  </div>
                  <p className="mt-1 text-[11px] text-muted">{opt.summary}</p>
                  <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-muted">
                    <span>Cost: {opt.estimated_cost}</span>
                    <span>Timeline: {opt.timeline}</span>
                    <span>Risk: {opt.risk_level}</span>
                    <span>
                      Feasibility: {Math.round((opt.feasibility_score || 0) * 100)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div>
          <label className="text-[11px] font-medium uppercase tracking-wide text-muted">
            Reviewer Note (optional)
          </label>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
            placeholder="Explain your approval decision or requested revision..."
            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={isSubmitting} onClick={() => submit('approved')}>
            <CheckCircle2 className="h-3.5 w-3.5" />
            Approve Plan
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => submit('revision_requested')}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Request Revision
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={isSubmitting}
            onClick={() => submit('rejected')}
          >
            <XCircle className="h-3.5 w-3.5" />
            Reject
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
