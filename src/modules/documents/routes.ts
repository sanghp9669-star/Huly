import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  documentVersions,
  documents,
  projects,
  tasks,
  users,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { broadcastToWorkspace } from '../../realtime/hub.ts';
import {
  canWriteWorkspaceContent,
  getWorkspaceMembership,
} from '../workspaces/guard.ts';

const createDocSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(160),
  content: z.string().max(100000).optional(),
  projectId: z.number().int().positive().nullable().optional(),
  parentId: z.number().int().positive().nullable().optional(),
});

const updateDocSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  content: z.string().max(100000).optional(),
  saveVersion: z.boolean().optional(),
});

export const documentsRouter = Router({ mergeParams: true });
documentsRouter.use(requireAuth);

function extractTaskIdentifiers(content: string): string[] {
  const matches = content.match(/\b[A-Z]{2,6}-\d+\b/g) ?? [];
  return Array.from(new Set(matches)).slice(0, 25);
}

documentsRouter.get('/documents', async (req: AuthRequest, res) => {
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
        id: documents.id,
        workspaceId: documents.workspaceId,
        projectId: documents.projectId,
        projectKey: projects.key,
        parentId: documents.parentId,
        title: documents.title,
        content: documents.content,
        updatedByName: users.name,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .leftJoin(projects, eq(documents.projectId, projects.id))
      .leftJoin(users, eq(documents.updatedBy, users.id))
      .where(eq(documents.workspaceId, workspaceId))
      .orderBy(desc(documents.updatedAt));

    res.json({ documents: rows });
  } catch (error) {
    console.error('Failed to list documents:', error);
    res.status(500).json({ error: 'Unable to load documents.' });
  }
});

documentsRouter.post('/documents', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    res.status(400).json({ error: 'Invalid workspace identifier.' });
    return;
  }

  const parsed = createDocSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid document details.',
    });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required to create documents.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(documents)
        .values({
          workspaceId,
          projectId: parsed.data.projectId ?? null,
          parentId: parsed.data.parentId ?? null,
          title: parsed.data.title,
          content: parsed.data.content ?? '',
          createdBy: req.authUser!.id,
          updatedBy: req.authUser!.id,
        })
        .returning();

      await tx.insert(documentVersions).values({
        documentId: doc.id,
        versionNumber: 1,
        title: doc.title,
        content: doc.content,
        savedBy: req.authUser!.id,
      });

      return doc;
    });

    broadcastToWorkspace(workspaceId, 'doc:created', {
      document: { ...created, updatedByName: req.authUser!.name },
    });

    res.status(201).json({
      document: { ...created, updatedByName: req.authUser!.name },
    });
  } catch (error) {
    console.error('Failed to create document:', error);
    res.status(500).json({ error: 'Unable to create document.' });
  }
});

documentsRouter.get('/documents/:docId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const docId = Number(req.params['docId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(docId)) {
    res.status(400).json({ error: 'Invalid workspace or document identifier.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership) {
      res.status(403).json({ error: 'Access denied to this workspace.' });
      return;
    }

    const [doc] = await db
      .select({
        id: documents.id,
        workspaceId: documents.workspaceId,
        projectId: documents.projectId,
        parentId: documents.parentId,
        title: documents.title,
        content: documents.content,
        updatedByName: users.name,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .leftJoin(users, eq(documents.updatedBy, users.id))
      .where(
        and(eq(documents.id, docId), eq(documents.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const versions = await db
      .select({
        id: documentVersions.id,
        versionNumber: documentVersions.versionNumber,
        title: documentVersions.title,
        content: documentVersions.content,
        createdAt: documentVersions.createdAt,
        savedByName: users.name,
      })
      .from(documentVersions)
      .leftJoin(users, eq(documentVersions.savedBy, users.id))
      .where(eq(documentVersions.documentId, docId))
      .orderBy(desc(documentVersions.versionNumber))
      .limit(25);

    const taskKeys = extractTaskIdentifiers(doc.content);
    const linkedTasks =
      taskKeys.length > 0
        ? await db
            .select({
              id: tasks.id,
              identifier: tasks.identifier,
              title: tasks.title,
              priority: tasks.priority,
            })
            .from(tasks)
            .where(
              and(
                eq(tasks.workspaceId, workspaceId),
                inArray(tasks.identifier, taskKeys),
              ),
            )
        : [];

    const allWorkspaceDocs = await db
      .select({
        id: documents.id,
        title: documents.title,
        content: documents.content,
      })
      .from(documents)
      .where(eq(documents.workspaceId, workspaceId));

    const backlinks = allWorkspaceDocs
      .filter(
        (other) =>
          other.id !== doc.id &&
          (other.content.includes(`[[${doc.title}]]`) ||
            other.content.includes(`[[doc:${doc.id}]]`)),
      )
      .map((other) => ({ id: other.id, title: other.title }));

    res.json({ document: doc, versions, linkedTasks, backlinks });
  } catch (error) {
    console.error('Failed to fetch document details:', error);
    res.status(500).json({ error: 'Unable to load document.' });
  }
});

documentsRouter.patch('/documents/:docId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const docId = Number(req.params['docId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(docId)) {
    res.status(400).json({ error: 'Invalid workspace or document identifier.' });
    return;
  }

  const parsed = updateDocSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid document update.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required.' });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(documents)
        .where(
          and(eq(documents.id, docId), eq(documents.workspaceId, workspaceId)),
        )
        .limit(1);

      if (!existing) return null;

      const nextTitle = parsed.data.title ?? existing.title;
      const nextContent = parsed.data.content ?? existing.content;

      const [doc] = await tx
        .update(documents)
        .set({
          title: nextTitle,
          content: nextContent,
          updatedBy: req.authUser!.id,
          updatedAt: new Date(),
        })
        .where(
          and(eq(documents.id, docId), eq(documents.workspaceId, workspaceId)),
        )
        .returning();

      if (parsed.data.saveVersion) {
        const [maxVer] = await tx
          .select({
            maxVersion: sql<number>`coalesce(max(${documentVersions.versionNumber}), 0)`,
          })
          .from(documentVersions)
          .where(eq(documentVersions.documentId, docId));

        await tx.insert(documentVersions).values({
          documentId: docId,
          versionNumber: Number(maxVer?.maxVersion ?? 0) + 1,
          title: nextTitle,
          content: nextContent,
          savedBy: req.authUser!.id,
        });
      }

      return doc;
    });

    if (!updated) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    broadcastToWorkspace(
      workspaceId,
      'doc:updated',
      {
        document: { ...updated, updatedByName: req.authUser!.name },
      },
      req.authUser!.id,
    );

    res.json({
      document: { ...updated, updatedByName: req.authUser!.name },
    });
  } catch (error) {
    console.error('Failed to update document:', error);
    res.status(500).json({ error: 'Unable to save document.' });
  }
});

