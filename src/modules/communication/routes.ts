import { Router } from 'express';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  channels,
  messages,
  notifications,
  users,
  workspaceMemberships,
} from '../../db/schema.ts';
import { slugify } from '../../lib/slug.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  broadcastToWorkspace,
  sendToUserInWorkspace,
} from '../../realtime/hub.ts';
import {
  canAdministerWorkspace,
  canWriteWorkspaceContent,
  getWorkspaceMembership,
} from '../workspaces/guard.ts';

const createChannelSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(240).optional(),
  projectId: z.number().int().positive().nullable().optional(),
});

const createMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty.').max(4000),
  parentId: z.number().int().positive().nullable().optional(),
});

const updateMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000).optional(),
  isPinned: z.boolean().optional(),
});

export const communicationRouter = Router({ mergeParams: true });
communicationRouter.use(requireAuth);

communicationRouter.get('/channels', async (req: AuthRequest, res) => {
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

    let rows = await db
      .select()
      .from(channels)
      .where(eq(channels.workspaceId, workspaceId))
      .orderBy(asc(channels.createdAt));

    if (rows.length === 0) {
      rows = await db
        .insert(channels)
        .values([
          {
            workspaceId,
            name: 'general',
            slug: 'general',
            description: 'Team-wide announcements and collaboration',
            channelType: 'public',
            createdBy: req.authUser!.id,
          },
          {
            workspaceId,
            name: 'engineering',
            slug: 'engineering',
            description: 'Architecture, pull requests, and release coordination',
            channelType: 'public',
            createdBy: req.authUser!.id,
          },
        ])
        .onConflictDoNothing()
        .returning();

      if (rows.length === 0) {
        rows = await db
          .select()
          .from(channels)
          .where(eq(channels.workspaceId, workspaceId))
          .orderBy(asc(channels.createdAt));
      }
    }

    res.json({ channels: rows });
  } catch (error) {
    console.error('Failed to list channels:', error);
    res.status(500).json({ error: 'Unable to load channels.' });
  }
});

communicationRouter.post('/channels', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    res.status(400).json({ error: 'Invalid workspace identifier.' });
    return;
  }

  const parsed = createChannelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid channel details.',
    });
    return;
  }

  const slug = slugify(parsed.data.name) || 'channel';

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required.' });
      return;
    }

    const [existing] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(and(eq(channels.workspaceId, workspaceId), eq(channels.slug, slug)))
      .limit(1);

    if (existing) {
      res.status(409).json({ error: `Channel #${slug} already exists.` });
      return;
    }

    const [created] = await db
      .insert(channels)
      .values({
        workspaceId,
        projectId: parsed.data.projectId ?? null,
        name: parsed.data.name,
        slug,
        description: parsed.data.description ?? '',
        channelType: parsed.data.projectId ? 'project' : 'public',
        createdBy: req.authUser!.id,
      })
      .returning();

    broadcastToWorkspace(workspaceId, 'channel:created', { channel: created });
    res.status(201).json({ channel: created });
  } catch (error) {
    console.error('Failed to create channel:', error);
    res.status(500).json({ error: 'Unable to create channel.' });
  }
});

communicationRouter.get(
  '/channels/:channelId/messages',
  async (req: AuthRequest, res) => {
    const workspaceId = Number(req.params['workspaceId']);
    const channelId = Number(req.params['channelId']);
    if (!Number.isInteger(workspaceId) || !Number.isInteger(channelId)) {
      res.status(400).json({ error: 'Invalid workspace or channel identifier.' });
      return;
    }

    try {
      const membership = await getWorkspaceMembership(
        workspaceId,
        req.authUser!.id,
      );
      if (!membership) {
        res.status(403).json({ error: 'Access denied to this workspace.' });
        return;
      }

      const [channelRow] = await db
        .select({ id: channels.id })
        .from(channels)
        .where(
          and(
            eq(channels.id, channelId),
            eq(channels.workspaceId, workspaceId),
          ),
        )
        .limit(1);

      if (!channelRow) {
        res.status(404).json({ error: 'Channel not found.' });
        return;
      }

      const rows = await db
        .select({
          id: messages.id,
          workspaceId: messages.workspaceId,
          channelId: messages.channelId,
          parentId: messages.parentId,
          authorId: messages.authorId,
          authorName: users.name,
          authorAvatarColor: users.avatarColor,
          body: messages.body,
          isPinned: messages.isPinned,
          editedAt: messages.editedAt,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .leftJoin(users, eq(messages.authorId, users.id))
        .where(
          and(
            eq(messages.workspaceId, workspaceId),
            eq(messages.channelId, channelId),
          ),
        )
        .orderBy(asc(messages.createdAt))
        .limit(200);

      res.json({ messages: rows });
    } catch (error) {
      console.error('Failed to list messages:', error);
      res.status(500).json({ error: 'Unable to load channel messages.' });
    }
  },
);

communicationRouter.post(
  '/channels/:channelId/messages',
  async (req: AuthRequest, res) => {
    const workspaceId = Number(req.params['workspaceId']);
    const channelId = Number(req.params['channelId']);
    if (!Number.isInteger(workspaceId) || !Number.isInteger(channelId)) {
      res.status(400).json({ error: 'Invalid workspace or channel identifier.' });
      return;
    }

    const parsed = createMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid message.',
      });
      return;
    }

    try {
      const membership = await getWorkspaceMembership(
        workspaceId,
        req.authUser!.id,
      );
      if (!membership || !canWriteWorkspaceContent(membership.role)) {
        res.status(403).json({ error: 'Write access required to send messages.' });
        return;
      }

      const [channelRow] = await db
        .select({ id: channels.id, name: channels.name })
        .from(channels)
        .where(
          and(
            eq(channels.id, channelId),
            eq(channels.workspaceId, workspaceId),
          ),
        )
        .limit(1);

      if (!channelRow) {
        res.status(404).json({ error: 'Channel not found.' });
        return;
      }

      const [created] = await db
        .insert(messages)
        .values({
          workspaceId,
          channelId,
          parentId: parsed.data.parentId ?? null,
          authorId: req.authUser!.id,
          body: parsed.data.body,
        })
        .returning();

      const hydrated = {
        ...created,
        authorName: req.authUser!.name,
        authorAvatarColor: req.authUser!.avatarColor,
      };

      broadcastToWorkspace(workspaceId, 'message:created', {
        channelId,
        message: hydrated,
      });

      // Notify mentioned workspace members if @email or @FirstName appears
      const mentionTokens = (parsed.data.body.match(/@([a-zA-Z0-9._-]+)/g) ?? []).map(
        (m) => m.slice(1).toLowerCase(),
      );
      if (mentionTokens.length > 0) {
        const wsMembers = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
          })
          .from(workspaceMemberships)
          .innerJoin(users, eq(workspaceMemberships.userId, users.id))
          .where(eq(workspaceMemberships.workspaceId, workspaceId));

        for (const member of wsMembers) {
          if (member.id === req.authUser!.id) continue;
          const firstName = member.name.split(/\s+/)[0]?.toLowerCase() ?? '';
          const emailPrefix = member.email.split('@')[0]?.toLowerCase() ?? '';
          if (
            mentionTokens.includes(firstName) ||
            mentionTokens.includes(emailPrefix)
          ) {
            const [notif] = await db
              .insert(notifications)
              .values({
                workspaceId,
                userId: member.id,
                title: `${req.authUser!.name} mentioned you in #${channelRow.name}`,
                body: parsed.data.body.slice(0, 140),
                linkType: 'channel',
                linkId: channelId,
              })
              .returning();
            sendToUserInWorkspace(workspaceId, member.id, 'notification:created', {
              notification: notif,
            });
          }
        }
      }

      res.status(201).json({ message: hydrated });
    } catch (error) {
      console.error('Failed to send message:', error);
      res.status(500).json({ error: 'Unable to send message.' });
    }
  },
);

