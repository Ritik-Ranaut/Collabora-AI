import { Router } from 'express';
import { sendData } from '../../http/respond.js';
import { collectSystemHealth } from '../../services/systemHealth.js';

export const healthRouter = Router();

healthRouter.get('/health', async (req, res, next) => {
  try {
    const health = await collectSystemHealth(req.id);
    sendData(res, health);
  } catch (error) {
    next(error);
  }
});
