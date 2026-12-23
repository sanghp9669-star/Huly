import { and, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { workspaceMemberships } from '../../db/schema.ts';

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

export async function getWorkspaceMembership(
  workspaceId: number,
  userId: number,
): Promise<{ role: WorkspaceRole } | null> {
  const rows = await db
    .select({ role: workspaceMemberships.role })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, workspaceId),
        eq(workspaceMemberships.userId, userId),
      ),
    )
    .limit(1);

  if (!rows[0]) return null;
  return { role: rows[0].role as WorkspaceRole };
}

export function canWriteWorkspaceContent(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'member';
}

export function canAdministerWorkspace(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin';
}
