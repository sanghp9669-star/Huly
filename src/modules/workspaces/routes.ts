import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  projects,
  users,
  workspaceMemberships,
  workspaces,
} from '../../db/schema.ts';
import { slugify } from '../../lib/slug.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  canAdministerWorkspace,
  getWorkspaceMembership,
} from './guard.ts';

const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Workspace name must be at least 2 characters.')
    .max(64),
  slug: z.string().trim().min(2).max(48).optional(),
  description: z.string().trim().max(240).optional(),
  accentColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid color hex code.')
    .optional(),
});

const addMemberSchema = z.object({
  email: z.string().trim().email('Valid member email is required.'),
  role: z.enum(['admin', 'member', 'viewer']).default('member'),
});

export const workspacesRouter = Router();
workspacesRouter.use(requireAuth);

workspacesRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const rows = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        description: workspaces.description,
        accentColor: workspaces.accentColor,
        createdAt: workspaces.createdAt,
        role: workspaceMemberships.role,
        projectCount: sql<number>`cast(count(${projects.id}) as int)`,
      })
      .from(workspaceMemberships)
      .innerJoin(
        workspaces,
        eq(workspaceMemberships.workspaceId, workspaces.id),
      )
      .leftJoin(projects, eq(projects.workspaceId, workspaces.id))
      .where(eq(workspaceMemberships.userId, userId))
      .groupBy(workspaces.id, workspaceMemberships.role)
      .orderBy(workspaces.createdAt);

    res.json({ workspaces: rows });
  } catch (error) {
    console.error('Failed to list workspaces:', error);
    res.status(500).json({ error: 'Unable to load workspaces.' });
  }
});

workspacesRouter.post('/', async (req: AuthRequest, res) => {
  const parsed = createWorkspaceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid workspace details.',
    });
    return;
  }

  const userId = req.authUser!.id;
  const baseSlug = slugify(parsed.data.slug || parsed.data.name) || 'workspace';

  try {
    const existing = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.slug, baseSlug))
      .limit(1);

    let finalSlug = baseSlug;
    if (existing[0]) {
      if (parsed.data.slug) {
        res.status(409).json({ error: 'Workspace URL slug is already taken.' });
        return;
      }
      finalSlug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const created = await db.transaction(async (tx) => {
      const [ws] = await tx
        .insert(workspaces)
        .values({
          name: parsed.data.name,
          slug: finalSlug,
          description: parsed.data.description ?? '',
          accentColor: parsed.data.accentColor ?? '#2563EB',
          createdBy: userId,
        })
        .returning();

      await tx.insert(workspaceMemberships).values({
        workspaceId: ws.id,
        userId,
        role: 'owner',
      });

      await tx.insert(activityLogs).values({
        workspaceId: ws.id,
        actorId: userId,
        action: 'workspace.created',
        details: JSON.stringify({ name: ws.name, slug: ws.slug }),
      });

      return ws;
    });

    res.status(201).json({
      workspace: {
        ...created,
        role: 'owner',
        projectCount: 0,
      },
    });
  } catch (error) {
    console.error('Failed to create workspace:', error);
    res.status(500).json({ error: 'Unable to create workspace.' });
  }
});

workspacesRouter.get('/:workspaceId', async (req: AuthRequest, res) => {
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

    const [ws] = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    if (!ws) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const members = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatarColor: users.avatarColor,
        role: workspaceMemberships.role,
        joinedAt: workspaceMemberships.joinedAt,
      })
      .from(workspaceMemberships)
      .innerJoin(users, eq(workspaceMemberships.userId, users.id))
      .where(eq(workspaceMemberships.workspaceId, workspaceId))
      .orderBy(workspaceMemberships.joinedAt);

    res.json({
      workspace: { ...ws, role: membership.role },
      members,
    });
  } catch (error) {
    console.error('Failed to fetch workspace details:', error);
    res.status(500).json({ error: 'Unable to fetch workspace details.' });
  }
});

workspacesRouter.post('/:workspaceId/members', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    res.status(400).json({ error: 'Invalid workspace identifier.' });
    return;
  }

  const parsed = addMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid member details.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canAdministerWorkspace(membership.role)) {
      res.status(403).json({ error: 'Workspace admin permissions required.' });
      return;
    }

    const targetEmail = parsed.data.email.toLowerCase();
    const [targetUser] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatarColor: users.avatarColor,
      })
      .from(users)
      .where(eq(users.email, targetEmail))
      .limit(1);

    if (!targetUser) {
      res.status(404).json({
        error: 'No registered account found for that email address.',
      });
      return;
    }

    const [existingMember] = await db
      .select({ id: workspaceMemberships.id })
      .from(workspaceMemberships)
      .where(
        and(
          eq(workspaceMemberships.workspaceId, workspaceId),
          eq(workspaceMemberships.userId, targetUser.id),
        ),
      )
      .limit(1);

    if (existingMember) {
      res.status(409).json({ error: 'User is already a member of this workspace.' });
      return;
    }

    const [added] = await db
      .insert(workspaceMemberships)
      .values({
        workspaceId,
        userId: targetUser.id,
        role: parsed.data.role,
      })
      .returning();

    res.status(201).json({
      member: {
        ...targetUser,
        role: added.role,
        joinedAt: added.joinedAt,
      },
    });
  } catch (error) {
    console.error('Failed to add workspace member:', error);
    res.status(500).json({ error: 'Unable to add workspace member.' });
  }
});

workspacesRouter.get('/:workspaceId/activity', async (req: AuthRequest, res) => {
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
        id: activityLogs.id,
        action: activityLogs.action,
        details: activityLogs.details,
        projectId: activityLogs.projectId,
        taskId: activityLogs.taskId,
        createdAt: activityLogs.createdAt,
        actorName: users.name,
        actorEmail: users.email,
        actorAvatarColor: users.avatarColor,
      })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.actorId, users.id))
      .where(eq(activityLogs.workspaceId, workspaceId))
      .orderBy(desc(activityLogs.createdAt))
      .limit(50);

    res.json({ activity: rows });
  } catch (error) {
    console.error('Failed to load workspace activity:', error);
    res.status(500).json({ error: 'Unable to load activity log.' });
  }
});
