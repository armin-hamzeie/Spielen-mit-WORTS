'use client';
import { motion } from 'motion/react';
import { takeNext } from '@/lib/next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { AvatarPicker } from '@/components/AvatarPicker';
import { useAuth, useToast } from '@/components/providers';
import { Screen, Segmented, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { LEVELS, type Level, type Me } from '@/lib/types';

export default function Onboarding() {
  const { me, setMe } = useAuth();
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('adventurer:start');
  const [level, setLevel] = useState<Level>('A1');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();

  const [prevMe, setPrevMe] = useState<typeof me>(null);
  if (me !== prevMe) {
    setPrevMe(me);
    if (me) {
      setName(me.displayName ?? '');
      setAvatar(me.avatar || 'adventurer:start');
      setLevel(me.preferredLevel ?? 'A1');
    }
  }

  async function save() {
    setBusy(true);
    try {
      await api('/me/level', { body: { level } });
      const updated = await api<Me>('/auth/profile', { method: 'PATCH', body: { displayName: name.trim(), avatar } });
      setMe(updated);
      router.replace(takeNext());
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen className="px-5 pt-10 pb-8">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center">
        <motion.div key={avatar} initial={{ scale: 0.7, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }}>
          <Avatar avatar={avatar} size={104} ring="white" />
        </motion.div>
        <h1 className="mt-4 text-2xl font-extrabold">پروفایلت را بساز</h1>
        <p className="mt-1 text-sm text-white/75">رقبا تو را با این اسم و آواتار می‌بینند.</p>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="card mt-6 space-y-6 p-5">
        <div>
          <label htmlFor="name" className="text-sm font-bold text-slate-600">اسم نمایشی</label>
          <input
            id="name"
            dir="auto"
            autoComplete="nickname"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثلاً سارا"
            className="mt-2 h-13 w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3 text-slate-800 outline-none transition-colors focus:border-brand-400 focus:bg-white"
          />
        </div>
        <div>
          <p className="mb-2 text-sm font-bold text-slate-600">آواتار</p>
          <AvatarPicker value={avatar} onChange={setAvatar} />
        </div>
        <div>
          <p className="mb-2 text-sm font-bold text-slate-600">سطح آلمانی‌ات (برای چالش روزانه)</p>
          <Segmented layoutId="onb-level" value={level} onChange={setLevel} options={LEVELS.map((l) => ({ value: l, label: <span className="de">{l}</span> }))} />
        </div>
        <button className="btn-primary w-full text-lg" disabled={name.trim().length < 2 || busy} onClick={save}>
          {busy ? <Spinner /> : 'بزن بریم!'}
        </button>
      </motion.div>
    </Screen>
  );
}
