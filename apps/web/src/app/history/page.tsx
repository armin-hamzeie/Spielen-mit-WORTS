'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/components/providers';
import { Empty, Header, LevelBadge, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, fa } from '@/lib/fa';
import { MODE_INFO, type GameMode } from '@/lib/types';

interface H { roomId: string; name: string; level: string; kind: 'MULTI' | 'PRACTICE' | 'DAILY'; mode: GameMode; endedAt: string; rank: number; correct: number; total: number; xpGained: number; players: number }

export default function History() {
  const { me } = useAuth();
  const [items, setItems] = useState<H[] | null>(null);
  useEffect(() => {
    if (me) api<H[]>('/history').then(setItems).catch(() => setItems([]));
  }, [me]);
  return (
    <Screen nav>
      <Header title="تاریخچه بازی‌ها" />
      <div className="space-y-3 px-5">
        {!items ? (
          [0, 1, 2].map((i) => <div key={i} className="skeleton h-20" />)
        ) : items.length === 0 ? (
          <Empty icon="📜" title="هنوز بازی‌ای نکردی" text="بازی‌هایت با همه جزئیات اینجا ذخیره می‌شوند." />
        ) : (
          items.map((h, i) => {
            const pct = h.total ? Math.round((h.correct / h.total) * 100) : 0;
            return (
              <motion.div key={h.roomId} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.04 } }}>
                <Link href={`/history/${h.roomId}`} className="card flex items-center gap-3 p-4 active:scale-[0.99]">
                  <div className={clsx('grid size-12 place-items-center rounded-2xl text-lg font-extrabold', h.rank === 1 && h.players > 1 ? 'bg-accent-400/20 text-accent-600' : 'bg-brand-50 text-brand-600')}>
                    {h.kind === 'DAILY' ? '📅' : h.kind === 'PRACTICE' ? '📝' : h.players > 1 ? `#${fa(h.rank)}` : MODE_INFO[h.mode]?.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-extrabold">{h.name}</p>
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                      <LevelBadge level={h.level} />
                      <span>{fa(h.players)} نفر</span>
                      <span>· {ago(h.endedAt)}</span>
                    </div>
                  </div>
                  <div className="text-left">
                    <p className={clsx('text-lg font-extrabold', pct >= 80 ? 'text-emerald-600' : pct >= 50 ? 'text-accent-600' : 'text-bad')}>{fa(pct)}٪</p>
                    <p className="text-xs text-slate-400"><bdi dir="ltr">+{fa(h.xpGained)} XP</bdi></p>
                  </div>
                </Link>
              </motion.div>
            );
          })
        )}
      </div>
    </Screen>
  );
}
