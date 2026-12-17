'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AdminShell } from '@/components/admin/AdminShell';
import { Avatar } from '@/components/Avatar';
import { ILock, IGlobe } from '@/components/Icons';
import { useAuth, useToast } from '@/components/providers';
import { LevelBadge } from '@/components/ui';
import { CreateRoomSheet } from '@/components/CreateRoomSheet';
import { DeleteRoomSheet } from '@/components/admin/DeleteRoomSheet';
import { api, errMsg } from '@/lib/api';
import { ago, fa } from '@/lib/fa';
import { getSocket } from '@/lib/socket';
import { MODE_INFO, type RoomState } from '@/lib/types';

interface Online { id: string; displayName: string; avatar: string; phone: string; since: number; roomId?: string | null }
interface Overview { online: Online[]; rooms: RoomState[]; stats: { users: number; questions: number; words: number; gamesToday: number; newUsersToday: number } }

export default function AdminDashboard() {
  const { me } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [edit, setEdit] = useState<RoomState | null>(null);
  const toast = useToast();
  const router = useRouter();

  const load = useCallback(() => api<Overview>('/admin/overview').then(setData).catch((e) => toast(errMsg(e), 'error')), [toast]);

  useEffect(() => {
    if (!me?.isAdmin) return;
    load();
    const s = getSocket();
    const onOnline = (online: Online[]) => setData((d) => (d ? { ...d, online } : d));
    // room list changes: refetch full admin view (includes progress and codes)
    let t: ReturnType<typeof setTimeout> | null = null;
    const onRooms = () => {
      if (t) return;
      t = setTimeout(() => ((t = null), api<RoomState[]>('/admin/rooms').then((rooms) => setData((d) => (d ? { ...d, rooms } : d)))), 400);
    };
    s.on('admin:online', onOnline);
    s.on('admin:rooms', onRooms);
    s.on('game:progress', onRooms);
    const poll = setInterval(onRooms, 5000);
    return () => {
      s.off('admin:online', onOnline);
      s.off('admin:rooms', onRooms);
      s.off('game:progress', onRooms);
      clearInterval(poll);
    };
  }, [me?.isAdmin, load]);

  async function kick(roomId: string, userId: string) {
    try {
      await api(`/admin/rooms/${roomId}/kick`, { body: { userId } });
      toast('اخراج شد', 'success');
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }
  const [closing, setClosing] = useState<RoomState | null>(null);

  const stats = data
    ? [
        ['آنلاین الان', data.online.length, 'text-emerald-600'],
        ['اتاق فعال', data.rooms.length, 'text-accent-600'],
        ['بازی امروز', data.stats.gamesToday, 'text-brand-600'],
        ['کاربر جدید امروز', data.stats.newUsersToday, 'text-brand-600'],
        ['کل کاربران', data.stats.users, 'text-slate-700'],
        ['سوال + لغت', data.stats.questions + data.stats.words, 'text-slate-700'],
      ]
    : [];

  return (
    <AdminShell title="داشبورد زنده" actions={<span className="flex items-center gap-2 text-sm text-white/80"><span className="size-2 animate-pulse rounded-full bg-emerald-400" /> به‌روزرسانی زنده</span>}>
      {!data ? (
        <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-24" />)}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {stats.map(([label, value, color], i) => (
              <motion.div key={label as string} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.04 } }} className="card p-4">
                <p className="text-xs font-bold text-slate-500">{label}</p>
                <p className={clsx('mt-1 text-3xl font-extrabold', color as string)}>{fa(value as number)}</p>
              </motion.div>
            ))}
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
            <section>
              <h3 className="mb-3 font-extrabold">اتاق‌های فعال</h3>
              {data.rooms.length === 0 ? (
                <p className="rounded-2xl glass p-6 text-center text-white/75">اتاق فعالی وجود ندارد.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  <AnimatePresence initial={false}>
                    {data.rooms.map((r) => (
                      <motion.div key={r.id} layout initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="card p-4">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 truncate font-extrabold">
                              {r.isPrivate ? <ILock size={14} className="text-accent-600" /> : <IGlobe size={14} className="text-emerald-500" />} {r.name}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <LevelBadge level={r.level} />
                              <span>{MODE_INFO[r.settings.mode].label}</span>
                              {r.kind !== 'MULTI' && <span className="chip bg-slate-100">{r.kind === 'DAILY' ? 'چالش روزانه' : 'تمرین'}</span>}
                              {r.code && <span className="chip de bg-accent-400/15 text-accent-600">کد {r.code}</span>}
                            </div>
                          </div>
                          <span className={clsx('chip', r.status === 'WAITING' ? 'bg-emerald-100 text-emerald-700' : r.status === 'FINISHED' ? 'bg-slate-100 text-slate-600' : 'bg-accent-400/20 text-accent-600')}>{r.status === 'WAITING' ? 'در انتظار' : r.status === 'FINISHED' ? 'بین دو دست' : 'در حال بازی'}</span>
                        </div>
                        <div className="mt-3 space-y-2">
                          {r.players.map((p) => (
                            <div key={p.id} className="flex items-center gap-2 text-sm">
                              <Avatar avatar={p.avatar} size={28} dim={!p.connected || p.left} />
                              <span className="flex-1 truncate">{p.displayName}{p.id === r.hostId && ' 👑'}</span>
                              {r.status !== 'WAITING' && <span className="text-xs text-slate-500">{fa(p.answered)}/{fa(r.settings.questionCount)}</span>}
                              {!p.left && <button onClick={() => kick(r.id, p.id)} className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-bad">اخراج</button>}
                            </div>
                          ))}
                        </div>
                        <div className="mt-4 flex gap-2">
                          <button onClick={() => router.push(`/room/${r.id}`)} className="btn flex-1 bg-brand-50 py-2 text-sm text-brand-700">ورود / نظارت</button>
                          <button onClick={() => setEdit(r)} className="btn flex-1 bg-slate-100 py-2 text-sm text-slate-700">ویرایش</button>
                          <button onClick={() => setClosing(r)} className="btn bg-rose-50 px-3 py-2 text-sm text-bad" data-admin-delete-room={r.id}>حذف</button>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </section>
            <section>
              <h3 className="mb-3 font-extrabold">کاربران آنلاین ({fa(data.online.length)})</h3>
              <div className="card divide-y divide-slate-100">
                {data.online.length === 0 && <p className="p-5 text-center text-sm text-slate-500">کسی آنلاین نیست</p>}
                <AnimatePresence initial={false}>
                  {data.online.map((u) => (
                    <motion.div key={u.id} layout initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-3 p-3">
                      <div className="relative">
                        <Avatar avatar={u.avatar} size={36} />
                        <span className="absolute -bottom-0.5 -left-0.5 size-3 rounded-full border-2 border-white bg-emerald-500" />
                      </div>
                      <button onClick={() => router.push(`/admin/users?id=${u.id}`)} className="min-w-0 flex-1 text-right">
                        <p className="truncate text-sm font-bold">{u.displayName}</p>
                        <p className="de text-xs text-slate-400" dir="ltr">{u.phone}</p>
                      </button>
                      <div className="text-left text-xs">
                        {u.roomId ? (
                          <button onClick={() => router.push(`/room/${u.roomId}`)} className="chip bg-accent-400/15 text-accent-600">در اتاق</button>
                        ) : (
                          <span className="text-slate-400">لابی</span>
                        )}
                        <p className="mt-1 text-slate-400">{ago(u.since)}</p>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </section>
          </div>
        </>
      )}
      <CreateRoomSheet open={!!edit} onClose={() => (setEdit(null), load())} edit={edit ?? undefined} />
      <DeleteRoomSheet room={closing} onClose={() => setClosing(null)} onDone={load} />
    </AdminShell>
  );
}

