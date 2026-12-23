import { Router } from 'express';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  projects,
  tasks,
  workflowStatuses,
} from '../../db/schema.ts';
import { normalizeProjectKey } from '../../lib/slug.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  canWriteWorkspaceContent,
  getWorkspaceMembership,
} from '../workspaces/guard.ts';

const DEFAULT_WORKFLOW_STATUSES = [
  { name: 'Backlog', slug: 'backlog', category: 'backlog', color: '#64748B', position: 0 },
  { name: 'Todo', slug: 'todo', category: 'unstarted', color: '#3B82F6', position: 1 },
  { name: 'In Progress', slug: 'in-progress', category: 'started', color: '#D97706', position: 2 },
  { name: 'In Review', slug: 'in-review', category: 'started', color: '#6366F1', position: 3 },
  { name: 'Done', slug: 'done', category: 'completed', color: '#16A34A', position: 4 },
] as const;

const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Project name must be at least 2 characters.')
    .max(80),
  key: z
    .string()
    .trim()
    .min(2, 'Project key must be 2 to 6 characters.')
    .max(10),
  description: z.string().trim().max(400).optional(),
  color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid project color hex.')
    .optional(),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(400).optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  status: z.enum(['active', 'paused', 'archived']).optional(),
});

export const projectsRouter = Router({ mergeParams: true });
projectsRouter.use(requireAuth);

projectsRouter.get('/', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    res.status(400).json({ error: 'Invalid workspace identifier.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership) {
      res.status(403).json({ error: 'Access denied to this workspace.' });
      return;
    }

    const projectRows = await db
      .select({
        id: projects.id,
        workspaceId: projects.workspaceId,
        key: projects.key,
        name: projects.name,
        description: projects.description,
        color: projects.color,
        status: projects.status,
        issueCounter: projects.issueCounter,
        ownerId: projects.ownerId,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
        taskCount: sql<number>`cast(count(${tasks.id}) as int)`,
      })
      .from(projects)
      .leftJoin(
        tasks,
        and(eq(tasks.projectId, projects.id), isNull(tasks.archivedAt)),
      )
      .where(eq(projects.workspaceId, workspaceId))
      .groupBy(projects.id)
      .orderBy(asc(projects.createdAt));

    const statusRows =
      projectRows.length > 0
        ? await db
            .select()
            .from(workflowStatuses)
            .where(
              sql`${workflowStatuses.projectId} IN (${sql.join(
                projectRows.map((p) => sql`${p.id}`),
                sql`, `,
              )})`,
            )
            .orderBy(asc(workflowStatuses.position))
        : [];

    const statusMap = new Map<number, typeof statusRows>();
    for (const status of statusRows) {
      const list = statusMap.get(status.projectId) ?? [];
      list.push(status);
      statusMap.set(status.projectId, list);
    }

    res.json({
      projects: projectRows.map((project) => ({
        ...project,
        statuses: statusMap.get(project.id) ?? [],
      })),
    });
  } catch (error) {
    console.error('Failed to list projects:', error);
    res.status(500).json({ error: 'Unable to load projects.' });
  }
});

projectsRouter.post('/', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    res.status(400).json({ error: 'Invalid workspace identifier.' });
    return;
  }

  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid project details.',
    });
    return;
  }

  const key = normalizeProjectKey(parsed.data.key);
  if (key.length < 2) {
    res.status(400).json({
      error: 'Project key must contain at least 2 alphanumeric characters.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to create projects.' });
      return;
    }

    const existing = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.workspaceId, workspaceId), eq(projects.key, key)))
      .limit(1);

    if (existing[0]) {
      res.status(409).json({
        error: `Project key "${key}" is already used in this workspace.`,
      });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [project] = await tx
        .insert(projects)
        .values({
          workspaceId,
          key,
          name: parsed.data.name,
          description: parsed.data.description ?? '',
          color: parsed.data.color ?? '#2563EB',
          ownerId: req.authUser!.id,
        })
        .returning();

      const insertedStatuses = await tx
        .insert(workflowStatuses)
        .values(
          DEFAULT_WORKFLOW_STATUSES.map((s) => ({
            projectId: project.id,
            name: s.name,
            slug: s.slug,
            category: s.category,
            color: s.color,
            position: s.position,
          })),
        )
        .returning();

      await tx.insert(activityLogs).values({
        workspaceId,
        projectId: project.id,
        actorId: req.authUser!.id,
        action: 'project.created',
        details: JSON.stringify({ key: project.key, name: project.name }),
      });

      return { ...project, taskCount: 0, statuses: insertedStatuses };
    });

    res.status(201).json({ project: created });
  } catch (error) {
    console.error('Failed to create project:', error);
    res.status(500).json({ error: 'Unable to create project.' });
  }
});

projectsRouter.patch('/:projectId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const projectId = Number(req.params['projectId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(projectId)) {
    res.status(400).json({ error: 'Invalid workspace or project identifier.' });
    return;
  }

  const parsed = updateProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid project update payload.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to update projects.' });
      return;
    }

    const [updated] = await db
      .update(projects)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(
        and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId)),
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Project not found in this workspace.' });
      return;
    }

    res.json({ project: updated });
  } catch (error) {
    console.error('Failed to update project:', error);
    res.status(500).json({ error: 'Unable to update project.' });
  }
});
