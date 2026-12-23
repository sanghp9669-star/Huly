import { useCallback, useEffect, useRef, useState } from 'react';
import type { OnlineUser } from '../types/workspace.ts';
import { resolveBearerToken } from './api.ts';

export interface WorkspaceSocketEvent {
  type: string;
  workspaceId: number;
  payload: Record<string, unknown>;
}

export function useWorkspaceSocket(
  workspaceId: number | null,
  enabled: boolean,
  onEvent: (event: WorkspaceSocketEvent) => void,
) {
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!workspaceId || !enabled) {
      setConnected(false);
      setOnlineUsers([]);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    async function connect() {
      if (cancelled || !workspaceId) return;
      const token = await resolveBearerToken();
      if (!token || cancelled) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        ws.send(JSON.stringify({ type: 'auth', token, workspaceId }));
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data as string) as WorkspaceSocketEvent;
          if (data.type === 'auth:ok') {
            setConnected(true);
            return;
          }
          if (data.type === 'presence:update') {
            const usersList = Array.isArray(data.payload['onlineUsers'])
              ? (data.payload['onlineUsers'] as OnlineUser[])
              : [];
            setOnlineUsers(usersList);
            return;
          }
          onEventRef.current(data);
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        setConnected(false);
        wsRef.current = null;
        if (!cancelled) {
          const delay = Math.min(10000, 800 * Math.pow(1.6, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        }
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setConnected(false);
    };
  }, [workspaceId, enabled]);

  const sendSocketMessage = useCallback(
    (payload: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    },
    [],
  );

  return { connected, onlineUsers, sendSocketMessage };
}
