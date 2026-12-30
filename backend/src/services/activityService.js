import { logger } from '../lib/logger.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { emitWorkspaceHint } from '../realtime/io.js';

export async function recordActivity({
  workspaceId,
  problemId = null,
  actorId,
  action,
  summary,
  metadata = {},
}) {
  try {
    const entry = await ActivityLog.create({
      workspaceId,
      problemId,
      actorId,
      action,
      summary: String(summary).slice(0, 300),
      metadata,
    });

    emitWorkspaceHint(workspaceId, 'activity:created', {
      workspaceId: String(workspaceId),
      problemId: problemId ? String(problemId) : null,
      action,
    });

    return entry;
  } catch (error) {
    logger.error('Failed to record activity log', { message: error.message, action });
    return null;
  }
}
