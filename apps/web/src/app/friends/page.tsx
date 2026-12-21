'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { IChat, ICopy, IShare, ITrash, IUserPlus } from '@/components/Icons';
import { useAuth, useToast } from '@/components/providers';
import { PushSetting } from '@/components/PushSetting';
import { Dialog, Empty, Header, Screen, Sheet, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { ago, fa, faNum } from '@/lib/fa';
import { getSocket } from '@/lib/socket';
import type { Friend } from '@/lib/types';
import { buzz } from '@/lib/feedback';

export default function FriendsPage() {
  const { me } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [removing, setRemoving] = useState<Friend | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [requests, setRequests] = useState<{ id: string; displayName: string; avatar: string }[]>([]);

  const load = useCallback(() => {
    api<Friend[]>('/friends')
      .then(setFriends)
      .catch(() => setFriends([]));
    api<{ id: string; displayName: string; avatar: string }[]>('/friends/requests')
      .then(setRequests)
      .catch(() => undefined);
  }, []);

  async function answer(id: string, accept: boolean) {
    setRequests((r) => r.filter((x) => x.id !== id));
    try {
      await api(`/friends/requests/${id}/${accept ? 'accept' : 'decline'}`, { method: 'POST' });
      if (accept) load();
    } catch (e) {
      toast(errMsg(e), 'error');
      load();
    }
  }

  useEffect(() => {
    if (!me) return;
    load();
    const s = getSocket();
    s.on('friend:added', load);
    s.on('friend:removed', load);
    s.on('friend:request', load);
    s.on('connect', load);
    // online dots stay fresh
    const t = setInterval(load, 30_000);
    return () => {
      s.off('friend:added', load);
      s.off('friend:removed', load);
      s.off('friend:request', load);
      s.off('connect', load);
      clearInterval(t);
    };
  }, [me, load]);

  async function openChat(f: Friend) {
    setOpening(f.id);
    try {
      const { conversationId } = await api<{ conversationId: string }>(`/friends/${f.id}/chat`, { method: 'POST' });
      router.push(`/chats/${conversationId}`);
    } catch (e) {
      toast(errMsg(e), 'error');
      setOpening(null);
    }
  }

  async function remove(f: Friend) {
    try {
      await api(`/friends/${f.id}`, { method: 'DELETE' });
      setFriends((list) => list?.filter((x) => x.id !== f.id) ?? null);
      toast(`${f.displayName} از دوستان حذف شد`);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
    setRemoving(null);
  }

  if (!me) return <Screen><div className="m-auto"><Spinner /></div></Screen>;

  return (
    <Screen nav>
      <Header
        title="دوستان"
        right={
          <button onClick={() => setAddOpen(true)} aria-label="افزودن دوست" className="grid size-10 place-items-center rounded-full bg-white text-brand-600 shadow-soft active:scale-95">
            <IUserPlus size={20} />
          </button>
        }
      />
      <MyCode code={me.friendCode} />
      <PushSetting variant="banner" />

      <AnimatePresence initial={false}>
        {requests.length > 0 && (
          <motion.section initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mt-6 px-5" data-friend-requests>
            <h2 className="text-lg font-extrabold">درخواست‌های دوستی</h2>
            <div className="mt-3 space-y-2.5">
              {requests.map((r) => (
                <motion.div key={r.id} layout exit={{ opacity: 0, x: 60 }} className="card flex items-center gap-3 p-3">
                  <Avatar avatar={r.avatar} size={44} />
                  <p className="min-w-0 flex-1 truncate font-extrabold">{r.displayName}</p>
                  <button onClick={() => answer(r.id, true)} className="btn-primary px-4 py-2 text-sm">قبول</button>
                  <button onClick={() => answer(r.id, false)} className="btn bg-slate-100 px-3 py-2 text-sm text-slate-600">رد</button>
                </motion.div>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <div className="mt-6 flex items-center justify-between px-5">
        <h2 className="text-lg font-extrabold">لیست دوستان</h2>
        {friends && friends.length > 0 && <span className="text-xs text-white/70">{fa(friends.filter((f) => f.online).length)} آنلاین از {fa(friends.length)}</span>}
      </div>

      <div className="mt-3 space-y-2.5 px-5">
        {friends === null ? (
          [0, 1, 2].map((i) => <div key={i} className="skeleton h-[72px]" />)
        ) : friends.length === 0 ? (
          <Empty
            icon="🤝"
            title="هنوز دوستی اضافه نکردی"
            text="کد ۶ رقمی دوستت را بگیر و اضافه‌اش کن؛ بعد می‌توانی دعوتش کنی و با او چت کنی."
            action={<button className="btn-primary" onClick={() => setAddOpen(true)}><IUserPlus size={18} /> افزودن دوست</button>}
          />
        ) : (
          <AnimatePresence initial={false}>
            {friends.map((f, i) => (
              <motion.div
                key={f.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.03 } }}
                exit={{ opacity: 0, x: 60 }}
                className="card flex items-center gap-3 p-3"
                data-friend={f.id}
              >
                <div className="relative">
                  <Avatar avatar={f.avatar} size={48} />
                  <span className={clsx('absolute -bottom-0.5 -left-0.5 size-3.5 rounded-full ring-2 ring-white', f.online ? 'bg-emerald-500' : 'bg-slate-300')} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold">{f.displayName}</p>
                  <p className={clsx('text-xs', f.online ? 'text-emerald-600' : 'text-slate-400')}>
                    {f.online ? (f.inGame ? '🎮 در حال بازی' : 'آنلاین') : `آخرین بازدید ${ago(f.lastSeenAt)}`}
                    <span className="text-slate-400"> · {faNum(f.xp)} XP</span>
                  </p>
                </div>
                <button onClick={() => setRemoving(f)} aria-label={`حذف ${f.displayName}`} className="grid size-10 place-items-center rounded-full text-slate-300 active:scale-95">
                  <ITrash size={18} />
                </button>
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  onClick={() => openChat(f)}
                  aria-label={`چت با ${f.displayName}`}
                  className="grid size-11 place-items-center rounded-full bg-brand-50 text-brand-600"
                >
                  {opening === f.id ? <Spinner className="size-4" /> : <IChat size={21} />}
                </motion.button>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>

      <AddFriendSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(f) => {
          setAddOpen(false);
          toast(`${f.displayName} به دوستانت اضافه شد 🎉`, 'success');
          load();
        }}
      />
      <Sheet open={!!removing} onClose={() => setRemoving(null)} title="حذف از دوستان؟">
        {removing && (
          <>
            <div className="flex flex-col items-center gap-2">
              <Avatar avatar={removing.avatar} size={64} />
              <p className="font-extrabold">{removing.displayName}</p>
              <p className="text-center text-sm leading-7 text-slate-500">گفتگوهای قبلی می‌ماند، اما تا دوباره دوست نشوید نمی‌توانید پیام بدهید.</p>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button className="btn bg-rose-500 text-white" onClick={() => remove(removing)}>حذف</button>
              <button className="btn bg-slate-100 text-slate-700" onClick={() => setRemoving(null)}>انصراف</button>
            </div>
          </>
        )}
      </Sheet>
    </Screen>
  );
}

function MyCode({ code }: { code: string | null }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  if (!code) return null;
  async function copy() {
    await navigator.clipboard?.writeText(code!).catch(() => undefined);
    setCopied(true);
    buzz(15);
    setTimeout(() => setCopied(false), 1500);
  }
  async function share() {
    const text = `منو تو Frage به دوستات اضافه کن 🤝\nکد دوستی من: ${code}\n${location.origin}/friends`;
    if (navigator.share) await navigator.share({ title: 'Frage', text }).catch(() => undefined);
    else {
      await navigator.clipboard?.writeText(text).catch(() => undefined);
      toast('متن دعوت کپی شد', 'success');
    }
  }
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="relative mx-5 mt-1 overflow-hidden rounded-3xl p-5 shadow-glow" style={{ backgroundImage: 'linear-gradient(135deg,#ffb547 0%,#ff8a1f 100%)' }}>
      <div className="pointer-events-none absolute -top-10 -left-8 size-36 rounded-full bg-white/20" />
      <p className="relative text-sm font-bold text-white/90">کد دوستی من</p>
      <button onClick={copy} className="relative mt-2 flex gap-1.5" dir="ltr" aria-label="کپی کد دوستی" data-friend-code={code}>
        {code.split('').map((d, i) => (
          <motion.span key={i} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.05 + i * 0.05, type: 'spring', stiffness: 400, damping: 20 }} className="grid h-12 w-10 place-items-center rounded-xl bg-white/25 text-2xl font-extrabold">
            {fa(d)}
          </motion.span>
        ))}
      </button>
      <div className="relative mt-4 flex gap-2">
        <button onClick={copy} className="btn flex-1 rounded-2xl bg-white/25 py-2.5 text-sm">
          <ICopy size={16} /> {copied ? 'کپی شد ✓' : 'کپی'}
        </button>
        <button onClick={share} className="btn flex-1 rounded-2xl bg-white py-2.5 text-sm text-accent-600">
          <IShare size={16} /> ارسال
        </button>
      </div>
    </motion.div>
  );
}

function AddFriendSheet({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (f: { displayName: string }) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  const input = useRef<HTMLInputElement>(null);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setCode('');
      setError(null);
    }
  }
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 250);
  }, [open]);

  async function submit(c = code) {
    if (c.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ user: { displayName: string } }>('/friends', { body: { code: c } });
      onAdded(r.user);
    } catch (e) {
      setError(errMsg(e));
      buzz([40, 40, 40]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="افزودن دوست" icon="🤝">
      <p className="text-center text-sm leading-7 text-slate-500">کد ۶ رقمی دوستت را وارد کن. او را در صفحه «دوستان» خودش می‌بیند.</p>
      <label className="relative mx-auto mt-5 flex w-fit gap-1.5" dir="ltr" onClick={() => input.current?.focus()}>
        {Array.from({ length: 6 }).map((_, i) => (
          <span key={i} className={clsx('grid h-14 w-11 place-items-center rounded-2xl border-2 text-2xl font-extrabold text-brand-700 transition-colors', error ? 'border-rose-300 bg-rose-50' : i === code.length ? 'border-accent-400 bg-white' : 'border-slate-200 bg-slate-50')}>
            {fa(code[i] ?? '')}
          </span>
        ))}
        <input
          ref={input}
          value={code}
          inputMode="numeric"
          autoComplete="off"
          aria-label="کد دوستی"
          maxLength={6}
          onChange={(e) => {
            const v = e.target.value.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/\D/g, '').slice(0, 6);
            setCode(v);
            setError(null);
            if (v.length === 6) submit(v);
          }}
          className="absolute inset-0 opacity-0"
        />
      </label>
      <AnimatePresence>
        {error && (
          <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 text-center text-sm font-bold text-bad">
            {error}
          </motion.p>
        )}
      </AnimatePresence>
      <button className="btn-primary mt-5 w-full" disabled={busy || code.length !== 6} onClick={() => submit()}>
        {busy ? <Spinner /> : 'افزودن'}
      </button>
    </Dialog>
  );
}