documentsRouter.post(
  '/documents/:docId/restore/:versionId',
  async (req: AuthRequest, res) => {
    const workspaceId = Number(req.params['workspaceId']);
    const docId = Number(req.params['docId']);
    const versionId = Number(req.params['versionId']);
    if (
      !Number.isInteger(workspaceId) ||
      !Number.isInteger(docId) ||
      !Number.isInteger(versionId)
    ) {
      res.status(400).json({ error: 'Invalid identifiers.' });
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

      const restored = await db.transaction(async (tx) => {
        const [doc] = await tx
          .select()
          .from(documents)
          .where(
            and(eq(documents.id, docId), eq(documents.workspaceId, workspaceId)),
          )
          .limit(1);
        if (!doc) return null;

        const [ver] = await tx
          .select()
          .from(documentVersions)
          .where(
            and(
              eq(documentVersions.id, versionId),
              eq(documentVersions.documentId, docId),
            ),
          )
          .limit(1);
        if (!ver) return null;

        const [updatedDoc] = await tx
          .update(documents)
          .set({
            title: ver.title,
            content: ver.content,
            updatedBy: req.authUser!.id,
            updatedAt: new Date(),
          })
          .where(eq(documents.id, docId))
          .returning();

        const [maxVer] = await tx
          .select({
            maxVersion: sql<number>`coalesce(max(${documentVersions.versionNumber}), 0)`,
          })
          .from(documentVersions)
          .where(eq(documentVersions.documentId, docId));

        await tx.insert(documentVersions).values({
          documentId: docId,
          versionNumber: Number(maxVer?.maxVersion ?? 0) + 1,
          title: ver.title,
          content: ver.content,
          savedBy: req.authUser!.id,
        });

        return updatedDoc;
      });

      if (!restored) {
        res.status(404).json({ error: 'Document or version not found.' });
        return;
      }

      broadcastToWorkspace(workspaceId, 'doc:updated', {
        document: { ...restored, updatedByName: req.authUser!.name },
      });

      res.json({ document: restored });
    } catch (error) {
      console.error('Failed to restore document version:', error);
      res.status(500).json({ error: 'Unable to restore version.' });
    }
  },
);

documentsRouter.delete('/documents/:docId', async (req: AuthRequest, res) => {
  const workspaceId = Number(req.params['workspaceId']);
  const docId = Number(req.params['docId']);
  if (!Number.isInteger(workspaceId) || !Number.isInteger(docId)) {
    res.status(400).json({ error: 'Invalid identifiers.' });
    return;
  }

  try {
    const membership = await getWorkspaceMembership(workspaceId, req.authUser!.id);
    if (!membership || !canWriteWorkspaceContent(membership.role)) {
      res.status(403).json({ error: 'Write access required.' });
      return;
    }

    const [deleted] = await db
      .delete(documents)
      .where(
        and(eq(documents.id, docId), eq(documents.workspaceId, workspaceId)),
      )
      .returning({ id: documents.id });

    if (!deleted) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('Failed to delete document:', error);
    res.status(500).json({ error: 'Unable to delete document.' });
  }
});
