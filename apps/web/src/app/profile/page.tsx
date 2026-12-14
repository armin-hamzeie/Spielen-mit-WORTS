'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Avatar } from '@/components/Avatar';
import { AvatarPicker } from '@/components/AvatarPicker';
import { IChevronLeft, ICup, IDiamond, IFlameLine, IHistory, ILogout, IMedal, INotebook, IPencil, IShieldTall, ISound, ITarget } from '@/components/Icons';
import { PushSetting } from '@/components/PushSetting';
import { useAuth, useToast } from '@/components/providers';
import { Screen, Sheet, Spinner, Toggle } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fa, faNum } from '@/lib/fa';
import { LEVELS, type Level, type Me } from '@/lib/types';
import { cue, setSoundOn, soundOn } from '@/lib/feedback';

interface Stats { games: number; wins: number; accuracy: number; mistakesOpen: number; mistakesMastered: number; streak: number; bestStreak: number; xp: number }

// Design 1 «کارت قهرمان»: light page, brand-purple header band, white hero card.
const MUTED = 'text-[#6B6A85]';

/** Shows only the first and last four digits, e.g. ۰۹۱۲ ••• ۶۷۸۹ */
function maskPhone(phone: string) {
  if (phone.length < 8) return fa(phone);
  return `${fa(phone.slice(0, 4))} ••• ${fa(phone.slice(-4))}`;
}

const rise = (i: number) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0, transition: { delay: 0.05 + i * 0.06, type: 'spring' as const, stiffness: 380, damping: 32 } } });

