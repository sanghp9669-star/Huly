import { Router } from 'express';
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  milestones,
  projects,
  sprints,
  taskComments,
  tasks,
  users,
  workflowStatuses,
  workspaceMemberships,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { broadcastToWorkspace } from '../../realtime/hub.ts';
import { runAutomationsForEvent } from '../automation/engine.ts';
import {
  canWriteWorkspaceContent,
  getWorkspaceMembership,
} from '../workspaces/guard.ts';

const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required.').max(200),
  description: z.string().max(10000).optional(),
  statusId: z.number().int().positive().optional(),
  sprintId: z.number().int().positive().nullable().optional(),
  milestoneId: z.number().int().positive().nullable().optional(),
  priority: z.enum(['urgent', 'high', 'medium', 'low', 'none']).default('medium'),
  issueType: z.enum(['task', 'bug', 'feature', 'improvement']).default('task'),
  assigneeId: z.number().int().positive().nullable().optional(),
  storyPoints: z.number().int().min(0).max(100).nullable().optional(),
  dueDate: z.string().max(32).nullable().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(10000).optional(),
  statusId: z.number().int().positive().optional(),
  sprintId: z.number().int().positive().nullable().optional(),
  milestoneId: z.number().int().positive().nullable().optional(),
  priority: z.enum(['urgent', 'high', 'medium', 'low', 'none']).optional(),
  issueType: z.enum(['task', 'bug', 'feature', 'improvement']).optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
  storyPoints: z.number().int().min(0).max(100).nullable().optional(),
  dueDate: z.string().max(32).nullable().optional(),
  position: z.number().int().min(0).optional(),
  archived: z.boolean().optional(),
});

const commentSchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty.').max(4000),
});

export const tasksRouter = Router({ mergeParams: true });
tasksRouter.use(requireAuth);

async function fetchHydratedTasks(workspaceId: number, projectId?: number, search?: string, priority?: string, statusId?: number, includeArchived = false) {
  const assigneeUser = alias(users, 'assignee_user');
  const reporterUser = alias(users, 'reporter_user');

  const conditions = [eq(tasks.workspaceId, workspaceId)];
  if (projectId) conditions.push(eq(tasks.projectId, projectId));
  if (priority && priority !== 'all') conditions.push(eq(tasks.priority, priority));
  if (statusId) conditions.push(eq(tasks.statusId, statusId));
  if (!includeArchived) conditions.push(isNull(tasks.archivedAt));
  if (search && search.trim()) {
    const pattern = `%${search.trim()}%`;
    conditions.push(
      or(
        ilike(tasks.title, pattern),
        ilike(tasks.identifier, pattern),
        ilike(tasks.description, pattern),
      )!,
    );
  }

  return db
    .select({
      id: tasks.id,
      workspaceId: tasks.workspaceId,
      projectId: tasks.projectId,
      projectKey: projects.key,
      projectName: projects.name,
      projectColor: projects.color,
      issueNumber: tasks.issueNumber,
      identifier: tasks.identifier,
      title: tasks.title,
      description: tasks.description,
      statusId: tasks.statusId,
      statusName: workflowStatuses.name,
      statusSlug: workflowStatuses.slug,
      statusCategory: workflowStatuses.category,
      statusColor: workflowStatuses.color,
      priority: tasks.priority,
      issueType: tasks.issueType,
      assigneeId: tasks.assigneeId,
      assigneeName: assigneeUser.name,
      assigneeEmail: assigneeUser.email,
      assigneeAvatarColor: assigneeUser.avatarColor,
      reporterId: tasks.reporterId,
      reporterName: reporterUser.name,
      storyPoints: tasks.storyPoints,
      dueDate: tasks.dueDate,
      sprintId: tasks.sprintId,
      sprintName: sprints.name,
      milestoneId: tasks.milestoneId,
      milestoneTitle: milestones.title,
      position: tasks.position,
      archivedAt: tasks.archivedAt,
      createdAt: tasks.createdAt,
      updatedAt: tasks.updatedAt,
    })
    .from(tasks)
    .innerJoin(projects, eq(tasks.projectId, projects.id))
    .innerJoin(workflowStatuses, eq(tasks.statusId, workflowStatuses.id))
    .leftJoin(sprints, eq(tasks.sprintId, sprints.id))
    .leftJoin(milestones, eq(tasks.milestoneId, milestones.id))
    .leftJoin(assigneeUser, eq(tasks.assigneeId, assigneeUser.id))
    .leftJoin(reporterUser, eq(tasks.reporterId, reporterUser.id))
    .where(and(...conditions))
    .orderBy(asc(workflowStatuses.position), asc(tasks.position), desc(tasks.id));
}

