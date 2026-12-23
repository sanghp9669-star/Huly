import React from 'react';
import {
  AlertOctagon,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bug,
  CheckCircle2,
  Circle,
  Clock,
  Eye,
  Layers,
  Minus,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { TaskIssueType, TaskPriority } from '../types/workspace.ts';

export function PriorityIndicator({ priority }: { priority: TaskPriority }) {
  const map: Record<
    TaskPriority,
    { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    urgent: {
      label: 'Urgent',
      colorClass: 'text-red-600 dark:text-red-400',
      Icon: AlertOctagon,
    },
    high: {
      label: 'High',
      colorClass: 'text-amber-600 dark:text-amber-400',
      Icon: ArrowUp,
    },
    medium: {
      label: 'Medium',
      colorClass: 'text-blue-600 dark:text-blue-400',
      Icon: ArrowRight,
    },
    low: {
      label: 'Low',
      colorClass: 'text-slate-500 dark:text-slate-400',
      Icon: ArrowDown,
    },
    none: {
      label: 'No priority',
      colorClass: 'text-slate-400 dark:text-slate-500',
      Icon: Minus,
    },
  };

  const entry = map[priority] ?? map.medium;
  const Icon = entry.Icon;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${entry.colorClass}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{entry.label}</span>
    </span>
  );
}

export function IssueTypeLabel({ issueType }: { issueType: TaskIssueType }) {
  const map: Record<
    TaskIssueType,
    { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    bug: { label: 'Bug', colorClass: 'text-red-600 dark:text-red-400', Icon: Bug },
    feature: {
      label: 'Feature',
      colorClass: 'text-indigo-600 dark:text-indigo-400',
      Icon: Sparkles,
    },
    improvement: {
      label: 'Improvement',
      colorClass: 'text-teal-600 dark:text-teal-400',
      Icon: Wrench,
    },
    task: {
      label: 'Task',
      colorClass: 'text-slate-600 dark:text-slate-300',
      Icon: Layers,
    },
  };
  const entry = map[issueType] ?? map.task;
  const Icon = entry.Icon;
  return (
    <span className={`inline-flex items-center gap-1 text-xs whitespace-nowrap ${entry.colorClass}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{entry.label}</span>
    </span>
  );
}

export function StatusIcon({
  category,
  slug,
  color,
}: {
  category: string;
  slug?: string;
  color?: string;
}) {
  if (category === 'completed') {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  }
  if (slug === 'in-review') {
    return <Eye className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />;
  }
  if (category === 'started') {
    return <Clock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />;
  }
  return (
    <Circle
      className="h-4 w-4 shrink-0"
      style={color ? { color } : undefined}
    />
  );
}

export function UserAvatar({
  name,
  color,
  size = 'sm',
}: {
  name: string;
  color?: string | null;
  size?: 'xs' | 'sm' | 'md';
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';

  const sizeClass =
    size === 'xs'
      ? 'h-5 w-5 text-[10px]'
      : size === 'md'
        ? 'h-8 w-8 text-xs'
        : 'h-6 w-6 text-[11px]';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-md font-semibold text-white shrink-0 select-none ${sizeClass}`}
      style={{ backgroundColor: color || '#2563EB' }}
      title={name}
    >
      {initials}
    </span>
  );
}
