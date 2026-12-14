'use client';
import { motion } from 'motion/react';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { IBack } from '@/components/Icons';
import { useAuth } from '@/components/providers';
import { Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fa } from '@/lib/fa';
import { getSocket } from '@/lib/socket';
import type { ChatDetail } from '@/lib/types';

export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const router = useRouter();
  const [head, setHead] = useState<ChatDetail | null>(null);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    if (!me) return;
    api<ChatDetail>(`/chats/${id}`).then(setHead).catch(() => undefined);
    const s = getSocket();
    let t: ReturnType<typeof setTimeout>;
    const onTyping = (e: { conversationId: string }) => {
      if (e.conversationId !== id) return;
      setTyping(true);
      clearTimeout(t);
      t = setTimeout(() => setTyping(false), 3500);
    };
    const onMessage = (e: { conversationId: string }) => e.conversationId === id && setTyping(false);
    s.on('chat:typing', onTyping);
    s.on('chat:message', onMessage);
    return () => {
      s.off('chat:typing', onTyping);
      s.off('chat:message', onMessage);
      clearTimeout(t);
    };
  }, [id, me]);

  if (!me) return <div className="app-bg grid h-dvh place-items-center"><Spinner /></div>;

  const other = head?.kind === 'DIRECT' ? head.members.find((m) => m.id !== me.id) : null;
  const status = typing ? 'در حال نوشتن…' : other ? (other.online ? 'آنلاین' : 'آفلاین') : head ? `${fa(head.members.length)} عضو` : '';

  return (
    <div className="app-bg h-dvh">
      <div className="mx-auto flex h-dvh max-w-md flex-col">
        <div className="flex h-16 shrink-0 items-center gap-3 px-4">
          <button aria-label="بازگشت" onClick={() => (history.length > 1 ? router.back() : router.push('/chats'))} className="grid size-10 place-items-center rounded-full glass active:scale-95">
            <IBack />
          </button>
          {head ? (
            <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="flex min-w-0 flex-1 items-center gap-3">
              {other ? <Avatar avatar={other.avatar} size={40} ring="white" /> : <span className="grid size-10 place-items-center rounded-full bg-white/20 text-xl">🎮</span>}
              <div className="min-w-0">
                <p className="truncate font-extrabold">{other ? other.displayName : head.title ?? 'اتاق بازی'}</p>
                <p className={`text-xs ${typing || other?.online ? 'text-emerald-300' : 'text-white/60'}`}>{status}</p>
              </div>
            </motion.div>
          ) : (
            <div className="flex-1" />
          )}
          {head && !other && (
            <div className="flex -space-x-2 space-x-reverse">
              {head.members.slice(0, 4).map((m) => (
                <Avatar key={m.id} avatar={m.avatar} size={26} className="ring-2 ring-brand-600" />
              ))}
            </div>
          )}
        </div>
        <ChatPanel conversationId={id} meId={me.id} className="flex-1 overflow-hidden rounded-t-[2rem] shadow-card" />
      </div>
    </div>
  );
}
