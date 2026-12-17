'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { AdminShell, fieldBase } from '@/components/admin/AdminShell';
import { Avatar } from '@/components/Avatar';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { IClose, ITrash } from '@/components/Icons';
import { useAuth, useToast } from '@/components/providers';
import { Segmented, Sheet, Spinner } from '@/components/ui';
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
  const [removing, setRemoving] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);

  async function removeChat() {
    if (!removing) return;
    setBusy(true);
    try {
      await api(`/admin/chats/${removing.id}`, { method: 'DELETE' });
      toast('گفتگو برای همه حذف شد', 'success');
      if (open?.id === removing.id) setOpen(null);
      setRemoving(null);
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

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
    s.on('admin:chat-removed', onChat);
    return () => {
      s.off('admin:chat', onChat);
      s.off('admin:chat-removed', onChat);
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
                <button onClick={() => setRemoving(open)} aria-label="حذف کل گفتگو" className="flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1.5 text-xs font-bold text-bad" data-admin-delete-chat>
                  <ITrash size={14} /> حذف گفتگو
                </button>
                <button onClick={() => setOpen(null)} aria-label="بستن" className="grid size-9 place-items-center rounded-full bg-slate-100 text-slate-500">
                  <IClose size={18} />
                </button>
              </div>
              <p className="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-[11px] font-bold text-amber-700">پیام‌هایی که اینجا می‌فرستی با عنوان «مدیر Frage» برای اعضا نمایش داده می‌شود</p>
              <ChatPanel key={open.id} conversationId={open.id} meId={me.id} className="flex-1" onDelete={del} emptyText="پیامی نیست" />
            </motion.div>
          )}
        </AnimatePresence>
        {!open && <div className="card hidden place-items-center p-10 text-sm text-slate-400 lg:grid">یک گفتگو را انتخاب کن</div>}
      </div>
      {!data && <Spinner className="hidden" />}
      <Sheet open={!!removing} onClose={() => setRemoving(null)} title="حذف کل گفتگو">
        <p className="text-center text-sm leading-7 text-slate-500">همه پیام‌های «{removing ? name(removing) : ''}» برای همه اعضا پاک می‌شود. این کار برگشت‌پذیر نیست.</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn bg-rose-500 text-white" onClick={removeChat} disabled={busy} data-confirm-delete-chat>{busy ? <Spinner /> : 'حذف گفتگو'}</button>
          <button className="btn bg-slate-100 text-slate-700" onClick={() => setRemoving(null)}>انصراف</button>
        </div>
      </Sheet>
    </AdminShell>
  );
}
