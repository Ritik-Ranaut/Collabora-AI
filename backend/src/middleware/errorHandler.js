import { AppError } from '../http/appError.js';
import { sendError } from '../http/respond.js';
import { logger } from '../lib/logger.js';
import { sanitize } from '../lib/sanitize.js';

export function errorHandler(err, req, res, _next) {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected error occurred';
  let details = null;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'BAD_REQUEST';
    message = 'Request body must be valid JSON';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    code = 'BAD_REQUEST';
    message = 'Invalid identifier format';
  } else if (err.name === 'ValidationError') {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    message = 'Request validation failed';
  } else if (err.code === 11000) {
    statusCode = 409;
    code = 'CONFLICT';
    message = 'A record with the same unique value already exists';
  }

  logger.error('request failed', {
    requestId: req.id,
    code,
    message: sanitize(err.message),
  });

  sendError(res, statusCode, code, message, req.id, details);
}
