import { z } from 'zod';
import {
  CREDIBILITY_STATUS_LIST,
  EVIDENCE_KIND_LIST,
  PROBLEM_PRIORITY_LIST,
  PROBLEM_STATUS_LIST,
  WORKSPACE_DOMAINS,
  WORKSPACE_ROLE_LIST,
} from '../constants/workspace.js';
import { emailSchema } from './auth.validators.js';

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

function isSafeHttpUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function dedupedStringArray(maxItems = 20, maxItemLength = 60) {
  return z
    .array(
      z
        .string()
        .trim()
        .min(1, 'Item cannot be empty')
        .max(maxItemLength, `Each item must be at most ${maxItemLength} characters`),
    )
    .max(maxItems, `Maximum of ${maxItems} items allowed`)
    .transform((items) => {
      const seen = new Set();
      const result = [];
      for (const item of items) {
        const key = item.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          result.push(item);
        }
      }
      return result;
    });
}

export const workspaceIdParamsSchema = z.object({
  workspaceId: z.string().regex(objectIdRegex, 'Invalid workspace id'),
});

export const memberParamsSchema = z.object({
  workspaceId: z.string().regex(objectIdRegex, 'Invalid workspace id'),
  memberId: z.string().regex(objectIdRegex, 'Invalid member id'),
});

export const invitationParamsSchema = z.object({
  workspaceId: z.string().regex(objectIdRegex, 'Invalid workspace id'),
  invitationId: z.string().regex(objectIdRegex, 'Invalid invitation id'),
});

export const problemParamsSchema = z.object({
  workspaceId: z.string().regex(objectIdRegex, 'Invalid workspace id'),
  problemId: z.string().regex(objectIdRegex, 'Invalid problem id'),
});

export const evidenceParamsSchema = z.object({
  workspaceId: z.string().regex(objectIdRegex, 'Invalid workspace id'),
  problemId: z.string().regex(objectIdRegex, 'Invalid problem id'),
  evidenceId: z.string().regex(objectIdRegex, 'Invalid evidence id'),
});

export const commentParamsSchema = z.object({
  workspaceId: z.string().regex(objectIdRegex, 'Invalid workspace id'),
  problemId: z.string().regex(objectIdRegex, 'Invalid problem id'),
  commentId: z.string().regex(objectIdRegex, 'Invalid comment id'),
});

export const createWorkspaceSchema = z
  .object({
    name: z
      .string({ required_error: 'Workspace name is required' })
      .trim()
      .min(2, 'Workspace name must be at least 2 characters')
      .max(100, 'Workspace name must be at most 100 characters'),
    description: z
      .string()
      .trim()
      .max(600, 'Description must be at most 600 characters')
      .optional(),
    domain: z.enum(WORKSPACE_DOMAINS).default('other'),
    visibility: z.enum(['private', 'invite_only']).default('invite_only'),
  })
  .strict();

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(600).optional(),
    domain: z.enum(WORKSPACE_DOMAINS).optional(),
    visibility: z.enum(['private', 'invite_only']).optional(),
    settings: z
      .object({
        allowMemberInvites: z.boolean().optional(),
        defaultMemberRole: z.enum(['member', 'viewer']).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const createInvitationSchema = z
  .object({
    email: emailSchema,
    role: z.enum(WORKSPACE_ROLE_LIST).default('member'),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(16, 'Invitation token is invalid').max(256),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(WORKSPACE_ROLE_LIST),
  })
  .strict();

export const listWorkspacesQuerySchema = z.object({
  scope: z.enum(['mine', 'all']).default('mine'),
  status: z.enum(['active', 'archived']).default('active'),
  domain: z.enum(WORKSPACE_DOMAINS).optional(),
  search: z.string().trim().max(100).optional(),
});

export const createProblemSchema = z
  .object({
    title: z
      .string({ required_error: 'Problem title is required' })
      .trim()
      .min(4, 'Title must be at least 4 characters')
      .max(160, 'Title must be at most 160 characters'),
    summary: z.string().trim().max(400).optional(),
    description: z.string().trim().max(8000).optional(),
    status: z.enum(PROBLEM_STATUS_LIST).default('open'),
    priority: z.enum(PROBLEM_PRIORITY_LIST).default('medium'),
    category: z.string().trim().max(80).optional(),
    tags: dedupedStringArray(20, 40).optional(),
    stakeholders: dedupedStringArray(20, 80).optional(),
    constraints: dedupedStringArray(20, 160).optional(),
    successCriteria: dedupedStringArray(20, 160).optional(),
  })
  .strict();

export const updateProblemSchema = z
  .object({
    title: z.string().trim().min(4).max(160).optional(),
    summary: z.string().trim().max(400).optional(),
    description: z.string().trim().max(8000).optional(),
    status: z.enum(PROBLEM_STATUS_LIST).optional(),
    priority: z.enum(PROBLEM_PRIORITY_LIST).optional(),
    category: z.string().trim().max(80).optional(),
    tags: dedupedStringArray(20, 40).optional(),
    stakeholders: dedupedStringArray(20, 80).optional(),
    constraints: dedupedStringArray(20, 160).optional(),
    successCriteria: dedupedStringArray(20, 160).optional(),
  })
  .strict();

export const listProblemsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(PROBLEM_STATUS_LIST).optional(),
  priority: z.enum(PROBLEM_PRIORITY_LIST).optional(),
  tag: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createEvidenceSchema = z
  .object({
    kind: z.enum(EVIDENCE_KIND_LIST).optional(),
    title: z.string().trim().min(2, 'Title is required').max(160),
    description: z.string().trim().max(4000).optional(),
    sourceUrl: z
      .string()
      .trim()
      .max(1000)
      .refine(isSafeHttpUrl, 'Source URL must use http:// or https://')
      .optional(),
    tags: dedupedStringArray(20, 40).optional(),
    credibilityStatus: z.enum(CREDIBILITY_STATUS_LIST).default('unverified'),
  })
  .strict();

export const updateEvidenceSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(4000).optional(),
    sourceUrl: z
      .string()
      .trim()
      .max(1000)
      .refine(isSafeHttpUrl, 'Source URL must use http:// or https://')
      .optional(),
    tags: dedupedStringArray(20, 40).optional(),
    credibilityStatus: z.enum(CREDIBILITY_STATUS_LIST).optional(),
  })
  .strict();

export const createCommentSchema = z
  .object({
    body: z
      .string({ required_error: 'Comment body is required' })
      .trim()
      .min(1, 'Comment cannot be empty')
      .max(4000, 'Comment must be at most 4000 characters'),
    parentId: z
      .string()
      .regex(objectIdRegex, 'Invalid parent comment id')
      .nullable()
      .optional(),
    mentions: z.array(z.string().regex(objectIdRegex)).max(20).optional(),
    clientEventId: z.string().min(4).max(120).optional(),
  })
  .strict();

export const commentReactionSchema = z
  .object({
    emoji: z.enum(['👍', '💡', '✅', '⚠️', '❤️', '🚀']),
  })
  .strict();

export const docParamsSchema = z.object({
  workspaceId: z.string().regex(objectIdRegex, 'Invalid workspace id'),
  problemId: z.string().regex(objectIdRegex, 'Invalid problem id'),
  docKey: z.enum(['notes', 'ideas']),
});

export const notificationIdParamsSchema = z.object({
  notificationId: z.string().regex(objectIdRegex, 'Invalid notification id'),
});

export const listActivityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
