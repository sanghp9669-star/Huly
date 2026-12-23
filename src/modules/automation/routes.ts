import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { automationExecutions, automationRules } from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  canAdministerWorkspace,
  canWriteWorkspaceContent,
  getWorkspaceMembership,
} from '../workspaces/guard.ts';

const createRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  projectId: z.number().int().positive().nullable().optional(),
  enabled: z.boolean().default(true),
  triggerType: z.enum([
    'task.created',
    'task.status_changed',
    'task.priority_changed',
    'sprint.started',
  ]),
  conditions: z.record(z.string(), z.unknown()).default({}),
  actionType: z.enum([
    'set_priority',
    'assign_user',
    'send_notification',
    'post_channel_message',
  ]),
  actionParams: z.record(z.string(), z.unknown()).default({}),
});

const updateRuleSchema = z.object({
  enabled: z.boolean().optional(),
  name: z.string().trim().min(2).max(120).optional(),
});

export const automationRouter = Router({ mergeParams: true });
automationRouter.use(requireAuth);

automationRouter.get('/automations', async (req: AuthRequest, res) => {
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

    const [rules, executions] = await Promise.all([
      db
        .select()
        .from(automationRules)
        .where(eq(automationRules.workspaceId, workspaceId))
        .orderBy(desc(automationRules.createdAt)),
      db
        .select()
        .from(automationExecutions)
        .where(eq(automationExecutions.workspaceId, workspaceId))
        .orderBy(desc(automationExecutions.createdAt))
        .limit(40),
    ]);

    res.json({ rules, executions });
  } catch (error) {
    console.error('Failed to list automations:', error);
    res.status(500).json({ error: 'Unable to load automations.' });
  }
});

automationRouter.post('/automations', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    res.status(400).json({ error: 'Invalid workspace identifier.' });
    return;
  }

  const parsed = createRuleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid automation rule.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to create rules.' });
      return;
    }

    const [created] = await db
      .insert(automationRules)
      .values({
        workspaceId,
        projectId: parsed.data.projectId ?? null,
        name: parsed.data.name,
        enabled: parsed.data.enabled,
        triggerType: parsed.data.triggerType,
        conditionJson: JSON.stringify(parsed.data.conditions),
        actionType: parsed.data.actionType,
        actionJson: JSON.stringify(parsed.data.actionParams),
        createdBy: req.authUser!.id,
      })
      .returning();

    res.status(201).json({ rule: created });
  } catch (error) {
    console.error('Failed to create automation rule:', error);
    res.status(500).json({ error: 'Unable to create automation rule.' });
  }
});

automationRouter.patch('/automations/:ruleId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const ruleId = Number(req.params['ruleId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(ruleId)) {
    res.status(400).json({ error: 'Invalid workspace or rule identifier.' });
    return;
  }

  const parsed = updateRuleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid automation update payload.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required.' });
      return;
    }

    const [updated] = await db
      .update(automationRules)
      .set(parsed.data)
      .where(
        and(
          eq(automationRules.id, ruleId),
          eq(automationRules.workspaceId, workspaceId),
        ),
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Automation rule not found.' });
      return;
    }
    res.json({ rule: updated });
  } catch (error) {
    console.error('Failed to update automation rule:', error);
    res.status(500).json({ error: 'Unable to update automation rule.' });
  }
});

automationRouter.delete('/automations/:ruleId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const ruleId = Number(req.params['ruleId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(ruleId)) {
    res.status(400).json({ error: 'Invalid workspace or rule identifier.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canAdministerWorkspace(membership.role)) {
      res.status(403).json({ error: 'Admin permissions required to delete rules.' });
      return;
    }

    const [deleted] = await db
      .delete(automationRules)
      .where(
        and(
          eq(automationRules.id, ruleId),
          eq(automationRules.workspaceId, workspaceId),
        ),
      )
      .returning({ id: automationRules.id });

    if (!deleted) {
      res.status(404).json({ error: 'Automation rule not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('Failed to delete automation rule:', error);
    res.status(500).json({ error: 'Unable to delete automation rule.' });
  }
});
