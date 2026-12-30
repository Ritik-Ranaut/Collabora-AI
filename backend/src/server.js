import { createServer } from 'node:http';
import { createApp } from './app.js';
import { closeDatabase, startDatabase } from './config/database.js';
import { env } from './config/env.js';
import { closeRedis } from './config/redis.js';
import { closeQueue } from './jobs/queues.js';
import { logger } from './lib/logger.js';
import { sanitize } from './lib/sanitize.js';
import { attachRealtime, closeRealtime } from './realtime/io.js';

const app = createApp();
const server = createServer(app);
const io = attachRealtime(server);
const stopDatabaseRetry = startDatabase(env.mongodbUri);

server.listen(env.port, env.host, () => {
  logger.info('Backend listening', { host: env.host, port: env.port });
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info('Backend shutting down', { signal });
  stopDatabaseRetry();

  await new Promise((resolve) => {
    server.close(() => resolve());
    setTimeout(resolve, 2000);
  });

  await Promise.race([
    closeRealtime().catch((error) => {
      logger.error('Realtime close failed', { message: sanitize(error.message) });
    }),
    delay(2000),
  ]);

  io.close();

  await Promise.race([
    closeQueue().catch((error) => {
      logger.error('Queue close failed', { message: sanitize(error.message) });
    }),
    delay(2000),
  ]);

  await Promise.race([
    closeRedis().catch((error) => {
      logger.error('Redis close failed', { message: sanitize(error.message) });
    }),
    delay(2000),
  ]);

  await Promise.race([
    closeDatabase().catch((error) => {
      logger.error('MongoDB close failed', { message: sanitize(error.message) });
    }),
    delay(2000),
  ]);

  process.exit(0);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection', { message: sanitize(reason) });
  process.exit(1);
});
