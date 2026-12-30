import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import {
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Plus,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { useYjsDoc } from '../../realtime/yjsProvider.js';
import { useAuthStore } from '../../stores/authStore.js';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '../ui/primitives.jsx';

const STAGES = [
  { key: 'brainstorm', label: 'Brainstorm' },
  { key: 'evaluate', label: 'Evaluate' },
  { key: 'shortlisted', label: 'Shortlisted' },
];

export function SharedIdeaBoard({ workspaceId, problemId, readOnly = false }) {
  const user = useAuthStore((state) => state.user);
  const { ydoc, docReady, syncState, collaborators, sendAwareness } = useYjsDoc({
    workspaceId,
    problemId,
    docKey: 'ideas',
    readOnly,
  });

  const [ideas, setIdeas] = useState([]);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!ydoc) return undefined;
    const yarray = ydoc.getArray('ideas');

    const readIdeas = () => {
      setIdeas(
        yarray.toArray().map((ymap, index) => ({
          index,
          id: ymap.get('id'),
          text: ymap.get('text') || '',
          stage: ymap.get('stage') || 'brainstorm',
          authorName: ymap.get('authorName') || 'Collaborator',
          votes: Array.isArray(ymap.get('votes')) ? ymap.get('votes') : [],
        })),
      );
    };

    readIdeas();
    yarray.observeDeep(readIdeas);

    return () => {
      yarray.unobserveDeep(readIdeas);
    };
  }, [ydoc, docReady]);

  function addIdea(event) {
    event.preventDefault();
    if (readOnly || !ydoc || !draft.trim()) return;

    const yarray = ydoc.getArray('ideas');
    const card = new Y.Map();
    card.set('id', crypto.randomUUID());
    card.set('text', draft.trim().slice(0, 280));
    card.set('stage', 'brainstorm');
    card.set('authorName', user?.fullName || 'Collaborator');
    card.set('votes', []);
    yarray.push([card]);
    setDraft('');
  }

  function toggleVote(ideaIndex) {
    if (readOnly || !ydoc || !user?.id) return;
    const yarray = ydoc.getArray('ideas');
    const ymap = yarray.get(ideaIndex);
    if (!ymap) return;

    const currentVotes = Array.isArray(ymap.get('votes')) ? [...ymap.get('votes')] : [];
    const idx = currentVotes.indexOf(user.id);
    if (idx >= 0) currentVotes.splice(idx, 1);
    else currentVotes.push(user.id);
    ymap.set('votes', currentVotes);
    sendAwareness({ activeItemId: ymap.get('id') });
  }

  function advanceStage(ideaIndex, nextStage) {
    if (readOnly || !ydoc) return;
    const ymap = ydoc.getArray('ideas').get(ideaIndex);
    if (!ymap) return;
    ymap.set('stage', nextStage);
    sendAwareness({ activeItemId: ymap.get('id') });
  }

  function removeIdea(ideaIndex) {
    if (readOnly || !ydoc) return;
    ydoc.getArray('ideas').delete(ideaIndex, 1);
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-warn" />
            Shared idea board (Yjs CRDT)
          </CardTitle>
          <CardDescription>
            Capture, vote on, and advance ideas collaboratively in real time.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {collaborators.map((collab) => (
            <span
              key={collab.socketId}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px]"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: collab.color }}
              />
              {collab.fullName}
            </span>
          ))}
          <Badge tone={syncState === 'synced' ? 'ok' : 'warn'}>
            {syncState === 'synced' ? (
              <>
                <CheckCircle2 className="h-3 w-3" /> Synced
              </>
            ) : (
              syncState
            )}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {!readOnly ? (
          <form onSubmit={addIdea} className="flex gap-2">
            <Input
              placeholder="Propose an idea, lever, or intervention..."
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={280}
            />
            <Button type="submit">
              <Plus className="h-4 w-4" />
              Add idea
            </Button>
          </form>
        ) : null}

        <div className="grid gap-4 md:grid-cols-3">
          {STAGES.map((stage, stageIdx) => {
            const stageIdeas = ideas.filter((item) => item.stage === stage.key);
            const nextStage = STAGES[stageIdx + 1];

            return (
              <div
                key={stage.key}
                className="rounded-xl border border-line bg-paper/60 p-3 space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted">
                    {stage.label}
                  </p>
                  <Badge>{stageIdeas.length}</Badge>
                </div>

                {stageIdeas.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-muted">
                    No ideas yet
                  </p>
                ) : (
                  <div className="space-y-2">
                    {stageIdeas.map((idea) => {
                      const voted = idea.votes.includes(user?.id);
                      return (
                        <div
                          key={idea.id}
                          className="rounded-lg border border-line bg-panel p-3 shadow-xs"
                        >
                          <p className="text-sm leading-5 text-ink">{idea.text}</p>
                          <p className="mt-1.5 text-[11px] text-muted">
                            {idea.authorName}
                          </p>
                          <div className="mt-2.5 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => toggleVote(idea.index)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition ${
                                voted
                                  ? 'border-accent/40 bg-accent/10 text-accent'
                                  : 'border-line text-muted hover:text-ink'
                              }`}
                            >
                              <ThumbsUp className="h-3 w-3" />
                              {idea.votes.length}
                            </button>

                            {!readOnly ? (
                              <div className="flex items-center gap-1">
                                {nextStage ? (
                                  <button
                                    type="button"
                                    title={`Move to ${nextStage.label}`}
                                    onClick={() =>
                                      advanceStage(idea.index, nextStage.key)
                                    }
                                    className="rounded p-1 text-muted hover:bg-surface-2 hover:text-accent"
                                  >
                                    <ArrowRight className="h-3.5 w-3.5" />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  aria-label="Delete idea"
                                  onClick={() => removeIdea(idea.index)}
                                  className="rounded p-1 text-muted hover:bg-surface-2 hover:text-down"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
