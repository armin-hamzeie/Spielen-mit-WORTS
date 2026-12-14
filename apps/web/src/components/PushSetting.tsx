'use client';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { errMsg } from '@/lib/api';
import { disablePush, enablePush, pushStatus, type PushStatus } from '@/lib/push';
import { IBell, IBellLine } from './Icons';
import { useToast } from './providers';
import { Spinner, Toggle } from './ui';

const HINT: Record<PushStatus, string> = {
  on: 'دعوت به بازی و پیام دوستان حتی وقتی اپ بسته است می‌رسد',
  off: 'روشن کن تا دعوت‌ها و پیام‌ها را از دست ندهی',
  denied: 'اعلان‌ها در تنظیمات مرورگر مسدود شده‌اند',
  unsupported: 'برای اعلان، اپ را روی گوشی اندروید نصب کن',
};

/** Notification switch (profile) or a call-to-action banner (friends page). */
export function PushSetting({ variant = 'card' }: { variant?: 'card' | 'banner' | 'row' }) {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    pushStatus().then(setStatus).catch(() => setStatus('unsupported'));
  }, []);

  async function toggle(on: boolean) {
    setBusy(true);
    try {
      const s = on ? await enablePush() : await disablePush();
      setStatus(s);
      if (on && s === 'on') toast('اعلان‌ها روشن شد 🔔', 'success');
      if (on && s === 'denied') toast('اجازه اعلان داده نشد', 'error');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (variant === 'row') return <PushRow status={status} busy={busy} toggle={toggle} />;
  if (!status) return null;
  if (variant === 'banner') {
    if (status === 'on' || status === 'unsupported') return null;
    return (
      <button onClick={() => toggle(true)} disabled={busy || status === 'denied'} className="mx-5 mt-4 flex w-[calc(100%-2.5rem)] items-center gap-3 rounded-2xl bg-white/15 p-3 text-right">
        <span className="grid size-10 place-items-center rounded-xl bg-accent-500"><IBell size={20} /></span>
        <span className="flex-1 text-sm font-bold">{status === 'denied' ? HINT.denied : 'اعلان‌ها را روشن کن تا دعوت و پیام دوستانت را از دست ندهی'}</span>
        {busy ? <Spinner /> : status !== 'denied' && <span className="text-white/70">←</span>}
      </button>
    );
  }
  return (
    <div className="card mx-5 mt-4 flex items-center gap-3 p-4">
      <span className={clsx('grid size-12 place-items-center rounded-2xl', status === 'on' ? 'bg-accent-400/20 text-accent-600' : 'bg-slate-100 text-slate-400')}>
        <IBell />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-extrabold">اعلان‌ها</p>
        <p className="text-xs text-slate-500">{HINT[status]}</p>
      </div>
      {busy ? <Spinner className="text-accent-500" /> : <Toggle checked={status === 'on'} onChange={toggle} label="اعلان‌ها" />}
    </div>
  );
}

function PushRow({ status, busy, toggle }: { status: PushStatus | null; busy: boolean; toggle: (on: boolean) => void }) {
  const hint = !status || status === 'on' || status === 'off' ? 'دعوت به بازی و پیام دوستان، حتی وقتی اپ بسته است' : HINT[status];
  return (
    <div className="flex items-center gap-3 py-3.5" data-push-row={status ?? 'loading'}>
      <span className="grid size-10 flex-none place-items-center rounded-xl bg-[#FFF3D6] text-[#B7791F]">
        <IBellLine size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-bold">اعلان‌ها</p>
        <p className="mt-0.5 text-xs text-[#6B6A85]">{hint}</p>
      </div>
      {busy ? <Spinner className="text-[#4C46D8]" /> : <Toggle tone="brand" checked={status === 'on'} onChange={toggle} label="اعلان‌ها" disabled={!status || status === 'denied' || status === 'unsupported'} />}
    </div>
  );
}
