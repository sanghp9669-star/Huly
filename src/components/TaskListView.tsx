import React from 'react';
import type {
  ProjectItem,
  TaskItem,
  TaskPriority,
  WorkflowStatus,
} from '../types/workspace.ts';
import { IssueTypeLabel, StatusIcon, UserAvatar } from './TaskPrimitives.tsx';

interface TaskListViewProps {
  tasks: TaskItem[];
  allProjects: ProjectItem[];
  canWrite: boolean;
  onSelectTask: (task: TaskItem) => void;
  onMoveTaskStatus: (task: TaskItem, targetStatus: WorkflowStatus) => void;
  onChangePriority: (task: TaskItem, priority: TaskPriority) => void;
}

export function TaskListView({
  tasks,
  allProjects,
  canWrite,
  onSelectTask,
  onMoveTaskStatus,
  onChangePriority,
}: TaskListViewProps) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
              <th className="py-2.5 px-4 whitespace-nowrap">Key</th>
              <th className="py-2.5 px-4">Title</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Priority</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Type</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Assignee</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">Points</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">Due</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            {tasks.map((task) => {
              const taskProj = allProjects.find((p) => p.id === task.projectId);
              return (
                <tr
                  key={task.id}
                  className="h-11 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <td className="px-4 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {task.identifier}
                  </td>
                  <td className="px-4 max-w-md">
                    <button
                      type="button"
                      onClick={() => onSelectTask(task)}
                      className="font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-left truncate block w-full"
                    >
                      {task.title}
                    </button>
                  </td>
                  <td className="px-4 whitespace-nowrap">
                    {canWrite && taskProj ? (
                      <div className="inline-flex items-center gap-1.5">
                        <StatusIcon
                          category={task.statusCategory}
                          slug={task.statusSlug}
                          color={task.statusColor}
                        />
                        <select
                          aria-label={`Status for ${task.identifier}`}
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
                          className="text-xs font-medium bg-transparent text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
                        >
                          {taskProj.statuses.map((s) => (
                            <option
                              key={s.id}
                              value={s.id}
                              className="bg-white dark:bg-slate-900"
                            >
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                        <StatusIcon
                          category={task.statusCategory}
                          slug={task.statusSlug}
                          color={task.statusColor}
                        />
                        <span>{task.statusName}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-4 whitespace-nowrap">
                    {canWrite ? (
                      <select
                        aria-label={`Priority for ${task.identifier}`}
                        value={task.priority}
                        onChange={(e) =>
                          onChangePriority(task, e.target.value as TaskPriority)
                        }
                        className="text-xs font-medium bg-transparent text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
                      >
                        <option value="urgent" className="bg-white dark:bg-slate-900">Urgent</option>
                        <option value="high" className="bg-white dark:bg-slate-900">High</option>
                        <option value="medium" className="bg-white dark:bg-slate-900">Medium</option>
                        <option value="low" className="bg-white dark:bg-slate-900">Low</option>
                        <option value="none" className="bg-white dark:bg-slate-900">No priority</option>
                      </select>
                    ) : (
                      <span className="text-xs text-slate-600 dark:text-slate-300 capitalize">
                        {task.priority}
                      </span>
                    )}
                  </td>
                  <td className="px-4 whitespace-nowrap">
                    <IssueTypeLabel issueType={task.issueType} />
                  </td>
                  <td className="px-4 whitespace-nowrap">
                    {task.assigneeName ? (
                      <div className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <UserAvatar
                          name={task.assigneeName}
                          color={task.assigneeAvatarColor}
                          size="xs"
                        />
                        <span>{task.assigneeName}</span>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-slate-500">
                        Unassigned
                      </span>
                    )}
                  </td>
                  <td className="px-4 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {task.storyPoints !== null ? task.storyPoints : '—'}
                  </td>
                  <td className="px-4 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {task.dueDate || '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
