import { randomUUID } from 'node:crypto';
import { REQUEST_ID_HEADER } from '../http/headers.js';
import { logger } from '../lib/logger.js';

export function requestContext(req, res, next) {
  const incoming = req.get(REQUEST_ID_HEADER);
  const requestId = incoming && incoming.length <= 128 ? incoming : randomUUID();

  req.id = requestId;
  res.setHeader('X-Request-Id', requestId);

  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    logger.info('request', {
      requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs),
    });
  });

  next();
}
