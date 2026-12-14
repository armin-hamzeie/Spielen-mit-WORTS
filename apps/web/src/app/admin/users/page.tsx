'use client';
import clsx from 'clsx';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { AdminShell, fieldBase, inputCls, Pager } from '@/components/admin/AdminShell';
import { Avatar } from '@/components/Avatar';
import { useToast } from '@/components/providers';
import { Sheet, Spinner, Toggle } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { ago, fa, faDate, faNum } from '@/lib/fa';

interface U { id: string; phone: string; displayName: string | null; avatar: string; status: 'ACTIVE' | 'SUSPENDED' | 'BANNED'; suspendedUntil: string | null; statusReason: string | null; xp: number; gamesPlayed: number; createdAt: string; lastSeenAt: string; isAdmin: boolean; isEditor: boolean; online: boolean }
interface Detail { user: U; games: { roomId: string; name: string; level: string; kind: string; endedAt: string; rank: number; correct: number; total: number; kicked: boolean }[]; currentRoomId: string | null }

const STATUS: Record<U['status'], [string, string]> = {
  ACTIVE: ['فعال', 'bg-emerald-100 text-emerald-700'],
  SUSPENDED: ['تعلیق', 'bg-amber-100 text-amber-700'],
  BANNED: ['مسدود', 'bg-rose-100 text-rose-700'],
};

