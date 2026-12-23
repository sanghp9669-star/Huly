import { Router } from 'express';
import { authRouter } from '../modules/auth/routes.ts';
import { projectsRouter } from '../modules/projects/routes.ts';
import { tasksRouter } from '../modules/tasks/routes.ts';
import { workspacesRouter } from '../modules/workspaces/routes.ts';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'strata-workspace',
    timestamp: new Date().toISOString(),
  });
});

apiRouter.use('/v1/auth', authRouter);
apiRouter.use('/v1/workspaces', workspacesRouter);
apiRouter.use('/v1/workspaces/:workspaceId/projects', projectsRouter);
apiRouter.use('/v1/workspaces/:workspaceId', tasksRouter);
