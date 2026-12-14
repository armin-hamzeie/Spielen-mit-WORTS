'use client';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Avatar } from '@/components/Avatar';
import { AvatarPicker } from '@/components/AvatarPicker';
import { IBook, IEdit, IFlame, IGem, IHistory, ILogout, IShield, ITrophy } from '@/components/Icons';
import { PushSetting } from '@/components/PushSetting';
import { useAuth, useToast } from '@/components/providers';
import { Header, Screen, Segmented, Sheet, Spinner, Toggle } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fa, faNum } from '@/lib/fa';
import { LEVELS, type Level, type Me } from '@/lib/types';
import { cue, setSoundOn, soundOn } from '@/lib/feedback';

interface Stats { games: number; wins: number; accuracy: number; mistakesOpen: number; mistakesMastered: number; streak: number; bestStreak: number; xp: number }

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

  if (!me) return <Screen nav><div className="m-auto"><Spinner /></div></Screen>;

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

  const cards = stats
    ? [
        { icon: <ITrophy size={20} />, label: 'بازی', value: fa(stats.games) },
        { icon: <span className="text-lg">🥇</span>, label: 'برد', value: fa(stats.wins) },
        { icon: <span className="text-lg">🎯</span>, label: 'دقت', value: `${fa(stats.accuracy)}٪` },
        { icon: <IFlame size={20} className="text-accent-500" />, label: 'بهترین استریک', value: fa(stats.bestStreak) },
      ]
    : [];

  return (
    <Screen nav>
      <Header title="پروفایل" right={me.canEditContent ? <Link href={me.isAdmin ? '/admin' : '/admin/questions'} className="grid size-10 place-items-center rounded-full glass" aria-label={me.isAdmin ? 'پنل مدیریت' : 'پنل محتوا'}><IShield size={20} /></Link> : undefined} />
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center px-5">
        <div className="relative">
          <Avatar avatar={me.avatar} size={104} ring="white" />
          <button onClick={() => (setName(me.displayName ?? ''), setAvatar(me.avatar), setEdit(true))} aria-label="ویرایش" className="absolute -bottom-1 -left-1 grid size-9 place-items-center rounded-full bg-accent-500 shadow-glow">
            <IEdit size={18} />
          </button>
        </div>
        <h2 className="mt-3 text-2xl font-extrabold">{me.displayName}</h2>
        <p className="de mt-1 text-sm text-white/70" dir="ltr">{fa(me.phone)}</p>
        <div className="mt-3 flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-sm font-extrabold text-brand-700 shadow-soft">
          <IGem size={16} className="text-accent-500" /> {faNum(me.xp)} XP
        </div>
      </motion.div>

      <div className="mt-6 grid grid-cols-4 gap-2 px-5">
        {(stats ? cards : Array.from({ length: 4 })).map((c, i) =>
          c ? (
            <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.05 } }} className="card flex flex-col items-center gap-1 p-3 text-center">
              <span className="text-brand-600">{(c as (typeof cards)[number]).icon}</span>
              <span className="text-lg font-extrabold">{(c as (typeof cards)[number]).value}</span>
              <span className="text-[11px] text-slate-500">{(c as (typeof cards)[number]).label}</span>
            </motion.div>
          ) : (
            <div key={i} className="skeleton h-24" />
          ),
        )}
      </div>

      <Link href="/mistakes" className="card mx-5 mt-4 flex items-center gap-3 p-4">
        <span className="grid size-12 place-items-center rounded-2xl bg-rose-50 text-bad"><IBook /></span>
        <div className="flex-1">
          <p className="font-extrabold">دفتر اشتباه‌ها</p>
          <p className="text-xs text-slate-500">{stats ? `${fa(stats.mistakesOpen)} مورد برای مرور · ${fa(stats.mistakesMastered)} مورد یاد گرفتی` : '…'}</p>
        </div>
        <span className="text-slate-300">←</span>
      </Link>

      <Link href="/history" className="card mx-5 mt-4 flex items-center gap-3 p-4">
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600"><IHistory /></span>
        <div className="flex-1">
          <p className="font-extrabold">تاریخچه بازی‌ها</p>
          <p className="text-xs text-slate-500">نتیجه‌ها و مرور هوشمند بازی‌های قبلی</p>
        </div>
        <span className="text-slate-300">←</span>
      </Link>

      <div className="card mx-5 mt-4 p-4">
        <p className="mb-3 text-sm font-bold text-slate-600">سطح من (برای چالش روزانه)</p>
        <Segmented layoutId="pf-level" value={me.preferredLevel} onChange={setLevel} options={LEVELS.map((l) => ({ value: l, label: <span className="de">{l}</span> }))} />
      </div>

      <SoundSetting />
      <PushSetting />

      <button onClick={logout} className="mx-5 mt-4 flex items-center justify-center gap-2 rounded-2xl glass py-3.5 font-bold text-white/90">
        <ILogout size={18} /> خروج از حساب
      </button>

      <Sheet open={edit} onClose={() => setEdit(false)} title="ویرایش پروفایل">
        <div className="space-y-5">
          <input dir="auto" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3 outline-none focus:border-brand-400 focus:bg-white" />
          <AvatarPicker value={avatar} onChange={setAvatar} />
          <button className="btn-primary w-full" disabled={busy || name.trim().length < 2} onClick={save}>{busy ? <Spinner /> : 'ذخیره'}</button>
        </div>
      </Sheet>
    </Screen>
  );
}

const noopSubscribe = () => () => {};
function SoundSetting() {
  const stored = useSyncExternalStore(noopSubscribe, soundOn, () => true);
  const [override, setOverride] = useState<boolean | null>(null);
  const on = override ?? stored;
  return (
    <div className="card mx-5 mt-4 flex items-center justify-between p-4">
      <div>
        <p className="font-extrabold">صدا و لرزش</p>
        <p className="text-xs text-slate-500">صدای کوتاه برای جواب درست و غلط</p>
      </div>
      <Toggle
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
