# Strata Workspace — System Architecture & Technical Specification

## 1. System Overview
Strata Workspace is built as a **modular monolith** using TypeScript across the full stack:
- **Frontend**: React 19 + Vite + Tailwind CSS v4 + Lucide Icons
- **Backend API**: Express 4 (REST `/api/v1/*`, Zod request validation, structured error responses)
- **Database**: PostgreSQL (Cloud SQL in AI Studio / PostgreSQL 16 + pgvector in Docker) via **Drizzle ORM** (`pg.Pool` connection pooling)
- **Authentication**: Dual-mode Bearer authentication supporting Firebase Auth (Google Sign-In via `firebase-admin`) and local email/password (`scrypt` password hashing + HMAC-SHA256 signed tokens).

> **Note on AI Studio Environment**: In the AI Studio runtime, Cloud SQL provisions PostgreSQL paired with Drizzle ORM (`drizzle-orm/node-postgres`). The schema and query layer follow Drizzle's type-safe PostgreSQL APIs and structured `SQL_*` connection parameters.

## 2. Module Boundaries
```
server.ts                     # HTTP server, Express app factory, Vite/static serving, health checks
src/
  db/
    index.ts                  # pg.Pool Object Method singleton & Drizzle instance
    schema.ts                 # Normalized PostgreSQL tables, indexes, and relations
    drizzle.config.ts         # Drizzle Kit migration config
  lib/
    firebase.ts               # Client Firebase Auth SDK
    firebase-admin.ts         # Server Firebase Admin ID token verifier
    security.ts               # scrypt password hashing, HMAC token signing/verification
    slug.ts                   # Slug & project key normalization helpers
  middleware/
    auth.ts                   # Bearer token verification (Firebase ID token + local session token)
    rateLimit.ts              # In-memory sliding-window rate limiter for auth & mutations
  modules/
    auth/routes.ts            # Register, login, /me, Google user sync
    workspaces/routes.ts      # Workspace CRUD, membership & tenant access guards
    projects/routes.ts        # Project CRUD, workflow status seeding & configuration
    tasks/routes.ts           # Transactional issue numbering, task CRUD, Kanban moves, comments, activity
  routes/
    api.ts                    # Versioned /api/v1 router + /api/health
  components/                 # Modular React workspace UI (Auth, Sidebar, Kanban, List, Task Drawer, Command Palette)
```

## 3. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ ORGANIZATIONS : owns
    USERS ||--o{ WORKSPACE_MEMBERSHIPS : holds
    ORGANIZATIONS ||--o{ WORKSPACES : contains
    WORKSPACES ||--o{ WORKSPACE_MEMBERSHIPS : has
    WORKSPACES ||--o{ PROJECTS : scopes
    WORKSPACES ||--o{ TASKS : isolates
    WORKSPACES ||--o{ ACTIVITY_LOGS : records
    PROJECTS ||--o{ WORKFLOW_STATUSES : defines
    PROJECTS ||--o{ TASKS : contains
    WORKFLOW_STATUSES ||--o{ TASKS : categorizes
    USERS ||--o{ TASKS : assigned_or_reported
    TASKS ||--o{ TASK_COMMENTS : has
    TASKS ||--o{ ACTIVITY_LOGS : logs

    USERS {
        serial id PK
        text uid UK
        text email UK
        text name
        text password_hash
        text avatar_color
        timestamp created_at
    }
    WORKSPACES {
        serial id PK
        int organization_id FK
        text name
        text slug UK
        text accent_color
        int created_by FK
    }
    WORKSPACE_MEMBERSHIPS {
        serial id PK
        int workspace_id FK
        int user_id FK
        text role
    }
    PROJECTS {
        serial id PK
        int workspace_id FK
        text key
        text name
        text status
        int issue_counter
        int owner_id FK
    }
    WORKFLOW_STATUSES {
        serial id PK
        int project_id FK
        text name
        text slug
        text category
        text color
        int position
        int wip_limit
    }
    TASKS {
        serial id PK
        int workspace_id FK
        int project_id FK
        int issue_number
        text identifier
        text title
        text description
        int status_id FK
        text priority
        text issue_type
        int assignee_id FK
        int reporter_id FK
        int story_points
        text due_date
        int position
        timestamp archived_at
    }
```

## 4. Architecture Decision Records (ADRs)

### ADR-001: Modular Monolith with Versioned `/api/v1` Boundaries
- **Context**: A unified platform spans workspaces, issue tracking, docs, chat, automation, and AI. Early microservices introduce distributed transactions and operational overhead.
- **Decision**: Start as a modular monolith with isolated domain routers under `src/modules/*` and a strict PostgreSQL schema boundary.
- **Consequences**: Single deployment unit, atomic multi-table transactions (e.g., allocating `PROJ-N` keys), and straightforward extraction path later.

### ADR-002: PostgreSQL + Drizzle ORM
- **Context**: Relational integrity, strict foreign keys, transactional issue counters, and self-hostable SQL compatibility are mandatory.
- **Decision**: Use PostgreSQL with Drizzle ORM (`drizzle-orm/pg-core`) and `pg.Pool` configured via discrete `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME` parameters.
- **Consequences**: Type-safe queries, zero N+1 joins via explicit projections, and seamless compatibility with Cloud SQL and self-hosted Docker PostgreSQL.

### ADR-003: Dual-Mode Bearer Authentication & In-Memory Client Tokens
- **Context**: Users need both self-hosted email/password registration/login and Cloud SQL/AI Studio Firebase Google Sign-In. Storing auth tokens in `localStorage` increases XSS impact.
- **Decision**: Support both Firebase ID tokens (`adminAuth.verifyIdToken`) and server-signed HMAC-SHA256 Bearer tokens backed by `scrypt` password hashes. Keep custom session tokens in React memory and retrieve Firebase tokens on demand via `user.getIdToken()`.
- **Consequences**: Zero `localStorage` token exposure, works in offline/Docker environments and AI Studio Cloud SQL environments alike.

### ADR-004: Strict Server-Side Tenant Isolation
- **Context**: Multi-workspace platforms must guarantee a user in Workspace A can never read or mutate Workspace B data.
- **Decision**: Every workspace, project, and task endpoint resolves `workspaceMemberships` for `(workspaceId, req.authUser.id)` before executing any query or mutation.
- **Consequences**: Prevents cross-tenant IDOR vulnerabilities across all API endpoints.

### ADR-005: Atomic Human-Readable Issue Identifiers (`PROJ-123`)
- **Context**: Concurrent task creations must never produce duplicate issue numbers within a project.
- **Decision**: Task creation wraps an atomic `UPDATE projects SET issue_counter = issue_counter + 1 WHERE id = $1 RETURNING issue_counter, key` inside a PostgreSQL transaction before inserting into `tasks`.
- **Consequences**: Guaranteed monotonic, collision-free `KEY-N` identifiers under concurrent load.
