import React, { useEffect, useState } from 'react';
import { MessageSquare, Trash2, X } from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  ActivityEntry,
  ProjectItem,
  SprintItem,
  TaskComment,
  TaskIssueType,
  TaskItem,
  TaskPriority,
  WorkspaceMember,
} from '../types/workspace.ts';
import { UserAvatar } from './TaskPrimitives.tsx';

interface TaskDetailDrawerProps {
  workspaceId: number;
  task: TaskItem | null;
  project: ProjectItem | null;
  sprints: SprintItem[];
  members: WorkspaceMember[];
  canWrite: boolean;
  onClose: () => void;
  onTaskUpdated: (updated: TaskItem) => void;
  onTaskDeleted: (deletedId: number) => void;
}

export function TaskDetailDrawer({
  workspaceId,
  task,
  project,
  sprints,
  members,
  canWrite,
  onClose,
  onTaskUpdated,
  onTaskDeleted,
}: TaskDetailDrawerProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [statusId, setStatusId] = useState<number>(0);
  const [sprintId, setSprintId] = useState<string>('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [issueType, setIssueType] = useState<TaskIssueType>('task');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [storyPoints, setStoryPoints] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>('');

  const [comments, setComments] = useState<TaskComment[]>([]);
  const [history, setHistory] = useState<ActivityEntry[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setDescription(task.description);
    setStatusId(task.statusId);
    setSprintId(task.sprintId ? String(task.sprintId) : '');
    setPriority(task.priority);
    setIssueType(task.issueType);
    setAssigneeId(task.assigneeId ? String(task.assigneeId) : '');
    setStoryPoints(task.storyPoints !== null ? String(task.storyPoints) : '');
    setDueDate(task.dueDate ?? '');
    setConfirmDelete(false);
    setError(null);

    let active = true;
    api
      .getTaskDetail(workspaceId, task.id)
      .then((res) => {
        if (!active) return;
        setComments(res.comments);
        setHistory(res.history);
      })
      .catch(() => {
        if (!active) return;
      });
    return () => {
      active = false;
    };
  }, [workspaceId, task]);

  if (!task) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!task || !canWrite) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.updateTask(workspaceId, task.id, {
        title: title.trim(),
        description,
        statusId,
        sprintId: sprintId ? Number(sprintId) : null,
        priority,
        issueType,
        assigneeId: assigneeId ? Number(assigneeId) : null,
        storyPoints: storyPoints.trim() ? Number(storyPoints) : null,
        dueDate: dueDate.trim() || null,
      });
      onTaskUpdated(res.task);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save task.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!task || !commentBody.trim()) return;
    setError(null);
    try {
      const res = await api.addTaskComment(workspaceId, task.id, commentBody.trim());
      setComments((prev) => [...prev, res.comment]);
      setCommentBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post comment.');
    }
  }

  async function handleDelete() {
    if (!task) return;
    setSaving(true);
    setError(null);
    try {
      await api.deleteTask(workspaceId, task.id);
      onTaskDeleted(task.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete task.');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col">
        <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
              {task.identifier}
            </span>
            <span aria-hidden="true">/</span>
            <span>{task.projectName}</span>
          </div>

          <div className="flex items-center gap-2">
            {canWrite && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="p-2 rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="Delete task"
                aria-label="Delete task"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            {canWrite && confirmDelete && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700"
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Close task detail"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {error && (
            <div className="p-3 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg">
              {error}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-5">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-task-title"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400"
              >
                Title
              </label>
              <input
                id="edit-task-title"
                type="text"
                required
                disabled={!canWrite}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-base font-display font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-70"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-status"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Status
                </label>
                <select
                  id="edit-task-status"
                  disabled={!canWrite}
                  value={statusId}
                  onChange={(e) => setStatusId(Number(e.target.value))}
                  className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {(project?.statuses ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-priority"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Priority
                </label>
                <select
                  id="edit-task-priority"
                  disabled={!canWrite}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                  <option value="none">No priority</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-type"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Issue type
                </label>
                <select
                  id="edit-task-type"
                  disabled={!canWrite}
                  value={issueType}
                  onChange={(e) => setIssueType(e.target.value as TaskIssueType)}
                  className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="task">Task</option>
                  <option value="bug">Bug</option>
                  <option value="feature">Feature</option>
                  <option value="improvement">Improvement</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-assignee"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Assignee
                </label>
                <select
                  id="edit-task-assignee"
                  disabled={!canWrite}
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-sprint"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Sprint
                </label>
                <select
                  id="edit-task-sprint"
                  disabled={!canWrite}
                  value={sprintId}
                  onChange={(e) => setSprintId(e.target.value)}
                  className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Backlog (No Sprint)</option>
                  {sprints
                    .filter((s) => s.projectId === task.projectId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.status})
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-points"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Story points
                </label>
                <input
                  id="edit-task-points"
                  type="number"
                  min={0}
                  max={100}
                  disabled={!canWrite}
                  value={storyPoints}
                  onChange={(e) => setStoryPoints(e.target.value)}
                  placeholder="e.g. 3"
                  className="w-full h-9 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-due"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Due date
                </label>
                <input
                  id="edit-task-due"
                  type="date"
                  disabled={!canWrite}
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-task-description"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400"
              >
                Description
              </label>
              <textarea
                id="edit-task-description"
                rows={5}
                disabled={!canWrite}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add acceptance criteria, technical notes, or links..."
                className="w-full p-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {canWrite && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            )}
          </form>

          <section className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-sm font-display font-semibold text-slate-900 dark:text-white">
              <MessageSquare className="h-4 w-4 text-slate-500" />
              <span>Discussion</span>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {comments.length}
              </span>
            </div>

            <div className="space-y-3">
              {comments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No comments yet.
                </p>
              ) : (
                comments.map((comment) => (
                  <div
                    key={comment.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                        <UserAvatar
                          name={comment.authorName || 'Member'}
                          color={comment.authorAvatarColor}
                          size="xs"
                        />
                        <span>{comment.authorName || 'Member'}</span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-400">
                        {new Date(comment.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                      {comment.body}
                    </p>
                  </div>
                ))
              )}
            </div>

            {canWrite && (
              <form onSubmit={handleAddComment} className="flex gap-2">
                <input
                  type="text"
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Write a comment..."
                  className="flex-1 h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!commentBody.trim()}
                  className="px-4 h-9 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50"
                >
                  Post
                </button>
              </form>
            )}
          </section>

          {history.length > 0 && (
            <section className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Recent activity
              </h3>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                {history.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2">
                    <span>
                      <strong className="font-medium text-slate-800 dark:text-slate-200">
                        {item.actorName || 'Member'}
                      </strong>{' '}
                      · {item.action.replace('.', ' ')}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {new Date(item.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
