import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Flag, Play, Plus } from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  MilestoneItem,
  ProjectItem,
  SprintItem,
  TaskItem,
} from '../types/workspace.ts';

interface SprintsViewProps {
  workspaceId: number;
  projects: ProjectItem[];
  sprints: SprintItem[];
  milestones: MilestoneItem[];
  tasks: TaskItem[];
  canWrite: boolean;
  onRefreshAgile: () => Promise<void>;
  onAssignTaskToSprint: (taskId: number, sprintId: number | null) => Promise<void>;
  onSelectTask: (task: TaskItem) => void;
}

export function SprintsView({
  workspaceId,
  projects,
  sprints,
  milestones,
  tasks,
  canWrite,
  onRefreshAgile,
  onAssignTaskToSprint,
  onSelectTask,
}: SprintsViewProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<number>(
    projects[0]?.id ?? 0,
  );
  const [sprintName, setSprintName] = useState('');
  const [sprintGoal, setSprintGoal] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [capacityPoints, setCapacityPoints] = useState('25');

  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [milestoneDue, setMilestoneDue] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveProjectId =
    projects.find((p) => p.id === selectedProjectId)?.id ?? projects[0]?.id ?? 0;

  const projectSprints = useMemo(
    () => sprints.filter((s) => !effectiveProjectId || s.projectId === effectiveProjectId),
    [sprints, effectiveProjectId],
  );

  const projectBacklogTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (!effectiveProjectId || t.projectId === effectiveProjectId) &&
          t.sprintId === null,
      ),
    [tasks, effectiveProjectId],
  );

  const activeSprint = projectSprints.find((s) => s.status === 'active') ?? null;

  async function handleCreateSprint(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveProjectId || !sprintName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await api.createSprint(workspaceId, effectiveProjectId, {
        name: sprintName.trim(),
        goal: sprintGoal.trim(),
        startDate: startDate || null,
        endDate: endDate || null,
        capacityPoints: capacityPoints ? Number(capacityPoints) : null,
      });
      setSprintName('');
      setSprintGoal('');
      await onRefreshAgile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create sprint.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSprintTransition(
    sprint: SprintItem,
    nextStatus: 'active' | 'completed',
  ) {
    setError(null);
    try {
      await api.updateSprint(workspaceId, sprint.id, {
        status: nextStatus,
        moveIncompleteToBacklog: nextStatus === 'completed',
      });
      await onRefreshAgile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update sprint.');
    }
  }

  async function handleCreateMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveProjectId || !milestoneTitle.trim()) return;
    setError(null);
    try {
      await api.createMilestone(workspaceId, effectiveProjectId, {
        title: milestoneTitle.trim(),
        dueDate: milestoneDue || null,
      });
      setMilestoneTitle('');
      setMilestoneDue('');
      await onRefreshAgile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create milestone.');
    }
  }

  if (projects.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        Create a project first to plan sprints and milestones.
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {error && (
        <div className="p-3 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Agile Sprints &amp; Milestones
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Plan sprint capacity, track burndown velocity, and organize backlog tasks.
          </p>
        </div>

        <select
          aria-label="Select project for sprints"
          value={effectiveProjectId}
          onChange={(e) => setSelectedProjectId(Number(e.target.value))}
          className="h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.key} — {p.name}
            </option>
          ))}
        </select>
      </div>

      {activeSprint && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                <Play className="h-3.5 w-3.5" />
                <span>Active Sprint</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {activeSprint.projectKey}
                </span>
              </div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {activeSprint.name}
              </h2>
              {activeSprint.goal && (
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {activeSprint.goal}
                </p>
              )}
            </div>

            {canWrite && (
              <button
                type="button"
                onClick={() => handleSprintTransition(activeSprint, 'completed')}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Complete sprint
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Tasks done</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                {activeSprint.completedTasks} / {activeSprint.totalTasks}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Points completed</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                {activeSprint.completedPoints} / {activeSprint.totalPoints}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Capacity target</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                {activeSprint.capacityPoints ?? '—'} pts
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Timeline</div>
              <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 pt-1">
                {activeSprint.startDate || 'Start'} → {activeSprint.endDate || 'End'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Burndown progress (estimate based on story points)</span>
              <span className="font-mono tabular-nums">
                {activeSprint.totalPoints > 0
                  ? Math.round((activeSprint.completedPoints / activeSprint.totalPoints) * 100)
                  : activeSprint.totalTasks > 0
                    ? Math.round((activeSprint.completedTasks / activeSprint.totalTasks) * 100)
                    : 0}
                %
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all"
                style={{
                  width: `${
                    activeSprint.totalPoints > 0
                      ? Math.round(
                          (activeSprint.completedPoints / activeSprint.totalPoints) * 100,
                        )
                      : activeSprint.totalTasks > 0
                        ? Math.round(
                            (activeSprint.completedTasks / activeSprint.totalTasks) * 100,
                          )
                        : 0
                  }%`,
                }}
              />
            </div>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          {canWrite && (
            <form
              onSubmit={handleCreateSprint}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Plan new sprint
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={sprintName}
                  onChange={(e) => setSprintName(e.target.value)}
                  placeholder="Sprint 14 — API Hardening"
                  className="h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={sprintGoal}
                  onChange={(e) => setSprintGoal(e.target.value)}
                  placeholder="Sprint goal (optional)"
                  className="h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  aria-label="Sprint start date"
                  className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  aria-label="Sprint end date"
                  className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  min={0}
                  value={capacityPoints}
                  onChange={(e) => setCapacityPoints(e.target.value)}
                  placeholder="Capacity pts"
                  className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Sprint</span>
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {projectSprints.map((sprint) => {
              const sprintTasks = tasks.filter((t) => t.sprintId === sprint.id);
              return (
                <div
                  key={sprint.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="capitalize font-medium text-slate-700 dark:text-slate-300">
                          {sprint.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {sprint.completedPoints}/{sprint.totalPoints} pts
                        </span>
                        {sprint.startDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {sprint.startDate} → {sprint.endDate || 'TBD'}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                        {sprint.name}
                      </h3>
                    </div>

                    {canWrite && sprint.status === 'planned' && (
                      <button
                        type="button"
                        onClick={() => handleSprintTransition(sprint, 'active')}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                      >
                        Start sprint
                      </button>
                    )}
                  </div>

                  {sprintTasks.length === 0 ? (
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      No tasks assigned to this sprint yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                      {sprintTasks.map((t) => (
                        <li
                          key={t.id}
                          className="py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTask(t)}
                            className="text-left hover:text-blue-600 dark:hover:text-blue-400 truncate text-slate-800 dark:text-slate-200"
                          >
                            <span className="font-mono text-slate-400 mr-2">
                              {t.identifier}
                            </span>
                            {t.title}
                          </button>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-slate-500 dark:text-slate-400">
                              {t.statusName}
                            </span>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => onAssignTaskToSprint(t.id, null)}
                                className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Backlog ({projectBacklogTasks.length})
            </h2>
            {projectBacklogTasks.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                All tasks in this project are assigned to sprints.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {projectBacklogTasks.map((t) => (
                  <li
                    key={t.id}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTask(t)}
                      className="truncate text-left text-slate-800 dark:text-slate-200 hover:text-blue-600"
                    >
                      <span className="font-mono text-slate-400 mr-2">
                        {t.identifier}
                      </span>
                      {t.title}
                    </button>

                    {canWrite && projectSprints.length > 0 && (
                      <select
                        aria-label={`Assign ${t.identifier} to sprint`}
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            onAssignTaskToSprint(t.id, Number(e.target.value));
                          }
                        }}
                        className="h-7 px-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 shrink-0"
                      >
                        <option value="">Add to sprint...</option>
                        {projectSprints
                          .filter((s) => s.status !== 'completed')
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                      </select>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Flag className="h-4 w-4 text-slate-500" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Milestones
              </h2>
            </div>

            {canWrite && (
              <form onSubmit={handleCreateMilestone} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={milestoneTitle}
                  onChange={(e) => setMilestoneTitle(e.target.value)}
                  placeholder="Release v1.0 Beta"
                  className="flex-1 h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="date"
                  value={milestoneDue}
                  onChange={(e) => setMilestoneDue(e.target.value)}
                  className="h-9 px-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="h-9 px-3 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                >
                  Add
                </button>
              </form>
            )}

            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {milestones
                .filter((m) => !effectiveProjectId || m.projectId === effectiveProjectId)
                .map((m) => (
                  <li
                    key={m.id}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div
                        className={`font-medium truncate ${
                          m.status === 'completed'
                            ? 'line-through text-slate-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {m.title}
                      </div>
                      {m.dueDate && (
                        <div className="flex items-center gap-1 text-slate-400 font-mono mt-0.5">
                          <Calendar className="h-3 w-3" />
                          <span>{m.dueDate}</span>
                        </div>
                      )}
                    </div>

                    {canWrite && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateMilestone(workspaceId, m.id, {
                            status: m.status === 'completed' ? 'open' : 'completed',
                          });
                          await onRefreshAgile();
                        }}
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{m.status === 'completed' ? 'Reopen' : 'Done'}</span>
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
