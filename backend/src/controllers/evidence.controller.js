import { sendData } from '../http/respond.js';
import { AppError } from '../http/appError.js';
import {
  createEvidence,
  deleteEvidence,
  getEvidenceDownload,
  listEvidence,
  updateEvidence,
} from '../services/evidenceService.js';
import { createEvidenceSchema } from '../validators/workspace.validators.js';

function parseEvidenceInput(req) {
  // Multipart form fields arrive as strings; normalize tags if comma-separated or JSON array.
  const raw = { ...(req.body || {}) };
  if (typeof raw.tags === 'string') {
    try {
      const parsed = JSON.parse(raw.tags);
      raw.tags = Array.isArray(parsed) ? parsed : [];
    } catch {
      raw.tags = raw.tags
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  if (!raw.title && req.file?.originalname) {
    raw.title = req.file.originalname.slice(0, 160);
  }
  const result = createEvidenceSchema.safeParse(raw);
  if (!result.success) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Evidence validation failed',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'root',
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export async function getEvidence(req, res, next) {
  try {
    const evidence = await listEvidence(req.workspace._id, req.validatedParams.problemId);
    sendData(res, { evidence });
  } catch (error) {
    next(error);
  }
}

export async function postEvidence(req, res, next) {
  try {
    const input = parseEvidenceInput(req);
    const evidence = await createEvidence(
      req.workspace,
      req.validatedParams.problemId,
      req.user,
      input,
      req.file || null,
    );
    sendData(res, { evidence }, 201);
  } catch (error) {
    next(error);
  }
}

export async function downloadEvidence(req, res, next) {
  try {
    const file = await getEvidenceDownload(
      req.workspace._id,
      req.validatedParams.problemId,
      req.validatedParams.evidenceId,
    );

    const safeName = file.originalName.replace(/["\r\n\\]/g, '_');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    file.stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

export async function patchEvidence(req, res, next) {
  try {
    const evidence = await updateEvidence(
      req.workspace._id,
      req.validatedParams.problemId,
      req.validatedParams.evidenceId,
      req.user,
      req.workspaceRole,
      req.validatedBody,
    );
    sendData(res, { evidence });
  } catch (error) {
    next(error);
  }
}

export async function deleteEvidenceHandler(req, res, next) {
  try {
    const result = await deleteEvidence(
      req.workspace._id,
      req.validatedParams.problemId,
      req.validatedParams.evidenceId,
      req.user,
      req.workspaceRole,
    );
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}
