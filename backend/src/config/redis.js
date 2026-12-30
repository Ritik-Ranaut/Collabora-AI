import IORedis from 'ioredis';
import { env } from './env.js';
import { logger } from '../lib/logger.js';
import { sanitize } from '../lib/sanitize.js';

export const redis = new IORedis(env.redisUrl, {
  maxRetriesPerRequest: null,
  connectTimeout: 2000,
});

redis.on('error', (error) => {
  logger.error('Redis client error', { message: sanitize(error.message) });
});

export async function redisStatus() {
  if (redis.status !== 'ready') {
    return { status: 'down', state: redis.status };
  }

  try {
    const started = Date.now();
    const reply = await redis.ping();
    return {
      status: reply === 'PONG' ? 'up' : 'down',
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return { status: 'down', message: sanitize(error.message) };
  }
}

export async function closeRedis() {
  if (redis.status === 'end') {
    return;
  }
  await redis.quit();
}
