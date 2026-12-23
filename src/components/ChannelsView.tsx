import React, { useEffect, useRef, useState } from 'react';
import { Hash, Pin, Plus, Send, Trash2 } from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  ChannelItem,
  ChannelMessage,
  OnlineUser,
  UserProfile,
} from '../types/workspace.ts';
import { UserAvatar } from './TaskPrimitives.tsx';

interface ChannelsViewProps {
  workspaceId: number;
  currentUser: UserProfile;
  channels: ChannelItem[];
  onlineUsers: OnlineUser[];
  socketConnected: boolean;
  canWrite: boolean;
  incomingMessageEvent: {
    type: 'created' | 'updated' | 'deleted';
    channelId: number;
    message?: ChannelMessage;
    messageId?: number;
  } | null;
  typingUsers: Array<{ channelId: number; userId: number; userName: string }>;
  onRefreshChannels: () => Promise<void>;
  onEmitTyping: (channelId: number, isTyping: boolean) => void;
}

export function ChannelsView({
  workspaceId,
  currentUser,
  channels,
  onlineUsers,
  socketConnected,
  canWrite,
  incomingMessageEvent,
  typingUsers,
  onRefreshChannels,
  onEmitTyping,
}: ChannelsViewProps) {
  const [activeChannelId, setActiveChannelId] = useState<number | null>(
    channels[0]?.id ?? null,
  );
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [body, setBody] = useState('');
  const [newChannelName, setNewChannelName] = useState('');
  const [sending, setSending] = useState(false);
  const typingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!activeChannelId && channels[0]) {
      setActiveChannelId(channels[0].id);
    }
  }, [channels, activeChannelId]);

  useEffect(() => {
    if (!activeChannelId) return;
    let active = true;
    api
      .listMessages(workspaceId, activeChannelId)
      .then((res) => {
        if (active) setMessages(res.messages);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [workspaceId, activeChannelId]);

  useEffect(() => {
    if (!incomingMessageEvent || incomingMessageEvent.channelId !== activeChannelId) {
      return;
    }
    if (incomingMessageEvent.type === 'created' && incomingMessageEvent.message) {
      const incoming = incomingMessageEvent.message;
      // Idempotent insert check (prevents duplicate broadcasts)
      setMessages((prev) =>
        prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
      );
    } else if (
      incomingMessageEvent.type === 'updated' &&
      incomingMessageEvent.message
    ) {
      const updated = incomingMessageEvent.message;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === updated.id
            ? { ...m, body: updated.body, isPinned: updated.isPinned }
            : m,
        ),
      );
    } else if (
      incomingMessageEvent.type === 'deleted' &&
      incomingMessageEvent.messageId
    ) {
      setMessages((prev) =>
        prev.filter((m) => m.id !== incomingMessageEvent.messageId),
      );
    }
  }, [incomingMessageEvent, activeChannelId]);

  async function handleCreateChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!newChannelName.trim()) return;
    const res = await api.createChannel(workspaceId, {
      name: newChannelName.trim(),
    });
    setNewChannelName('');
    await onRefreshChannels();
    setActiveChannelId(res.channel.id);
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChannelId || !body.trim() || sending) return;
    setSending(true);
    try {
      const res = await api.sendMessage(workspaceId, activeChannelId, {
        body: body.trim(),
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
      );
      setBody('');
      onEmitTyping(activeChannelId, false);
    } finally {
      setSending(false);
    }
  }

  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? null;
  const activeTyping = typingUsers.filter(
    (t) => t.channelId === activeChannelId && t.userId !== currentUser.id,
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-6xl">
      <aside className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-5 self-start">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Channels
            </h1>
            <span className="text-[11px] font-mono text-slate-400">
              {socketConnected ? 'Live' : 'Syncing'}
            </span>
          </div>

          {canWrite && (
            <form onSubmit={handleCreateChannel} className="flex gap-1.5">
              <input
                type="text"
                required
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                placeholder="new-channel"
                className="flex-1 h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="h-8 px-2.5 text-xs rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                aria-label="Create channel"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          <div className="space-y-1 pt-2">
            {channels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveChannelId(ch.id)}
                className={`w-full px-2.5 py-2 text-left text-xs rounded-lg flex items-center gap-2 ${
                  activeChannelId === ch.id
                    ? 'bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <Hash className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{ch.slug}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Online now ({onlineUsers.length})
          </div>
          <ul className="space-y-1.5">
            {onlineUsers.map((u) => (
              <li
                key={u.id}
                className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300"
              >
                <UserAvatar name={u.name} color={u.avatarColor} size="xs" />
                <span className="truncate">{u.name}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <section className="lg:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col h-[620px]">
        {activeChannel ? (
          <>
            <header className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Hash className="h-4 w-4 text-slate-400" />
                  <span>{activeChannel.slug}</span>
                </h2>
                {activeChannel.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeChannel.description}
                  </p>
                )}
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {messages.length} messages
              </span>
            </header>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {messages.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-12">
                  No messages in #{activeChannel.slug} yet. Say hello or mention teammates with @name.
                </p>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`group flex items-start justify-between gap-3 p-2.5 rounded-lg ${
                      msg.isPinned
                        ? 'bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <UserAvatar
                        name={msg.authorName || 'Member'}
                        color={msg.authorAvatarColor}
                        size="sm"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {msg.authorName || 'Member'}
                          </span>
                          <span className="font-mono tabular-nums text-slate-400">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {msg.isPinned && (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                              · Pinned
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                          {msg.body}
                        </p>
                      </div>
                    </div>

                    {canWrite && (
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            api.updateMessage(workspaceId, msg.id, {
                              isPinned: !msg.isPinned,
                            })
                          }
                          className="p-1.5 rounded-md text-slate-400 hover:text-amber-600"
                          title={msg.isPinned ? 'Unpin' : 'Pin message'}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        {msg.authorId === currentUser.id && (
                          <button
                            type="button"
                            onClick={() => api.deleteMessage(workspaceId, msg.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600"
                            title="Delete message"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {activeTyping.length > 0 && (
              <div className="px-5 pb-1 text-xs text-slate-500 dark:text-slate-400">
                {activeTyping.map((t) => t.userName).join(', ')} typing...
              </div>
            )}

            {canWrite && (
              <form
                onSubmit={handleSendMessage}
                className="p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2"
              >
                <input
                  type="text"
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                    if (activeChannelId) {
                      onEmitTyping(activeChannelId, true);
                      if (typingTimerRef.current) {
                        window.clearTimeout(typingTimerRef.current);
                      }
                      typingTimerRef.current = window.setTimeout(() => {
                        onEmitTyping(activeChannelId, false);
                      }, 1500);
                    }
                  }}
                  placeholder={`Message #${activeChannel.slug} (use @name to notify)...`}
                  className="flex-1 h-10 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={sending || !body.trim()}
                  className="h-10 px-4 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </form>
            )}
          </>
        ) : null}
      </section>
    </div>
  );
}
