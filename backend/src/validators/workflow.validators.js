import { z } from 'zod';

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID');

export const workflowWorkspaceParamsSchema = z.object({
  workspaceId: objectId,
});

export const workflowParamsSchema = z.object({
  workspaceId: objectId,
  workflowId: objectId,
});

export const listWorkflowsQuerySchema = z.object({
  problemId: objectId.optional(),
  status: z
    .enum([
      'queued',
      'running',
      'paused',
      'awaiting_approval',
      'completed',
      'rejected',
      'cancelled',
      'failed',
    ])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const listWorkflowEventsQuerySchema = z.object({
  afterSeq: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const startWorkflowBodySchema = z.object({
  problemId: objectId,
  rawCsvData: z.string().max(180000).optional(),
  csvFilename: z.string().max(255).optional(),
  provider: z.enum(['gemini', 'ollama']).optional(),
  model: z.string().max(120).optional(),
  maxResearchIterations: z.number().int().min(0).max(3).optional(),
  maxRevisions: z.number().int().min(0).max(2).optional(),
});

export const resumeWorkflowBodySchema = z.object({
  decision: z.enum(['approved', 'rejected', 'revision_requested']).optional(),
  comment: z.string().max(4000).optional(),
  selectedOptionId: z.string().max(120).optional(),
});
