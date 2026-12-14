'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { AdminShell, fieldBase } from '@/components/admin/AdminShell';
import { Avatar } from '@/components/Avatar';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { IClose } from '@/components/Icons';
import { useAuth, useToast } from '@/components/providers';
import { Segmented, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { ago, fa } from '@/lib/fa';
import { getSocket } from '@/lib/socket';
import type { ChatMessage } from '@/lib/types';

interface Row {
  id: string;
  kind: 'ROOM' | 'DIRECT';
  roomId: string | null;
  title: string | null;
  count: number;
  updatedAt: string;
  lastMessage: { senderId: string; body: string; deleted: boolean } | null;
  members: { id: string; displayName: string; avatar: string; phone: string }[];
}

type Kind = '' | 'ROOM' | 'DIRECT';

export default function AdminChats() {
  const { me } = useAuth();
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Row[]; hasMore: boolean } | null>(null);
  const [open, setOpen] = useState<Row | null>(null);

  const load = useCallback(() => {
    const qs = new URLSearchParams({ page: String(page) });
    if (kind) qs.set('kind', kind);
    if (q.trim()) qs.set('q', q.trim());
    api<{ items: Row[]; hasMore: boolean }>(`/admin/chats?${qs}`)
      .then(setData)
      .catch((e) => toast(errMsg(e), 'error'));
  }, [kind, q, page, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  // live: new messages anywhere bump the list
  useEffect(() => {
    const s = getSocket();
    let t: ReturnType<typeof setTimeout>;
    const onChat = () => {
      clearTimeout(t);
      t = setTimeout(load, 400);
    };
    s.on('admin:chat', onChat);
    return () => {
      s.off('admin:chat', onChat);
      clearTimeout(t);
    };
  }, [load]);

  async function del(m: ChatMessage) {
    if (!confirm('این پیام برای همه حذف شود؟')) return;
    try {
      await api(`/admin/chats/messages/${m.id}`, { method: 'DELETE' });
      toast('پیام حذف شد', 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  const name = (r: Row) => (r.kind === 'ROOM' ? r.title ?? 'اتاق بازی' : r.members.map((m) => m.displayName).join(' ↔ '));

  return (
    <AdminShell title="چت‌ها">
      <div className="flex flex-wrap gap-2 [&>*]:min-w-0">
        <input className={clsx(fieldBase, 'basis-full sm:basis-auto sm:w-72')} placeholder="جستجو: نام، شماره یا اسم اتاق" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} />
        <div className="basis-full sm:w-80 sm:basis-auto">
          <Segmented<Kind>
            layoutId="adm-chat-kind"
            value={kind}
            onChange={(v) => (setKind(v), setPage(1))}
            options={[
              { value: '', label: 'همه' },
              { value: 'ROOM', label: 'اتاق‌ها' },
              { value: 'DIRECT', label: 'خصوصی' },
            ]}
          />
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="min-w-0 space-y-2.5">
          {!data ? (
            [0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-20" />)
          ) : data.items.length === 0 ? (
            <p className="card p-6 text-center text-sm text-slate-500">گفتگویی پیدا نشد</p>
          ) : (
            data.items.map((r) => (
              <button
                key={r.id}
                onClick={() => setOpen(r)}
                className={clsx('card flex w-full min-w-0 items-center gap-3 p-3 text-right transition-shadow', open?.id === r.id && 'ring-4 ring-accent-400')}
                data-admin-chat={r.id}
              >
                <div className="flex shrink-0 -space-x-3 space-x-reverse">
                  {r.members.slice(0, 3).map((m) => (
                    <Avatar key={m.id} avatar={m.avatar} size={36} className="ring-2 ring-white" />
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={clsx('chip shrink-0', r.kind === 'ROOM' ? 'bg-brand-50 text-brand-700' : 'bg-accent-400/15 text-accent-600')}>{r.kind === 'ROOM' ? 'اتاق' : 'خصوصی'}</span>
                    <p className="min-w-0 flex-1 truncate font-extrabold">{name(r)}</p>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {r.lastMessage ? (
                      r.lastMessage.deleted ? (
                        'پیام حذف شد'
                      ) : (
                        <>
                          {r.members.find((m) => m.id === r.lastMessage!.senderId)?.displayName ?? 'ادمین'}: <bdi>{r.lastMessage.body}</bdi>
                        </>
                      )
                    ) : (
                      '—'
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{fa(r.count)} پیام · {ago(r.updatedAt)}</p>
                </div>
              </button>
            ))
          )}
          {data && (page > 1 || data.hasMore) && (
            <div className="flex items-center justify-center gap-2 pt-2">
              <button className="btn-ghost px-3 py-1.5 text-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>قبلی</button>
              <span className="text-sm">{fa(page)}</span>
              <button className="btn-ghost px-3 py-1.5 text-sm" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>بعدی</button>
            </div>
          )}
        </div>

        {/* viewer: side panel on desktop, full screen on phones */}
        <AnimatePresence>
          {open && me && (
            <motion.div
              key={open.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="fixed inset-0 z-50 flex flex-col bg-white lg:sticky lg:top-4 lg:z-auto lg:h-[calc(100dvh-2rem)] lg:overflow-hidden lg:rounded-3xl lg:shadow-card"
            >
              <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 text-slate-800">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold">{name(open)}</p>
                  <p className="truncate text-[11px] text-slate-400" dir="ltr">{open.members.map((m) => `${m.displayName} ${m.phone}`).join(' · ')}</p>
                </div>
                <button onClick={() => setOpen(null)} aria-label="بستن" className="grid size-9 place-items-center rounded-full bg-slate-100 text-slate-500">
                  <IClose size={18} />
                </button>
              </div>
              <ChatPanel key={open.id} conversationId={open.id} meId={me.id} className="flex-1" onDelete={del} emptyText="پیامی نیست" />
            </motion.div>
          )}
        </AnimatePresence>
        {!open && <div className="card hidden place-items-center p-10 text-sm text-slate-400 lg:grid">یک گفتگو را انتخاب کن</div>}
      </div>
      {!data && <Spinner className="hidden" />}
    </AdminShell>
  );
}
