import { getActiveFirebaseIdToken, type AuthRuntimeConfig } from './firebase.ts';
import type {
  ActivityEntry,
  AutomationExecution,
  AutomationRule,
  ChannelItem,
  ChannelMessage,
  DocumentItem,
  DocumentVersion,
  MilestoneItem,
  NotificationItem,
  ProjectItem,
  SprintItem,
  TaskComment,
  TaskIssueType,
  TaskItem,
  TaskPriority,
  UserProfile,
  WorkspaceMember,
  WorkspaceRole,
  WorkspaceSummary,
} from '../types/workspace.ts';

let inMemorySessionToken: string | null = null;

export function setInMemoryToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getInMemoryToken(): string | null {
  return inMemorySessionToken;
}

export async function resolveBearerToken(): Promise<string | null> {
  if (inMemorySessionToken) {
    return inMemorySessionToken;
  }
  return getActiveFirebaseIdToken();
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  requireAuthHeader = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (requireAuthHeader) {
    const token = await resolveBearerToken();
    if (!token) {
      throw new ApiError('Authentication required.', 401);
    }
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg =
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`;
    throw new ApiError(msg, response.status);
  }
  return payload as T;
}

export const api = {
  register(input: { name: string; email: string; password: string }) {
    return request<{ token: string; user: UserProfile }>(
      '/api/v1/auth/register',
      { method: 'POST', body: JSON.stringify(input) },
      false,
    );
  },

  login(input: { email: string; password: string }) {
    return request<{ token: string; user: UserProfile }>(
      '/api/v1/auth/login',
      { method: 'POST', body: JSON.stringify(input) },
      false,
    );
  },

  getMe() {
    return request<{ user: UserProfile }>('/api/v1/auth/me');
  },

  getAuthConfig() {
    return request<AuthRuntimeConfig>('/api/v1/auth/config', {}, false);
  },

  exchangeGoogleOAuthSession() {
    return request<{ token: string; user: UserProfile }>(
      '/api/v1/auth/google/exchange',
      { method: 'POST', credentials: 'include' },
      false,
    );
  },

  listWorkspaces() {
    return request<{ workspaces: WorkspaceSummary[] }>('/api/v1/workspaces');
  },

  createWorkspace(input: {
    name: string;
    slug?: string;
    description?: string;
    accentColor?: string;
  }) {
    return request<{ workspace: WorkspaceSummary }>('/api/v1/workspaces', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getWorkspaceDetails(workspaceId: number) {
    return request<{ workspace: WorkspaceSummary; members: WorkspaceMember[] }>(
      `/api/v1/workspaces/${workspaceId}`,
    );
  },

  addWorkspaceMember(
    workspaceId: number,
    input: { email: string; role: Exclude<WorkspaceRole, 'owner'> },
  ) {
    return request<{ member: WorkspaceMember }>(
      `/api/v1/workspaces/${workspaceId}/members`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  listActivity(workspaceId: number) {
    return request<{ activity: ActivityEntry[] }>(
      `/api/v1/workspaces/${workspaceId}/activity`,
    );
  },

  listProjects(workspaceId: number) {
    return request<{ projects: ProjectItem[] }>(
      `/api/v1/workspaces/${workspaceId}/projects`,
    );
  },

  createProject(
    workspaceId: number,
    input: { name: string; key: string; description?: string; color?: string },
  ) {
    return request<{ project: ProjectItem }>(
      `/api/v1/workspaces/${workspaceId}/projects`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  listTasks(
    workspaceId: number,
    filters?: { projectId?: number; priority?: string; search?: string },
  ) {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', String(filters.projectId));
    if (filters?.priority && filters.priority !== 'all') {
      params.set('priority', filters.priority);
    }
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    const qs = params.toString();
    return request<{ tasks: TaskItem[] }>(
      `/api/v1/workspaces/${workspaceId}/tasks${qs ? `?${qs}` : ''}`,
    );
  },

  createTask(
    workspaceId: number,
    projectId: number,
    input: {
      title: string;
      description?: string;
      statusId?: number;
      sprintId?: number | null;
      milestoneId?: number | null;
      priority?: TaskPriority;
      issueType?: TaskIssueType;
      assigneeId?: number | null;
      storyPoints?: number | null;
      dueDate?: string | null;
    },
  ) {
    return request<{ task: TaskItem }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  getTaskDetail(workspaceId: number, taskId: number) {
    return request<{
      task: TaskItem;
      comments: TaskComment[];
      history: ActivityEntry[];
    }>(`/api/v1/workspaces/${workspaceId}/tasks/${taskId}`);
  },

  updateTask(
    workspaceId: number,
    taskId: number,
    input: Partial<{
      title: string;
      description: string;
      statusId: number;
      sprintId: number | null;
      milestoneId: number | null;
      priority: TaskPriority;
      issueType: TaskIssueType;
      assigneeId: number | null;
      storyPoints: number | null;
      dueDate: string | null;
      position: number;
      archived: boolean;
    }>,
  ) {
    return request<{ task: TaskItem }>(
      `/api/v1/workspaces/${workspaceId}/tasks/${taskId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
  },

  deleteTask(workspaceId: number, taskId: number) {
    return request<{ deletedId: number; identifier: string }>(
      `/api/v1/workspaces/${workspaceId}/tasks/${taskId}`,
      { method: 'DELETE' },
    );
  },

  addTaskComment(workspaceId: number, taskId: number, body: string) {
    return request<{ comment: TaskComment }>(
      `/api/v1/workspaces/${workspaceId}/tasks/${taskId}/comments`,
      { method: 'POST', body: JSON.stringify({ body }) },
    );
  },

  listSprints(workspaceId: number, projectId?: number) {
    const qs = projectId ? `?projectId=${projectId}` : '';
    return request<{ sprints: SprintItem[] }>(
      `/api/v1/workspaces/${workspaceId}/sprints${qs}`,
    );
  },

  createSprint(
    workspaceId: number,
    projectId: number,
    input: {
      name: string;
      goal?: string;
      startDate?: string | null;
      endDate?: string | null;
      capacityPoints?: number | null;
    },
  ) {
    return request<{ sprint: SprintItem }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/sprints`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  updateSprint(
    workspaceId: number,
    sprintId: number,
    input: Partial<{
      name: string;
      goal: string;
      status: 'planned' | 'active' | 'completed';
      startDate: string | null;
      endDate: string | null;
      capacityPoints: number | null;
      moveIncompleteToBacklog: boolean;
    }>,
  ) {
    return request<{ sprint: SprintItem }>(
      `/api/v1/workspaces/${workspaceId}/sprints/${sprintId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
  },

  listMilestones(workspaceId: number) {
    return request<{ milestones: MilestoneItem[] }>(
      `/api/v1/workspaces/${workspaceId}/milestones`,
    );
  },

  createMilestone(
    workspaceId: number,
    projectId: number,
    input: { title: string; description?: string; dueDate?: string | null },
  ) {
    return request<{ milestone: MilestoneItem }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/milestones`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  updateMilestone(
    workspaceId: number,
    milestoneId: number,
    input: Partial<{ title: string; status: 'open' | 'completed' }>,
  ) {
    return request<{ milestone: MilestoneItem }>(
      `/api/v1/workspaces/${workspaceId}/milestones/${milestoneId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
  },

  listDocuments(workspaceId: number) {
    return request<{ documents: DocumentItem[] }>(
      `/api/v1/workspaces/${workspaceId}/documents`,
    );
  },

  createDocument(
    workspaceId: number,
    input: {
      title: string;
      content?: string;
      projectId?: number | null;
      parentId?: number | null;
    },
  ) {
    return request<{ document: DocumentItem }>(
      `/api/v1/workspaces/${workspaceId}/documents`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  getDocument(workspaceId: number, docId: number) {
    return request<{
      document: DocumentItem;
      versions: DocumentVersion[];
      linkedTasks: Array<{ id: number; identifier: string; title: string; priority: string }>;
      backlinks: Array<{ id: number; title: string }>;
    }>(`/api/v1/workspaces/${workspaceId}/documents/${docId}`);
  },

  updateDocument(
    workspaceId: number,
    docId: number,
    input: { title?: string; content?: string; saveVersion?: boolean },
  ) {
    return request<{ document: DocumentItem }>(
      `/api/v1/workspaces/${workspaceId}/documents/${docId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
  },

  restoreDocumentVersion(workspaceId: number, docId: number, versionId: number) {
    return request<{ document: DocumentItem }>(
      `/api/v1/workspaces/${workspaceId}/documents/${docId}/restore/${versionId}`,
      { method: 'POST' },
    );
  },

  deleteDocument(workspaceId: number, docId: number) {
    return request<{ deletedId: number }>(
      `/api/v1/workspaces/${workspaceId}/documents/${docId}`,
      { method: 'DELETE' },
    );
  },

  listChannels(workspaceId: number) {
    return request<{ channels: ChannelItem[] }>(
      `/api/v1/workspaces/${workspaceId}/channels`,
    );
  },

  createChannel(
    workspaceId: number,
    input: { name: string; description?: string; projectId?: number | null },
  ) {
    return request<{ channel: ChannelItem }>(
      `/api/v1/workspaces/${workspaceId}/channels`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  listMessages(workspaceId: number, channelId: number) {
    return request<{ messages: ChannelMessage[] }>(
      `/api/v1/workspaces/${workspaceId}/channels/${channelId}/messages`,
    );
  },

  sendMessage(
    workspaceId: number,
    channelId: number,
    input: { body: string; parentId?: number | null },
  ) {
    return request<{ message: ChannelMessage }>(
      `/api/v1/workspaces/${workspaceId}/channels/${channelId}/messages`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  updateMessage(
    workspaceId: number,
    messageId: number,
    input: { body?: string; isPinned?: boolean },
  ) {
    return request<{ message: ChannelMessage }>(
      `/api/v1/workspaces/${workspaceId}/messages/${messageId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
  },

  deleteMessage(workspaceId: number, messageId: number) {
    return request<{ deletedId: number }>(
      `/api/v1/workspaces/${workspaceId}/messages/${messageId}`,
      { method: 'DELETE' },
    );
  },

  listNotifications(workspaceId: number) {
    return request<{ notifications: NotificationItem[] }>(
      `/api/v1/workspaces/${workspaceId}/notifications`,
    );
  },

  markAllNotificationsRead(workspaceId: number) {
    return request<{ ok: boolean }>(
      `/api/v1/workspaces/${workspaceId}/notifications/read-all`,
      { method: 'POST' },
    );
  },

  listAutomations(workspaceId: number) {
    return request<{
      rules: AutomationRule[];
      executions: AutomationExecution[];
    }>(`/api/v1/workspaces/${workspaceId}/automations`);
  },

  createAutomation(
    workspaceId: number,
    input: {
      name: string;
      projectId?: number | null;
      triggerType: AutomationRule['triggerType'];
      conditions: Record<string, unknown>;
      actionType: AutomationRule['actionType'];
      actionParams: Record<string, unknown>;
    },
  ) {
    return request<{ rule: AutomationRule }>(
      `/api/v1/workspaces/${workspaceId}/automations`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  toggleAutomation(workspaceId: number, ruleId: number, enabled: boolean) {
    return request<{ rule: AutomationRule }>(
      `/api/v1/workspaces/${workspaceId}/automations/${ruleId}`,
      { method: 'PATCH', body: JSON.stringify({ enabled }) },
    );
  },

  deleteAutomation(workspaceId: number, ruleId: number) {
    return request<{ deletedId: number }>(
      `/api/v1/workspaces/${workspaceId}/automations/${ruleId}`,
      { method: 'DELETE' },
    );
  },
};

