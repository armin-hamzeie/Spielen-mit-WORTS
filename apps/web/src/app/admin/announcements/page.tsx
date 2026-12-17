'use client';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { AdminShell, inputCls } from '@/components/admin/AdminShell';
import { ITrash } from '@/components/Icons';
import { useAuth, useToast } from '@/components/providers';
import { Sheet, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { ago, fa } from '@/lib/fa';

interface Row {
  id: number;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  audience: number;
  seen: number;
}

/** Admin: a dialog shown once to every user who has an account right now (not to later sign-ups). */
export default function AnnouncementsAdmin() {
  const { me } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [removing, setRemoving] = useState<Row | null>(null);

  const load = useCallback(() => {
    api<Row[]>('/admin/announcements')
      .then(setRows)
      .catch((e) => toast(errMsg(e), 'error'));
  }, [toast]);

  useEffect(() => {
    if (me?.isAdmin) load();
  }, [me?.isAdmin, load]);

  async function send() {
    setBusy(true);
    try {
      await api('/admin/announcements', { body: { title: title.trim(), body: body.trim() } });
      toast('اطلاعیه برای همه کاربران فعلی فرستاده شد 📢', 'success');
      setTitle('');
      setBody('');
      setConfirmSend(false);
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    try {
      await api(`/admin/announcements/${removing.id}`, { method: 'DELETE' });
      toast('اطلاعیه حذف شد', 'success');
      setRemoving(null);
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  const ok = title.trim().length >= 2 && body.trim().length >= 2;

  return (
    <AdminShell title="اطلاعیه‌ها">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="card space-y-3 p-4">
          <h3 className="font-extrabold">اطلاعیه جدید</h3>
          <p className="text-xs leading-6 text-slate-500">به صورت یک دیالوگ، فقط یک بار به هر کاربری نشان داده می‌شود که همین الان حساب دارد؛ کسانی که بعداً ثبت‌نام کنند آن را نمی‌بینند. کاربرانی که آنلاین نیستند نوتیفیکیشن هم می‌گیرند.</p>
          <input className={inputCls} dir="auto" maxLength={80} placeholder="عنوان (مثلاً: مسابقه بزرگ جمعه)" value={title} onChange={(e) => setTitle(e.target.value)} data-ann-title />
          <textarea className={`${inputCls} min-h-36`} dir="auto" maxLength={1500} placeholder="متن اطلاعیه؛ هر خط یک بند جدا نمایش داده می‌شود" value={body} onChange={(e) => setBody(e.target.value)} data-ann-body />
          <button className="btn-primary w-full" disabled={!ok} onClick={() => setConfirmSend(true)} data-ann-send>
            ارسال برای همه
          </button>
        </section>

        <section>
          <h3 className="mb-3 font-extrabold">ارسال‌شده‌ها</h3>
          <div className="space-y-2.5">
            {!rows ? (
              [0, 1].map((i) => <div key={i} className="skeleton h-24" />)
            ) : rows.length === 0 ? (
              <p className="rounded-2xl glass p-6 text-center text-white/75">هنوز اطلاعیه‌ای نیست.</p>
            ) : (
              <AnimatePresence initial={false}>
                {rows.map((r) => (
                  <motion.div key={r.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="card p-4" data-ann-row={r.id}>
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 font-extrabold">
                          <span className="chip bg-slate-100 text-slate-600">{r.kind === 'RELEASE' ? 'تغییرات نسخه' : 'اطلاعیه'}</span>
                          <span className="truncate">{r.title}</span>
                        </p>
                        <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-slate-600" dir="auto">{r.body}</p>
                        <p className="mt-2 text-xs text-slate-400">
                          {ago(r.createdAt)} · دیده‌شده {fa(r.seen)} از {fa(r.audience)} نفر
                        </p>
                      </div>
                      <button onClick={() => setRemoving(r)} aria-label="حذف" className="grid size-8 place-items-center rounded-lg bg-rose-50 text-bad">
                        <ITrash size={16} />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            )}
          </div>
        </section>
      </div>

      <Sheet open={confirmSend} onClose={() => setConfirmSend(false)} title="ارسال اطلاعیه">
        <p className="text-center text-sm leading-7 text-slate-500">«{title.trim()}» برای همه کاربران فعلی نمایش داده می‌شود و قابل پس گرفتن از کسانی که دیده‌اند نیست.</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn-primary" onClick={send} disabled={busy} data-ann-confirm>{busy ? <Spinner /> : 'ارسال'}</button>
          <button className="btn bg-slate-100 text-slate-700" onClick={() => setConfirmSend(false)}>انصراف</button>
        </div>
      </Sheet>
      <Sheet open={!!removing} onClose={() => setRemoving(null)} title="حذف اطلاعیه">
        <p className="text-center text-sm leading-7 text-slate-500">کسانی که هنوز «{removing?.title}» را ندیده‌اند دیگر آن را نمی‌بینند.</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn bg-rose-500 text-white" onClick={remove}>حذف</button>
          <button className="btn bg-slate-100 text-slate-700" onClick={() => setRemoving(null)}>انصراف</button>
        </div>
      </Sheet>
    </AdminShell>
  );
}
