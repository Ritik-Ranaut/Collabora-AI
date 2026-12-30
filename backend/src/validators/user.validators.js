import { z } from 'zod';
import { ROLE_LIST, USER_STATUS_LIST } from '../constants/roles.js';
import { passwordSchema } from './auth.validators.js';

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

function isSafeAvatarUrl(value) {
  if (!value) return true;
  if (value.startsWith('/')) return !value.startsWith('//');
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const tagListSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, 'Tag cannot be empty')
      .max(50, 'Each tag must be at most 50 characters'),
  )
  .max(25, 'Maximum of 25 items allowed')
  .transform((items) => {
    const seen = new Set();
    const deduped = [];
    for (const item of items) {
      const key = item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
    }
    return deduped;
  });

export const updateProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(100, 'Full name must be at most 100 characters')
      .optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(500, 'Profile picture URL is too long')
      .refine(isSafeAvatarUrl, 'Profile picture URL must use http(s) or a relative path')
      .optional(),
    bio: z.string().trim().max(500, 'Bio must be at most 500 characters').optional(),
    skills: tagListSchema.optional(),
    interests: tagListSchema.optional(),
    professionalRole: z
      .string()
      .trim()
      .max(100, 'Professional role must be at most 100 characters')
      .optional(),
  })
  .strict();

export const updatePreferencesSchema = z
  .object({
    theme: z.enum(['system', 'light', 'dark']).optional(),
    emailNotifications: z.boolean().optional(),
    productUpdates: z.boolean().optional(),
    timezone: z
      .string()
      .trim()
      .min(1, 'Timezone is required')
      .max(64, 'Timezone is too long')
      .optional(),
    language: z
      .string()
      .trim()
      .min(2, 'Language code is too short')
      .max(12, 'Language code is too long')
      .optional(),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ required_error: 'Current password is required' })
      .min(1, 'Current password is required')
      .max(128, 'Current password is too long'),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from your current password',
    path: ['newPassword'],
  });

export const sessionIdParamsSchema = z.object({
  sessionId: z.string().regex(objectIdRegex, 'Invalid session id'),
});

export const userIdParamsSchema = z.object({
  userId: z.string().regex(objectIdRegex, 'Invalid user id'),
});

export const listUsersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  role: z.enum(ROLE_LIST).optional(),
  status: z.enum(USER_STATUS_LIST).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateUserRoleSchema = z
  .object({
    role: z.enum(ROLE_LIST, {
      errorMap: () => ({ message: 'Invalid role' }),
    }),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    status: z.enum(USER_STATUS_LIST, {
      errorMap: () => ({ message: 'Invalid account status' }),
    }),
  })
  .strict();
