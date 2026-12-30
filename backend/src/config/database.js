import mongoose from 'mongoose';
import { logger } from '../lib/logger.js';
import { sanitize } from '../lib/sanitize.js';

mongoose.set('strictQuery', true);

let retryTimer;

export function startDatabase(uri) {
  const connect = async () => {
    const state = mongoose.connection.readyState;
    if (state === 1 || state === 2) {
      return;
    }

    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 2000 });
      logger.info('MongoDB connected');
    } catch (error) {
      logger.error('MongoDB connection failed', { message: sanitize(error.message) });
    }
  };

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });

  connect();
  retryTimer = setInterval(connect, 5000);

  return () => clearInterval(retryTimer);
}

export async function databaseStatus() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return { status: 'down', state: mongoose.connection.readyState };
  }

  try {
    const started = Date.now();
    await mongoose.connection.db.admin().ping();
    return { status: 'up', latencyMs: Date.now() - started };
  } catch (error) {
    return { status: 'down', message: sanitize(error.message) };
  }
}

export async function closeDatabase() {
  clearInterval(retryTimer);
  if (mongoose.connection.readyState === 0) {
    return;
  }
  await mongoose.disconnect();
}
