import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from '../http/appError.js';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/csv',
  'application/json',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function ensureInsideRoot(storedName) {
  const root = path.resolve(env.uploads.dir);
  const resolved = path.resolve(root, path.basename(storedName));
  if (!resolved.startsWith(`${root}${path.sep}`)) {
    throw new AppError(400, 'INVALID_FILE_PATH', 'Invalid storage path');
  }
  return resolved;
}

export async function ensureUploadDir() {
  await mkdir(env.uploads.dir, { recursive: true });
}

export async function saveUploadedFile(file) {
  await ensureUploadDir();

  const ext = path.extname(file.originalname || '').toLowerCase();
  const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
  const storedName = `${randomUUID()}${safeExt}`;
  const fullPath = ensureInsideRoot(storedName);
  const digest = createHash('sha256').update(file.buffer).digest('hex');

  await writeFile(fullPath, file.buffer, { flag: 'wx' });

  return {
    originalName: path.basename(file.originalname || 'upload').slice(0, 255),
    storedName,
    mimeType: file.mimetype || 'application/octet-stream',
    sizeBytes: file.size,
    sha256: digest,
  };
}

export async function openStoredFileStream(storedName) {
  const fullPath = ensureInsideRoot(storedName);
  await access(fullPath);
  return createReadStream(fullPath);
}

export async function deleteStoredFile(storedName) {
  if (!storedName) return;
  try {
    const fullPath = ensureInsideRoot(storedName);
    await unlink(fullPath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
}

const memoryStorage = multer.memoryStorage();

export const evidenceUploadMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: env.uploads.maxBytes,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();

    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(mime)) {
      callback(
        new AppError(
          415,
          'UNSUPPORTED_FILE_TYPE',
          'Supported file types: PDF, TXT, MD, CSV, JSON, PNG, JPG, WEBP',
        ),
      );
      return;
    }

    callback(null, true);
  },
}).single('file');

export function optionalEvidenceUpload(req, res, next) {
  const contentType = req.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    next();
    return;
  }

  evidenceUploadMiddleware(req, res, (error) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(
          new AppError(
            413,
            'FILE_TOO_LARGE',
            `Uploaded file exceeds the ${Math.round(env.uploads.maxBytes / (1024 * 1024))} MB limit`,
          ),
        );
        return;
      }
      next(new AppError(400, 'UPLOAD_ERROR', error.message));
      return;
    }

    next(error);
  });
}
