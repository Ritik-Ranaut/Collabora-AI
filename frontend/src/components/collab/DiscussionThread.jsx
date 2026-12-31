import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AtSign,
  CornerDownRight,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
} from 'lucide-react';
import {
  createComment,
  deleteComment,
  toggleCommentReaction,
  updateComment,
} from '../../api/workspaces.js';
import { formatRelativeTime } from '../../lib/utils.js';
import { useAuthStore } from '../../stores/authStore.js';
import { AlertBanner } from '../FormField.jsx';
import { Button, Card, EmptyState, Textarea } from '../ui/primitives.jsx';

const REACTION_EMOJIS = ['👍', '💡', '✅', '⚠️', '❤️', '🚀'];

export function DiscussionThread({
  workspaceId,
  problemId,
  comments = [],
  members = [],
  canContribute = false,
  isAdmin = false,
  typingUsers = [],
  emitTypingStart,
  emitTypingStop,
}) {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();

  const [body, setBody] = useState('');
  const [selectedMentions, setSelectedMentions] = useState([]);
  const [replyToId, setReplyToId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editBody, setEditBody] = useState('');
  const [error, setError] = useState('');
  const typingTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      clearTimeout(typingTimerRef.current);
      emitTypingStop?.();
    };
  }, [emitTypingStop]);

  const invalidate = () => {
    queryClient.invalidateQueries({
      queryKey: ['problem', workspaceId, problemId, 'comments'],
    });
    queryClient.invalidateQueries({ queryKey: ['problem', workspaceId, problemId] });
  };

  const createMutation = useMutation({
    mutationFn: (payload) => createComment(workspaceId, problemId, payload),
    onSuccess() {
      setBody('');
      setSelectedMentions([]);
      setReplyToId(null);
      setError('');
      emitTypingStop?.();
      invalidate();
    },
    onError(err) {
      setError(err.message);
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ commentId, nextBody }) =>
      updateComment(workspaceId, problemId, commentId, nextBody),
    onSuccess() {
      setEditingId(null);
      setEditBody('');
      invalidate();
    },
    onError(err) {
      setError(err.message);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId) => deleteComment(workspaceId, problemId, commentId),
    onSuccess: invalidate,
  });

  const reactMutation = useMutation({
    mutationFn: ({ commentId, emoji }) =>
      toggleCommentReaction(workspaceId, problemId, commentId, emoji),
    onSuccess: invalidate,
  });

  function handleBodyChange(event) {
    setBody(event.target.value);
    emitTypingStart?.();
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      emitTypingStop?.();
    }, 1800);
  }

  function toggleMention(member) {
    const targetId = member.user?.id || member.userId;
    if (!targetId) return;
    setSelectedMentions((prev) =>
      prev.includes(targetId) ? prev.filter((x) => x !== targetId) : [...prev, targetId],
    );
    if (!body.includes(`@${member.user?.fullName}`)) {
      setBody(
        (prev) =>
          `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${member.user?.fullName} `,
      );
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (!body.trim()) return;
    createMutation.mutate({
      body: body.trim(),
      parentId: replyToId,
      mentions: selectedMentions,
    });
  }

  const rootComments = comments.filter((c) => !c.parentId);
  const repliesByParent = new Map();
  for (const comment of comments) {
    if (comment.parentId) {
      const list = repliesByParent.get(comment.parentId) || [];
      list.push(comment);
      repliesByParent.set(comment.parentId, list);
    }
  }

  const activeTypers = typingUsers.filter((t) => t.userId !== user?.id);

  const renderComment = (comment, isReply = false) => {
    const isOwner = comment.author?.id === user?.id;
    const isEditing = editingId === comment.id;

    return (
      <Card
        key={comment.id}
        className={isReply ? 'ml-6 border-l-2 border-l-accent/40 p-3.5' : 'p-4'}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-ink">
              {comment.author?.fullName || 'Member'}
            </p>
            <p className="font-mono text-[11px] text-muted">
              {formatRelativeTime(comment.createdAt)}
              {comment.editedAt ? ' · edited' : ''}
            </p>
          </div>

          <div className="flex items-center gap-1">
            {canContribute && !isReply ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setReplyToId(comment.id)}
              >
                <CornerDownRight className="h-3 w-3" />
                Reply
              </Button>
            ) : null}
            {isOwner && !isEditing ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Edit comment"
                onClick={() => {
                  setEditingId(comment.id);
                  setEditBody(comment.body);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            ) : null}
            {isAdmin || isOwner ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Delete comment"
                onClick={() => deleteMutation.mutate(comment.id)}
              >
                <Trash2 className="h-3.5 w-3.5 hover:text-down" />
              </Button>
            ) : null}
          </div>
        </div>

        {isEditing ? (
          <div className="mt-2 space-y-2">
            <Textarea
              rows={2}
              value={editBody}
              onChange={(event) => setEditBody(event.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingId(null);
                  setEditBody('');
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  editMutation.mutate({
                    commentId: comment.id,
                    nextBody: editBody.trim(),
                  })
                }
              >
                Save
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink">
            {comment.body}
          </p>
        )}

        {/* Emoji reactions */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {REACTION_EMOJIS.map((emoji) => {
            const match = (comment.reactions || []).find((r) => r.emoji === emoji);
            const active = match?.userIds?.includes(user?.id);
            if (!match && !canContribute) return null;

            return (
              <button
                key={emoji}
                type="button"
                onClick={() => reactMutation.mutate({ commentId: comment.id, emoji })}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition ${
                  active
                    ? 'border-accent/40 bg-accent/10 text-accent'
                    : match
                      ? 'border-line bg-surface-2 text-ink hover:border-accent/40'
                      : 'border-transparent text-muted opacity-60 hover:border-line hover:opacity-100'
                }`}
              >
                <span>{emoji}</span>
                {match?.count ? <span>{match.count}</span> : null}
              </button>
            );
          })}
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-5">
      {canContribute ? (
        <Card className="p-4">
          {error ? (
            <div className="mb-3">
              <AlertBanner tone="error">{error}</AlertBanner>
            </div>
          ) : null}

          {replyToId ? (
            <div className="mb-2 flex items-center justify-between rounded-md bg-surface-2 px-3 py-1.5 text-xs text-muted">
              <span>Replying to a comment thread</span>
              <button
                type="button"
                onClick={() => setReplyToId(null)}
                className="font-medium text-accent hover:underline"
              >
                Cancel reply
              </button>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-3">
            <Textarea
              rows={3}
              placeholder="Write a message, reply, or @mention a teammate..."
              value={body}
              onChange={handleBodyChange}
              onBlur={() => {
                clearTimeout(typingTimerRef.current);
                emitTypingStop?.();
              }}
            />

            {members.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                  <AtSign className="h-3 w-3" /> Mention:
                </span>
                {members
                  .filter((m) => (m.user?.id || m.userId) !== user?.id)
                  .slice(0, 8)
                  .map((m) => {
                    const id = m.user?.id || m.userId;
                    const active = selectedMentions.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => toggleMention(m)}
                        className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
                          active
                            ? 'border-accent/40 bg-accent/10 text-accent'
                            : 'border-line bg-paper text-muted hover:text-ink'
                        }`}
                      >
                        @{m.user?.fullName || 'Member'}
                      </button>
                    );
                  })}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-h-4 text-xs text-muted">
                {activeTypers.length > 0
                  ? `${activeTypers.map((t) => t.fullName).join(', ')} typing...`
                  : ''}
              </p>
              <Button type="submit" disabled={createMutation.isPending}>
                <Send className="h-3.5 w-3.5" />
                {createMutation.isPending
                  ? 'Posting...'
                  : replyToId
                    ? 'Post reply'
                    : 'Post message'}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {rootComments.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No messages yet"
          description="Start the discussion — replies, @mentions, and emoji reactions sync in real time and persist in MongoDB."
        />
      ) : (
        <div className="space-y-3">
          {rootComments.map((comment) => (
            <div key={comment.id} className="space-y-2">
              {renderComment(comment, false)}
              {(repliesByParent.get(comment.id) || []).map((reply) =>
                renderComment(reply, true),
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
