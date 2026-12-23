# Strata Workspace — Product Requirements Document (PRD)

## 1. Product Vision
Strata Workspace is an open-source, self-hostable, multi-tenant project management and engineering collaboration platform designed to unify issue tracking, customizable workflows, synchronized project views (Kanban, List, Table, Calendar, Timeline, Sprint Board), Agile planning, collaborative documentation, real-time team communication, automation rules, and permission-aware AI assistance inside a single fast interface.

## 2. Target Users & Personas
- **Software Engineering Teams**: Issue tracking with human-readable identifiers (`CORE-101`), workflow state transitions, GitHub/GitLab PR linking, and keyboard-first triage.
- **Product & Project Managers**: Multi-project roadmaps, milestones, sprint capacity planning, burndown/velocity reporting, and customizable views.
- **QA & DevOps Engineers**: Bug triage workflows, reproducible test checklists, release milestones, audit trails, and webhook/automation pipelines.
- **Enterprise & Business Operations**: Multi-organization/workspace tenant isolation, role-based access control (RBAC), audit logs, and self-hosted Docker/Kubernetes deployment.

## 3. Architectural Principles
- **Modular Monolith First**: Clean domain modules (`auth`, `workspaces`, `projects`, `workflows`, `issues`, `agile`, `documents`, `communication`, `automation`, `ai`, `plugins`, `analytics`) backed by a single normalized PostgreSQL database.
- **Strict Tenant Isolation**: Every workspace resource is scoped by `workspaceId` and verified on the server against authenticated `workspaceMemberships`.
- **Transactional Integrity**: Human-readable issue keys (`KEY-N`) are allocated atomically inside PostgreSQL transactions using `projects.issue_counter`.
- **Synchronized Data Model**: Kanban, List, Table, and Backlog views operate over the same canonical `tasks` and `workflow_statuses` tables.

## 4. Phased Delivery Roadmap

### Phase 1–4 (Vertical Slice — Implemented Now)
- **Authentication**: User registration, password login (`scrypt` + HMAC Bearer tokens), and Google Sign-In (Firebase Auth) with unified server-side user records.
- **Multi-Workspace Core**: Create and switch workspaces, manage workspace members and roles (`owner`, `admin`, `member`, `viewer`), light/dark themes, keyboard command palette (`Cmd/Ctrl + K`).
- **Projects & Configurable Workflows**: Create projects with unique uppercase keys (`CORE`, `API`, `WEB`), project colors, descriptions, and default ordered workflow statuses (`Backlog`, `Todo`, `In Progress`, `In Review`, `Done`).
- **Tasks & Views**:
  - Create, edit, update status, filter, search, and archive tasks.
  - Transactional human-readable task keys (`PROJ-1`, `PROJ-2`).
  - Priority levels (`urgent`, `high`, `medium`, `low`, `none`), issue types (`task`, `bug`, `feature`, `improvement`), assignees, story points, due dates, comments, and activity history.
  - Synchronized **Kanban Board** (with drag-and-drop & quick status actions) and **List View** (high-density tabular layout).

### Phase 5: Agile Management
- Sprints, sprint backlog, story point capacity, sprint burndown/burnup, velocity charts, WIP limits, cycle time & lead time analytics.

### Phase 6: Document Management
- Hierarchical wiki/knowledge base with TipTap rich-text editing, Yjs real-time collaboration, version history, backlinks, and embedded task cards.

### Phase 7: Team Communication
- Real-time WebSocket channels, project channels, direct messages, threaded replies, reactions, presence, and notification center.

### Phase 8: Integrations & Automation Engine
- Event-driven `TRIGGER -> CONDITIONS -> ACTIONS` rule engine with loop prevention, retries, and connectors for GitHub, GitLab, Slack, Discord, and webhooks.

### Phase 9: AI Assistant
- Optional multi-provider AI assistant (Gemini, OpenAI-compatible, Anthropic, Ollama) respecting workspace RBAC and requiring explicit approval before mutations.

### Phase 10–11: Customization, Plugins, Hardening & Scale
- Custom fields (`text`, `number`, `dropdown`, `formula`, `relation`), sandboxed plugin manifest API, CSV/PDF exports, OpenTelemetry metrics, and Kubernetes Helm charts.
