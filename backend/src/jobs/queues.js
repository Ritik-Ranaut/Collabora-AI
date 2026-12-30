import { Queue } from 'bullmq';
import { redis } from '../config/redis.js';
import { logger } from '../lib/logger.js';
import { sanitize } from '../lib/sanitize.js';

export const WORKFLOW_QUEUE_NAME = 'collabora-jobs';

const queueConnection = redis.duplicate();

queueConnection.on('error', (error) => {
  logger.error('Queue Redis error', { message: sanitize(error.message) });
});

export const workflowQueue = new Queue(WORKFLOW_QUEUE_NAME, {
  connection: queueConnection,
  defaultJobOptions: {
    removeOnComplete: 100,
    removeOnFail: 100,
  },
});

export async function queueStatus() {
  if (queueConnection.status !== 'ready') {
    return { status: 'down', name: WORKFLOW_QUEUE_NAME, state: queueConnection.status };
  }

  try {
    const counts = await workflowQueue.getJobCounts(
      'waiting',
      'active',
      'delayed',
      'failed',
    );
    return {
      status: 'up',
      name: WORKFLOW_QUEUE_NAME,
      worker: 'not-registered',
      counts,
    };
  } catch (error) {
    return {
      status: 'down',
      name: WORKFLOW_QUEUE_NAME,
      message: sanitize(error.message),
    };
  }
}

export async function closeQueue() {
  await workflowQueue.close();
  if (queueConnection.status !== 'end') {
    await queueConnection.quit();
  }
}
