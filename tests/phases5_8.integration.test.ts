import 'dotenv/config';
import { inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';
import { db, pool } from '../src/db/index.ts';
import { users, workspaces } from '../src/db/schema.ts';

const app = createApp();
const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;

const createdUserIds: number[] = [];
const createdWorkspaceIds: number[] = [];

describe('Phases 5-8 Integration: Sprints, Docs, Channels, Automations (PostgreSQL)', () => {
  let tokenA = '';
  let tokenB = '';
  let workspaceId = 0;
  let projectId = 0;
  let taskId = 0;
  let doneStatusId = 0;
  let generalChannelId = 0;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Lead',
      email: `alice.p58.${suffix}@strata.test`,
      password: 'Password123!',
    });
    tokenA = regA.body.token;
    createdUserIds.push(regA.body.user.id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      name: 'Bob Outsider',
      email: `bob.p58.${suffix}@strata.test`,
      password: 'Password123!',
    });
    tokenB = regB.body.token;
    createdUserIds.push(regB.body.user.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: `Agile WS ${suffix}` });
    workspaceId = wsRes.body.workspace.id;
    createdWorkspaceIds.push(workspaceId);

    const projRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Backend Core', key: 'CORE' });
    projectId = projRes.body.project.id;
    doneStatusId = projRes.body.project.statuses.find(
      (s: { slug: string }) => s.slug === 'done',
    ).id;

    const taskRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Design sprint engine',
        priority: 'high',
        storyPoints: 5,
      });
    taskId = taskRes.body.task.id;
  });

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

  it('manages Agile sprints, story point metrics, and milestones', async () => {
    const sprintRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/sprints`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Sprint 1',
        goal: 'Deliver core architecture',
        capacityPoints: 20,
      });
    expect(sprintRes.status).toBe(201);
    const sprintId = sprintRes.body.sprint.id;

    // Assign task to sprint and complete it
    await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ sprintId, statusId: doneStatusId });

    // Start sprint
    const startRes = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/sprints/${sprintId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'active' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.sprint.status).toBe('active');

    const listSprints = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/sprints`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listSprints.status).toBe(200);
    expect(listSprints.body.sprints[0].totalPoints).toBe(5);
    expect(listSprints.body.sprints[0].completedPoints).toBe(5);

    // Create and complete milestone
    const msRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/milestones`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Release v1.0', dueDate: '2027-01-15' });
    expect(msRes.status).toBe(201);

    const msPatch = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/milestones/${msRes.body.milestone.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'completed' });
    expect(msPatch.status).toBe(200);
    expect(msPatch.body.milestone.status).toBe('completed');
  });

  it('creates documents with version history, restore, linked tasks, and backlinks', async () => {
    const doc1 = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/documents`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Architecture Spec',
        content: 'Initial spec referencing [[CORE-1]].',
      });
    expect(doc1.status).toBe(201);
    const doc1Id = doc1.body.document.id;

    // Create child doc referencing [[Architecture Spec]]
    const doc2 = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/documents`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'API Notes',
        parentId: doc1Id,
        content: 'See [[Architecture Spec]] for background.',
      });
    expect(doc2.status).toBe(201);

    // Update doc1 and save v2 snapshot
    await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/documents/${doc1Id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        content: 'Updated v2 content',
        saveVersion: true,
      });

    const detail = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/documents/${doc1Id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(detail.status).toBe(200);
    expect(detail.body.versions.length).toBe(2);
    expect(detail.body.backlinks.some((b: { id: number }) => b.id === doc2.body.document.id)).toBe(true);

    // Restore v1
    const v1 = detail.body.versions.find(
      (v: { versionNumber: number }) => v.versionNumber === 1,
    );
    const restoreRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/documents/${doc1Id}/restore/${v1.id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.document.content).toContain('CORE-1');
  });

  it('provisions channels, sends messages, pins, and enforces tenant isolation', async () => {
    const chList = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/channels`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(chList.status).toBe(200);
    expect(chList.body.channels.length).toBeGreaterThanOrEqual(2);
    generalChannelId = chList.body.channels[0].id;

    const msgRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/channels/${generalChannelId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ body: 'Sprint kickoff ready.' });
    expect(msgRes.status).toBe(201);

    const pinRes = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/messages/${msgRes.body.message.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ isPinned: true });
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.message.isPinned).toBe(true);

    // Cross-tenant isolation check
    const forbiddenChannels = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/channels`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(forbiddenChannels.status).toBe(403);
  });

  it('executes TRIGGER -> CONDITIONS -> ACTIONS automations on task creation', async () => {
    const ruleRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/automations`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Post urgent tasks to #general',
        projectId,
        triggerType: 'task.created',
        conditions: { priority: 'urgent' },
        actionType: 'post_channel_message',
        actionParams: { channelId: generalChannelId },
      });
    expect(ruleRes.status).toBe(201);

    // Trigger matching urgent task
    await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Production TLS rotation alert',
        priority: 'urgent',
        issueType: 'bug',
      });

    // Trigger non-matching low task
    await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Tidy README spacing',
        priority: 'low',
        issueType: 'task',
      });

    const autoList = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/automations`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(autoList.status).toBe(200);
    expect(
      autoList.body.executions.some(
        (e: { status: string }) => e.status === 'succeeded',
      ),
    ).toBe(true);
    expect(
      autoList.body.executions.some(
        (e: { status: string }) => e.status === 'skipped',
      ),
    ).toBe(true);

    // Verify channel received the automated message
    const msgs = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/channels/${generalChannelId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(
      msgs.body.messages.some((m: { body: string }) =>
        m.body.includes('Production TLS rotation alert'),
      ),
    ).toBe(true);
  });
});
