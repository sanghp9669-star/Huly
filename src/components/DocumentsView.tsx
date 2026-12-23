import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  History,
  Link2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  DocumentItem,
  DocumentVersion,
  OnlineUser,
  ProjectItem,
} from '../types/workspace.ts';

interface DocumentsViewProps {
  workspaceId: number;
  projects: ProjectItem[];
  documents: DocumentItem[];
  onlineUsers: OnlineUser[];
  canWrite: boolean;
  incomingDocPatch: { docId: number; title: string | null; content: string; actorName: string } | null;
  onRefreshDocs: () => Promise<void>;
  onEmitDocFocus: (docId: number | null) => void;
  onEmitDocPatch: (docId: number, title: string, content: string) => void;
}

export function DocumentsView({
  workspaceId,
  projects,
  documents,
  onlineUsers,
  canWrite,
  incomingDocPatch,
  onRefreshDocs,
  onEmitDocFocus,
  onEmitDocPatch,
}: DocumentsViewProps) {
  const [activeDocId, setActiveDocId] = useState<number | null>(
    documents[0]?.id ?? null,
  );
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [versions, setVersions] = useState<DocumentVersion[]>([]);
  const [linkedTasks, setLinkedTasks] = useState<
    Array<{ id: number; identifier: string; title: string; priority: string }>
  >([]);
  const [backlinks, setBacklinks] = useState<Array<{ id: number; title: string }>>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [saving, setSaving] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocParentId, setNewDocParentId] = useState<number | null>(null);
  const isRemoteApplyingRef = useRef(false);

  useEffect(() => {
    if (!activeDocId && documents[0]) {
      setActiveDocId(documents[0].id);
    }
  }, [documents, activeDocId]);

  useEffect(() => {
    onEmitDocFocus(activeDocId);
    return () => onEmitDocFocus(null);
  }, [activeDocId, onEmitDocFocus]);

  useEffect(() => {
    if (!activeDocId) return;
    let mounted = true;
    api
      .getDocument(workspaceId, activeDocId)
      .then((res) => {
        if (!mounted) return;
        setTitle(res.document.title);
        setContent(res.document.content);
        setVersions(res.versions);
        setLinkedTasks(res.linkedTasks);
        setBacklinks(res.backlinks);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [workspaceId, activeDocId]);

  useEffect(() => {
    if (
      incomingDocPatch &&
      activeDocId &&
      incomingDocPatch.docId === activeDocId
    ) {
      isRemoteApplyingRef.current = true;
      if (incomingDocPatch.title !== null) {
        setTitle(incomingDocPatch.title);
      }
      setContent(incomingDocPatch.content);
      setStatusNote(`Live sync from ${incomingDocPatch.actorName}`);
      window.setTimeout(() => {
        isRemoteApplyingRef.current = false;
      }, 50);
    }
  }, [incomingDocPatch, activeDocId]);

  async function handleCreateDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!newDocTitle.trim()) return;
    const res = await api.createDocument(workspaceId, {
      title: newDocTitle.trim(),
      content: `# ${newDocTitle.trim()}\n\nWrite specifications, runbooks, or link issues like [[CORE-1]].\n`,
      parentId: newDocParentId,
      projectId: projects[0]?.id ?? null,
    });
    setNewDocTitle('');
    setNewDocParentId(null);
    await onRefreshDocs();
    setActiveDocId(res.document.id);
  }

  async function handleSave(saveVersion: boolean) {
    if (!activeDocId || !canWrite) return;
    setSaving(true);
    setStatusNote(null);
    try {
      await api.updateDocument(workspaceId, activeDocId, {
        title: title.trim() || 'Untitled',
        content,
        saveVersion,
      });
      const detail = await api.getDocument(workspaceId, activeDocId);
      setVersions(detail.versions);
      setLinkedTasks(detail.linkedTasks);
      setBacklinks(detail.backlinks);
      await onRefreshDocs();
      setStatusNote(saveVersion ? 'Saved version snapshot' : 'Saved changes');
    } finally {
      setSaving(false);
    }
  }

  async function handleRestore(versionId: number) {
    if (!activeDocId || !canWrite) return;
    const res = await api.restoreDocumentVersion(
      workspaceId,
      activeDocId,
      versionId,
    );
    setTitle(res.document.title);
    setContent(res.document.content);
    const detail = await api.getDocument(workspaceId, activeDocId);
    setVersions(detail.versions);
    setStatusNote('Restored selected version');
    await onRefreshDocs();
  }

  function insertMarkdown(snippet: string) {
    const next = `${content}${content.endsWith('\n') || !content ? '' : '\n'}${snippet}`;
    setContent(next);
    if (activeDocId) {
      onEmitDocPatch(activeDocId, title, next);
    }
  }

  const rootDocs = documents.filter((d) => !d.parentId);
  const childDocsFor = (parentId: number) =>
    documents.filter((d) => d.parentId === parentId);

  const activeCollaborators = onlineUsers.filter(
    (u) => u.activeDocId === activeDocId,
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-6xl">
      <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4 self-start">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Knowledge Base
          </h1>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {documents.length}
          </span>
        </div>

        {canWrite && (
          <form onSubmit={handleCreateDoc} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
                placeholder="New page title..."
                className="flex-1 h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="h-9 px-3 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
            {documents.length > 0 && (
              <select
                aria-label="Parent document"
                value={newDocParentId ?? ''}
                onChange={(e) =>
                  setNewDocParentId(
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
                className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
              >
                <option value="">Top-level page</option>
                {rootDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    Nest inside: {d.title}
                  </option>
                ))}
              </select>
            )}
          </form>
        )}

        <div className="space-y-1 border-t border-slate-200 dark:border-slate-800 pt-3">
          {documents.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">
              Create your first collaborative specification or runbook.
            </p>
          ) : (
            rootDocs.map((doc) => (
              <div key={doc.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setActiveDocId(doc.id)}
                  className={`w-full px-2.5 py-2 text-left text-xs rounded-lg flex items-center gap-2 ${
                    activeDocId === doc.id
                      ? 'bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{doc.title}</span>
                </button>
                {childDocsFor(doc.id).map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setActiveDocId(child.id)}
                    className={`w-full pl-7 pr-2.5 py-1.5 text-left text-xs rounded-lg flex items-center gap-2 ${
                      activeDocId === child.id
                        ? 'bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="truncate">{child.title}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </aside>

      <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        {!activeDocId ? (
          <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
            Select or create a document to start collaborating.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                {activeCollaborators.length > 0 && (
                  <span>
                    Active:{' '}
                    {activeCollaborators.map((c) => c.name).join(', ')}
                  </span>
                )}
                {statusNote && (
                  <span className="text-blue-600 dark:text-blue-400 font-medium">
                    {statusNote}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setViewMode('edit')}
                    className={`px-2.5 py-1 text-xs rounded-md ${
                      viewMode === 'edit'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className={`px-2.5 py-1 text-xs rounded-md ${
                      viewMode === 'preview'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Preview
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowHistory((s) => !s)}
                  className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>History ({versions.length})</span>
                </button>

                {canWrite && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSave(true)}
                      className="h-8 px-3 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 inline-flex items-center gap-1.5"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{saving ? 'Saving...' : 'Save snapshot'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteDocument(workspaceId, activeDocId);
                        setActiveDocId(null);
                        await onRefreshDocs();
                      }}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      aria-label="Delete document"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            <input
              type="text"
              disabled={!canWrite}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!isRemoteApplyingRef.current) {
                  onEmitDocPatch(activeDocId, e.target.value, content);
                }
              }}
              className="w-full font-display text-2xl font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none"
            />

            {canWrite && viewMode === 'edit' && (
              <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => insertMarkdown('## Section Heading\n')}
                  className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  H2
                </button>
                <button
                  type="button"
                  onClick={() => insertMarkdown('- [ ] Action item\n')}
                  className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Checklist
                </button>
                <button
                  type="button"
                  onClick={() => insertMarkdown('```ts\n// code block\n```\n')}
                  className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Code
                </button>
                <button
                  type="button"
                  onClick={() => insertMarkdown('Related issue: [[CORE-1]]\n')}
                  className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Embed Task Key
                </button>
              </div>
            )}

            {viewMode === 'edit' ? (
              <textarea
                rows={14}
                disabled={!canWrite}
                value={content}
                onChange={(e) => {
                  const next = e.target.value;
                  setContent(next);
                  if (!isRemoteApplyingRef.current) {
                    onEmitDocPatch(activeDocId, title, next);
                  }
                }}
                placeholder="Write Markdown notes, link tasks like CORE-1, or link other pages with [[Page Title]]..."
                className="w-full p-3 text-sm font-mono leading-relaxed rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            ) : (
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/60 space-y-2 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap min-h-[280px]">
                {content || 'Empty document.'}
              </div>
            )}

            {(linkedTasks.length > 0 || backlinks.length > 0) && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {linkedTasks.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Link2 className="h-3.5 w-3.5" />
                      <span>Referenced Issues</span>
                    </div>
                    <ul className="space-y-1">
                      {linkedTasks.map((t) => (
                        <li key={t.id} className="text-slate-700 dark:text-slate-300">
                          <span className="font-mono text-slate-500 mr-1.5">
                            {t.identifier}
                          </span>
                          {t.title}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {backlinks.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-slate-500 dark:text-slate-400">
                      Backlinks
                    </div>
                    <ul className="space-y-1">
                      {backlinks.map((b) => (
                        <li key={b.id}>
                          <button
                            type="button"
                            onClick={() => setActiveDocId(b.id)}
                            className="text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            {b.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {showHistory && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Version History
                </h3>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                  {versions.map((v) => (
                    <li
                      key={v.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-700 dark:text-slate-300">
                        <span className="font-mono font-semibold mr-2">
                          v{v.versionNumber}
                        </span>
                        {v.savedByName || 'Member'} ·{' '}
                        {new Date(v.createdAt).toLocaleString()}
                      </span>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => handleRestore(v.id)}
                          className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Restore</span>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
