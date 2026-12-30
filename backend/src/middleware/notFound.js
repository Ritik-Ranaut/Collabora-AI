import { sendError } from '../http/respond.js';

export function notFoundHandler(req, res) {
  sendError(res, 404, 'NOT_FOUND', `No route matches ${req.method} ${req.path}`, req.id);
}