communicationRouter.patch('/messages/:messageId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const messageId = Number(req.params['messageId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(messageId)) {
    res.status(400).json({ error: 'Invalid identifiers.' });
    return;
  }

  const parsed = updateMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid message update.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(messages)
      .where(
        and(eq(messages.id, messageId), eq(messages.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    if (
      parsed.data.body !== undefined &&
      existing.authorId !== req.authUser!.id &&
      !canAdministerWorkspace(membership.role)
    ) {
      res.status(403).json({ error: 'Only the author can edit this message.' });
      return;
    }

    const [updated] = await db
      .update(messages)
      .set({
        ...(parsed.data.body !== undefined
          ? { body: parsed.data.body, editedAt: new Date() }
          : {}),
        ...(parsed.data.isPinned !== undefined
          ? { isPinned: parsed.data.isPinned }
          : {}),
      })
      .where(eq(messages.id, messageId))
      .returning();

    broadcastToWorkspace(workspaceId, 'message:updated', {
      channelId: updated.channelId,
      message: updated,
    });

    res.json({ message: updated });
  } catch (error) {
    console.error('Failed to update message:', error);
    res.status(500).json({ error: 'Unable to update message.' });
  }
});

communicationRouter.delete(
  '/messages/:messageId',
  async (req: AuthRequest, res) => {
    const workspaceId = Number(req.params['workspaceId']);
    const messageId = Number(req.params['messageId']);
    if (!Number.isInteger(workspaceId) || !Number.isInteger(messageId)) {
      res.status(400).json({ error: 'Invalid identifiers.' });
      return;
    }

    try {
      const membership = await getWorkspaceMembership(
        workspaceId,
        req.authUser!.id,
      );
      if (!membership) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.id, messageId),
            eq(messages.workspaceId, workspaceId),
          ),
        )
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }

      if (
        existing.authorId !== req.authUser!.id &&
        !canAdministerWorkspace(membership.role)
      ) {
        res.status(403).json({ error: 'Cannot delete another member’s message.' });
        return;
      }

      await db.delete(messages).where(eq(messages.id, messageId));
      broadcastToWorkspace(workspaceId, 'message:deleted', {
        channelId: existing.channelId,
        messageId,
      });

      res.json({ deletedId: messageId });
    } catch (error) {
      console.error('Failed to delete message:', error);
      res.status(500).json({ error: 'Unable to delete message.' });
    }
  },
);

communicationRouter.get('/notifications', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    res.status(400).json({ error: 'Invalid workspace identifier.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, workspaceId),
          eq(notifications.userId, req.authUser!.id),
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(30);

    res.json({ notifications: rows });
  } catch (error) {
    console.error('Failed to load notifications:', error);
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

communicationRouter.post(
  '/notifications/read-all',
  async (req: AuthRequest, res) => {
    const workspaceId = Number(req.params['workspaceId']);
    if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
      res.status(400).json({ error: 'Invalid workspace identifier.' });
      return;
    }

    try {
      const membership = await getWorkspaceMembership(
        workspaceId,
        req.authUser!.id,
      );
      if (!membership) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.workspaceId, workspaceId),
            eq(notifications.userId, req.authUser!.id),
            isNull(notifications.readAt),
          ),
        );

      res.json({ ok: true });
    } catch (error) {
      console.error('Failed to mark notifications read:', error);
      res.status(500).json({ error: 'Unable to update notifications.' });
    }
  },
);
