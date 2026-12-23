import { Router } from 'express';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  milestones,
  projects,
  sprints,
  tasks,
  workflowStatuses,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { runAutomationsForEvent } from '../automation/engine.ts';
import {
  canWriteWorkspaceContent,
  getWorkspaceMembership,
} from '../workspaces/guard.ts';

const createSprintSchema = z.object({
  name: z.string().trim().min(2).max(100),
  goal: z.string().trim().max(400).optional(),
  startDate: z.string().max(32).nullable().optional(),
  endDate: z.string().max(32).nullable().optional(),
  capacityPoints: z.number().int().min(0).max(1000).nullable().optional(),
});

const updateSprintSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  goal: z.string().trim().max(400).optional(),
  status: z.enum(['planned', 'active', 'completed']).optional(),
  startDate: z.string().max(32).nullable().optional(),
  endDate: z.string().max(32).nullable().optional(),
  capacityPoints: z.number().int().min(0).max(1000).nullable().optional(),
  moveIncompleteToBacklog: z.boolean().optional(),
});

const createMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional(),
  dueDate: z.string().max(32).nullable().optional(),
});

const updateMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  dueDate: z.string().max(32).nullable().optional(),
  status: z.enum(['open', 'completed']).optional(),
});

export const agileRouter = Router({ mergeParams: true });
agileRouter.use(requireAuth);

agileRouter.get('/sprints', async (req: AuthRequest, res) => {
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

    const projectId = req.query['projectId']
      ? Number(req.query['projectId'])
      : undefined;

    const conditions = [eq(sprints.workspaceId, workspaceId)];
    if (projectId && Number.isInteger(projectId)) {
      conditions.push(eq(sprints.projectId, projectId));
    }

    const [sprintRows, taskRows] = await Promise.all([
      db
        .select({
          id: sprints.id,
          workspaceId: sprints.workspaceId,
          projectId: sprints.projectId,
          projectName: projects.name,
          projectKey: projects.key,
          name: sprints.name,
          goal: sprints.goal,
          status: sprints.status,
          startDate: sprints.startDate,
          endDate: sprints.endDate,
          capacityPoints: sprints.capacityPoints,
          createdAt: sprints.createdAt,
          completedAt: sprints.completedAt,
        })
        .from(sprints)
        .innerJoin(projects, eq(sprints.projectId, projects.id))
        .where(and(...conditions))
        .orderBy(desc(sprints.createdAt)),
      db
        .select({
          id: tasks.id,
          sprintId: tasks.sprintId,
          storyPoints: tasks.storyPoints,
          statusCategory: workflowStatuses.category,
        })
        .from(tasks)
        .innerJoin(workflowStatuses, eq(tasks.statusId, workflowStatuses.id))
        .where(
          and(
            eq(tasks.workspaceId, workspaceId),
            isNull(tasks.archivedAt),
          ),
        ),
    ]);

    const enriched = sprintRows.map((s) => {
      const sprintTasks = taskRows.filter((t) => t.sprintId === s.id);
      const totalTasks = sprintTasks.length;
      const completedTasks = sprintTasks.filter(
        (t) => t.statusCategory === 'completed',
      ).length;
      const totalPoints = sprintTasks.reduce(
        (sum, t) => sum + (t.storyPoints ?? 0),
        0,
      );
      const completedPoints = sprintTasks
        .filter((t) => t.statusCategory === 'completed')
        .reduce((sum, t) => sum + (t.storyPoints ?? 0), 0);

      return {
        ...s,
        totalTasks,
        completedTasks,
        totalPoints,
        completedPoints,
      };
    });

    res.json({ sprints: enriched });
  } catch (error) {
    console.error('Failed to list sprints:', error);
    res.status(500).json({ error: 'Unable to load sprints.' });
  }
});

agileRouter.post(
  '/projects/:projectId/sprints',
  async (req: AuthRequest, res) => {
    const workspaceId = Number(req.params['workspaceId']);
    const projectId = Number(req.params['projectId']);
    if (!Number.isInteger(workspaceId) || !Number.isInteger(projectId)) {
      res.status(400).json({ error: 'Invalid workspace or project identifier.' });
      return;
    }

    const parsed = createSprintSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid sprint details.',
      });
      return;
    }

    try {
      const membership = await getWorkspaceMembership(
        workspaceId,
        req.authUser!.id,
      );
      if (!membership || !canWriteWorkspaceContent(membership.role)) {
        res.status(403).json({ error: 'Write access required.' });
        return;
      }

      const [projectRow] = await db
        .select({ id: projects.id, name: projects.name, key: projects.key })
        .from(projects)
        .where(
          and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId)),
        )
        .limit(1);

      if (!projectRow) {
        res.status(404).json({ error: 'Project not found in this workspace.' });
        return;
      }

      const [created] = await db
        .insert(sprints)
        .values({
          workspaceId,
          projectId,
          name: parsed.data.name,
          goal: parsed.data.goal ?? '',
          startDate: parsed.data.startDate ?? null,
          endDate: parsed.data.endDate ?? null,
          capacityPoints: parsed.data.capacityPoints ?? null,
          createdBy: req.authUser!.id,
        })
        .returning();

      res.status(201).json({
        sprint: {
          ...created,
          projectName: projectRow.name,
          projectKey: projectRow.key,
          totalTasks: 0,
          completedTasks: 0,
          totalPoints: 0,
          completedPoints: 0,
        },
      });
    } catch (error) {
      console.error('Failed to create sprint:', error);
      res.status(500).json({ error: 'Unable to create sprint.' });
    }
  },
);

