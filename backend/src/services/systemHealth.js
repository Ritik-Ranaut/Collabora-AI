import { databaseStatus } from '../config/database.js';
import { redisStatus } from '../config/redis.js';
import { env } from '../config/env.js';
import { getAiServiceStatus } from '../integrations/aiService.js';
import { queueStatus } from '../jobs/queues.js';

export async function collectSystemHealth(requestId) {
  const [mongodb, redis, queue, aiService] = await Promise.all([
    databaseStatus(),
    redisStatus(),
    queueStatus(),
    getAiServiceStatus(requestId),
  ]);

  const dataPlaneUp =
    mongodb.status === 'up' && redis.status === 'up' && queue.status === 'up';
  const aiUp = aiService.status === 'up';

  let status = 'down';
  if (dataPlaneUp && aiUp) {
    status = 'ok';
  } else if (dataPlaneUp || aiUp) {
    status = 'degraded';
  }

  return {
    service: 'backend',
    status,
    version: env.serviceVersion,
    time: new Date().toISOString(),
    checks: {
      mongodb,
      redis,
      queue,
      aiService,
    },
  };
}

export function isReady(health) {
  return (
    health.checks.mongodb.status === 'up' &&
    health.checks.redis.status === 'up' &&
    health.checks.queue.status === 'up'
  );
}
