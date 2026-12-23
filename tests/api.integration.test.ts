import 'dotenv/config';
import { inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';
import { db, pool } from '../src/db/index.ts';
import { users, workspaces } from '../src/db/schema.ts';

const app = createApp();
const runSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;

const createdUserIds: number[] = [];
const createdWorkspaceIds: number[] = [];

describe('Strata Vertical Slice API & Tenant Isolation (PostgreSQL)', () => {
  let tokenA = '';
  let tokenB = '';
  let workspaceId = 0;
  let projectId = 0;
  let inProgressStatusId = 0;
  let task1Id = 0;

  afterAll(async () => {
    if (createdWorkspaceIds.length > 0) {
      await db
        .delete(workspaces)
        .where(inArray(workspaces.id, createdWorkspaceIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await pool.end();
  });

  it('returns healthy status from /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('registers User A and User B and prevents duplicate emails', async () => {
    const emailA = `alice.${runSuffix}@strata.test`;
    const emailB = `bob.${runSuffix}@strata.test`;

    const regA = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Engineer',
      email: emailA,
      password: 'Password123!',
    });
    expect(regA.status).toBe(201);
    expect(regA.body.token).toMatch(/^st_/);
    tokenA = regA.body.token;
    createdUserIds.push(regA.body.user.id);

    const dupA = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Duplicate',
      email: emailA,
      password: 'Password123!',
    });
    expect(dupA.status).toBe(409);

    const regB = await request(app).post('/api/v1/auth/register').send({
      name: 'Bob External',
      email: emailB,
      password: 'Password123!',
    });
    expect(regB.status).toBe(201);
    tokenB = regB.body.token;
    createdUserIds.push(regB.body.user.id);
  });

  it('authenticates via login and rejects invalid passwords or missing tokens', async () => {
    const emailA = `alice.${runSuffix}@strata.test`;
    const loginOk = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password: 'Password123!',
    });
    expect(loginOk.status).toBe(200);
    expect(loginOk.body.user.email).toBe(emailA);

    const loginBad = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password: 'WrongPassword!',
    });
    expect(loginBad.status).toBe(401);

    const unauth = await request(app).get('/api/v1/workspaces');
    expect(unauth.status).toBe(401);
  });

  it('creates a workspace and enforces strict tenant isolation', async () => {
    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: `Test Workspace ${runSuffix}`,
        description: 'Integration test tenant',
      });

    expect(wsRes.status).toBe(201);
    workspaceId = wsRes.body.workspace.id;
    createdWorkspaceIds.push(workspaceId);

    const listA = await request(app)
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listA.status).toBe(200);
    expect(listA.body.workspaces.some((w: { id: number }) => w.id === workspaceId)).toBe(true);

    const forbiddenB = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(forbiddenB.status).toBe(403);
  });

  it('creates a project with default workflow statuses', async () => {
    const projRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Core Platform',
        key: 'CORE',
        description: 'Platform infrastructure',
      });

    expect(projRes.status).toBe(201);
    projectId = projRes.body.project.id;
    expect(projRes.body.project.key).toBe('CORE');
    expect(projRes.body.project.statuses).toHaveLength(5);

    const inProgress = projRes.body.project.statuses.find(
      (s: { slug: string }) => s.slug === 'in-progress',
    );
    expect(inProgress).toBeDefined();
    inProgressStatusId = inProgress.id;
  });

  it('creates tasks with sequential human-readable keys, updates Kanban status, comments, and deletes', async () => {
    const t1 = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Implement PostgreSQL pooling',
        priority: 'high',
        issueType: 'feature',
        storyPoints: 5,
      });

    expect(t1.status).toBe(201);
    expect(t1.body.task.identifier).toBe('CORE-1');
    task1Id = t1.body.task.id;

    const t2 = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Verify tenant access checks',
        priority: 'urgent',
        issueType: 'bug',
      });

    expect(t2.status).toBe(201);
    expect(t2.body.task.identifier).toBe('CORE-2');

    // User B cannot access tasks in User A's workspace
    const crossTenantTasks = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/tasks`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossTenantTasks.status).toBe(403);

    // Move CORE-1 to In Progress (Kanban status update)
    const patchRes = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/tasks/${task1Id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        statusId: inProgressStatusId,
        title: 'Implement PostgreSQL connection pooling',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.task.statusId).toBe(inProgressStatusId);
    expect(patchRes.body.task.statusSlug).toBe('in-progress');
    expect(patchRes.body.task.title).toBe(
      'Implement PostgreSQL connection pooling',
    );

    // Add comment & retrieve detail
    const commentRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/tasks/${task1Id}/comments`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ body: 'Verified connection pool parameters.' });
    expect(commentRes.status).toBe(201);

    const detailRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/tasks/${task1Id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.comments).toHaveLength(1);

    // Delete task CORE-1
    const delRes = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/tasks/${task1Id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.identifier).toBe('CORE-1');
  });
});
