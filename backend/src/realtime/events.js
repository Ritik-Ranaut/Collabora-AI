import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID');

export const ALLOWED_REACTIONS = Object.freeze(['👍', '💡', '✅', '⚠️', '❤️', '🚀']);
export const DOC_KEYS = Object.freeze(['notes', 'ideas']);

export const workspaceJoinSchema = z.object({
  workspaceId: objectIdSchema,
});

export const problemFocusSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema.nullable(),
});

export const typingSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema,
});

export const yjsJoinSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema,
  docKey: z.enum(DOC_KEYS),
  stateVector: z.string().max(256000).optional(),
});

export const yjsLeaveSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema,
  docKey: z.enum(DOC_KEYS),
});

export const yjsUpdateSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema,
  docKey: z.enum(DOC_KEYS),
  update: z.string().min(1).max(512000),
  eventId: z.string().min(1).max(160).optional(),
});

export const yjsAwarenessSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema,
  docKey: z.enum(DOC_KEYS),
  state: z
    .object({
      cursorStart: z.number().int().min(0).max(500000).nullable().optional(),
      cursorEnd: z.number().int().min(0).max(500000).nullable().optional(),
      activeItemId: z.string().max(120).nullable().optional(),
      color: z.string().max(32).optional(),
    })
    .passthrough(),
});

export const commentSendSocketSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema,
  body: z.string().trim().min(1).max(4000),
  parentId: objectIdSchema.nullable().optional(),
  mentions: z.array(objectIdSchema).max(20).optional(),
  clientEventId: z.string().min(4).max(120),
});

export const commentReactSocketSchema = z.object({
  workspaceId: objectIdSchema,
  problemId: objectIdSchema,
  commentId: objectIdSchema,
  emoji: z.enum(ALLOWED_REACTIONS),
});

export const workflowJoinSchema = z.object({
  workspaceId: objectIdSchema,
  workflowId: objectIdSchema,
  afterSeq: z.number().int().min(0).optional(),
});

export const workflowLeaveSchema = z.object({
  workspaceId: objectIdSchema,
  workflowId: objectIdSchema,
});

export const workflowReplaySchema = z.object({
  workspaceId: objectIdSchema,
  workflowId: objectIdSchema,
  afterSeq: z.number().int().min(0).default(0),
});