tasksRouter.get('/tasks', async (req: AuthRequest, res) => {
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

    const projectId = req.query['projectId'] ? Number(req.query['projectId']) : undefined;
    const statusId = req.query['statusId'] ? Number(req.query['statusId']) : undefined;
    const priority = typeof req.query['priority'] === 'string' ? req.query['priority'] : undefined;
    const search = typeof req.query['search'] === 'string' ? req.query['search'] : undefined;
    const includeArchived = req.query['includeArchived'] === 'true';

    const rows = await fetchHydratedTasks(
      workspaceId,
      projectId && Number.isInteger(projectId) ? projectId : undefined,
      search,
      priority,
      statusId && Number.isInteger(statusId) ? statusId : undefined,
      includeArchived,
    );

    res.json({ tasks: rows });
  } catch (error) {
    console.error('Failed to list tasks:', error);
    res.status(500).json({ error: 'Unable to load tasks.' });
  }
});

tasksRouter.post('/projects/:projectId/tasks', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const projectId = Number(req.params['projectId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(projectId)) {
    res.status(400).json({ error: 'Invalid workspace or project identifier.' });
    return;
  }

  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid task details.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to create tasks.' });
      return;
    }

    if (parsed.data.assigneeId) {
      const [assigneeMember] = await db
        .select({ id: workspaceMemberships.id })
        .from(workspaceMemberships)
        .where(
          and(
            eq(workspaceMemberships.workspaceId, workspaceId),
            eq(workspaceMemberships.userId, parsed.data.assigneeId),
          ),
        )
        .limit(1);

      if (!assigneeMember) {
        res.status(400).json({ error: 'Assignee must belong to this workspace.' });
        return;
      }
    }

    const createdTask = await db.transaction(async (tx) => {
      const [updatedProject] = await tx
        .update(projects)
        .set({
          issueCounter: sql`${projects.issueCounter} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId)),
        )
        .returning({
          id: projects.id,
          key: projects.key,
          issueCounter: projects.issueCounter,
        });

      if (!updatedProject) {
        throw new Error('PROJECT_NOT_FOUND');
      }

      let resolvedStatusId = parsed.data.statusId;
      if (resolvedStatusId) {
        const [statusRow] = await tx
          .select({ id: workflowStatuses.id })
          .from(workflowStatuses)
          .where(
            and(
              eq(workflowStatuses.id, resolvedStatusId),
              eq(workflowStatuses.projectId, projectId),
            ),
          )
          .limit(1);
        if (!statusRow) {
          throw new Error('INVALID_STATUS');
        }
      } else {
        const statuses = await tx
          .select({ id: workflowStatuses.id, slug: workflowStatuses.slug })
          .from(workflowStatuses)
          .where(eq(workflowStatuses.projectId, projectId))
          .orderBy(asc(workflowStatuses.position));

        const todoStatus = statuses.find((s) => s.slug === 'todo') ?? statuses[0];
        if (!todoStatus) {
          throw new Error('INVALID_STATUS');
        }
        resolvedStatusId = todoStatus.id;
      }

      const identifier = `${updatedProject.key}-${updatedProject.issueCounter}`;

      const [inserted] = await tx
        .insert(tasks)
        .values({
          workspaceId,
          projectId,
          issueNumber: updatedProject.issueCounter,
          identifier,
          title: parsed.data.title,
          description: parsed.data.description ?? '',
          statusId: resolvedStatusId,
          sprintId: parsed.data.sprintId ?? null,
          milestoneId: parsed.data.milestoneId ?? null,
          priority: parsed.data.priority,
          issueType: parsed.data.issueType,
          assigneeId: parsed.data.assigneeId ?? null,
          reporterId: req.authUser!.id,
          storyPoints: parsed.data.storyPoints ?? null,
          dueDate: parsed.data.dueDate ?? null,
        })
        .returning();

      await tx.insert(activityLogs).values({
        workspaceId,
        projectId,
        taskId: inserted.id,
        actorId: req.authUser!.id,
        action: 'task.created',
        details: JSON.stringify({
          identifier: inserted.identifier,
          title: inserted.title,
        }),
      });

      return inserted;
    });

    await runAutomationsForEvent({
      workspaceId,
      projectId,
      triggerType: 'task.created',
      actorId: req.authUser!.id,
      task: {
        id: createdTask.id,
        identifier: createdTask.identifier,
        title: createdTask.title,
        priority: createdTask.priority,
        issueType: createdTask.issueType,
        assigneeId: createdTask.assigneeId,
      },
    });

    const hydrated = await fetchHydratedTasks(workspaceId, projectId);
    const createdHydrated = hydrated.find((t) => t.id === createdTask.id) ?? createdTask;

    broadcastToWorkspace(workspaceId, 'task:created', { task: createdHydrated });

    res.status(201).json({ task: createdHydrated });
  } catch (error) {
    if (error instanceof Error && error.message === 'PROJECT_NOT_FOUND') {
      res.status(404).json({ error: 'Project not found in this workspace.' });
      return;
    }
    if (error instanceof Error && error.message === 'INVALID_STATUS') {
      res.status(400).json({ error: 'Invalid workflow status for this project.' });
      return;
    }
    console.error('Failed to create task:', error);
    res.status(500).json({ error: 'Unable to create task.' });
  }
});

tasksRouter.get('/tasks/:taskId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const taskId = Number(req.params['taskId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(taskId)) {
    res.status(400).json({ error: 'Invalid workspace or task identifier.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership) {
      res.status(403).json({ error: 'Access denied to this workspace.' });
      return;
    }

    const list = await fetchHydratedTasks(workspaceId, undefined, undefined, undefined, undefined, true);
    const task = list.find((t) => t.id === taskId);
    if (!task) {
      res.status(404).json({ error: 'Task not found in this workspace.' });
      return;
    }

    const comments = await db
      .select({
        id: taskComments.id,
        body: taskComments.body,
        createdAt: taskComments.createdAt,
        authorId: users.id,
        authorName: users.name,
        authorAvatarColor: users.avatarColor,
      })
      .from(taskComments)
      .leftJoin(users, eq(taskComments.authorId, users.id))
      .where(eq(taskComments.taskId, taskId))
      .orderBy(asc(taskComments.createdAt));

    const history = await db
      .select({
        id: activityLogs.id,
        action: activityLogs.action,
        details: activityLogs.details,
        createdAt: activityLogs.createdAt,
        actorName: users.name,
      })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.actorId, users.id))
      .where(
        and(
          eq(activityLogs.workspaceId, workspaceId),
          eq(activityLogs.taskId, taskId),
        ),
      )
      .orderBy(desc(activityLogs.createdAt))
      .limit(20);

    res.json({ task, comments, history });
  } catch (error) {
    console.error('Failed to fetch task details:', error);
    res.status(500).json({ error: 'Unable to load task details.' });
  }
});

tasksRouter.patch('/tasks/:taskId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const taskId = Number(req.params['taskId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(taskId)) {
    res.status(400).json({ error: 'Invalid workspace or task identifier.' });
    return;
  }

  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid task update payload.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to modify tasks.' });
      return;
    }

    const [existingTask] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)))
      .limit(1);

    if (!existingTask) {
      res.status(404).json({ error: 'Task not found in this workspace.' });
      return;
    }

    if (parsed.data.statusId) {
      const [statusRow] = await db
        .select({ id: workflowStatuses.id, name: workflowStatuses.name })
        .from(workflowStatuses)
        .where(
          and(
            eq(workflowStatuses.id, parsed.data.statusId),
            eq(workflowStatuses.projectId, existingTask.projectId),
          ),
        )
        .limit(1);

      if (!statusRow) {
        res.status(400).json({ error: 'Status does not belong to this project.' });
        return;
      }
    }

    if (parsed.data.assigneeId) {
      const [assigneeMember] = await db
        .select({ id: workspaceMemberships.id })
        .from(workspaceMemberships)
        .where(
          and(
            eq(workspaceMemberships.workspaceId, workspaceId),
            eq(workspaceMemberships.userId, parsed.data.assigneeId),
          ),
        )
        .limit(1);
      if (!assigneeMember) {
        res.status(400).json({ error: 'Assignee must belong to this workspace.' });
        return;
      }
    }

    const updateValues: Partial<typeof tasks.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.title !== undefined) updateValues.title = parsed.data.title;
    if (parsed.data.description !== undefined) updateValues.description = parsed.data.description;
    if (parsed.data.statusId !== undefined) updateValues.statusId = parsed.data.statusId;
    if (parsed.data.sprintId !== undefined) updateValues.sprintId = parsed.data.sprintId;
    if (parsed.data.milestoneId !== undefined) updateValues.milestoneId = parsed.data.milestoneId;
    if (parsed.data.priority !== undefined) updateValues.priority = parsed.data.priority;
    if (parsed.data.issueType !== undefined) updateValues.issueType = parsed.data.issueType;
    if (parsed.data.assigneeId !== undefined) updateValues.assigneeId = parsed.data.assigneeId;
    if (parsed.data.storyPoints !== undefined) updateValues.storyPoints = parsed.data.storyPoints;
    if (parsed.data.dueDate !== undefined) updateValues.dueDate = parsed.data.dueDate;
    if (parsed.data.position !== undefined) updateValues.position = parsed.data.position;
    if (parsed.data.archived !== undefined) {
      updateValues.archivedAt = parsed.data.archived ? new Date() : null;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set(updateValues)
        .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)));

      if (
        parsed.data.statusId !== undefined &&
        parsed.data.statusId !== existingTask.statusId
      ) {
        await tx.insert(activityLogs).values({
          workspaceId,
          projectId: existingTask.projectId,
          taskId,
          actorId: req.authUser!.id,
          action: 'task.status_changed',
          details: JSON.stringify({
            identifier: existingTask.identifier,
            fromStatusId: existingTask.statusId,
            toStatusId: parsed.data.statusId,
          }),
        });
      } else {
        await tx.insert(activityLogs).values({
          workspaceId,
          projectId: existingTask.projectId,
          taskId,
          actorId: req.authUser!.id,
          action: 'task.updated',
          details: JSON.stringify({ identifier: existingTask.identifier }),
        });
      }
    });

    const preList = await fetchHydratedTasks(workspaceId, existingTask.projectId, undefined, undefined, undefined, true);
    const updatedPre = preList.find((t) => t.id === taskId);

    if (
      updatedPre &&
      parsed.data.statusId !== undefined &&
      parsed.data.statusId !== existingTask.statusId
    ) {
      await runAutomationsForEvent({
        workspaceId,
        projectId: existingTask.projectId,
        triggerType: 'task.status_changed',
        actorId: req.authUser!.id,
        task: {
          id: updatedPre.id,
          identifier: updatedPre.identifier,
          title: updatedPre.title,
          priority: updatedPre.priority,
          issueType: updatedPre.issueType,
          statusSlug: updatedPre.statusSlug,
          assigneeId: updatedPre.assigneeId,
        },
      });
    }

    if (
      updatedPre &&
      parsed.data.priority !== undefined &&
      parsed.data.priority !== existingTask.priority
    ) {
      await runAutomationsForEvent({
        workspaceId,
        projectId: existingTask.projectId,
        triggerType: 'task.priority_changed',
        actorId: req.authUser!.id,
        task: {
          id: updatedPre.id,
          identifier: updatedPre.identifier,
          title: updatedPre.title,
          priority: updatedPre.priority,
          issueType: updatedPre.issueType,
          statusSlug: updatedPre.statusSlug,
          assigneeId: updatedPre.assigneeId,
        },
      });
    }

    const list = await fetchHydratedTasks(workspaceId, existingTask.projectId, undefined, undefined, undefined, true);
    const updatedTask = list.find((t) => t.id === taskId);
    if (updatedTask) {
      broadcastToWorkspace(workspaceId, 'task:updated', { task: updatedTask });
    }
    res.json({ task: updatedTask });
  } catch (error) {
    console.error('Failed to update task:', error);
    res.status(500).json({ error: 'Unable to update task.' });
  }
});

tasksRouter.delete('/tasks/:taskId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const taskId = Number(req.params['taskId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(taskId)) {
    res.status(400).json({ error: 'Invalid workspace or task identifier.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to delete tasks.' });
      return;
    }

    const [deleted] = await db
      .delete(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)))
      .returning({ id: tasks.id, identifier: tasks.identifier });

    if (!deleted) {
      res.status(404).json({ error: 'Task not found in this workspace.' });
      return;
    }

    broadcastToWorkspace(workspaceId, 'task:deleted', { deletedId: deleted.id });
    res.json({ deletedId: deleted.id, identifier: deleted.identifier });
  } catch (error) {
    console.error('Failed to delete task:', error);
    res.status(500).json({ error: 'Unable to delete task.' });
  }
});

tasksRouter.post('/tasks/:taskId/comments', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const taskId = Number(req.params['taskId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(taskId)) {
    res.status(400).json({ error: 'Invalid workspace or task identifier.' });
    return;
  }

  const parsed = commentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid comment body.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to comment.' });
      return;
    }

    const [taskRow] = await db
      .select({ id: tasks.id, projectId: tasks.projectId, identifier: tasks.identifier })
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)))
      .limit(1);

    if (!taskRow) {
      res.status(404).json({ error: 'Task not found in this workspace.' });
      return;
    }

    const [comment] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(taskComments)
        .values({
          taskId,
          authorId: req.authUser!.id,
          body: parsed.data.body,
        })
        .returning();

      await tx.insert(activityLogs).values({
        workspaceId,
        projectId: taskRow.projectId,
        taskId,
        actorId: req.authUser!.id,
        action: 'task.commented',
        details: JSON.stringify({ identifier: taskRow.identifier }),
      });

      return inserted;
    });

    res.status(201).json({
      comment: {
        id: comment.id,
        body: comment.body,
        createdAt: comment.createdAt,
        authorId: req.authUser!.id,
        authorName: req.authUser!.name,
        authorAvatarColor: req.authUser!.avatarColor,
      },
    });
  } catch (error) {
    console.error('Failed to add comment:', error);
    res.status(500).json({ error: 'Unable to save comment.' });
  }
});
