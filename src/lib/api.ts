import { auth } from './firebase.ts';
import type {
  ActivityEntry,
  ProjectItem,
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

async function resolveBearerToken(): Promise<string | null> {
  if (inMemorySessionToken) {
    return inMemorySessionToken;
  }
  await auth.authStateReady();
  const firebaseUser = auth.currentUser;
  if (firebaseUser) {
    return firebaseUser.getIdToken();
  }
  return null;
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
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      false,
    );
  },

  login(input: { email: string; password: string }) {
    return request<{ token: string; user: UserProfile }>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      false,
    );
  },

  getMe() {
    return request<{ user: UserProfile }>('/api/v1/auth/me');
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
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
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
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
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
      priority?: TaskPriority;
      issueType?: TaskIssueType;
      assigneeId?: number | null;
      storyPoints?: number | null;
      dueDate?: string | null;
    },
  ) {
    return request<{ task: TaskItem }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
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
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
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
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      },
    );
  },
};
