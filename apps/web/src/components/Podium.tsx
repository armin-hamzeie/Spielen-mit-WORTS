'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { fa } from '@/lib/fa';
import { Avatar } from './Avatar';
import { ICrown } from './Icons';

export interface PodiumEntry {
  id: string;
  name: string;
  avatar: string;
  rank: number;
  value: ReactNode;
  sub?: ReactNode;
  highlight?: boolean;
}

const HEIGHT = { 1: 'h-36', 2: 'h-28', 3: 'h-24' } as Record<number, string>;

/** Top-3 podium (2 · 1 · 3) modelled on the results mockup, plus the rest as a list. */
export function Podium({ entries, delay = 0 }: { entries: PodiumEntry[]; delay?: number }) {
  const top = entries.slice(0, 3);
  const order = [top[1], top[0], top[2]].filter(Boolean) as PodiumEntry[];
  const rest = entries.slice(3);
  return (
    <div>
      <div className="flex items-end justify-center gap-1 px-4" dir="ltr">
        {order.map((e) => {
          const place = top.indexOf(e) + 1;
          const d = delay + (place === 1 ? 0.55 : place === 2 ? 0.3 : 0.05);
          return (
            <div key={e.id} className={clsx('flex flex-col items-center', place === 1 ? 'w-[36%]' : 'w-[30%]')}>
              <motion.div
                initial={{ opacity: 0, y: 30, scale: 0.6 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: d + 0.35, type: 'spring', stiffness: 260, damping: 16 }}
                className="relative mb-2 flex flex-col items-center"
              >
                {place === 1 && (
                  <motion.div initial={{ y: -20, opacity: 0, rotate: -20 }} animate={{ y: 0, opacity: 1, rotate: 0 }} transition={{ delay: d + 0.8, type: 'spring', stiffness: 300, damping: 12 }} className="absolute -top-7">
                    <ICrown size={40} />
                  </motion.div>
                )}
                <Avatar avatar={e.avatar} size={place === 1 ? 84 : 66} ring={place === 1 ? 'gold' : 'white'} />
                <p dir="rtl" className={clsx('mt-2 max-w-full truncate text-center font-bold', place === 1 ? 'text-base' : 'text-sm', e.highlight && 'text-accent-300')}>
                  {e.name}
                </p>
                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-extrabold text-accent-600 shadow-soft" dir="rtl">
                  {e.value}
                </span>
              </motion.div>
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: d, type: 'spring', stiffness: 140, damping: 18 }}
                style={{ originY: 1 }}
                className={clsx('relative w-full overflow-hidden rounded-t-2xl bg-gradient-to-b from-white/70 to-white/25 shadow-[inset_0_2px_0_rgb(255_255_255/0.7)]', HEIGHT[place])}
              >
                <div className="absolute inset-x-0 top-0 h-3 bg-white/60" />
                <span className="absolute inset-0 grid place-items-center text-5xl font-extrabold text-brand-500/70">{fa(e.rank)}</span>
              </motion.div>
            </div>
          );
        })}
      </div>
      {rest.length > 0 && (
        <div className="mt-3 space-y-2.5 px-4">
          {rest.map((e, i) => (
            <motion.div
              key={e.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: delay + 0.9 + i * 0.08, type: 'spring', stiffness: 300, damping: 26 }}
              className={clsx('flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-slate-800 shadow-soft', e.highlight && 'ring-2 ring-accent-400')}
            >
              <span className="w-6 text-center text-lg font-extrabold text-slate-500">{fa(e.rank)}</span>
              <Avatar avatar={e.avatar} size={42} ring="accent" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{e.name}</p>
                {e.sub && <p className="text-xs text-slate-500">{e.sub}</p>}
              </div>
              <span className="text-sm font-extrabold text-brand-700">{e.value}</span>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
