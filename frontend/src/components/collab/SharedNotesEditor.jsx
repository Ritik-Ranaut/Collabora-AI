import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileEdit, Loader2, RefreshCw } from 'lucide-react';
import { useYjsDoc } from '../../realtime/yjsProvider.js';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../ui/primitives.jsx';

/**
 * Applies minimal character-diff operations to a Y.Text so concurrent typing
 * from multiple users merges cleanly via Yjs CRDT without clobbering edits.
 */
function applyDiffToYText(ytext, nextValue) {
  const prevValue = ytext.toString();
  if (prevValue === nextValue) return;

  let start = 0;
  while (
    start < prevValue.length &&
    start < nextValue.length &&
    prevValue[start] === nextValue[start]
  ) {
    start += 1;
  }

  let prevEnd = prevValue.length;
  let nextEnd = nextValue.length;
  while (
    prevEnd > start &&
    nextEnd > start &&
    prevValue[prevEnd - 1] === nextValue[nextEnd - 1]
  ) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  const deleteCount = prevEnd - start;
  const insertText = nextValue.slice(start, nextEnd);

  ytext.doc.transact(() => {
    if (deleteCount > 0) {
      ytext.delete(start, deleteCount);
    }
    if (insertText.length > 0) {
      ytext.insert(start, insertText);
    }
  });
}

export function SharedNotesEditor({ workspaceId, problemId, readOnly = false }) {
  const { ydoc, docReady, syncState, collaborators, sendAwareness } = useYjsDoc({
    workspaceId,
    problemId,
    docKey: 'notes',
    readOnly,
  });

  const [text, setText] = useState('');
  const textareaRef = useRef(null);

  useEffect(() => {
    if (!ydoc) return undefined;
    const ytext = ydoc.getText('content');

    const updateState = () => {
      setText(ytext.toString());
    };

    updateState();
    ytext.observe(updateState);

    return () => {
      ytext.unobserve(updateState);
    };
  }, [ydoc, docReady]);

  function handleChange(event) {
    if (readOnly || !ydoc) return;
    const nextValue = event.target.value;
    setText(nextValue);
    applyDiffToYText(ydoc.getText('content'), nextValue);
    sendAwareness({
      cursorStart: event.target.selectionStart,
      cursorEnd: event.target.selectionEnd,
    });
  }

  function handleSelectionChange(event) {
    sendAwareness({
      cursorStart: event.target.selectionStart,
      cursorEnd: event.target.selectionEnd,
    });
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FileEdit className="h-4 w-4 text-accent" />
            Collaborative shared notes (Yjs CRDT)
          </CardTitle>
          <CardDescription>
            Concurrent edits synchronize automatically over Socket.IO and persist in
            MongoDB.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {collaborators.map((collab) => (
            <span
              key={collab.socketId}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px] text-ink"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: collab.color }}
              />
              {collab.fullName}
              {typeof collab.state?.cursorStart === 'number'
                ? ` · pos ${collab.state.cursorStart}`
                : ''}
            </span>
          ))}

          <Badge
            tone={
              syncState === 'synced' ? 'ok' : syncState === 'error' ? 'danger' : 'warn'
            }
          >
            {syncState === 'synced' ? (
              <>
                <CheckCircle2 className="h-3 w-3" /> Synced
              </>
            ) : syncState === 'reconnecting' ? (
              <>
                <RefreshCw className="h-3 w-3 animate-spin" /> Reconnecting
              </>
            ) : (
              <>
                <Loader2 className="h-3 w-3 animate-spin" /> Connecting
              </>
            )}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <textarea
          ref={textareaRef}
          rows={12}
          readOnly={readOnly}
          value={text}
          onChange={handleChange}
          onSelect={handleSelectionChange}
          onKeyUp={handleSelectionChange}
          placeholder={
            readOnly
              ? 'Shared notes are read-only for viewers.'
              : 'Draft shared hypotheses, meeting notes, and observations with your team in real time...'
          }
          className="w-full rounded-lg border border-line bg-paper/50 p-4 font-mono text-sm leading-6 text-ink placeholder:text-muted/70 focus:border-accent focus:bg-panel focus:outline-none"
        />
        <p className="mt-2 font-mono text-[11px] text-muted">
          {text.length} characters · CRDT state persisted durably to MongoDB
        </p>
      </CardContent>
    </Card>
  );
}