function UsersInner() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: U[]; total: number; pageSize: number } | null>(null);
  const params = useSearchParams();
  const router = useRouter();
  const openId = params.get('id');
  const toast = useToast();

  const load = useCallback(() => {
    const qs = new URLSearchParams({ q, status, page: String(page) });
    api<{ items: U[]; total: number; pageSize: number }>(`/admin/users?${qs}`).then(setData).catch((e) => toast(errMsg(e), 'error'));
  }, [q, status, page, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <AdminShell title="کاربران">
      <div className="flex flex-wrap gap-2 [&>*]:min-w-0">
        <input className={clsx(fieldBase, 'basis-full sm:basis-auto sm:w-72')} placeholder="جستجو با نام یا شماره" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} />
        <select className={clsx(fieldBase, 'flex-1 sm:flex-none sm:w-40')} value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
          <option value="">همه وضعیت‌ها</option>
          <option value="ACTIVE">فعال</option>
          <option value="SUSPENDED">تعلیق</option>
          <option value="BANNED">مسدود</option>
        </select>
      </div>
      <div className="card mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-xs text-slate-500">
            <tr className="border-b border-slate-100">
              <th className="p-3 text-right">کاربر</th>
              <th className="p-3 text-right">شماره</th>
              <th className="p-3">وضعیت</th>
              <th className="p-3">XP</th>
              <th className="p-3">بازی</th>
              <th className="p-3">آخرین بازدید</th>
            </tr>
          </thead>
          <tbody>
            {!data
              ? [0, 1, 2].map((i) => (
                  <tr key={i}>
                    <td colSpan={6} className="p-3"><div className="h-8 animate-pulse rounded-lg bg-slate-100" /></td>
                  </tr>
                ))
              : data.items.map((u) => (
                  <tr key={u.id} onClick={() => router.push(`/admin/users?id=${u.id}`)} className="cursor-pointer border-b border-slate-50 hover:bg-brand-50/50">
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <div className="relative">
                          <Avatar avatar={u.avatar} size={32} />
                          {u.online && <span className="absolute -bottom-0.5 -left-0.5 size-2.5 rounded-full border-2 border-white bg-emerald-500" />}
                        </div>
                        <span className="font-bold">{u.displayName ?? '—'}</span>
                        {u.isAdmin && <span className="chip bg-brand-100 text-brand-700">ادمین</span>}
                        {!u.isAdmin && u.isEditor && <span className="chip bg-accent-400/20 text-accent-600">ادمین محتوا</span>}
                      </div>
                    </td>
                    <td className="de p-3" dir="ltr">{u.phone}</td>
                    <td className="p-3 text-center"><span className={clsx('chip', STATUS[u.status][1])}>{STATUS[u.status][0]}</span></td>
                    <td className="p-3 text-center">{faNum(u.xp)}</td>
                    <td className="p-3 text-center">{fa(u.gamesPlayed)}</td>
                    <td className="p-3 text-center text-slate-500">{u.online ? 'آنلاین' : ago(u.lastSeenAt)}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
      <UserSheet id={openId} onClose={() => router.replace('/admin/users')} onChanged={load} />
    </AdminShell>
  );
}

function UserSheet({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [days, setDays] = useState(3);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();

  const load = useCallback(() => {
    if (id) api<Detail>(`/admin/users/${id}`).then(setD).catch((e) => toast(errMsg(e), 'error'));
  }, [id, toast]);
  useEffect(() => {
    // fetch the selected user's details from the server
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setD(null);
    load();
  }, [load]);

  async function act(kind: 'suspend' | 'ban' | 'restore') {
    if (!id) return;
    if (kind === 'ban' && !confirm('این کاربر برای همیشه مسدود شود؟ دیگر نمی‌تواند وارد شود.')) return;
    setBusy(true);
    try {
      await api(`/admin/users/${id}/${kind}`, { body: kind === 'suspend' ? { days, reason: reason || undefined } : kind === 'ban' ? { reason: reason || undefined } : {} });
      toast(kind === 'restore' ? 'حساب فعال شد' : kind === 'ban' ? 'کاربر مسدود شد و از همه دستگاه‌ها خارج شد' : 'کاربر تعلیق شد', 'success');
      load();
      onChanged();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function resetAvatar() {
    if (!id || !confirm('عکس پروفایل این کاربر حذف شود؟')) return;
    setBusy(true);
    try {
      await api(`/admin/users/${id}/reset-avatar`, { body: {} });
      toast('عکس حذف شد و آواتار پیش‌فرض گذاشته شد', 'success');
      load();
      onChanged();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function setEditor(editor: boolean) {
    if (!id) return;
    setBusy(true);
    try {
      await api(`/admin/users/${id}/editor`, { body: { editor } });
      toast(editor ? 'حالا می‌تواند سوال و لغت اضافه کند' : 'دسترسی افزودن محتوا گرفته شد', 'success');
      load();
      onChanged();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const u = d?.user;
  return (
    <Sheet open={!!id} onClose={onClose} title="جزئیات کاربر">
      {!u ? (
        <div className="grid h-40 place-items-center"><Spinner className="text-brand-500" /></div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Avatar avatar={u.avatar} size={56} />
            <div className="flex-1">
              <p className="text-lg font-extrabold">{u.displayName ?? '—'}</p>
              <p className="de text-sm text-slate-500" dir="ltr">{u.phone}</p>
            </div>
            <span className={clsx('chip', STATUS[u.status][1])}>{STATUS[u.status][0]}</span>
          </div>
          {u.avatar.startsWith('photo:') && (
            <button className="btn w-full bg-rose-50 py-2 text-sm text-bad" disabled={busy} onClick={resetAvatar}>حذف عکس پروفایل (نامناسب)</button>
          )}
          <div className="grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-xl bg-slate-50 p-2"><p className="font-extrabold">{faNum(u.xp)}</p><p className="text-xs text-slate-500">XP</p></div>
            <div className="rounded-xl bg-slate-50 p-2"><p className="font-extrabold">{fa(u.gamesPlayed)}</p><p className="text-xs text-slate-500">بازی</p></div>
            <div className="rounded-xl bg-slate-50 p-2"><p className="font-extrabold">{u.online ? 'آنلاین' : ago(u.lastSeenAt)}</p><p className="text-xs text-slate-500">وضعیت</p></div>
          </div>
          {u.status === 'SUSPENDED' && u.suspendedUntil && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">تعلیق تا {faDate(u.suspendedUntil)}{u.statusReason && ` — ${u.statusReason}`}</p>}
          {u.status === 'BANNED' && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">این حساب مسدود است{u.statusReason && ` — ${u.statusReason}`}</p>}
          {d.currentRoomId && (
            <button className="btn w-full bg-accent-400/15 text-accent-600" onClick={() => router.push(`/room/${d.currentRoomId}`)}>الان در یک اتاق است؛ نظارت</button>
          )}

          {!u.isAdmin && (
            <div data-editor-role className="flex items-center gap-3 rounded-2xl border-2 border-slate-100 p-3">
              <div className="flex-1">
                <p className="font-bold">ادمین محتوا</p>
                <p className="text-xs text-slate-500">فقط می‌تواند سوال و لغت اضافه کند؛ ویرایش، حذف و بقیه‌ی پنل در دست شماست.</p>
              </div>
              <Toggle checked={u.isEditor} onChange={(v) => setEditor(v)} disabled={busy} label="ادمین محتوا" />
            </div>
          )}

          {!u.isAdmin && (
            <div className="space-y-3 rounded-2xl border-2 border-slate-100 p-3">
              <input className={inputCls} placeholder="دلیل (اختیاری)" value={reason} onChange={(e) => setReason(e.target.value)} />
              {u.status === 'ACTIVE' ? (
                <>
                  <div className="flex items-center gap-2">
                    <select className={clsx(inputCls, 'flex-1')} value={days} onChange={(e) => setDays(Number(e.target.value))}>
                      <option value={0.0417}>۱ ساعت</option>
                      <option value={1}>۱ روز</option>
                      <option value={3}>۳ روز</option>
                      <option value={7}>۷ روز</option>
                      <option value={30}>۳۰ روز</option>
                    </select>
                    <button className="btn bg-amber-500 px-4 py-2.5 text-white" disabled={busy} onClick={() => act('suspend')}>تعلیق</button>
                  </div>
                  <button className="btn w-full bg-rose-600 py-2.5 text-white" disabled={busy} onClick={() => act('ban')}>مسدود کردن دائمی</button>
                </>
              ) : (
                <button className="btn w-full bg-emerald-600 py-2.5 text-white" disabled={busy} onClick={() => act('restore')}>رفع محدودیت</button>
              )}
            </div>
          )}

          <div>
            <p className="mb-2 text-sm font-bold text-slate-600">بازی‌های اخیر</p>
            <div className="max-h-60 space-y-1.5 overflow-y-auto">
              {d.games.length === 0 && <p className="text-sm text-slate-400">بازی‌ای ثبت نشده</p>}
              {d.games.map((g) => (
                <button key={g.roomId} onClick={() => router.push(`/history/${g.roomId}`)} className="flex w-full items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-right text-sm">
                  <span className="flex-1 truncate font-semibold">{g.name}</span>
                  <span className="text-xs text-slate-500">#{fa(g.rank ?? 0)} · {fa(g.correct)}/{fa(g.total)}</span>
                  {g.kicked && <span className="chip bg-rose-100 text-rose-600">اخراج</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export default function UsersPage() {
  return (
    <Suspense>
      <UsersInner />
    </Suspense>
  );
}