agileRouter.patch('/sprints/:sprintId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const sprintId = Number(req.params['sprintId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(sprintId)) {
    res.status(400).json({ error: 'Invalid workspace or sprint identifier.' });
    return;
  }

  const parsed = updateSprintSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid sprint update payload.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(sprints)
      .where(
        and(eq(sprints.id, sprintId), eq(sprints.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Sprint not found.' });
      return;
    }

    const updateValues: Partial<typeof sprints.$inferInsert> = {};
    if (parsed.data.name !== undefined) updateValues.name = parsed.data.name;
    if (parsed.data.goal !== undefined) updateValues.goal = parsed.data.goal;
    if (parsed.data.status !== undefined) updateValues.status = parsed.data.status;
    if (parsed.data.startDate !== undefined) updateValues.startDate = parsed.data.startDate;
    if (parsed.data.endDate !== undefined) updateValues.endDate = parsed.data.endDate;
    if (parsed.data.capacityPoints !== undefined) {
      updateValues.capacityPoints = parsed.data.capacityPoints;
    }
    if (parsed.data.status === 'completed') {
      updateValues.completedAt = new Date();
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(sprints)
        .set(updateValues)
        .where(
          and(eq(sprints.id, sprintId), eq(sprints.workspaceId, workspaceId)),
        )
        .returning();

      if (
        parsed.data.status === 'completed' &&
        parsed.data.moveIncompleteToBacklog
      ) {
        const sprintTasks = await tx
          .select({
            id: tasks.id,
            statusCategory: workflowStatuses.category,
          })
          .from(tasks)
          .innerJoin(workflowStatuses, eq(tasks.statusId, workflowStatuses.id))
          .where(eq(tasks.sprintId, sprintId));

        for (const t of sprintTasks) {
          if (t.statusCategory !== 'completed') {
            await tx
              .update(tasks)
              .set({ sprintId: null, updatedAt: new Date() })
              .where(eq(tasks.id, t.id));
          }
        }
      }

      if (parsed.data.status && parsed.data.status !== existing.status) {
        await tx.insert(activityLogs).values({
          workspaceId,
          projectId: existing.projectId,
          actorId: req.authUser!.id,
          action: `sprint.${parsed.data.status}`,
          details: JSON.stringify({ sprintId, name: row.name }),
        });
      }

      return row;
    });

    if (parsed.data.status === 'active' && existing.status !== 'active') {
      void runAutomationsForEvent({
        workspaceId,
        projectId: existing.projectId,
        triggerType: 'sprint.started',
        actorId: req.authUser!.id,
        sprint: { id: updated.id, name: updated.name },
      });
    }

    res.json({ sprint: updated });
  } catch (error) {
    console.error('Failed to update sprint:', error);
    res.status(500).json({ error: 'Unable to update sprint.' });
  }
});

agileRouter.get('/milestones', async (req: AuthRequest, res) => {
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

    const rows = await db
      .select({
        id: milestones.id,
        workspaceId: milestones.workspaceId,
        projectId: milestones.projectId,
        projectKey: projects.key,
        projectName: projects.name,
        title: milestones.title,
        description: milestones.description,
        dueDate: milestones.dueDate,
        status: milestones.status,
        createdAt: milestones.createdAt,
      })
      .from(milestones)
      .innerJoin(projects, eq(milestones.projectId, projects.id))
      .where(eq(milestones.workspaceId, workspaceId))
      .orderBy(asc(milestones.dueDate), desc(milestones.createdAt));

    res.json({ milestones: rows });
  } catch (error) {
    console.error('Failed to list milestones:', error);
    res.status(500).json({ error: 'Unable to load milestones.' });
  }
});

agileRouter.post(
  '/projects/:projectId/milestones',
  async (req: AuthRequest, res) => {
    const workspaceId = Number(req.params['workspaceId']);
    const projectId = Number(req.params['projectId']);
    if (!Number.isInteger(workspaceId) || !Number.isInteger(projectId)) {
      res.status(400).json({ error: 'Invalid workspace or project identifier.' });
      return;
    }

    const parsed = createMilestoneSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid milestone details.' });
      return;
    }

    try {
      const membership = await getWorkspaceMembership(
        workspaceId,
        req.authUser!.id,
      );
      if (!membership || !canWriteWorkspaceContent(membership.role)) {
        res.status(403).json({ error: 'Write access required.' });
        return;
      }

      const [projectRow] = await db
        .select({ id: projects.id, key: projects.key, name: projects.name })
        .from(projects)
        .where(
          and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId)),
        )
        .limit(1);

      if (!projectRow) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const [created] = await db
        .insert(milestones)
        .values({
          workspaceId,
          projectId,
          title: parsed.data.title,
          description: parsed.data.description ?? '',
          dueDate: parsed.data.dueDate ?? null,
        })
        .returning();

      res.status(201).json({
        milestone: {
          ...created,
          projectKey: projectRow.key,
          projectName: projectRow.name,
        },
      });
    } catch (error) {
      console.error('Failed to create milestone:', error);
      res.status(500).json({ error: 'Unable to create milestone.' });
    }
  },
);

agileRouter.patch('/milestones/:milestoneId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const milestoneId = Number(req.params['milestoneId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(milestoneId)) {
    res.status(400).json({ error: 'Invalid workspace or milestone identifier.' });
    return;
  }

  const parsed = updateMilestoneSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid milestone update.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required.' });
      return;
    }

    const [updated] = await db
      .update(milestones)
      .set(parsed.data)
      .where(
        and(
          eq(milestones.id, milestoneId),
          eq(milestones.workspaceId, workspaceId),
        ),
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Milestone not found.' });
      return;
    }
    res.json({ milestone: updated });
  } catch (error) {
    console.error('Failed to update milestone:', error);
    res.status(500).json({ error: 'Unable to update milestone.' });
  }
});
