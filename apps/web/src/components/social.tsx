'use client';
import { AnimatePresence, motion } from 'motion/react';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { cue, buzz } from '@/lib/feedback';
import { emitAck, getSocket } from '@/lib/socket';
import { MODE_INFO, type ChatEvent, type RoomInvite } from '@/lib/types';
import { Avatar } from './Avatar';
import { useAuth, useToast } from './providers';

interface SocialState {
  /** unread messages over all chats */
  unread: number;
  refreshUnread: () => void;
  /** the chat currently on screen: its messages do not count as unread */
  setActiveChat: (id: string | null) => void;
}

const SocialCtx = createContext<SocialState>({ unread: 0, refreshUnread: () => undefined, setActiveChat: () => undefined });
export const useSocial = () => useContext(SocialCtx);

type Notice =
  | { id: string; type: 'invite'; invite: RoomInvite }
  | { id: string; type: 'friend'; from: { id: string; displayName: string; avatar: string } }
  | { id: string; type: 'message'; avatar: string; title: string; text: string; href: string };

/** Live social layer: unread badge, room invites and message previews, wherever the user is in the app. */
export function SocialProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [unread, setUnread] = useState(0);
  const [notices, setNotices] = useState<Notice[]>([]);
  const active = useRef<string | null>(null);
  const names = useRef(new Map<string, { displayName: string; avatar: string }>());
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  const toast = useToast();

  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshUnread = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      api<{ unread: number }>('/chats/unread')
        .then((r) => setUnread(r.unread))
        .catch(() => undefined);
    }, 150);
  }, []);

  const dismiss = useCallback((id: string) => setNotices((s) => s.filter((n) => n.id !== id)), []);
  const show = useCallback(
    (n: Notice, ms: number) => {
      setNotices((s) => [...s.filter((x) => x.id !== n.id).slice(-2), n]);
      setTimeout(() => dismiss(n.id), ms);
    },
    [dismiss],
  );

  useEffect(() => {
    if (!me) return;
    const s = getSocket();
    const onConnect = () => refreshUnread();
    const onMessage = async (e: ChatEvent) => {
      if (e.message.senderId === me.id) return;
      if (active.current === e.conversationId) return;
      setUnread((u) => u + 1);
      // A preview card for private messages, unless the user is already looking at chats
      if (e.kind !== 'DIRECT' || pathRef.current.startsWith('/chats')) return;
      let sender = names.current.get(e.message.senderId);
      if (!sender) {
        const d = await api<{ members: { id: string; displayName: string; avatar: string }[] }>(`/chats/${e.conversationId}`).catch(() => null);
        for (const m of d?.members ?? []) names.current.set(m.id, m);
        sender = names.current.get(e.message.senderId);
      }
      cue('tick');
      show({ id: `m-${e.conversationId}`, type: 'message', avatar: sender?.avatar ?? '', title: sender?.displayName ?? 'پیام جدید', text: e.message.body, href: `/chats/${e.conversationId}` }, 5000);
    };
    const onRead = (e: { userId: string }) => e.userId === me.id && refreshUnread();
    const onInvite = (inv: RoomInvite) => {
      cue('go');
      buzz([30, 60, 30]);
      show({ id: `i-${inv.roomId}`, type: 'invite', invite: inv }, 25000);
    };
    const onFriend = (e: { user: { displayName: string } }) => toast(`${e.user.displayName} حالا دوست شماست 🤝`, 'success');
    const onRequest = (e: { from: { id: string; displayName: string; avatar: string } }) => {
      cue('tick');
      buzz(30);
      show({ id: `f-${e.from.id}`, type: 'friend', from: e.from }, 30000);
    };
    s.on('friend:request', onRequest);
    s.on('connect', onConnect);
    s.on('chat:message', onMessage);
    s.on('chat:read', onRead);
    s.on('room:invite', onInvite);
    s.on('friend:added', onFriend);
    refreshUnread();
    return () => {
      s.off('connect', onConnect);
      s.off('chat:message', onMessage);
      s.off('chat:read', onRead);
      s.off('room:invite', onInvite);
      s.off('friend:added', onFriend);
      s.off('friend:request', onRequest);
    };
  }, [me, refreshUnread, show, toast]);

  const setActiveChat = useCallback((id: string | null) => {
    active.current = id;
  }, []);

  async function acceptInvite(n: Extract<Notice, { type: 'invite' }>) {
    dismiss(n.id);
    try {
      await emitAck('room:join', { roomId: n.invite.roomId });
      router.push(`/room/${n.invite.roomId}`);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  async function answerFriend(n: Extract<Notice, { type: 'friend' }>, accept: boolean) {
    dismiss(n.id);
    try {
      await api(`/friends/requests/${n.from.id}/${accept ? 'accept' : 'decline'}`, { method: 'POST' });
      if (accept) toast(`${n.from.displayName} به دوستانت اضافه شد 🤝`, 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  const value = useMemo(() => ({ unread, refreshUnread, setActiveChat }), [unread, refreshUnread, setActiveChat]);

  return (
    <SocialCtx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[95] mx-auto flex max-w-md flex-col gap-2 px-3">
        <AnimatePresence>
          {notices.map((n) => (
            <motion.div
              key={n.id}
              layout
              initial={{ opacity: 0, y: -40, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -30, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              onDragEnd={(_, i) => i.offset.y < -30 && dismiss(n.id)}
              className="pointer-events-auto rounded-3xl bg-white p-3 text-slate-800 shadow-card"
              data-notice={n.type}
            >
              {n.type === 'friend' ? (
                <div className="flex items-center gap-3">
                  <Avatar avatar={n.from.avatar} size={44} ring="accent" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold">درخواست دوستی 👋</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{n.from.displayName} می‌خواهد با تو دوست شود</p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button onClick={() => answerFriend(n, true)} className="btn-primary px-4 py-2 text-sm" data-friend-accept>قبول</button>
                    <button onClick={() => answerFriend(n, false)} className="text-xs font-bold text-slate-400" data-friend-decline>رد</button>
                  </div>
                </div>
              ) : n.type === 'invite' ? (
                <div className="flex items-center gap-3">
                  <Avatar avatar={n.invite.from.avatar} size={44} ring="accent" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold">{n.invite.from.displayName} دعوتت کرد! 🎮</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      «{n.invite.roomName}» · <span className="de">{n.invite.level}</span> · {MODE_INFO[n.invite.mode].label}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button onClick={() => acceptInvite(n)} className="btn-primary px-4 py-2 text-sm">بزن بریم</button>
                    <button onClick={() => dismiss(n.id)} className="text-xs font-bold text-slate-400">بعداً</button>
                  </div>
                </div>
              ) : (
                <button
                  className="flex w-full items-center gap-3 text-right"
                  onClick={() => {
                    dismiss(n.id);
                    router.push(n.href);
                  }}
                >
                  {n.avatar ? <Avatar avatar={n.avatar} size={40} /> : <span className="size-10 rounded-full bg-brand-50" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold">{n.title}</p>
                    <p className="truncate text-sm text-slate-500" dir="auto">{n.text}</p>
                  </div>
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </SocialCtx.Provider>
  );
}
