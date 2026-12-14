'use client';
import clsx from 'clsx';
import { cue } from '@/lib/feedback';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useAuth } from '../providers';
import { Avatar } from '../Avatar';
import { IClock, ICheck } from '../Icons';
import { clock, fa } from '@/lib/fa';
import type { RoomPlayer } from '@/lib/types';

/** Server-synced clock that re-renders every `ms`. */
export function useServerNow(ms = 250) {
  const { now } = useAuth();
  const [t, setT] = useState(now());
  useEffect(() => {
    const id = setInterval(() => setT(now()), ms);
    return () => clearInterval(id);
  }, [now, ms]);
  return t;
}

export function TimerPill({ endsAt, total }: { endsAt: number; total: number }) {
  const now = useServerNow(250);
  const left = Math.max(0, endsAt - now);
  const urgent = left < 15_000;
  const pct = Math.max(0, Math.min(1, left / total));
  return (
    <div className={clsx('relative flex items-center gap-1.5 overflow-hidden rounded-full px-3 py-1.5 text-sm font-extrabold tabular-nums transition-colors', urgent ? 'bg-bad text-white' : 'bg-white text-brand-700')}>
      <motion.span className="absolute inset-y-0 right-0 bg-black/5" animate={{ width: `${(1 - pct) * 100}%` }} transition={{ ease: 'linear', duration: 0.25 }} />
      <IClock size={16} className={clsx('relative', urgent && 'animate-pulse')} />
      <span className="relative">{clock(left)}</span>
    </div>
  );
}

/** Circular per-question timer for the speed race. */
export function RingTimer({ startAt, endsAt }: { startAt: number; endsAt: number }) {
  const now = useServerNow(100);
  const total = endsAt - startAt;
  const left = Math.min(total, Math.max(0, endsAt - now));
  const pct = total > 0 ? left / total : 0;
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid size-12 place-items-center">
      <svg viewBox="0 0 48 48" className="absolute inset-0 -rotate-90">
        <circle cx="24" cy="24" r={r} stroke="rgb(255 255 255 / 0.25)" strokeWidth="5" fill="none" />
        <circle cx="24" cy="24" r={r} stroke={pct < 0.3 ? '#ef4444' : '#ffb547'} strokeWidth="5" fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: 'stroke-dashoffset 100ms linear' }} />
      </svg>
      <span className="text-sm font-extrabold tabular-nums">{fa(Math.ceil(left / 1000))}</span>
    </div>
  );
}

export function ProgressDots({ total, current }: { total: number; current: number }) {
  return (
    <div className="flex gap-1 px-5">
      {Array.from({ length: total }).map((_, i) => (
        <div key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20">
          <motion.div className="h-full rounded-full bg-white" initial={false} animate={{ width: i < current ? '100%' : i === current ? '35%' : '0%' }} transition={{ type: 'spring', stiffness: 200, damping: 30 }} />
        </div>
      ))}
    </div>
  );
}

/** Live progress of everybody in the room (answers given, never correctness). */
export function RivalsStrip({ players, total, meId }: { players: RoomPlayer[]; total: number; meId: string }) {
  return (
    <div className="no-scrollbar flex gap-3 overflow-x-auto px-5 py-2">
      {players.map((p) => {
        const pct = total ? p.answered / total : 0;
        const r = 19;
        const c = 2 * Math.PI * r;
        return (
          <div key={p.id} className={clsx('flex shrink-0 flex-col items-center gap-1', p.left && 'opacity-40')}>
            <div className="relative grid size-12 place-items-center">
              <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90">
                <circle cx="22" cy="22" r={r} stroke="rgb(255 255 255 / 0.2)" strokeWidth="3" fill="none" />
                <motion.circle cx="22" cy="22" r={r} stroke={p.finished ? '#22c55e' : '#ffb547'} strokeWidth="3" fill="none" strokeLinecap="round" strokeDasharray={c} initial={false} animate={{ strokeDashoffset: c * (1 - pct) }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
              </svg>
              <Avatar avatar={p.avatar} size={36} dim={!p.connected} />
              {p.finished && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -bottom-0.5 -left-0.5 grid size-4 place-items-center rounded-full bg-emerald-500 text-white">
                  <ICheck size={10} strokeWidth={3} />
                </motion.span>
              )}
            </div>
            <span className={clsx('max-w-14 truncate text-[10px] font-bold', p.id === meId ? 'text-accent-300' : 'text-white/80')}>{p.id === meId ? 'تو' : p.displayName}</span>
          </div>
        );
      })}
    </div>
  );
}

/** 3-2-1 countdown synced to the server start time. */
export function Countdown({ startAt }: { startAt: number }) {
  const now = useServerNow(50);
  const left = startAt - now;
  const n = Math.ceil(left / 1000);
  const label = n > 3 ? null : n >= 1 ? fa(n) : 'Los!';
  useEffect(() => {
    if (label) cue(label === 'Los!' ? 'go' : 'tick');
  }, [label]);
  if (left < -600) return null;
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-brand-900/60 backdrop-blur-sm">
      <AnimatePresence mode="popLayout">
        {label && (
          <motion.div
            key={label}
            initial={{ scale: 2.2, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.4, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18 }}
            className={clsx('grid size-44 place-items-center rounded-full font-extrabold shadow-glow', label === 'Los!' ? 'de text-5xl' : 'text-8xl')}
            style={{ backgroundImage: 'linear-gradient(135deg,#ffb547,#f58a12)' }}
          >
            {label}
          </motion.div>
        )}
      </AnimatePresence>
      <p className="absolute bottom-[22%] text-lg font-bold text-white/85">آماده باش…</p>
    </div>
  );
}
