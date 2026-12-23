import React, { useState } from 'react';
import { Plus, Trash2, Zap } from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  AutomationExecution,
  AutomationRule,
  ChannelItem,
  ProjectItem,
} from '../types/workspace.ts';

interface AutomationsViewProps {
  workspaceId: number;
  projects: ProjectItem[];
  channels: ChannelItem[];
  rules: AutomationRule[];
  executions: AutomationExecution[];
  canWrite: boolean;
  canAdmin: boolean;
  onRefreshAutomations: () => Promise<void>;
}

export function AutomationsView({
  workspaceId,
  projects,
  channels,
  rules,
  executions,
  canWrite,
  canAdmin,
  onRefreshAutomations,
}: AutomationsViewProps) {
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] =
    useState<AutomationRule['triggerType']>('task.created');
  const [condPriority, setCondPriority] = useState('any');
  const [condStatusSlug, setCondStatusSlug] = useState('any');
  const [actionType, setActionType] =
    useState<AutomationRule['actionType']>('post_channel_message');
  const [actionPriority, setActionPriority] = useState('high');
  const [actionChannelId, setActionChannelId] = useState<string>(
    channels[0]?.id ? String(channels[0].id) : '',
  );
  const [saving, setSaving] = useState(false);

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const conditions: Record<string, unknown> = {};
      if (condPriority !== 'any') conditions['priority'] = condPriority;
      if (condStatusSlug !== 'any') conditions['statusSlug'] = condStatusSlug;

      const actionParams: Record<string, unknown> = {};
      if (actionType === 'set_priority') {
        actionParams['priority'] = actionPriority;
      } else if (actionType === 'post_channel_message' && actionChannelId) {
        actionParams['channelId'] = Number(actionChannelId);
      }

      await api.createAutomation(workspaceId, {
        name: name.trim(),
        projectId: projects[0]?.id ?? null,
        triggerType,
        conditions,
        actionType,
        actionParams,
      });
      setName('');
      await onRefreshAutomations();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
          Automation Engine
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure TRIGGER → CONDITIONS → ACTIONS workflows with loop prevention and execution logs.
        </p>
      </div>

      {canWrite && (
        <form
          onSubmit={handleCreateRule}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Create automation rule
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Rule name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alert channel on urgent bugs"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                When (Trigger)
              </label>
              <select
                value={triggerType}
                onChange={(e) =>
                  setTriggerType(e.target.value as AutomationRule['triggerType'])
                }
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="task.created">Task created</option>
                <option value="task.status_changed">Task status changed</option>
                <option value="task.priority_changed">Task priority changed</option>
                <option value="sprint.started">Sprint started</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                If (Condition)
              </label>
              <div className="flex gap-2">
                <select
                  aria-label="Condition priority"
                  value={condPriority}
                  onChange={(e) => setCondPriority(e.target.value)}
                  className="flex-1 h-9 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="any">Any priority</option>
                  <option value="urgent">Priority = Urgent</option>
                  <option value="high">Priority = High</option>
                </select>
                <select
                  aria-label="Condition status"
                  value={condStatusSlug}
                  onChange={(e) => setCondStatusSlug(e.target.value)}
                  className="flex-1 h-9 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="any">Any status</option>
                  <option value="in-review">Status = In Review</option>
                  <option value="done">Status = Done</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Then (Action)
              </label>
              <select
                value={actionType}
                onChange={(e) =>
                  setActionType(e.target.value as AutomationRule['actionType'])
                }
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="post_channel_message">Post to channel</option>
                <option value="send_notification">Send notification</option>
                <option value="set_priority">Set task priority</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {actionType === 'post_channel_message' && channels.length > 0 && (
              <select
                aria-label="Target channel"
                value={actionChannelId}
                onChange={(e) => setActionChannelId(e.target.value)}
                className="h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    Post to #{ch.slug}
                  </option>
                ))}
              </select>
            )}

            {actionType === 'set_priority' && (
              <select
                aria-label="Target priority"
                value={actionPriority}
                onChange={(e) => setActionPriority(e.target.value)}
                className="h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="urgent">Set priority: Urgent</option>
                <option value="high">Set priority: High</option>
              </select>
            )}

            <button
              type="submit"
              disabled={saving}
              className="ml-auto h-9 px-4 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 inline-flex items-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Create rule'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-500" />
            <span>Active Rules ({rules.length})</span>
          </h2>
          {rules.length === 0 ? (
            <p className="text-xs text-slate-400">No automation rules configured yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {rules.map((r) => (
                <li
                  key={r.id}
                  className="py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {r.name}
                    </div>
                    <div className="font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                      {r.triggerType} → {r.actionType}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {canWrite && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.toggleAutomation(workspaceId, r.id, !r.enabled);
                          await onRefreshAutomations();
                        }}
                        className={`px-2.5 py-1 rounded-md border text-xs font-medium ${
                          r.enabled
                            ? 'border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400'
                            : 'border-slate-200 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        {r.enabled ? 'Enabled' : 'Paused'}
                      </button>
                    )}
                    {canAdmin && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteAutomation(workspaceId, r.id);
                          await onRefreshAutomations();
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-600"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Execution History
          </h2>
          {executions.length === 0 ? (
            <p className="text-xs text-slate-400">
              Executions appear automatically when triggers fire.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {executions.map((ex) => (
                <li key={ex.id} className="py-2.5 space-y-0.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {ex.triggerEvent}
                    </span>
                    <span
                      className={`font-medium capitalize ${
                        ex.status === 'succeeded'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ex.status === 'failed'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {ex.status}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    {ex.summary}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
