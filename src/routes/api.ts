import { Router } from 'express';
import { agileRouter } from '../modules/agile/routes.ts';
import { authRouter } from '../modules/auth/routes.ts';
import { automationRouter } from '../modules/automation/routes.ts';
import { communicationRouter } from '../modules/communication/routes.ts';
import { documentsRouter } from '../modules/documents/routes.ts';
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
apiRouter.use('/v1/workspaces/:workspaceId', agileRouter);
apiRouter.use('/v1/workspaces/:workspaceId', documentsRouter);
apiRouter.use('/v1/workspaces/:workspaceId', communicationRouter);
apiRouter.use('/v1/workspaces/:workspaceId', automationRouter);
