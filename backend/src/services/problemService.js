import { ROLES } from '../constants/roles.js';
import { WORKSPACE_ROLES } from '../constants/workspace.js';
import { AppError } from '../http/appError.js';
import { Comment } from '../models/Comment.js';
import { Evidence } from '../models/Evidence.js';
import { Problem } from '../models/Problem.js';
import { emitWorkspaceHint } from '../realtime/io.js';
import { recordActivity } from './activityService.js';
import { notifyWorkspaceMembers } from './notificationService.js';
import { deleteStoredFile } from './storageService.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function canModifyProblem(problem, user, workspaceRole) {
  if (user.role === ROLES.PLATFORM_ADMIN) return true;
  if (workspaceRole === WORKSPACE_ROLES.ADMIN) return true;
  return (
    workspaceRole === WORKSPACE_ROLES.MEMBER &&
    String(problem.createdBy?._id || problem.createdBy) === String(user._id)
  );
}

export async function listProblems(
  workspaceId,
  { search, status, priority, tag, page = 1, limit = 20 },
) {
  const filter = { workspaceId };

  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (tag) filter.tags = new RegExp(`^${escapeRegex(tag)}$`, 'i');
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [
      { title: pattern },
      { summary: pattern },
      { description: pattern },
      { category: pattern },
    ];
  }

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Problem.find(filter)
      .populate('createdBy', 'fullName email avatarUrl')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit),
    Problem.countDocuments(filter),
  ]);

  return {
    problems: items.map((item) => item.toSafeJSON()),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function createProblem(workspace, user, input) {
  const problem = await Problem.create({
    workspaceId: workspace._id,
    createdBy: user._id,
    title: input.title,
    summary: input.summary || '',
    description: input.description || '',
    status: input.status || 'open',
    priority: input.priority || 'medium',
    category: input.category || '',
    tags: input.tags || [],
    stakeholders: input.stakeholders || [],
    constraints: input.constraints || [],
    successCriteria: input.successCriteria || [],
  });

  workspace.problemCount = await Problem.countDocuments({ workspaceId: workspace._id });
  await workspace.save();

  await problem.populate('createdBy', 'fullName email avatarUrl');

  emitWorkspaceHint(workspace._id, 'problem:updated', {
    problemId: String(problem._id),
    action: 'created',
  });
  await recordActivity({
    workspaceId: workspace._id,
    problemId: problem._id,
    actorId: user._id,
    action: 'problem.created',
    summary: `${user.fullName} submitted problem "${problem.title}"`,
  });

  return problem.toSafeJSON();
}

export async function getProblemById(workspaceId, problemId) {
  const problem = await Problem.findOne({ _id: problemId, workspaceId }).populate(
    'createdBy',
    'fullName email avatarUrl',
  );

  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found');
  }

  return problem;
}

export async function updateProblem(workspace, problemId, user, workspaceRole, updates) {
  const problem = await getProblemById(workspace._id, problemId);

  if (!canModifyProblem(problem, user, workspaceRole)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the problem author or a workspace admin can edit this problem',
    );
  }

  const previousStatus = problem.status;
  const fields = [
    'title',
    'summary',
    'description',
    'status',
    'priority',
    'category',
    'tags',
    'stakeholders',
    'constraints',
    'successCriteria',
  ];

  for (const field of fields) {
    if (updates[field] !== undefined) {
      problem[field] = updates[field];
    }
  }

  await problem.save();

  emitWorkspaceHint(workspace._id, 'problem:updated', {
    problemId: String(problem._id),
    action: 'updated',
  });

  const action =
    updates.status && updates.status !== previousStatus
      ? 'problem.status_changed'
      : 'problem.updated';
  const summary =
    action === 'problem.status_changed'
      ? `${user.fullName} moved "${problem.title}" to ${problem.status}`
      : `${user.fullName} updated problem "${problem.title}"`;

  await recordActivity({
    workspaceId: workspace._id,
    problemId: problem._id,
    actorId: user._id,
    action,
    summary,
  });
  if (updates.status && updates.status !== previousStatus) {
    await notifyWorkspaceMembers({
      workspaceId: workspace._id,
      problemId: problem._id,
      actorId: user._id,
      type: updates.status === 'solution_review' ? 'solution' : 'problem',
      title: `"${problem.title}" moved to ${problem.status}`,
      body: `${user.fullName} changed status from ${previousStatus} to ${problem.status}.`,
      link: `/workspaces/${workspace._id}/problems/${problem._id}`,
      eventId: `${problem._id}:${problem.status}:${Date.now()}`,
    });
  }

  return problem.toSafeJSON();
}

export async function deleteProblem(workspace, problemId, user, workspaceRole) {
  const problem = await getProblemById(workspace._id, problemId);

  if (!canModifyProblem(problem, user, workspaceRole)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the problem author or a workspace admin can delete this problem',
    );
  }

  const evidenceItems = await Evidence.find({
    workspaceId: workspace._id,
    problemId: problem._id,
  }).select('+fileMeta.storedName');

  for (const item of evidenceItems) {
    if (item.fileMeta?.storedName) {
      await deleteStoredFile(item.fileMeta.storedName);
    }
  }

  await Promise.all([
    Evidence.deleteMany({ workspaceId: workspace._id, problemId: problem._id }),
    Comment.deleteMany({ workspaceId: workspace._id, problemId: problem._id }),
    problem.deleteOne(),
  ]);

  workspace.problemCount = await Problem.countDocuments({ workspaceId: workspace._id });
  await workspace.save();

  emitWorkspaceHint(workspace._id, 'problem:updated', {
    problemId: String(problem._id),
    action: 'deleted',
  });
  await recordActivity({
    workspaceId: workspace._id,
    actorId: user._id,
    action: 'problem.deleted',
    summary: `${user.fullName} deleted problem "${problem.title}"`,
  });

  return { deletedProblemId: String(problem._id) };
}
