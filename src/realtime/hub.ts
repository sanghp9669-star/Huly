import type { Server as HttpServer } from 'node:http';
import { eq } from 'drizzle-orm';
import { WebSocket, WebSocketServer } from 'ws';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/security.ts';
import { getWorkspaceMembership } from '../modules/workspaces/guard.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: number | null;
  userName: string;
  avatarColor: string;
  workspaceId: number | null;
  activeDocId: number | null;
}

const clients = new Set<ConnectedClient>();

async function authenticateSocketToken(
  token: string,
): Promise<{ id: number; name: string; avatarColor: string } | null> {
  if (!token) return null;

  if (token.startsWith('st_')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        avatarColor: users.avatarColor,
      })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);
    return rows[0] ?? null;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.uid) return null;
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        avatarColor: users.avatarColor,
      })
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

function broadcastPresence(workspaceId: number) {
  const onlineMap = new Map<
    number,
    { id: number; name: string; avatarColor: string; activeDocId: number | null }
  >();

  for (const client of clients) {
    if (
      client.ws.readyState === WebSocket.OPEN &&
      client.workspaceId === workspaceId &&
      client.userId !== null
    ) {
      onlineMap.set(client.userId, {
        id: client.userId,
        name: client.userName,
        avatarColor: client.avatarColor,
        activeDocId: client.activeDocId,
      });
    }
  }

  broadcastToWorkspace(workspaceId, 'presence:update', {
    onlineUsers: Array.from(onlineMap.values()),
  });
}

export function broadcastToWorkspace(
  workspaceId: number,
  type: string,
  payload: Record<string, unknown>,
  excludeUserId?: number,
) {
  const serialized = JSON.stringify({ type, workspaceId, payload });
  for (const client of clients) {
    if (
      client.ws.readyState === WebSocket.OPEN &&
      client.workspaceId === workspaceId &&
      (excludeUserId === undefined || client.userId !== excludeUserId)
    ) {
      client.ws.send(serialized);
    }
  }
}

export function sendToUserInWorkspace(
  workspaceId: number,
  userId: number,
  type: string,
  payload: Record<string, unknown>,
) {
  const serialized = JSON.stringify({ type, workspaceId, payload });
  for (const client of clients) {
    if (
      client.ws.readyState === WebSocket.OPEN &&
      client.workspaceId === workspaceId &&
      client.userId === userId
    ) {
      client.ws.send(serialized);
    }
  }
}

export function attachWebSocketHub(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = req.url || '';
    if (!url.startsWith('/ws')) {
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const client: ConnectedClient = {
      ws,
      userId: null,
      userName: '',
      avatarColor: '#2563EB',
      workspaceId: null,
      activeDocId: null,
    };
    clients.add(client);

    ws.on('message', async (raw) => {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = typeof parsed['type'] === 'string' ? parsed['type'] : '';

      if (msgType === 'auth') {
        const token =
          typeof parsed['token'] === 'string' ? parsed['token'] : '';
        const workspaceId = Number(parsed['workspaceId']);
        const user = await authenticateSocketToken(token);
        if (!user || !Number.isInteger(workspaceId) || workspaceId <= 0) {
          ws.send(JSON.stringify({ type: 'auth:error', error: 'Unauthorized' }));
          return;
        }
        const membership = await getWorkspaceMembership(workspaceId, user.id);
        if (!membership) {
          ws.send(JSON.stringify({ type: 'auth:error', error: 'Forbidden' }));
          return;
        }
        const prevWs = client.workspaceId;
        client.userId = user.id;
        client.userName = user.name;
        client.avatarColor = user.avatarColor;
        client.workspaceId = workspaceId;
        ws.send(
          JSON.stringify({
            type: 'auth:ok',
            userId: user.id,
            workspaceId,
          }),
        );
        if (prevWs && prevWs !== workspaceId) {
          broadcastPresence(prevWs);
        }
        broadcastPresence(workspaceId);
        return;
      }

      if (!client.userId || !client.workspaceId) return;

      if (msgType === 'typing') {
        const channelId = Number(parsed['channelId']);
        if (Number.isInteger(channelId) && channelId > 0) {
          broadcastToWorkspace(
            client.workspaceId,
            'typing:update',
            {
              channelId,
              userId: client.userId,
              userName: client.userName,
              isTyping: Boolean(parsed['isTyping']),
            },
            client.userId,
          );
        }
      }

      if (msgType === 'doc:focus') {
        const docId = parsed['docId'] ? Number(parsed['docId']) : null;
        client.activeDocId =
          docId && Number.isInteger(docId) ? docId : null;
        broadcastPresence(client.workspaceId);
      }

      if (msgType === 'doc:patch') {
        const docId = Number(parsed['docId']);
        const content =
          typeof parsed['content'] === 'string' ? parsed['content'] : null;
        const title =
          typeof parsed['title'] === 'string' ? parsed['title'] : null;
        if (Number.isInteger(docId) && docId > 0 && content !== null) {
          broadcastToWorkspace(
            client.workspaceId,
            'doc:patch',
            {
              docId,
              content,
              title,
              actorId: client.userId,
              actorName: client.userName,
            },
            client.userId,
          );
        }
      }
    });

    ws.on('close', () => {
      const wsId = client.workspaceId;
      clients.delete(client);
      if (wsId) {
        broadcastPresence(wsId);
      }
    });
  });

  return wss;
}
