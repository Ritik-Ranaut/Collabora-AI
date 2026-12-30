import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export function attachRealtime(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    logger.info('realtime connected', { socketId: socket.id });
    socket.emit('realtime:ready', {
      durableState: 'api',
    });

    socket.on('disconnect', () => {
      logger.info('realtime disconnected', { socketId: socket.id });
    });
  });

  return io;
}
