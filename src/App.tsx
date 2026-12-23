import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Activity,
  Bell,
  ChevronDown,
  Command,
  FileText,
  FolderKanban,
  Gauge,
  Hash,
  LayoutGrid,
  List,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Sun,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AuthView } from './components/AuthView.tsx';
import { AutomationsView } from './components/AutomationsView.tsx';
import { ChannelsView } from './components/ChannelsView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { KanbanBoard } from './components/KanbanBoard.tsx';
import {
  CommandPalette,
  CreateProjectModal,
  CreateTaskModal,
  CreateWorkspaceModal,
} from './components/Modals.tsx';
import { SprintsView } from './components/SprintsView.tsx';
import { TaskDetailDrawer } from './components/TaskDetailDrawer.tsx';
import { TaskListView } from './components/TaskListView.tsx';
import { UserAvatar } from './components/TaskPrimitives.tsx';
import { api, getInMemoryToken, setInMemoryToken } from './lib/api.ts';
import {
  consumeFirebaseRedirectResult,
  getFirebaseAuth,
  initAuthRuntime,
  logOutFirebase,
} from './lib/firebase.ts';
import {
  useWorkspaceSocket,
  type WorkspaceSocketEvent,
} from './lib/useWorkspaceSocket.ts';
import type {
  ActivityEntry,
  AutomationExecution,
  AutomationRule,
  ChannelItem,
  ChannelMessage,
  DocumentItem,
  MilestoneItem,
  NotificationItem,
  ProjectItem,
  SprintItem,
  TaskItem,
  TaskPriority,
  UserProfile,
  WorkflowStatus,
  WorkspaceMember,
  WorkspaceRole,
  WorkspaceSummary,
} from './types/workspace.ts';

type MainSection =
  | 'issues'
  | 'sprints'
  | 'documents'
  | 'channels'
  | 'automations'
  | 'members'
  | 'activity';
