'use client';
import clsx from 'clsx';
import { Wordmark } from '@/components/Logo';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { CreateRoomSheet } from '@/components/CreateRoomSheet';
import { IFlame, IGem, IGlobe, IKey, ILock, IPlus, IShield, ITrash } from '@/components/Icons';
import { DeleteRoomSheet } from '@/components/admin/DeleteRoomSheet';
import { JoinCodeSheet } from '@/components/JoinCodeSheet';
import { useAuth, useToast } from '@/components/providers';
import { Empty, LevelBadge, Screen, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fa, faNum } from '@/lib/fa';
import { emitAck, getSocket } from '@/lib/socket';
import { LEVELS, MODE_INFO, type LobbyRoom } from '@/lib/types';

interface Daily {
  date: string;
  level: string;
  played: { roomId: string; correct: number; total: number } | null;
  streak: number;
  bestStreak: number;
  board: { id: string }[];
}

export default function Home() {
  const { me, connected } = useAuth();
  const [rooms, setRooms] = useState<LobbyRoom[] | null>(null);
  const [filter, setFilter] = useState<string>('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [codeFor, setCodeFor] = useState<{ open: boolean; roomId?: string; name?: string }>({ open: false });
  const [daily, setDaily] = useState<Daily | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [startingDaily, setStartingDaily] = useState(false);
  const [deleting, setDeleting] = useState<LobbyRoom | null>(null);
  const toast = useToast();
  const router = useRouter();

  useEffect(() => {
    if (!me) return;
    api<Daily>('/daily').then(setDaily).catch(() => undefined);
    api<{ roomId: string | null }>('/rooms/current').then((r) => setCurrent(r.roomId)).catch(() => undefined);
  }, [me]);

  // live lobby: pushed over the socket; HTTP as a fallback (socket down, app back from background)
  useEffect(() => {
    if (!me) return;
    const s = getSocket();
    const onRooms = (list: LobbyRoom[]) => setRooms(list);
    s.on('lobby:rooms', onRooms);
    const viaHttp = () => api<LobbyRoom[]>('/rooms').then(setRooms).catch(() => setRooms((r) => r ?? []));
    const load = () => (s.connected ? emitAck<LobbyRoom[]>('lobby:list').then(setRooms).catch(viaHttp) : viaHttp());
    const refreshCurrent = () => api<{ roomId: string | null }>('/rooms/current').then((r) => setCurrent(r.roomId)).catch(() => undefined);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      load();
      refreshCurrent();
    };
    s.on('connect', load);
    s.on('room:closed', refreshCurrent);
    document.addEventListener('visibilitychange', onVisible);
    load();
    // a safety net in case the live connection is blocked on the way (proxy, flaky mobile data)
    const poll = setInterval(() => !s.connected && document.visibilityState === 'visible' && load(), 8000);
    return () => {
      s.off('lobby:rooms', onRooms);
      s.off('connect', load);
      s.off('room:closed', refreshCurrent);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(poll);
    };
  }, [me]);

  const shown = useMemo(() => (rooms ?? []).filter((r) => filter === 'ALL' || r.level === filter), [rooms, filter]);

  async function openRoom(r: LobbyRoom) {
    if (r.players.some((p) => p.id === me?.id)) return router.push(`/room/${r.id}`);
    if (r.status === 'PLAYING' && !me?.isAdmin) return toast('بازی این اتاق شروع شده؛ کمی صبر کن یا اتاق دیگری انتخاب کن');
    if (r.status === 'FINISHED' && !me?.isAdmin) return toast('این اتاق بین دو دست است؛ کمی بعد دوباره امتحان کن');
    if (r.isPrivate && !me?.isAdmin) return setCodeFor({ open: true, roomId: r.id, name: r.name });
    try {
      await emitAck('room:join', { roomId: r.id });
      router.push(`/room/${r.id}`);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  async function startDaily() {
    setStartingDaily(true);
    try {
      const { roomId } = await api<{ roomId: string }>('/daily', { method: 'POST' });
      router.push(`/room/${roomId}`);
    } catch (e) {
      toast(errMsg(e), 'error');
      setStartingDaily(false);
    }
  }

  if (!me) return <Screen><div className="m-auto"><Spinner /></div></Screen>;

  return (
    <Screen nav>
      <div className="flex justify-center pt-4">
        <Wordmark size="sm" />
      </div>
      {/* header */}
      <div className="flex items-center gap-3 px-5 pt-3">
        <Link href="/profile">
          <Avatar avatar={me.avatar} size={48} ring="white" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-white/70">سلام 👋</p>
          <p className="truncate text-lg font-extrabold">{me.displayName}</p>
        </div>
        <div className="flex items-center gap-1.5 rounded-full glass px-3 py-1.5 text-sm font-bold" title="امتیاز تجربه">
          <IGem size={16} className="text-accent-300" /> {faNum(me.xp)}
        </div>
        <div className="flex items-center gap-1 rounded-full glass px-3 py-1.5 text-sm font-bold" title="استریک روزانه">
          <IFlame size={16} className={daily?.streak ? 'text-accent-400' : 'text-white/50'} /> {fa(daily?.streak ?? 0)}
        </div>
      </div>

      {me.isAdmin && (
        <Link href="/admin" className="mx-5 mt-4 flex items-center gap-2 rounded-2xl bg-brand-900/30 px-4 py-2.5 text-sm font-bold">
          <IShield size={18} className="text-accent-300" /> پنل مدیریت
          <span className="mr-auto text-white/60">←</span>
        </Link>
      )}

      <AnimatePresence>
        {current && (
          <motion.button
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onClick={() => router.push(`/room/${current}`)}
            className="mx-5 mt-4 flex items-center gap-3 overflow-hidden rounded-2xl bg-emerald-500 px-4 py-3 text-right font-bold shadow-soft"
          >
            <span className="relative flex size-3">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex size-3 rounded-full bg-white" />
            </span>
            هنوز در یک اتاق هستی؛ برگرد به اتاق
            <span className="mr-auto">←</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* daily challenge */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative mx-5 mt-5 overflow-hidden rounded-3xl p-5 shadow-glow"
        style={{ backgroundImage: 'linear-gradient(135deg,#ffb547 0%,#ff8a1f 100%)' }}
      >
        <div className="pointer-events-none absolute -top-10 -left-10 size-40 rounded-full bg-white/20" />
        <div className="pointer-events-none absolute -bottom-12 left-16 size-28 rounded-full bg-white/10" />
        <div className="relative flex items-center gap-4">
          <div className="flex-1">
            <p className="text-xs font-bold text-white/85">چالش روزانه · <span className="de">{daily?.level ?? me.preferredLevel}</span></p>
            <p className="mt-1 text-xl font-extrabold">{daily?.played ? 'امروز انجامش دادی! ✨' : '۷ سوال، ۲:۳۰ دقیقه'}</p>
            <p className="mt-1 text-sm text-white/90">
              {daily?.played
                ? `${fa(daily.played.correct)} از ${fa(daily.played.total)} درست · فردا دوباره بیا`
                : daily?.streak
                  ? `استریک ${fa(daily.streak)} روزه‌ات را حفظ کن 🔥`
                  : 'هر روز یک چالش؛ استریک بساز!'}
            </p>
          </div>
          {daily?.played ? (
            <Link href={`/history/${daily.played.roomId}`} className="btn rounded-2xl bg-white/25 px-4 py-2.5 text-sm">نتیجه</Link>
          ) : (
            <button onClick={startDaily} disabled={startingDaily} className="btn bg-white px-5 py-3 text-accent-600 shadow-soft">
              {startingDaily ? <Spinner /> : 'شروع'}
            </button>
          )}
        </div>
      </motion.div>

      {/* actions */}
      <div className="mx-5 mt-4 grid grid-cols-2 gap-3">
        <motion.button whileTap={{ scale: 0.96 }} onClick={() => setCreateOpen(true)} className="btn-white flex-col py-4">
          <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><IPlus /></span>
          ساخت اتاق
        </motion.button>
        <motion.button whileTap={{ scale: 0.96 }} onClick={() => setCodeFor({ open: true })} className="btn-ghost flex-col py-4">
          <span className="grid size-10 place-items-center rounded-xl bg-white/20"><IKey /></span>
          ورود با کد
        </motion.button>
      </div>

      {/* rooms */}
      <div className="mt-7 flex items-center justify-between px-5">
        <h2 className="text-lg font-extrabold">اتاق‌های فعال</h2>
        <span className="flex items-center gap-1.5 text-xs text-white/70">
          <span className={clsx('size-2 rounded-full', connected ? 'bg-emerald-400' : 'bg-rose-400')} />
          {connected ? 'زنده' : 'در حال اتصال…'}
        </span>
      </div>
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto px-5 pb-1">
        {['ALL', ...LEVELS].map((l) => (
          <button key={l} onClick={() => setFilter(l)} className={clsx('relative shrink-0 rounded-full px-4 py-1.5 text-sm font-bold transition-colors', filter === l ? 'text-brand-700' : 'text-white/80 glass')}>
            {filter === l && <motion.span layoutId="lvl-filter" className="absolute inset-0 rounded-full bg-white" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
            <span className="relative de">{l === 'ALL' ? 'همه' : l}</span>
          </button>
        ))}
      </div>

      <div className="mt-3 space-y-3 px-5">
        {rooms === null ? (
          [0, 1, 2].map((i) => <div key={i} className="skeleton h-24" />)
        ) : shown.length === 0 ? (
          <Empty icon="🎲" title="فعلاً اتاقی باز نیست" text="اولین نفر باش؛ یک اتاق بساز و کدش را برای دوستانت بفرست." action={<button className="btn-primary" onClick={() => setCreateOpen(true)}><IPlus size={18} /> ساخت اتاق</button>} />
        ) : (
          <AnimatePresence initial={false}>
            {shown.map((r, i) => (
              <motion.div key={r.id} layout initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1, transition: { delay: Math.min(i, 6) * 0.04 } }} exit={{ opacity: 0, scale: 0.95 }} className="relative">
              <motion.button
                whileTap={{ scale: 0.98 }}
                onClick={() => openRoom(r)}
                className="card flex w-full items-center gap-3 p-4 text-right"
                data-lobby-room={r.id}
              >
                <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-2xl">{MODE_INFO[r.mode].icon}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-extrabold text-slate-800">{r.name}</p>
                    {r.isPrivate ? <ILock size={15} className="shrink-0 text-accent-600" /> : <IGlobe size={15} className="shrink-0 text-emerald-500" />}
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                    <LevelBadge level={r.level} />
                    <span>{MODE_INFO[r.mode].label}</span>
                    <span>· {fa(r.questionCount)} سوال</span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span className={clsx('chip', r.status === 'WAITING' ? 'bg-emerald-100 text-emerald-700' : r.status === 'FINISHED' ? 'bg-slate-100 text-slate-500' : 'bg-accent-400/20 text-accent-600')}>
                    {r.status === 'WAITING' ? 'در انتظار' : r.status === 'FINISHED' ? 'بین دو دست' : <><span className="size-1.5 animate-pulse rounded-full bg-accent-500" /> در حال بازی</>}
                  </span>
                  <div className="flex items-center">
                    <div className="flex -space-x-2 space-x-reverse">
                      {r.players.slice(0, 4).map((p) => (
                        <Avatar key={p.id} avatar={p.avatar} size={24} className="ring-2 ring-white" />
                      ))}
                    </div>
                    <span className="mr-1.5 text-xs font-bold text-slate-500">{fa(r.players.length)}/{fa(r.maxPlayers)}</span>
                  </div>
                </div>
              </motion.button>
              {me.isAdmin && (
                <button
                  onClick={() => setDeleting(r)}
                  aria-label={`حذف اتاق ${r.name}`}
                  className="absolute -top-2 -left-2 grid size-8 place-items-center rounded-full bg-rose-500 text-white shadow-soft active:scale-95"
                  data-home-delete-room={r.id}
                >
                  <ITrash size={15} />
                </button>
              )}
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>

      <CreateRoomSheet open={createOpen} onClose={() => setCreateOpen(false)} />
      {me.isAdmin && <DeleteRoomSheet room={deleting} onClose={() => setDeleting(null)} />}
      <JoinCodeSheet open={codeFor.open} roomId={codeFor.roomId} roomName={codeFor.name} onClose={() => setCodeFor({ open: false })} />
    </Screen>
  );
}
