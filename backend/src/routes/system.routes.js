import { Router } from 'express';
import { env } from '../config/env.js';
import { sendData } from '../http/respond.js';
import { collectSystemHealth, isReady } from '../services/systemHealth.js';

export const systemRouter = Router();

systemRouter.get('/health', (_req, res) => {
  sendData(res, {
    service: 'backend',
    status: 'ok',
    version: env.serviceVersion,
  });
});

systemRouter.get('/ready', async (req, res, next) => {
  try {
    const health = await collectSystemHealth(req.id);
    sendData(res, health, isReady(health) ? 200 : 503);
  } catch (error) {
    next(error);
  }
});
