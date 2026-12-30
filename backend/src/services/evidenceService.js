import { ROLES } from '../constants/roles.js';
import { EVIDENCE_KIND, WORKSPACE_ROLES } from '../constants/workspace.js';
import { AppError } from '../http/appError.js';
import { Evidence } from '../models/Evidence.js';
import { Problem } from '../models/Problem.js';
import { emitWorkspaceHint } from '../realtime/io.js';
import { recordActivity } from './activityService.js';
import { notifyWorkspaceMembers } from './notificationService.js';
import {
  deleteStoredFile,
  openStoredFileStream,
  saveUploadedFile,
} from './storageService.js';

export async function listEvidence(workspaceId, problemId) {
  const problem = await Problem.findOne({ _id: problemId, workspaceId }).lean();
  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found');
  }

  const items = await Evidence.find({ workspaceId, problemId })
    .populate('uploadedBy', 'fullName email')
    .sort({ createdAt: -1 });

  return items.map((item) => item.toSafeJSON());
}

export async function createEvidence(workspace, problemId, user, input, file = null) {
  const problem = await Problem.findOne({ _id: problemId, workspaceId: workspace._id });
  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found');
  }

  let kind = input.kind;
  let fileMeta = null;

  if (file) {
    kind = EVIDENCE_KIND.FILE;
    fileMeta = await saveUploadedFile(file);
  } else if (!kind) {
    kind = input.sourceUrl ? EVIDENCE_KIND.URL : EVIDENCE_KIND.NOTE;
  }

  if (kind === EVIDENCE_KIND.FILE && !fileMeta) {
    throw new AppError(400, 'FILE_REQUIRED', 'Please attach a file for file evidence');
  }

  if (kind === EVIDENCE_KIND.URL && !input.sourceUrl) {
    throw new AppError(400, 'URL_REQUIRED', 'Please provide a valid source URL');
  }

  let evidence;
  try {
    evidence = await Evidence.create({
      workspaceId: workspace._id,
      problemId: problem._id,
      uploadedBy: user._id,
      kind,
      title: input.title,
      description: input.description || '',
      sourceUrl: input.sourceUrl || '',
      fileMeta,
      tags: input.tags || [],
      credibilityStatus: input.credibilityStatus || 'unverified',
    });
  } catch (error) {
    if (fileMeta?.storedName) {
      await deleteStoredFile(fileMeta.storedName).catch(() => {});
    }
    throw error;
  }

  problem.evidenceCount = await Evidence.countDocuments({ problemId: problem._id });
  await problem.save();

  await evidence.populate('uploadedBy', 'fullName email');

  emitWorkspaceHint(workspace._id, 'evidence:updated', {
    problemId: String(problem._id),
    evidenceId: String(evidence._id),
    action: 'created',
  });
  await recordActivity({
    workspaceId: workspace._id,
    problemId: problem._id,
    actorId: user._id,
    action: 'evidence.added',
    summary: `${user.fullName} added ${kind} evidence "${evidence.title}"`,
  });
  await notifyWorkspaceMembers({
    workspaceId: workspace._id,
    problemId: problem._id,
    actorId: user._id,
    type: 'evidence',
    title: `New evidence on "${problem.title}"`,
    body: `${user.fullName} added ${kind} evidence: ${evidence.title}`,
    link: `/workspaces/${workspace._id}/problems/${problem._id}`,
    eventId: String(evidence._id),
  });

  return evidence.toSafeJSON();
}

export async function getEvidenceDownload(workspaceId, problemId, evidenceId) {
  const evidence = await Evidence.findOne({
    _id: evidenceId,
    workspaceId,
    problemId,
  }).select('+fileMeta.storedName');

  if (!evidence || !evidence.fileMeta?.storedName) {
    throw new AppError(404, 'NOT_FOUND', 'Evidence file not found');
  }

  try {
    const stream = await openStoredFileStream(evidence.fileMeta.storedName);
    return {
      stream,
      originalName: evidence.fileMeta.originalName,
      mimeType: evidence.fileMeta.mimeType,
      sizeBytes: evidence.fileMeta.sizeBytes,
    };
  } catch {
    throw new AppError(404, 'FILE_MISSING', 'Stored file could not be located');
  }
}

export async function updateEvidence(
  workspaceId,
  problemId,
  evidenceId,
  user,
  workspaceRole,
  updates,
) {
  const evidence = await Evidence.findOne({
    _id: evidenceId,
    workspaceId,
    problemId,
  }).populate('uploadedBy', 'fullName email');

  if (!evidence) {
    throw new AppError(404, 'NOT_FOUND', 'Evidence item not found');
  }

  const isOwner =
    String(evidence.uploadedBy?._id || evidence.uploadedBy) === String(user._id);
  const isAdmin =
    user.role === ROLES.PLATFORM_ADMIN || workspaceRole === WORKSPACE_ROLES.ADMIN;

  if (!isOwner && !isAdmin) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the uploader or a workspace admin can update this evidence',
    );
  }

  const fields = ['title', 'description', 'sourceUrl', 'tags', 'credibilityStatus'];
  for (const field of fields) {
    if (updates[field] !== undefined) {
      evidence[field] = updates[field];
    }
  }

  await evidence.save();

  emitWorkspaceHint(workspaceId, 'evidence:updated', {
    problemId: String(problemId),
    evidenceId: String(evidence._id),
    action: 'updated',
  });

  return evidence.toSafeJSON();
}

export async function deleteEvidence(
  workspaceId,
  problemId,
  evidenceId,
  user,
  workspaceRole,
) {
  const evidence = await Evidence.findOne({
    _id: evidenceId,
    workspaceId,
    problemId,
  }).select('+fileMeta.storedName');

  if (!evidence) {
    throw new AppError(404, 'NOT_FOUND', 'Evidence item not found');
  }

  const isOwner = String(evidence.uploadedBy) === String(user._id);
  const isAdmin =
    user.role === ROLES.PLATFORM_ADMIN || workspaceRole === WORKSPACE_ROLES.ADMIN;

  if (!isOwner && !isAdmin) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the uploader or a workspace admin can delete this evidence',
    );
  }

  if (evidence.fileMeta?.storedName) {
    await deleteStoredFile(evidence.fileMeta.storedName);
  }

  await evidence.deleteOne();

  await Problem.updateOne(
    { _id: problemId, workspaceId },
    { $set: { evidenceCount: await Evidence.countDocuments({ problemId }) } },
  );

  emitWorkspaceHint(workspaceId, 'evidence:updated', {
    problemId: String(problemId),
    evidenceId: String(evidenceId),
    action: 'deleted',
  });
  await recordActivity({
    workspaceId,
    problemId,
    actorId: user._id,
    action: 'evidence.deleted',
    summary: `${user.fullName} removed evidence "${evidence.title}"`,
  });

  return { deletedEvidenceId: String(evidenceId) };
}
