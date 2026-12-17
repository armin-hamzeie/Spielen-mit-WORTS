'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSocial } from '@/components/social';
import { api, errMsg } from './api';
import { emitAck, getSocket } from './socket';
import type { ChatDetail, ChatEvent, ChatMessage } from './types';

const newClientId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

function merge(list: ChatMessage[], incoming: ChatMessage[]) {
  const out = [...list];
  for (const m of incoming) {
    const i = out.findIndex((x) => x.id === m.id || (!!m.clientId && x.clientId === m.clientId));
    if (i >= 0) out[i] = m;
    else out.push(m);
  }
  // confirmed messages by id; pending ones stay at the end in send order
  return out.sort((a, b) => (a.pending || a.failed ? 1 : 0) - (b.pending || b.failed ? 1 : 0) || (a.id > 0 && b.id > 0 ? a.id - b.id : 0));
}

/**
 * One chat, live: loads the latest page, merges socket events, fills gaps after a reconnect,
 * sends optimistically (with a client id so a retry never duplicates) and marks messages read.
 * Pass either a conversation id or a room id.
 */
export function useChat(ref: { conversationId?: string; roomId?: string }, meId: string | undefined, opts: { visible?: boolean } = {}) {
  const visible = opts.visible ?? true;
  const [detail, setDetail] = useState<ChatDetail | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [unseen, setUnseen] = useState(0);
  const { setActiveChat, refreshUnread } = useSocial();
  const convId = detail?.id ?? ref.conversationId ?? null;
  const msgsRef = useRef(messages);
  useEffect(() => {
    msgsRef.current = messages;
  }, [messages]);

  const load = useCallback(async () => {
    try {
      const d = ref.conversationId
        ? await api<ChatDetail>(`/chats/${ref.conversationId}`)
        : await api<ChatDetail | null>(`/chats/room/${ref.roomId}`);
      if (!d) return setError('گفتگوی این اتاق هنوز ساخته نشده');
      setDetail(d);
      setHasMore(d.hasMore);
      setMessages((cur) => merge(cur.filter((m) => m.pending || m.failed), d.messages));
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [ref.conversationId, ref.roomId]);

  useEffect(() => {
    // first load from the server
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const resend = useCallback(
    async (m: ChatMessage) => {
      if (!convId) return;
      setMessages((cur) => cur.map((x) => (x.clientId === m.clientId ? { ...x, pending: true, failed: false } : x)));
      try {
        const saved = await emitAck<ChatMessage>('chat:send', { conversationId: convId, body: m.body, clientId: m.clientId }, 10000);
        setMessages((cur) => merge(cur, [saved]));
      } catch (e) {
        setMessages((cur) => cur.map((x) => (x.clientId === m.clientId ? { ...x, pending: false, failed: true } : x)));
        throw e;
      }
    },
    [convId],
  );

  // live events
  useEffect(() => {
    if (!convId) return;
    const s = getSocket();
    const onMessage = (e: ChatEvent) => {
      if (e.conversationId !== convId) return;
      setMessages((cur) => merge(cur, [e.message]));
      setTyping((t) => {
        if (!(e.message.senderId in t)) return t;
        const n = { ...t };
        delete n[e.message.senderId];
        return n;
      });
      if (e.message.senderId !== meId && !visible) setUnseen((u) => u + 1);
    };
    const onUpdate = (e: { conversationId: string; message: ChatMessage }) => {
      if (e.conversationId === convId) setMessages((cur) => merge(cur, [e.message]));
    };
    const onRead = (e: { conversationId: string; userId: string; lastReadId: number }) => {
      if (e.conversationId !== convId) return;
      setDetail((d) => (d ? { ...d, members: d.members.map((m) => (m.id === e.userId ? { ...m, lastReadId: Math.max(m.lastReadId, e.lastReadId) } : m)) } : d));
    };
    const onTyping = (e: { conversationId: string; userId: string }) => {
      if (e.conversationId === convId) setTyping((t) => ({ ...t, [e.userId]: Date.now() }));
    };
    // after a reconnect, fetch whatever arrived meanwhile and resend what was pending
    const onConnect = async () => {
      const last = msgsRef.current.filter((m) => m.id > 0).at(-1)?.id ?? 0;
      const r = await api<{ messages: ChatMessage[] }>(`/chats/${convId}/messages?after=${last}`).catch(() => null);
      if (r?.messages.length) setMessages((cur) => merge(cur, r.messages));
      for (const m of msgsRef.current.filter((x) => x.pending)) void resend(m);
    };
    const onRemoved = (e: { conversationId: string }) => e.conversationId === convId && setError('این گفتگو توسط مدیر حذف شد');
    s.on('chat:removed', onRemoved);
    s.on('admin:chat-removed', onRemoved);
    s.on('chat:message', onMessage);
    s.on('chat:update', onUpdate);
    // the admin watches chats they are not a member of
    s.on('admin:chat', onMessage);
    s.on('admin:chat-update', onUpdate);
    s.on('chat:read', onRead);
    s.on('chat:typing', onTyping);
    s.on('connect', onConnect);
    return () => {
      s.off('chat:removed', onRemoved);
      s.off('admin:chat-removed', onRemoved);
      s.off('chat:message', onMessage);
      s.off('chat:update', onUpdate);
      s.off('admin:chat', onMessage);
      s.off('admin:chat-update', onUpdate);
      s.off('chat:read', onRead);
      s.off('chat:typing', onTyping);
      s.off('connect', onConnect);
    };
  }, [convId, meId, visible, resend]);

  // typing indicators fade after a few seconds
  useEffect(() => {
    if (!Object.keys(typing).length) return;
    const t = setInterval(() => {
      setTyping((cur) => {
        const n = Object.fromEntries(Object.entries(cur).filter(([, at]) => Date.now() - at < 3500));
        return Object.keys(n).length === Object.keys(cur).length ? cur : n;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [typing]);

  // this chat is on screen: its messages are not "unread" elsewhere, and get marked read
  const lastId = messages.filter((m) => m.id > 0).at(-1)?.id ?? 0;
  const isMember = !!detail?.isMember;
  useEffect(() => {
    if (!convId || !visible) return;
    setActiveChat(convId);
    return () => setActiveChat(null);
  }, [convId, visible, setActiveChat]);
  const sentRead = useRef(0);
  useEffect(() => {
    if (!convId || !visible || !isMember || !lastId) return;
    const mark = () => {
      if (document.visibilityState !== 'visible' || sentRead.current >= lastId) return;
      sentRead.current = lastId;
      emitAck('chat:read', { conversationId: convId, messageId: lastId })
        .then(() => refreshUnread())
        .catch(() => (sentRead.current = 0));
    };
    mark();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUnseen(0);
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [convId, visible, isMember, lastId, refreshUnread]);

  const send = useCallback(
    async (body: string) => {
      const text = body.trim();
      if (!text || !convId || !meId) return;
      const m: ChatMessage = { id: -Date.now(), conversationId: convId, senderId: meId, body: text, deleted: false, clientId: newClientId(), createdAt: new Date().toISOString(), pending: true };
      setMessages((cur) => [...cur, m]);
      await resend(m);
    },
    [convId, meId, resend],
  );

  const lastTyping = useRef(0);
  const notifyTyping = useCallback(() => {
    if (!convId || Date.now() - lastTyping.current < 2500) return;
    lastTyping.current = Date.now();
    emitAck('chat:typing', { conversationId: convId }).catch(() => undefined);
  }, [convId]);

  const loadOlder = useCallback(async () => {
    const first = msgsRef.current.find((m) => m.id > 0)?.id;
    if (!convId || !first) return;
    const r = await api<{ messages: ChatMessage[]; hasMore: boolean }>(`/chats/${convId}/messages?before=${first}`);
    setMessages((cur) => merge(cur, r.messages));
    setHasMore(r.hasMore);
  }, [convId]);

  return { detail, messages, hasMore, error, typing: Object.keys(typing), unseen, send, resend, notifyTyping, loadOlder, reload: load };
}
