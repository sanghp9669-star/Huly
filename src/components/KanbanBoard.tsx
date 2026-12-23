import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { ProjectItem, TaskItem, WorkflowStatus } from '../types/workspace.ts';
import {
  IssueTypeLabel,
  PriorityIndicator,
  StatusIcon,
  UserAvatar,
} from './TaskPrimitives.tsx';

interface KanbanBoardProps {
  project: ProjectItem | null;
  allProjects: ProjectItem[];
  tasks: TaskItem[];
  canWrite: boolean;
  onMoveTaskStatus: (task: TaskItem, targetStatus: WorkflowStatus) => void;
  onSelectTask: (task: TaskItem) => void;
  onQuickCreateInStatus: (statusId: number, projectId: number) => void;
}

interface ColumnBucket {
  key: string;
  name: string;
  slug: string;
  category: string;
  color: string;
  primaryStatusId: number;
  tasks: TaskItem[];
}

export function KanbanBoard({
  project,
  allProjects,
  tasks,
  canWrite,
  onMoveTaskStatus,
  onSelectTask,
  onQuickCreateInStatus,
}: KanbanBoardProps) {
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [dragOverColumnSlug, setDragOverColumnSlug] = useState<string | null>(null);

  const columns: ColumnBucket[] = (() => {
    if (project) {
      return project.statuses.map((s) => ({
        key: `${project.id}-${s.id}`,
        name: s.name,
        slug: s.slug,
        category: s.category,
        color: s.color,
        primaryStatusId: s.id,
        tasks: tasks.filter((t) => t.statusId === s.id),
      }));
    }

    const templateProject = allProjects[0];
    if (!templateProject) return [];

    return templateProject.statuses.map((s) => ({
      key: `all-${s.slug}`,
      name: s.name,
      slug: s.slug,
      category: s.category,
      color: s.color,
      primaryStatusId: s.id,
      tasks: tasks.filter((t) => t.statusSlug === s.slug),
    }));
  })();

  if (columns.length === 0) {
    return null;
  }

  function resolveTargetStatusForTask(
    task: TaskItem,
    column: ColumnBucket,
  ): WorkflowStatus | null {
    const taskProject = allProjects.find((p) => p.id === task.projectId);
    if (!taskProject) return null;
    return (
      taskProject.statuses.find((s) => s.slug === column.slug) ??
      taskProject.statuses[0] ??
      null
    );
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-4 items-start">
      {columns.map((column) => {
        const isOver = dragOverColumnSlug === column.slug;
        return (
          <div
            key={column.key}
            onDragOver={(e) => {
              if (!canWrite) return;
              e.preventDefault();
              if (dragOverColumnSlug !== column.slug) {
                setDragOverColumnSlug(column.slug);
              }
            }}
            onDragLeave={() => {
              if (dragOverColumnSlug === column.slug) {
                setDragOverColumnSlug(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverColumnSlug(null);
              if (!canWrite || draggedTaskId === null) return;
              const task = tasks.find((t) => t.id === draggedTaskId);
              setDraggedTaskId(null);
              if (!task) return;
              const targetStatus = resolveTargetStatusForTask(task, column);
              if (targetStatus && targetStatus.id !== task.statusId) {
                onMoveTaskStatus(task, targetStatus);
              }
            }}
            className={`w-[300px] shrink-0 rounded-xl border transition-colors ${
              isOver
                ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60'
            }`}
          >
            <div className="px-3.5 py-3 flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <StatusIcon
                  category={column.category}
                  slug={column.slug}
                  color={column.color}
                />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {column.name}
                </h3>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {column.tasks.length}
                </span>
              </div>

              {canWrite && (project || allProjects[0]) && (
                <button
                  type="button"
                  onClick={() => {
                    const targetProj = project ?? allProjects[0];
                    if (!targetProj) return;
                    const matchStatus =
                      targetProj.statuses.find((s) => s.slug === column.slug) ??
                      targetProj.statuses[0];
                    if (matchStatus) {
                      onQuickCreateInStatus(matchStatus.id, targetProj.id);
                    }
                  }}
                  className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                  title={`Add task to ${column.name}`}
                  aria-label={`Add task to ${column.name}`}
                >
                  <Plus className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="p-2.5 space-y-2.5 min-h-[180px]">
              {column.tasks.length === 0 ? (
                <div className="py-8 px-3 text-center text-xs text-slate-400 dark:text-slate-500">
                  No tasks in {column.name}
                </div>
              ) : (
                column.tasks.map((task) => {
                  const taskProj = allProjects.find(
                    (p) => p.id === task.projectId,
                  );
                  return (
                    <article
                      key={task.id}
                      draggable={canWrite}
                      onDragStart={() => setDraggedTaskId(task.id)}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDragOverColumnSlug(null);
                      }}
                      className={`group rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5 transition-colors hover:border-slate-300 dark:hover:border-slate-700 ${
                        draggedTaskId === task.id ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                          <span className="font-mono tabular-nums font-medium text-slate-600 dark:text-slate-300">
                            {task.identifier}
                          </span>
                          {!project && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{task.projectName}</span>
                            </>
                          )}
                        </div>
                        <PriorityIndicator priority={task.priority} />
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        className="w-full text-left font-medium text-sm text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors leading-snug line-clamp-2"
                      >
                        {task.title}
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                          <IssueTypeLabel issueType={task.issueType} />
                          {task.storyPoints !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {task.storyPoints} pts
                              </span>
                            </>
                          )}
                          {task.dueDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {task.dueDate}
                              </span>
                            </>
                          )}
                        </div>

                        {task.assigneeName ? (
                          <UserAvatar
                            name={task.assigneeName}
                            color={task.assigneeAvatarColor}
                            size="xs"
                          />
                        ) : null}
                      </div>

                      {canWrite && taskProj && (
                        <div className="pt-1 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                          <label className="sr-only" htmlFor={`move-${task.id}`}>
                            Move {task.identifier} status
                          </label>
                          <select
                            id={`move-${task.id}`}
                            value={task.statusId}
                            onChange={(e) => {
                              const nextId = Number(e.target.value);
                              const nextStatus = taskProj.statuses.find(
                                (s) => s.id === nextId,
                              );
                              if (nextStatus && nextStatus.id !== task.statusId) {
                                onMoveTaskStatus(task, nextStatus);
                              }
                            }}
                            className="w-full text-xs bg-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 focus:outline-none cursor-pointer"
                          >
                            {taskProj.statuses.map((s) => (
                              <option key={s.id} value={s.id} className="bg-white dark:bg-slate-900">
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
