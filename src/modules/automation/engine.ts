import { and, eq, isNull, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  automationExecutions,
  automationRules,
  channels,
  messages,
  notifications,
  tasks,
  users,
} from '../../db/schema.ts';
import {
  broadcastToWorkspace,
  sendToUserInWorkspace,
} from '../../realtime/hub.ts';

export type AutomationTriggerType =
  | 'task.created'
  | 'task.status_changed'
  | 'task.priority_changed'
  | 'sprint.started';

export interface AutomationEventContext {
  workspaceId: number;
  projectId?: number;
  triggerType: AutomationTriggerType;
  actorId: number;
  task?: {
    id: number;
    identifier: string;
    title: string;
    priority: string;
    issueType: string;
    statusSlug?: string;
    assigneeId?: number | null;
  };
  sprint?: {
    id: number;
    name: string;
  };
  depth?: number;
}

function safeParseJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function runAutomationsForEvent(
  ctx: AutomationEventContext,
): Promise<void> {
  const depth = ctx.depth ?? 0;
  // Loop prevention guard
  if (depth >= 1) return;

  try {
    const rules = await db
      .select()
      .from(automationRules)
      .where(
        and(
          eq(automationRules.workspaceId, ctx.workspaceId),
          eq(automationRules.triggerType, ctx.triggerType),
          eq(automationRules.enabled, true),
          ctx.projectId
            ? or(
                isNull(automationRules.projectId),
                eq(automationRules.projectId, ctx.projectId),
              )
            : isNull(automationRules.projectId),
        ),
      );

    for (const rule of rules) {
      const cond = safeParseJson(rule.conditionJson);
      const action = safeParseJson(rule.actionJson);

      let matches = true;
      if (ctx.task) {
        if (
          typeof cond['priority'] === 'string' &&
          cond['priority'] &&
          cond['priority'] !== 'any' &&
          ctx.task.priority !== cond['priority']
        ) {
          matches = false;
        }
        if (
          typeof cond['statusSlug'] === 'string' &&
          cond['statusSlug'] &&
          cond['statusSlug'] !== 'any' &&
          ctx.task.statusSlug !== cond['statusSlug']
        ) {
          matches = false;
        }
        if (
          typeof cond['issueType'] === 'string' &&
          cond['issueType'] &&
          cond['issueType'] !== 'any' &&
          ctx.task.issueType !== cond['issueType']
        ) {
          matches = false;
        }
      }

      if (!matches) {
        await db.insert(automationExecutions).values({
          workspaceId: ctx.workspaceId,
          ruleId: rule.id,
          triggerEvent: ctx.triggerType,
          status: 'skipped',
          summary: 'Conditions did not match event payload.',
        });
        continue;
      }

      try {
        let summary = '';
        if (rule.actionType === 'set_priority' && ctx.task) {
          const nextPriority =
            typeof action['priority'] === 'string'
              ? action['priority']
              : 'high';
          await db
            .update(tasks)
            .set({ priority: nextPriority, updatedAt: new Date() })
            .where(
              and(
                eq(tasks.id, ctx.task.id),
                eq(tasks.workspaceId, ctx.workspaceId),
              ),
            );
          summary = `Updated ${ctx.task.identifier} priority to ${nextPriority}.`;
          broadcastToWorkspace(ctx.workspaceId, 'task:updated', {
            taskId: ctx.task.id,
          });
        } else if (rule.actionType === 'assign_user' && ctx.task) {
          const targetUserId = Number(action['userId']);
          if (Number.isInteger(targetUserId) && targetUserId > 0) {
            await db
              .update(tasks)
              .set({ assigneeId: targetUserId, updatedAt: new Date() })
              .where(
                and(
                  eq(tasks.id, ctx.task.id),
                  eq(tasks.workspaceId, ctx.workspaceId),
                ),
              );
            summary = `Assigned ${ctx.task.identifier} to user #${targetUserId}.`;
            broadcastToWorkspace(ctx.workspaceId, 'task:updated', {
              taskId: ctx.task.id,
            });
          }
        } else if (rule.actionType === 'send_notification') {
          const targetUserId =
            Number(action['userId']) ||
            ctx.task?.assigneeId ||
            ctx.actorId;
          const title =
            typeof action['title'] === 'string' && action['title'].trim()
              ? action['title'].trim()
              : ctx.task
                ? `Automation: ${ctx.task.identifier} (${ctx.triggerType})`
                : `Automation: ${rule.name}`;
          const body = ctx.task
            ? `${ctx.task.title} matched rule "${rule.name}".`
            : ctx.sprint
              ? `Sprint "${ctx.sprint.name}" triggered "${rule.name}".`
              : `Rule "${rule.name}" executed.`;

          const [notif] = await db
            .insert(notifications)
            .values({
              workspaceId: ctx.workspaceId,
              userId: targetUserId,
              title,
              body,
              linkType: ctx.task ? 'task' : ctx.sprint ? 'sprint' : null,
              linkId: ctx.task?.id ?? ctx.sprint?.id ?? null,
            })
            .returning();

          sendToUserInWorkspace(
            ctx.workspaceId,
            targetUserId,
            'notification:created',
            { notification: notif },
          );
          summary = `Sent notification to user #${targetUserId}.`;
        } else if (rule.actionType === 'post_channel_message') {
          let channelId = Number(action['channelId']);
          if (!Number.isInteger(channelId) || channelId <= 0) {
            const [firstChannel] = await db
              .select({ id: channels.id })
              .from(channels)
              .where(eq(channels.workspaceId, ctx.workspaceId))
              .limit(1);
            channelId = firstChannel?.id ?? 0;
          }

          if (channelId > 0) {
            const msgText =
              typeof action['message'] === 'string' && action['message'].trim()
                ? action['message'].trim()
                : ctx.task
                  ? `[Automation: ${rule.name}] ${ctx.task.identifier} — ${ctx.task.title}`
                  : `[Automation: ${rule.name}] Triggered ${ctx.triggerType}`;

            const [actorRow] = await db
              .select({ name: users.name, avatarColor: users.avatarColor })
              .from(users)
              .where(eq(users.id, ctx.actorId))
              .limit(1);

            const [createdMsg] = await db
              .insert(messages)
              .values({
                workspaceId: ctx.workspaceId,
                channelId,
                authorId: ctx.actorId,
                body: msgText,
              })
              .returning();

            broadcastToWorkspace(ctx.workspaceId, 'message:created', {
              channelId,
              message: {
                ...createdMsg,
                authorName: actorRow?.name ?? 'Automation',
                authorAvatarColor: actorRow?.avatarColor ?? '#4F46E5',
                replyCount: 0,
              },
            });
            summary = `Posted message to channel #${channelId}.`;
          } else {
            summary = 'Skipped: no workspace channel available.';
          }
        }

        await db.insert(automationExecutions).values({
          workspaceId: ctx.workspaceId,
          ruleId: rule.id,
          triggerEvent: ctx.triggerType,
          status: 'succeeded',
          summary,
        });
      } catch (actionErr) {
        console.error('Automation action execution error:', actionErr);
        await db.insert(automationExecutions).values({
          workspaceId: ctx.workspaceId,
          ruleId: rule.id,
          triggerEvent: ctx.triggerType,
          status: 'failed',
          summary: 'Action execution failed.',
        });
      }
    }
  } catch (err) {
    console.error('Automation engine failure:', err);
  }
}
