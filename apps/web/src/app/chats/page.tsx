'use client';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { UnreadBadge } from '@/components/chat/ChatPanel';
import { ITrash, IUserPlus } from '@/components/Icons';
import { useAuth, useToast } from '@/components/providers';
import { Dialog, Empty, Header, Screen, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { getSocket } from '@/lib/socket';
import type { ChatEvent, ChatListItem } from '@/lib/types';

const timeFmt = new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'short' });
const when = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? timeFmt.format(new Date(iso)) : dateFmt.format(new Date(iso)));

export default function ChatsPage() {
  const { me } = useAuth();
  const toast = useToast();
  const [items, setItems] = useState<ChatListItem[] | null>(null);
  const [deleting, setDeleting] = useState<ChatListItem | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(c: ChatListItem) {
    setBusy(true);
    try {
      await api(`/chats/${c.id}`, { method: 'DELETE' });
      setItems((cur) => cur?.filter((x) => x.id !== c.id) ?? cur);
      setDeleting(null);
      toast('گفتگو از لیستت حذف شد', 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const load = useCallback(() => {
    api<{ items: ChatListItem[] }>('/chats')
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, []);

  useEffect(() => {
    if (!me) return;
    load();
    const s = getSocket();
    const onMessage = (e: ChatEvent) => {
      setItems((cur) => {
        if (!cur) return cur;
        const i = cur.findIndex((c) => c.id === e.conversationId);
        if (i < 0) {
          load();
          return cur;
        }
        const c = cur[i];
        const updated: ChatListItem = {
          ...c,
          lastMessage: { id: e.message.id, senderId: e.message.senderId, body: e.message.body, deleted: false, createdAt: e.message.createdAt },
          updatedAt: e.message.createdAt,
          unread: e.message.senderId === me.id ? c.unread : c.unread + 1,
        };
        return [updated, ...cur.filter((_, j) => j !== i)];
      });
    };
    const onRead = (e: { conversationId: string; userId: string }) => {
      if (e.userId === me.id) setItems((cur) => cur?.map((c) => (c.id === e.conversationId ? { ...c, unread: 0 } : c)) ?? cur);
    };
    const onRemoved = (e: { conversationId: string }) => setItems((cur) => cur?.filter((c) => c.id !== e.conversationId) ?? cur);
    s.on('chat:removed', onRemoved);
    s.on('chat:cleared', onRemoved);
    s.on('chat:message', onMessage);
    s.on('chat:read', onRead);
    s.on('connect', load);
    return () => {
      s.off('chat:removed', onRemoved);
      s.off('chat:cleared', onRemoved);
      s.off('chat:message', onMessage);
      s.off('chat:read', onRead);
      s.off('connect', load);
    };
  }, [me, load]);

  if (!me) return <Screen><div className="m-auto"><Spinner /></div></Screen>;

  return (
    <Screen nav>
      <Header title="گفتگوها" />
      <div className="space-y-2.5 px-5">
        {items === null ? (
          [0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[72px]" />)
        ) : items.length === 0 ? (
          <Empty
            icon="💬"
            title="هنوز گفتگویی نداری"
            text="از لیست دوستان روی آیکون چت بزن، یا در یک اتاق بازی با هم‌اتاقی‌ها گپ بزن."
            action={<Link href="/friends" className="btn-primary"><IUserPlus size={18} /> دوستان</Link>}
          />
        ) : (
          <AnimatePresence initial={false}>
            {items.map((c) => {
              const other = c.kind === 'DIRECT' ? c.members.find((m) => m.id !== me.id) : null;
              const sender = c.lastMessage ? c.members.find((m) => m.id === c.lastMessage!.senderId) : null;
              const preview = !c.lastMessage ? (
                'هنوز پیامی نیست'
              ) : c.lastMessage.deleted ? (
                'پیام حذف شد'
              ) : (
                <>
                  {c.lastMessage.senderId === me.id ? 'تو: ' : c.kind === 'ROOM' && sender ? `${sender.displayName}: ` : ''}
                  <bdi>{c.lastMessage.body}</bdi>
                </>
              );
              return (
                <motion.div
                  key={c.id}
                  layout
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
                  transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                  className="card flex items-center"
                >
                  <Link href={`/chats/${c.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-3 pl-1" data-chat-item={c.id}>
                    {other ? (
                      <div className="relative">
                        <Avatar avatar={other.avatar} size={48} />
                        {other.online && <span className="absolute -bottom-0.5 -left-0.5 size-3.5 rounded-full bg-emerald-500 ring-2 ring-white" />}
                      </div>
                    ) : (
                      <div className="relative grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-2xl">
                        🎮
                        <span className="absolute -bottom-1 -left-1 rounded-full bg-brand-600 px-1.5 text-[10px] font-extrabold text-white ring-2 ring-white">{fa(c.members.length)}</span>
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="min-w-0 flex-1 truncate font-extrabold">{other ? other.displayName : c.title ?? 'اتاق بازی'}</p>
                        <span className="shrink-0 text-[11px] text-slate-400">{when(c.updatedAt)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <p className={`min-w-0 flex-1 truncate text-sm ${c.unread ? 'font-bold text-slate-700' : 'text-slate-400'}`}>{preview}</p>
                        <UnreadBadge n={c.unread} className="ring-0" />
                      </div>
                    </div>
                  </Link>
                  <button onClick={() => setDeleting(c)} aria-label="حذف گفتگو" className="ml-2 grid size-9 shrink-0 place-items-center rounded-full text-slate-300 transition-colors hover:bg-rose-50 hover:text-rose-500 active:scale-95" data-chat-delete={c.id}>
                    <ITrash size={18} />
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
      <Dialog open={!!deleting} onClose={() => !busy && setDeleting(null)} title="حذف این گفتگو؟" icon="🗑️">
        <p className="text-center text-sm leading-7 text-slate-500">
          گفتگو و پیام‌هایش فقط از لیست <b>تو</b> پاک می‌شود؛ طرف مقابل پیام‌هایش را دارد. اگر پیام تازه‌ای بیاید، دوباره اینجا می‌بینی‌اش.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn bg-rose-500 text-white" disabled={busy} onClick={() => deleting && remove(deleting)} data-chat-delete-confirm>
            {busy ? <Spinner /> : 'حذف'}
          </button>
          <button className="btn bg-slate-100 text-slate-700" disabled={busy} onClick={() => setDeleting(null)}>
            انصراف
          </button>
        </div>
      </Dialog>
    </Screen>
  );
}