export default function Profile() {
  const { me, setMe, logout } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (me) api<Stats>('/me/stats').then(setStats).catch(() => undefined);
  }, [me]);

  if (!me) return <Screen nav bg="bg-[#F3F2FB]"><div className="m-auto text-[#4C46D8]"><Spinner /></div></Screen>;

  async function setLevel(level: Level) {
    setMe({ ...me!, preferredLevel: level });
    await api('/me/level', { body: { level } }).catch((e) => toast(errMsg(e), 'error'));
  }

  async function save() {
    setBusy(true);
    try {
      setMe(await api<Me>('/auth/profile', { method: 'PATCH', body: { displayName: name.trim(), avatar } }));
      setEdit(false);
      toast('ذخیره شد', 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const stat = stats
    ? [
        { icon: <ICup size={18} />, tile: 'bg-[#ECEBFF] text-[#4C46D8]', label: 'بازی', value: fa(stats.games) },
        { icon: <IMedal size={18} />, tile: 'bg-[#FFF3D6] text-[#B7791F]', label: 'برد', value: fa(stats.wins) },
        { icon: <ITarget size={18} />, tile: 'bg-[#FDECEC] text-[#D92D20]', label: 'دقت', value: `${fa(stats.accuracy)}٪` },
        { icon: <IFlameLine size={18} />, tile: 'bg-[#FFEDE0] text-[#EA580C]', label: 'بهترین استریک', value: fa(stats.bestStreak) },
      ]
    : null;
  const mistakesTotal = stats ? stats.mistakesOpen + stats.mistakesMastered : 0;
  const masteredPct = stats && mistakesTotal ? Math.round((stats.mistakesMastered / mistakesTotal) * 100) : 0;

  return (
    <Screen nav bg="bg-[#F3F2FB]" className="text-[#17163A]">
      {/* brand band behind the header and the top of the hero card */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[260px] overflow-hidden rounded-b-[36px] bg-[#4C46D8]">
        <div className="absolute -top-[90px] -left-[70px] size-[240px] rounded-full bg-white/[0.07]" />
        <div className="absolute top-[130px] -right-[50px] size-[150px] rounded-full bg-white/[0.06]" />
      </div>

      <div className="relative flex flex-col gap-[18px] px-5 pt-4 pb-8" data-profile="hero-v1">
        <div className="flex h-12 items-center justify-between">
          <div className="w-11" />
          <h1 className="text-lg font-extrabold text-white">پروفایل</h1>
          {me.canEditContent ? (
            <Link href={me.isAdmin ? '/admin' : '/admin/questions'} aria-label={me.isAdmin ? 'پنل مدیریت' : 'پنل محتوا'} className="grid size-11 place-items-center rounded-[14px] bg-white/[0.16] text-white transition-transform active:scale-95">
              <IShieldTall size={20} />
            </Link>
          ) : (
            <div className="w-11" />
          )}
        </div>

        {/* hero card */}
        <motion.section {...rise(0)} className="flex flex-col items-center rounded-[28px] bg-white px-[18px] pt-6 pb-5 shadow-[0_12px_32px_rgba(40,36,120,0.12)]">
          <div className="relative size-[104px]">
            <div className="size-[104px] rounded-full bg-[#ECEBFF] p-1">
              <Avatar avatar={me.avatar} size={96} className="border-[3px] border-white" />
            </div>
            <button
              onClick={() => (setName(me.displayName ?? ''), setAvatar(me.avatar), setEdit(true))}
              aria-label="ویرایش پروفایل"
              className="absolute bottom-0 left-0 grid size-[34px] place-items-center rounded-full border-[3px] border-white bg-[#F97316] text-white transition-transform active:scale-90"
            >
              <IPencil size={14} strokeWidth={2.5} />
            </button>
          </div>
          <h2 dir="auto" className="mt-3 max-w-full truncate text-[22px] font-extrabold">{me.displayName}</h2>
          <p dir="ltr" className={clsx('mt-0.5 text-[13px] tracking-[1px]', MUTED)}>{maskPhone(me.phone)}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECEBFF] px-3 py-1.5 text-[13px] font-bold text-[#3F39C4]">
              سطح <span className="de">{me.preferredLevel}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3D6] px-3 py-1.5 text-[13px] font-bold text-[#7A4F00]">
              <IDiamond size={14} />
              {faNum(me.xp)} XP
            </span>
          </div>
          <div className="mt-5 mb-4 h-px w-full bg-[#EEEDF5]" />
          <div className="grid w-full grid-cols-4 gap-1 text-center" data-profile-stats>
            {(stat ?? Array.from({ length: 4 }, () => null)).map((s, i) => (
              <div key={i} className={clsx('flex min-w-0 flex-col items-center gap-1', i > 0 && 'border-r border-[#EEEDF5]')}>
                {s ? (
                  <>
                    <span className={clsx('grid size-[38px] place-items-center rounded-xl', s.tile)}>{s.icon}</span>
                    <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1, transition: { delay: 0.15 + i * 0.05 } }} className="text-xl font-extrabold">
                      {s.value}
                    </motion.span>
                    <span className={clsx('text-xs leading-tight', MUTED)}>{s.label}</span>
                  </>
                ) : (
                  <>
                    <span className="size-[38px] animate-pulse rounded-xl bg-[#F0EFF6]" />
                    <span className="mt-1 h-5 w-8 animate-pulse rounded-md bg-[#F0EFF6]" />
                    <span className="h-3 w-10 animate-pulse rounded bg-[#F0EFF6]" />
                  </>
                )}
              </div>
            ))}
          </div>
        </motion.section>

        <Group title="یادگیری" i={1}>
          <section className="rounded-[22px] bg-white px-4 py-1.5">
            <Link href="/mistakes" className="flex flex-col gap-2.5 border-b border-[#F0EFF6] py-3.5">
              <div className="flex items-center gap-3">
                <span className="grid size-[46px] flex-none place-items-center rounded-[14px] bg-[#FDECEC] text-[#D92D20]"><INotebook size={22} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-extrabold">دفتر اشتباه‌ها</p>
                  <p className={clsx('mt-0.5 text-xs', MUTED)}>{stats ? `${fa(stats.mistakesMastered)} مورد یاد گرفتی` : '…'}</p>
                </div>
                {stats && stats.mistakesOpen > 0 && (
                  <span className="flex-none rounded-full bg-[#D92D20] px-2.5 py-1 text-xs font-bold text-white">{fa(stats.mistakesOpen)} برای مرور</span>
                )}
                <IChevronLeft size={18} className="flex-none text-[#9998AE]" />
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[#F0EFF6]">
                <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(4, masteredPct)}%` }} transition={{ delay: 0.3, duration: 0.7, ease: 'easeOut' }} className="h-full rounded-full bg-[#D92D20]" />
              </div>
            </Link>
            <Link href="/history" className="flex items-center gap-3 py-3.5">
              <span className="grid size-[46px] flex-none place-items-center rounded-[14px] bg-[#ECEBFF] text-[#4C46D8]"><IHistory size={22} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-extrabold">تاریخچه بازی‌ها</p>
                <p className={clsx('mt-0.5 text-xs', MUTED)}>نتیجه‌ها و مرور هوشمند بازی‌های قبلی</p>
              </div>
              <IChevronLeft size={18} className="flex-none text-[#9998AE]" />
            </Link>
          </section>
        </Group>

        <Group title="چالش روزانه" i={2}>
          <section className="rounded-[22px] bg-white p-4">
            <p className="text-[15px] font-extrabold">سطح من</p>
            <p className={clsx('mt-0.5 text-xs', MUTED)}>سؤال‌های چالش روزانه با این سطح انتخاب می‌شوند</p>
            <div className="mt-3.5 grid grid-cols-4 gap-1 rounded-2xl bg-[#F3F2FB] p-1" role="group" aria-label="سطح من" data-profile-level>
              {LEVELS.map((l) => {
                const on = me.preferredLevel === l;
                return (
                  <button key={l} type="button" aria-pressed={on} onClick={() => setLevel(l)} className="relative h-11 rounded-xl text-[15px] font-extrabold">
                    {on && <motion.span layoutId="pf-level" className="absolute inset-0 rounded-xl bg-[#4C46D8] shadow-[0_6px_14px_rgba(76,70,216,0.35)]" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                    <span className={clsx('de relative transition-colors', on ? 'text-white' : 'text-[#4A4966]')}>{l}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </Group>

        <Group title="تنظیمات" i={3}>
          <section className="rounded-[22px] bg-white px-4 py-1">
            <SoundRow />
            <PushSetting variant="row" />
          </section>
        </Group>

        <motion.button
          {...rise(4)}
          onClick={logout}
          className="flex h-[52px] items-center justify-center gap-2 rounded-[18px] border border-[#F4D4D1] bg-white text-[15px] font-bold text-[#B42318] transition-transform active:scale-[0.98]"
        >
          <ILogout size={18} /> خروج از حساب
        </motion.button>
      </div>

      <Sheet open={edit} onClose={() => setEdit(false)} title="ویرایش پروفایل">
        <div className="space-y-5">
          <input dir="auto" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3 text-slate-800 outline-none focus:border-brand-400 focus:bg-white" />
          <AvatarPicker value={avatar} onChange={setAvatar} />
          <button className="btn-primary w-full" disabled={busy || name.trim().length < 2} onClick={save}>{busy ? <Spinner /> : 'ذخیره'}</button>
        </div>
      </Sheet>
    </Screen>
  );
}

function Group({ title, i, children }: { title: string; i: number; children: ReactNode }) {
  return (
    <motion.div {...rise(i)} className="flex flex-col gap-2">
      <h2 className={clsx('mx-1.5 text-[13px] font-bold', MUTED)}>{title}</h2>
      {children}
    </motion.div>
  );
}

const noopSubscribe = () => () => {};
function SoundRow() {
  const stored = useSyncExternalStore(noopSubscribe, soundOn, () => true);
  const [override, setOverride] = useState<boolean | null>(null);
  const on = override ?? stored;
  return (
    <div className="flex items-center gap-3 border-b border-[#F0EFF6] py-3.5">
      <span className="grid size-10 flex-none place-items-center rounded-xl bg-[#E7F6EF] text-[#0F8A5F]">
        <ISound size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-bold">صدا و لرزش</p>
        <p className={clsx('mt-0.5 text-xs', MUTED)}>صدای کوتاه برای جواب درست و غلط</p>
      </div>
      <Toggle
        tone="brand"
        label="صدا و لرزش"
        checked={on}
        onChange={(v) => {
          setSoundOn(v);
          setOverride(v);
          if (v) cue('tap');
        }}
      />
    </div>
  );
}
