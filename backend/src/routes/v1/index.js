import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import { healthRouter } from './health.routes.js';
import { platformRouter } from './platform.routes.js';
import { userRouter } from './user.routes.js';
import { workspaceRouter } from './workspace.routes.js';

export const v1Router = Router();

v1Router.use(healthRouter);
v1Router.use('/auth', authRouter);
v1Router.use('/users', userRouter);
v1Router.use('/workspaces', workspaceRouter);
v1Router.use(platformRouter);
