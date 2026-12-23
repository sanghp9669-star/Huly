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
