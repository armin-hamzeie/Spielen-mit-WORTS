'use client';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { IGem } from '@/components/Icons';
import { Podium } from '@/components/Podium';
import { useAuth } from '@/components/providers';
import { Empty, Header, Screen, Segmented } from '@/components/ui';
import { api } from '@/lib/api';
import { fa, faNum } from '@/lib/fa';

interface Row { id: string; displayName: string | null; avatar: string; xp: number }
interface Board { top: Row[]; weekly: Row[]; me: { id: string; xp: number; rank: number } }

export default function Leaderboard() {
  const { me } = useAuth();
  const [tab, setTab] = useState<'weekly' | 'top'>('weekly');
  const [data, setData] = useState<Board | null>(null);
  useEffect(() => {
    if (me) api<Board>('/leaderboard').then(setData).catch(() => undefined);
  }, [me]);
  const rows = data ? data[tab] : null;

  return (
    <Screen nav>
      <Header title="رتبه‌بندی" />
      <div className="px-5">
        <div className="rounded-2xl bg-white p-1 shadow-soft">
          <Segmented layoutId="lb-tab" value={tab} onChange={setTab} options={[{ value: 'weekly', label: 'این هفته' }, { value: 'top', label: 'کل' }]} />
        </div>
      </div>
      {!rows ? (
        <div className="mt-10 space-y-3 px-5">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-16" />)}</div>
      ) : rows.length === 0 ? (
        <Empty icon="🏆" title="هنوز کسی امتیاز نگرفته" text="اولین بازی را انجام بده و صدرنشین شو!" />
      ) : (
        <motion.div key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-12">
          <Podium
            entries={rows.map((r, i) => ({
              id: r.id,
              name: r.displayName ?? 'بازیکن',
              avatar: r.avatar,
              rank: i + 1,
              highlight: r.id === me?.id,
              value: (<><IGem size={13} /> {faNum(r.xp)}</>),
            }))}
          />
        </motion.div>
      )}
      {data && tab === 'top' && (
        <div className="mx-5 mt-5 flex items-center justify-between rounded-2xl glass px-4 py-3 text-sm font-bold">
          <span>رتبه‌ی تو</span>
          <span>#{fa(data.me.rank)} · {faNum(data.me.xp)} XP</span>
        </div>
      )}
    </Screen>
  );
}