type IssueViewMode = 'board' | 'list';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved =
      typeof window !== 'undefined'
        ? window.localStorage.getItem('strata_theme')
        : null;
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });

  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const currentUserUidRef = useRef<string | null>(null);

  useEffect(() => {
    currentUserUidRef.current = user?.uid ?? null;
  }, [user]);

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<number | null>(
    null,
  );
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);

  const [sprints, setSprints] = useState<SprintItem[]>([]);
  const [milestones, setMilestones] = useState<MilestoneItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [automationRules, setAutomationRules] = useState<AutomationRule[]>([]);
  const [automationExecutions, setAutomationExecutions] = useState<
    AutomationExecution[]
  >([]);

  const [incomingDocPatch, setIncomingDocPatch] = useState<{
    docId: number;
    title: string | null;
    content: string;
    actorName: string;
  } | null>(null);

  const [incomingMessageEvent, setIncomingMessageEvent] = useState<{
    type: 'created' | 'updated' | 'deleted';
    channelId: number;
    message?: ChannelMessage;
    messageId?: number;
  } | null>(null);

  const [typingUsers, setTypingUsers] = useState<
    Array<{ channelId: number; userId: number; userName: string }>
  >([]);

  const [section, setSection] = useState<MainSection>('issues');
  const [viewMode, setViewMode] = useState<IssueViewMode>('board');
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [newWsModalOpen, setNewWsModalOpen] = useState(false);
  const [newProjModalOpen, setNewProjModalOpen] = useState(false);
  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);
  const [newTaskStatusId, setNewTaskStatusId] = useState<number | null>(null);
  const [newTaskProjectId, setNewTaskProjectId] = useState<number | null>(null);
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] =
    useState<Exclude<WorkspaceRole, 'owner'>>('member');
  const [inviting, setInviting] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('strata_theme', theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribeAuth: (() => void) | null = null;

    async function bootstrapAuth() {
      await initAuthRuntime();

      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const googleAuthStatus = params.get('googleAuth');
        const googleAuthErr = params.get('googleAuthError');

        if (googleAuthStatus || googleAuthErr) {
          window.history.replaceState({}, '', window.location.pathname || '/');
        }

        if (googleAuthErr && !cancelled) {
          setAuthError(googleAuthErr);
        } else if (googleAuthStatus === 'success') {
          try {
            const session = await api.exchangeGoogleOAuthSession();
            if (!cancelled) {
              setInMemoryToken(session.token);
              setUser(session.user);
              setAuthReady(true);
              return;
            }
          } catch (err) {
            if (!cancelled) {
              setAuthError(
                err instanceof Error
                  ? err.message
                  : 'Unable to complete Google sign-in.',
              );
            }
          }
        }
      }

      const redirectCred = await consumeFirebaseRedirectResult();
      if (redirectCred && !cancelled) {
        try {
          const me = await api.getMe();
          if (!cancelled) {
            setUser(me.user);
          }
        } catch (err) {
          if (!cancelled) {
            setAuthError(
              err instanceof Error
                ? err.message
                : 'Google sign-in verification failed on the server.',
            );
          }
        }
      }

      const fbAuth = await getFirebaseAuth();
      if (cancelled) return;

      unsubscribeAuth = onAuthStateChanged(fbAuth, async (fbUser) => {
        if (cancelled) return;
        if (getInMemoryToken()) {
          setAuthReady(true);
          return;
        }
        if (fbUser) {
          if (currentUserUidRef.current === fbUser.uid) {
            setAuthReady(true);
            return;
          }
          try {
            const me = await api.getMe();
            if (!cancelled) {
              setUser(me.user);
            }
          } catch {
            if (!cancelled) {
              setUser(null);
            }
          }
        }
        if (!cancelled) {
          setAuthReady(true);
        }
      });
    }

    void bootstrapAuth();

    return () => {
      cancelled = true;
      unsubscribeAuth?.();
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setCommandOpen(false);
        setWsDropdownOpen(false);
        setNotifOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSocketEvent = useCallback((event: WorkspaceSocketEvent) => {
    if (event.type === 'task:created') {
      const task = event.payload['task'] as TaskItem | undefined;
      if (task) {
        setTasks((prev) =>
          prev.some((t) => t.id === task.id) ? prev : [task, ...prev],
        );
      }
    } else if (event.type === 'task:updated') {
      const task = event.payload['task'] as TaskItem | undefined;
      if (task) {
        setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t)));
        setSelectedTask((prev) => (prev && prev.id === task.id ? task : prev));
      }
    } else if (event.type === 'task:deleted') {
      const deletedId = Number(event.payload['deletedId']);
      if (Number.isInteger(deletedId)) {
        setTasks((prev) => prev.filter((t) => t.id !== deletedId));
      }
    } else if (event.type === 'doc:patch') {
      setIncomingDocPatch({
        docId: Number(event.payload['docId']),
        title:
          typeof event.payload['title'] === 'string'
            ? event.payload['title']
            : null,
        content: String(event.payload['content'] ?? ''),
        actorName: String(event.payload['actorName'] ?? 'Teammate'),
      });
    } else if (event.type === 'doc:created' || event.type === 'doc:updated') {
      const doc = event.payload['document'] as DocumentItem | undefined;
      if (doc) {
        setDocuments((prev) =>
          prev.some((d) => d.id === doc.id)
            ? prev.map((d) => (d.id === doc.id ? { ...d, ...doc } : d))
            : [doc, ...prev],
        );
      }
    } else if (event.type === 'channel:created') {
      const ch = event.payload['channel'] as ChannelItem | undefined;
      if (ch) {
        setChannels((prev) =>
          prev.some((c) => c.id === ch.id) ? prev : [...prev, ch],
        );
      }
    } else if (event.type === 'message:created') {
      setIncomingMessageEvent({
        type: 'created',
        channelId: Number(event.payload['channelId']),
        message: event.payload['message'] as ChannelMessage,
      });
    } else if (event.type === 'message:updated') {
      setIncomingMessageEvent({
        type: 'updated',
        channelId: Number(event.payload['channelId']),
        message: event.payload['message'] as ChannelMessage,
      });
    } else if (event.type === 'message:deleted') {
      setIncomingMessageEvent({
        type: 'deleted',
        channelId: Number(event.payload['channelId']),
        messageId: Number(event.payload['messageId']),
      });
    } else if (event.type === 'typing:update') {
      const channelId = Number(event.payload['channelId']);
      const userId = Number(event.payload['userId']);
      const userName = String(event.payload['userName'] ?? 'Member');
      const isTyping = Boolean(event.payload['isTyping']);
      setTypingUsers((prev) => {
        const filtered = prev.filter(
          (t) => !(t.channelId === channelId && t.userId === userId),
        );
        return isTyping
          ? [...filtered, { channelId, userId, userName }]
          : filtered;
      });
    } else if (event.type === 'notification:created') {
      const notif = event.payload['notification'] as NotificationItem | undefined;
      if (notif) {
        setNotifications((prev) =>
          prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev],
        );
      }
    }
  }, []);

  const { connected: socketConnected, onlineUsers, sendSocketMessage } =
    useWorkspaceSocket(activeWorkspaceId, Boolean(user), handleSocketEvent);

  const loadWorkspaces = useCallback(async (preferredId?: number) => {
    setBannerError(null);
    try {
      const res = await api.listWorkspaces();
      setWorkspaces(res.workspaces);
      if (res.workspaces.length === 0) {
        setActiveWorkspaceId(null);
        return;
      }
      setActiveWorkspaceId((prev) => {
        if (preferredId && res.workspaces.some((w) => w.id === preferredId)) {
          return preferredId;
        }
        if (prev && res.workspaces.some((w) => w.id === prev)) {
          return prev;
        }
        return res.workspaces[0].id;
      });
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Unable to load workspaces.',
      );
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadWorkspaces();
    } else {
      setWorkspaces([]);
      setActiveWorkspaceId(null);
      setProjects([]);
      setTasks([]);
      setMembers([]);
      setSprints([]);
      setMilestones([]);
      setDocuments([]);
      setChannels([]);
      setNotifications([]);
      setAutomationRules([]);
      setAutomationExecutions([]);
    }
  }, [user, loadWorkspaces]);

  const loadWorkspaceData = useCallback(async (wsId: number) => {
    setLoadingWorkspace(true);
    setBannerError(null);
    try {
      const [
        detailsRes,
        projectsRes,
        tasksRes,
        activityRes,
        sprintsRes,
        milestonesRes,
        docsRes,
        channelsRes,
        notifRes,
        autoRes,
      ] = await Promise.all([
        api.getWorkspaceDetails(wsId),
        api.listProjects(wsId),
        api.listTasks(wsId),
        api.listActivity(wsId),
        api.listSprints(wsId),
        api.listMilestones(wsId),
        api.listDocuments(wsId),
        api.listChannels(wsId),
        api.listNotifications(wsId),
        api.listAutomations(wsId),
      ]);
      setMembers(detailsRes.members);
      setProjects(projectsRes.projects);
      setTasks(tasksRes.tasks);
      setActivity(activityRes.activity);
      setSprints(sprintsRes.sprints);
      setMilestones(milestonesRes.milestones);
      setDocuments(docsRes.documents);
      setChannels(channelsRes.channels);
      setNotifications(notifRes.notifications);
      setAutomationRules(autoRes.rules);
      setAutomationExecutions(autoRes.executions);
      setActiveProjectId((prev) =>
        prev && projectsRes.projects.some((p) => p.id === prev) ? prev : null,
      );
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Unable to load workspace data.',
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspaceId) {
      loadWorkspaceData(activeWorkspaceId);
    }
  }, [activeWorkspaceId, loadWorkspaceData]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? null,
    [workspaces, activeWorkspaceId],
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );

  const canWrite = Boolean(
    activeWorkspace &&
      (activeWorkspace.role === 'owner' ||
        activeWorkspace.role === 'admin' ||
        activeWorkspace.role === 'member'),
  );

  const canAdmin = Boolean(
    activeWorkspace &&
      (activeWorkspace.role === 'owner' || activeWorkspace.role === 'admin'),
  );

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.readAt).length,
    [notifications],
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (activeProjectId && t.projectId !== activeProjectId) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) {
        return false;
      }
      if (q) {
        const hay = `${t.identifier} ${t.title} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, activeProjectId, priorityFilter, searchQuery]);

  async function handleLogout() {
    setInMemoryToken(null);
    await logOutFirebase().catch(() => {});
    setUser(null);
  }

  async function handleCreateWorkspace(input: {
    name: string;
    description: string;
  }) {
    const res = await api.createWorkspace(input);
    await loadWorkspaces(res.workspace.id);
  }

  async function handleCreateProject(input: {
    name: string;
    key: string;
    description: string;
    color: string;
  }) {
    if (!activeWorkspaceId) return;
    const res = await api.createProject(activeWorkspaceId, input);
    setProjects((prev) => [...prev, res.project]);
    setActiveProjectId(res.project.id);
    setSection('issues');
    loadWorkspaces(activeWorkspaceId);
  }

  async function handleCreateTask(
    projectId: number,
    input: {
      title: string;
      description: string;
      statusId?: number;
      priority: TaskPriority;
      issueType: 'task' | 'bug' | 'feature' | 'improvement';
      assigneeId: number | null;
      storyPoints: number | null;
    },
  ) {
    if (!activeWorkspaceId) return;
    const res = await api.createTask(activeWorkspaceId, projectId, input);
    setTasks((prev) =>
      prev.some((t) => t.id === res.task.id) ? prev : [res.task, ...prev],
    );
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId ? { ...p, taskCount: p.taskCount + 1 } : p,
      ),
    );
    const autoRes = await api.listAutomations(activeWorkspaceId);
    setAutomationExecutions(autoRes.executions);
  }

  async function handleMoveTaskStatus(
    task: TaskItem,
    targetStatus: WorkflowStatus,
  ) {
    if (!activeWorkspaceId || !canWrite) return;
    const previousTasks = tasks;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              statusId: targetStatus.id,
              statusName: targetStatus.name,
              statusSlug: targetStatus.slug,
              statusCategory: targetStatus.category,
              statusColor: targetStatus.color,
            }
          : t,
      ),
    );

    try {
      const res = await api.updateTask(activeWorkspaceId, task.id, {
        statusId: targetStatus.id,
      });
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? res.task : t)),
      );
      if (selectedTask?.id === task.id) {
        setSelectedTask(res.task);
      }
      const [sprintsRes, autoRes] = await Promise.all([
        api.listSprints(activeWorkspaceId),
        api.listAutomations(activeWorkspaceId),
      ]);
      setSprints(sprintsRes.sprints);
      setAutomationExecutions(autoRes.executions);
    } catch (err) {
      setTasks(previousTasks);
      setBannerError(
        err instanceof Error ? err.message : 'Unable to update task status.',
      );
    }
  }

  async function handleChangePriority(task: TaskItem, priority: TaskPriority) {
    if (!activeWorkspaceId || !canWrite) return;
    const previousTasks = tasks;
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, priority } : t)),
    );
    try {
      const res = await api.updateTask(activeWorkspaceId, task.id, {
        priority,
      });
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? res.task : t)),
      );
    } catch (err) {
      setTasks(previousTasks);
      setBannerError(
        err instanceof Error ? err.message : 'Unable to update priority.',
      );
    }
  }

  async function handleInviteMember(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId || !inviteEmail.trim()) return;
    setInviting(true);
    setInviteMessage(null);
    setBannerError(null);
    try {
      const res = await api.addWorkspaceMember(activeWorkspaceId, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setMembers((prev) => [...prev, res.member]);
      setInviteEmail('');
      setInviteMessage(`Added ${res.member.name} to the workspace.`);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Unable to invite member.',
      );
    } finally {
      setInviting(false);
    }
  }

  const emitDocFocus = useCallback(
    (docId: number | null) => {
      sendSocketMessage({ type: 'doc:focus', docId });
    },
    [sendSocketMessage],
  );

  const emitDocPatch = useCallback(
    (docId: number, docTitle: string, docContent: string) => {
      sendSocketMessage({
        type: 'doc:patch',
        docId,
        title: docTitle,
        content: docContent,
      });
    },
    [sendSocketMessage],
  );

  const emitTyping = useCallback(
    (channelId: number, isTyping: boolean) => {
      sendSocketMessage({ type: 'typing', channelId, isTyping });
    },
    [sendSocketMessage],
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="text-sm text-slate-500 dark:text-slate-400">
          Loading Strata Workspace...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        theme={theme}
        initialError={authError}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
        onAuthenticated={(loggedInUser, localToken) => {
          setAuthError(null);
          setInMemoryToken(localToken);
          setUser(loggedInUser);
        }}
      />
    );
  }

  const sectionTitleMap: Record<MainSection, string> = {
    issues: activeProject
      ? `${activeProject.name} (${activeProject.key})`
      : 'All Issues',
    sprints: 'Sprints & Milestones',
    documents: 'Documents & Wiki',
    channels: 'Team Channels',
    automations: 'Automations',
    members: 'Members & Access',
    activity: 'Workspace Activity',
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {sidebarOpenMobile && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          onClick={() => setSidebarOpenMobile(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          sidebarOpenMobile ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 relative">
          <button
            type="button"
            onClick={() => setWsDropdownOpen((o) => !o)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left py-1.5 px-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <span
              className="h-6 w-6 rounded-md text-xs font-bold text-white flex items-center justify-center shrink-0"
              style={{
                backgroundColor: activeWorkspace?.accentColor || '#2563EB',
              }}
            >
              {(activeWorkspace?.name || 'S')[0]?.toUpperCase()}
            </span>
            <span className="font-display text-sm font-semibold truncate text-slate-900 dark:text-white">
              {activeWorkspace?.name || 'Strata Workspace'}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-auto" />
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpenMobile(false)}
            className="p-1.5 rounded-lg lg:hidden text-slate-500"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>

          {wsDropdownOpen && (
            <div className="absolute left-3 right-3 top-13 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 shadow-lg space-y-1">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    setActiveWorkspaceId(ws.id);
                    setActiveProjectId(null);
                    setSection('issues');
                    setWsDropdownOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 text-left text-xs rounded-lg flex items-center justify-between gap-2 ${
                    ws.id === activeWorkspaceId
                      ? 'bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="truncate">{ws.name}</span>
                  <span className="text-[11px] text-slate-400 capitalize shrink-0">
                    {ws.role}
                  </span>
                </button>
              ))}
              <div className="pt-1 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setNewWsModalOpen(true);
                  }}
                  className="w-full px-2.5 py-2 text-left text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New workspace</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-6">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setSection('issues');
                setActiveProjectId(null);
                setSidebarOpenMobile(false);
              }}
              className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                section === 'issues' && activeProjectId === null
                  ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <FolderKanban className="h-4 w-4 shrink-0" />
              <span>All Issues</span>
              <span className="ml-auto font-mono text-xs tabular-nums text-slate-400">
                {tasks.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSection('sprints');
                setSidebarOpenMobile(false);
              }}
              className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                section === 'sprints'
                  ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Gauge className="h-4 w-4 shrink-0" />
              <span>Sprints</span>
              <span className="ml-auto font-mono text-xs tabular-nums text-slate-400">
                {sprints.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSection('documents');
                setSidebarOpenMobile(false);
              }}
              className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                section === 'documents'
                  ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>Documents</span>
              <span className="ml-auto font-mono text-xs tabular-nums text-slate-400">
                {documents.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSection('channels');
                setSidebarOpenMobile(false);
              }}
              className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                section === 'channels'
                  ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Hash className="h-4 w-4 shrink-0" />
              <span>Channels</span>
              <span className="ml-auto font-mono text-xs tabular-nums text-slate-400">
                {channels.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSection('automations');
                setSidebarOpenMobile(false);
              }}
              className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                section === 'automations'
                  ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Zap className="h-4 w-4 shrink-0" />
              <span>Automations</span>
              <span className="ml-auto font-mono text-xs tabular-nums text-slate-400">
                {automationRules.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSection('members');
                setSidebarOpenMobile(false);
              }}
              className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                section === 'members'
                  ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>Members</span>
              <span className="ml-auto font-mono text-xs tabular-nums text-slate-400">
                {members.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSection('activity');
                setSidebarOpenMobile(false);
              }}
              className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                section === 'activity'
                  ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Activity className="h-4 w-4 shrink-0" />
              <span>Activity</span>
            </button>
          </div>

          {activeWorkspace && (
            <div className="space-y-1.5">
              <div className="px-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Projects
                </span>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => setNewProjModalOpen(true)}
                    className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Create project"
                    aria-label="Create project"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {projects.length === 0 ? (
                <p className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500">
                  No projects yet
                </p>
              ) : (
                projects.map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => {
                      setSection('issues');
                      setActiveProjectId(proj.id);
                      setSidebarOpenMobile(false);
                    }}
                    className={`w-full px-3 py-2 text-sm rounded-lg flex items-center gap-2.5 transition-colors ${
                      section === 'issues' && activeProjectId === proj.id
                        ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: proj.color }}
                    />
                    <span className="truncate">{proj.name}</span>
                    <span className="ml-auto font-mono text-[11px] tabular-nums text-slate-400">
                      {proj.key}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between px-2 py-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar name={user.name} color={user.avatarColor} size="sm" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                  {user.name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {user.email}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
              }
              className="flex-1 h-8 px-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 h-8 px-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 relative">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpenMobile(true)}
              className="p-2 rounded-lg lg:hidden text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-medium text-slate-500 dark:text-slate-400 truncate">
                {activeWorkspace?.name || 'Workspaces'}
              </span>
              {activeWorkspace && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">/</span>
                  <span className="font-display font-semibold text-slate-900 dark:text-white truncate">
                    {sectionTitleMap[section]}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {activeWorkspace && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs text-slate-600 dark:text-slate-300 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Notifications"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {unreadNotifCount > 0 && (
                    <span className="font-mono text-xs tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-11 z-50 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Notifications
                      </span>
                      {unreadNotifCount > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.markAllNotificationsRead(
                              activeWorkspace.id,
                            );
                            setNotifications((prev) =>
                              prev.map((n) => ({
                                ...n,
                                readAt: n.readAt ?? new Date().toISOString(),
                              })),
                            );
                          }}
                          className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-400">
                          No notifications yet.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`py-2.5 text-xs space-y-0.5 ${
                              n.readAt ? 'opacity-60' : ''
                            }`}
                          >
                            <div className="font-medium text-slate-900 dark:text-white">
                              {n.title}
                            </div>
                            {n.body && (
                              <div className="text-slate-500 dark:text-slate-400">
                                {n.body}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 h-9 px-3 text-xs text-slate-500 dark:text-slate-400 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Command className="h-3.5 w-3.5" />
              <span>Command</span>
              <span className="font-mono text-[11px] text-slate-400">
                Ctrl+K
              </span>
            </button>

            {canWrite && projects.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setNewTaskProjectId(
                    activeProject?.id ?? projects[0]?.id ?? null,
                  );
                  setNewTaskStatusId(null);
                  setNewTaskModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Task</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-y-auto space-y-5">
          {bannerError && (
            <div
              role="alert"
              className="p-3 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg flex items-center justify-between gap-3"
            >
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-xs font-medium underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {!activeWorkspace ? (
            <div className="max-w-lg mx-auto mt-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
              <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                Create your first workspace
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Workspaces isolate your projects, sprints, collaborative docs,
                channels, and automations inside Strata.
              </p>
              <button
                type="button"
                onClick={() => setNewWsModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
                <span>Create Workspace</span>
              </button>
            </div>
          ) : section === 'sprints' ? (
            <SprintsView
              workspaceId={activeWorkspace.id}
              projects={projects}
              sprints={sprints}
              milestones={milestones}
              tasks={tasks}
              canWrite={canWrite}
              onRefreshAgile={async () => {
                const [sRes, mRes, tRes] = await Promise.all([
                  api.listSprints(activeWorkspace.id),
                  api.listMilestones(activeWorkspace.id),
                  api.listTasks(activeWorkspace.id),
                ]);
                setSprints(sRes.sprints);
                setMilestones(mRes.milestones);
                setTasks(tRes.tasks);
              }}
              onAssignTaskToSprint={async (taskId, sprintId) => {
                const res = await api.updateTask(activeWorkspace.id, taskId, {
                  sprintId,
                });
                setTasks((prev) =>
                  prev.map((t) => (t.id === taskId ? res.task : t)),
                );
                const sRes = await api.listSprints(activeWorkspace.id);
                setSprints(sRes.sprints);
              }}
              onSelectTask={(t) => setSelectedTask(t)}
            />
          ) : section === 'documents' ? (
            <DocumentsView
              workspaceId={activeWorkspace.id}
              projects={projects}
              documents={documents}
              onlineUsers={onlineUsers}
              canWrite={canWrite}
              incomingDocPatch={incomingDocPatch}
              onRefreshDocs={async () => {
                const dRes = await api.listDocuments(activeWorkspace.id);
                setDocuments(dRes.documents);
              }}
              onEmitDocFocus={emitDocFocus}
              onEmitDocPatch={emitDocPatch}
            />
          ) : section === 'channels' ? (
            <ChannelsView
              workspaceId={activeWorkspace.id}
              currentUser={user}
              channels={channels}
              onlineUsers={onlineUsers}
              socketConnected={socketConnected}
              canWrite={canWrite}
              incomingMessageEvent={incomingMessageEvent}
              typingUsers={typingUsers}
              onRefreshChannels={async () => {
                const cRes = await api.listChannels(activeWorkspace.id);
                setChannels(cRes.channels);
              }}
              onEmitTyping={emitTyping}
            />
          ) : section === 'automations' ? (
            <AutomationsView
              workspaceId={activeWorkspace.id}
              projects={projects}
              channels={channels}
              rules={automationRules}
              executions={automationExecutions}
              canWrite={canWrite}
              canAdmin={canAdmin}
              onRefreshAutomations={async () => {
                const aRes = await api.listAutomations(activeWorkspace.id);
                setAutomationRules(aRes.rules);
                setAutomationExecutions(aRes.executions);
              }}
            />
          ) : section === 'members' ? (
            <div className="max-w-4xl space-y-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div>
                  <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Workspace Members
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Manage access and roles for {activeWorkspace.name}.
                  </p>
                </div>

                {canAdmin && (
                  <form
                    onSubmit={handleInviteMember}
                    className="flex flex-col sm:flex-row gap-3 pt-2"
                  >
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="Registered teammate email"
                      className="flex-1 h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <select
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(
                          e.target.value as Exclude<WorkspaceRole, 'owner'>,
                        )
                      }
                      className="h-9 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button
                      type="submit"
                      disabled={inviting}
                      className="h-9 px-4 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>{inviting ? 'Adding...' : 'Add member'}</span>
                    </button>
                  </form>
                )}

                {inviteMessage && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    {inviteMessage}
                  </p>
                )}

                <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 mt-4">
                  {members.map((member) => (
                    <div
                      key={member.id}
                      className="py-3 flex items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          name={member.name}
                          color={member.avatarColor}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                            {member.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {member.email}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300 capitalize">
                        {member.role}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : section === 'activity' ? (
            <div className="max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Workspace Activity
              </h1>
              {activity.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No workspace events recorded yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                  {activity.map((entry) => (
                    <li
                      key={entry.id}
                      className="py-3 flex items-center justify-between gap-4 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-slate-900 dark:text-white">
                          {entry.actorName || 'System'}
                        </span>{' '}
                        <span className="text-slate-600 dark:text-slate-400">
                          {entry.action.replace('.', ' ')}
                        </span>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-slate-400 shrink-0">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : loadingWorkspace ? (
            <div className="space-y-3">
              <div className="h-10 w-72 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-64 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : projects.length === 0 ? (
            <div className="max-w-lg mx-auto mt-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
              <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                Create a project in {activeWorkspace.name}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Projects organize tasks with human-readable keys such as CORE-1
                and dedicated workflow columns.
              </p>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => setNewProjModalOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Project</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter tasks or keys..."
                      className="h-9 pl-8 pr-3 w-56 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <select
                    aria-label="Filter by priority"
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value)}
                    className="h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                  >
                    <option value="all">All priorities</option>
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                    <option value="none">No priority</option>
                  </select>

                  {projects.length > 1 && (
                    <select
                      aria-label="Filter by project"
                      value={activeProjectId ?? ''}
                      onChange={(e) =>
                        setActiveProjectId(
                          e.target.value ? Number(e.target.value) : null,
                        )
                      }
                      className="h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                    >
                      <option value="">All projects</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.key} — {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg self-start md:self-auto">
                  <button
                    type="button"
                    onClick={() => setViewMode('board')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      viewMode === 'board'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>Board</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      viewMode === 'list'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                    <span>List</span>
                  </button>
                </div>
              </div>

              {filteredTasks.length === 0 && viewMode === 'list' ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    No tasks match the current view.
                  </p>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewTaskProjectId(
                          activeProject?.id ?? projects[0]?.id ?? null,
                        );
                        setNewTaskStatusId(null);
                        setNewTaskModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Create First Task</span>
                    </button>
                  )}
                </div>
              ) : viewMode === 'board' ? (
                <KanbanBoard
                  project={activeProject}
                  allProjects={projects}
                  tasks={filteredTasks}
                  canWrite={canWrite}
                  onMoveTaskStatus={handleMoveTaskStatus}
                  onSelectTask={(t) => setSelectedTask(t)}
                  onQuickCreateInStatus={(statusId, projectId) => {
                    setNewTaskProjectId(projectId);
                    setNewTaskStatusId(statusId);
                    setNewTaskModalOpen(true);
                  }}
                />
              ) : (
                <TaskListView
                  tasks={filteredTasks}
                  allProjects={projects}
                  canWrite={canWrite}
                  onSelectTask={(t) => setSelectedTask(t)}
                  onMoveTaskStatus={handleMoveTaskStatus}
                  onChangePriority={handleChangePriority}
                />
              )}
            </>
          )}
        </main>
      </div>

      <CreateWorkspaceModal
        open={newWsModalOpen}
        onClose={() => setNewWsModalOpen(false)}
        onCreate={handleCreateWorkspace}
      />

      <CreateProjectModal
        open={newProjModalOpen}
        onClose={() => setNewProjModalOpen(false)}
        onCreate={handleCreateProject}
      />

      <CreateTaskModal
        open={newTaskModalOpen}
        projects={projects}
        members={members}
        defaultProjectId={newTaskProjectId}
        defaultStatusId={newTaskStatusId}
        onClose={() => setNewTaskModalOpen(false)}
        onCreate={handleCreateTask}
      />

      {activeWorkspaceId && (
        <TaskDetailDrawer
          workspaceId={activeWorkspaceId}
          task={selectedTask}
          project={
            selectedTask
              ? projects.find((p) => p.id === selectedTask.projectId) ?? null
              : null
          }
          sprints={sprints}
          members={members}
          canWrite={canWrite}
          onClose={() => setSelectedTask(null)}
          onTaskUpdated={(updated) => {
            setTasks((prev) =>
              prev.map((t) => (t.id === updated.id ? updated : t)),
            );
            setSelectedTask(updated);
          }}
          onTaskDeleted={(deletedId) => {
            setTasks((prev) => prev.filter((t) => t.id !== deletedId));
          }}
        />
      )}

      <CommandPalette
        open={commandOpen}
        workspaces={workspaces}
        projects={projects}
        tasks={tasks}
        onClose={() => setCommandOpen(false)}
        onSelectWorkspace={(id) => {
          setActiveWorkspaceId(id);
          setActiveProjectId(null);
          setSection('issues');
        }}
        onSelectProject={(id) => {
          setActiveProjectId(id);
          setSection('issues');
        }}
        onSelectTask={(t) => setSelectedTask(t)}
        onOpenNewTask={() => {
          setNewTaskProjectId(activeProject?.id ?? projects[0]?.id ?? null);
          setNewTaskStatusId(null);
          setNewTaskModalOpen(true);
        }}
        onOpenNewProject={() => setNewProjModalOpen(true)}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
      />
    </div>
  );
}
