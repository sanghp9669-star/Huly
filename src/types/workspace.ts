export interface UserProfile {
  id: number;
  uid: string | null;
  email: string;
  name: string;
  avatarColor: string;
  createdAt?: string;
}

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface WorkspaceSummary {
  id: number;
  name: string;
  slug: string;
  description: string;
  accentColor: string;
  role: WorkspaceRole;
  projectCount: number;
  createdAt: string;
}

export interface WorkspaceMember {
  id: number;
  name: string;
  email: string;
  avatarColor: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface WorkflowStatus {
  id: number;
  projectId: number;
  name: string;
  slug: string;
  category: 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled';
  color: string;
  position: number;
  wipLimit: number | null;
}

export interface ProjectItem {
  id: number;
  workspaceId: number;
  key: string;
  name: string;
  description: string;
  color: string;
  status: 'active' | 'paused' | 'archived';
  issueCounter: number;
  ownerId: number | null;
  taskCount: number;
  statuses: WorkflowStatus[];
  createdAt: string;
  updatedAt: string;
}

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';
export type TaskIssueType = 'task' | 'bug' | 'feature' | 'improvement';

export interface TaskItem {
  id: number;
  workspaceId: number;
  projectId: number;
  projectKey: string;
  projectName: string;
  projectColor: string;
  issueNumber: number;
  identifier: string;
  title: string;
  description: string;
  statusId: number;
  statusName: string;
  statusSlug: string;
  statusCategory: string;
  statusColor: string;
  priority: TaskPriority;
  issueType: TaskIssueType;
  assigneeId: number | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  assigneeAvatarColor: string | null;
  reporterId: number | null;
  reporterName: string | null;
  storyPoints: number | null;
  dueDate: string | null;
  sprintId: number | null;
  sprintName: string | null;
  milestoneId: number | null;
  milestoneTitle: string | null;
  position: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskComment {
  id: number;
  body: string;
  createdAt: string;
  authorId: number | null;
  authorName: string | null;
  authorAvatarColor: string | null;
}

export interface ActivityEntry {
  id: number;
  action: string;
  details: string;
  projectId: number | null;
  taskId: number | null;
  createdAt: string;
  actorName: string | null;
  actorEmail?: string | null;
  actorAvatarColor?: string | null;
}

export interface SprintItem {
  id: number;
  workspaceId: number;
  projectId: number;
  projectName: string;
  projectKey: string;
  name: string;
  goal: string;
  status: 'planned' | 'active' | 'completed';
  startDate: string | null;
  endDate: string | null;
  capacityPoints: number | null;
  createdAt: string;
  completedAt: string | null;
  totalTasks: number;
  completedTasks: number;
  totalPoints: number;
  completedPoints: number;
}

export interface MilestoneItem {
  id: number;
  workspaceId: number;
  projectId: number;
  projectKey: string;
  projectName: string;
  title: string;
  description: string;
  dueDate: string | null;
  status: 'open' | 'completed';
  createdAt: string;
}

export interface DocumentItem {
  id: number;
  workspaceId: number;
  projectId: number | null;
  projectKey: string | null;
  parentId: number | null;
  title: string;
  content: string;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentVersion {
  id: number;
  versionNumber: number;
  title: string;
  content: string;
  createdAt: string;
  savedByName: string | null;
}

export interface ChannelItem {
  id: number;
  workspaceId: number;
  projectId: number | null;
  name: string;
  slug: string;
  description: string;
  channelType: 'public' | 'project';
  createdAt: string;
}

export interface ChannelMessage {
  id: number;
  workspaceId: number;
  channelId: number;
  parentId: number | null;
  authorId: number | null;
  authorName: string | null;
  authorAvatarColor: string | null;
  body: string;
  isPinned: boolean;
  editedAt: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  workspaceId: number;
  userId: number;
  title: string;
  body: string;
  linkType: string | null;
  linkId: number | null;
  readAt: string | null;
  createdAt: string;
}

export interface AutomationRule {
  id: number;
  workspaceId: number;
  projectId: number | null;
  name: string;
  enabled: boolean;
  triggerType:
    | 'task.created'
    | 'task.status_changed'
    | 'task.priority_changed'
    | 'sprint.started';
  conditionJson: string;
  actionType:
    | 'set_priority'
    | 'assign_user'
    | 'send_notification'
    | 'post_channel_message';
  actionJson: string;
  createdAt: string;
}

export interface AutomationExecution {
  id: number;
  workspaceId: number;
  ruleId: number;
  triggerEvent: string;
  status: 'succeeded' | 'skipped' | 'failed';
  summary: string;
  createdAt: string;
}

export interface OnlineUser {
  id: number;
  name: string;
  avatarColor: string;
  activeDocId: number | null;
}

