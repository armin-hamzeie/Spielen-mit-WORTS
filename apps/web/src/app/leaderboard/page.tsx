'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { PlayerSheet, type SheetPlayer } from '@/components/game/PlayerSheet';
import { IDiamond, ITrophy } from '@/components/Icons';
import { useAuth } from '@/components/providers';
import { Screen, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fa, faNum } from '@/lib/fa';

interface Row { id: string; displayName: string | null; avatar: string; xp: number; level: string; streak: number; games: number }
interface Board {
  top: Row[];
  weekly: Row[];
  me: { id: string; xp: number; rank: number; players: number };
  meWeekly: { xp: number; rank: number | null; players: number };
}
type Tab = 'weekly' | 'top';

// Same soft language as the profile: light page, brand band, white cards with large radii.
const BAND = '#4C46D8';
const MUTED = 'text-[#6B6A85]';
const MEDAL = {
  1: { ring: 'from-[#FFD66B] to-[#F5A524]', chip: 'bg-[#FFF3D6] text-[#7A4F00]', base: 'from-white/40 to-white/[0.12]', h: 'h-[112px]', label: 'طلا' },
  2: { ring: 'from-[#E6E9F5] to-[#AEB6D3]', chip: 'bg-white/90 text-[#3F39C4]', base: 'from-white/30 to-white/[0.08]', h: 'h-[84px]', label: 'نقره' },
  3: { ring: 'from-[#F7C59F] to-[#D9824B]', chip: 'bg-white/90 text-[#9A4A16]', base: 'from-white/25 to-white/[0.06]', h: 'h-[64px]', label: 'برنز' },
} as const;

const name = (r: Row) => r.displayName || 'بازیکن';

export default function Leaderboard() {
  const { me } = useAuth();
  const [tab, setTab] = useState<Tab>('weekly');
  const [data, setData] = useState<Board | null>(null);
  const [picked, setPicked] = useState<SheetPlayer | null>(null);
  const [meVisible, setMeVisible] = useState(true);
  const myRow = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (me) api<Board>('/leaderboard').then(setData).catch(() => undefined);
  }, [me]);

  const rows = data ? data[tab] : null;
  const myIdx = rows && me ? rows.findIndex((r) => r.id === me.id) : -1;
  const mine = data ? (tab === 'top' ? { rank: data.me.rank, xp: data.me.xp, players: data.me.players } : data.meWeekly) : null;
  // how far is the next place up
  const gap = rows && myIdx > 0 ? rows[myIdx - 1].xp - rows[myIdx].xp + 1 : null;

  // the "my rank" bar shows while my own row is out of view (or I am not in the list at all)
  useEffect(() => {
    const el = myRow.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setMeVisible(e.isIntersecting), { rootMargin: '0px 0px -96px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [rows, tab]);
  const showBar = !!mine && !!me && (myIdx < 0 || !meVisible);

  const open = (r: Row) => r.id !== me?.id && setPicked({ id: r.id, displayName: name(r), avatar: r.avatar });

  if (!me) return <Screen nav bg="bg-[#F3F2FB]"><div className="m-auto text-[#4C46D8]"><Spinner /></div></Screen>;

  const podium = rows?.slice(0, 3) ?? [];
  const rest = rows?.slice(3) ?? [];

  return (
    <Screen nav bg="bg-[#F3F2FB]" className="text-[#17163A]">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[452px] overflow-hidden rounded-b-[40px]" style={{ background: `linear-gradient(170deg, #5B55E6 0%, ${BAND} 55%, #3E38BD 100%)` }}>
        <div className="absolute -top-[110px] -left-[80px] size-[260px] rounded-full bg-white/[0.07]" />
        <div className="absolute top-[150px] -right-[60px] size-[170px] rounded-full bg-white/[0.06]" />
        <motion.div animate={{ opacity: [0.35, 0.6, 0.35] }} transition={{ duration: 5, repeat: Infinity }} className="absolute top-[120px] left-1/2 size-[220px] -translate-x-1/2 rounded-full bg-[#FFD66B]/20 blur-3xl" />
      </div>

      <div className="relative px-5 pt-4" data-leaderboard="v2">
        <div className="flex h-12 items-center justify-center gap-2 text-white">
          <ITrophy size={20} />
          <h1 className="text-lg font-extrabold">رتبه‌بندی</h1>
        </div>
        <p className="text-center text-[13px] text-white/70">
          {data ? `${fa(tab === 'top' ? data.me.players : data.meWeekly.players)} بازیکن ${tab === 'weekly' ? 'در ۷ روز گذشته' : 'در کل'}` : '\u00a0'}
        </p>

        {/* tabs */}
        <div className="mx-auto mt-3 flex w-full max-w-[280px] rounded-full bg-white/[0.14] p-1" role="tablist">
          {(['weekly', 'top'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className="relative flex-1 rounded-full py-2 text-sm font-extrabold" data-lb-tab={t}>
              {tab === t && <motion.span layoutId="lb-pill" className="absolute inset-0 rounded-full bg-white shadow-[0_6px_16px_rgba(20,16,90,0.25)]" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span className={clsx('relative transition-colors', tab === t ? 'text-[#3F39C4]' : 'text-white/85')}>{t === 'weekly' ? 'این هفته' : 'همه‌ی زمان‌ها'}</span>
            </button>
          ))}
        </div>

        {/* podium */}
        <div className="mt-9 min-h-[236px]">
          {!rows ? (
            <div className="flex items-end justify-center gap-3 pt-6">
              {[76, 104, 58].map((h, i) => (
                <div key={i} className="flex w-[30%] flex-col items-center gap-2">
                  <div className="size-16 animate-pulse rounded-full bg-white/20" />
                  <div className="w-full animate-pulse rounded-t-3xl bg-white/15" style={{ height: h }} />
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center pt-8 text-center text-white">
              <span className="text-5xl">🏆</span>
              <p className="mt-3 text-lg font-extrabold">هنوز کسی امتیاز نگرفته</p>
              <p className="mt-1 text-sm text-white/75">اولین بازی را انجام بده و صدرنشین شو!</p>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div key={tab} exit={{ opacity: 0, transition: { duration: 0.12 } }} className="flex items-end justify-center gap-2.5" dir="ltr" data-lb-podium>
                {[podium[1], podium[0], podium[2]].map((r, slot) => {
                  if (!r) return <div key={`empty-${slot}`} className="w-[30%]" />;
                  const place = (podium.indexOf(r) + 1) as 1 | 2 | 3;
                  const m = MEDAL[place];
                  const d = place === 1 ? 0.28 : place === 2 ? 0.14 : 0;
                  const isMe = r.id === me.id;
                  return (
                    <button key={r.id} onClick={() => open(r)} className={clsx('flex flex-col items-center', place === 1 ? 'w-[36%]' : 'w-[30%]')} data-lb-place={place}>
                      <motion.div initial={{ opacity: 0, y: 24, scale: 0.7 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: d + 0.2, type: 'spring', stiffness: 300, damping: 18 }} className="relative flex flex-col items-center">
                        {place === 1 && (
                          <motion.span initial={{ y: -14, opacity: 0, rotate: -25 }} animate={{ y: 0, opacity: 1, rotate: 0 }} transition={{ delay: 0.7, type: 'spring', stiffness: 320, damping: 12 }} className="absolute -top-8 text-[30px] drop-shadow-[0_4px_8px_rgba(0,0,0,0.25)]">
                            👑
                          </motion.span>
                        )}
                        <div className={clsx('rounded-full bg-gradient-to-br p-[3px] shadow-[0_10px_24px_rgba(20,16,90,0.35)]', m.ring)}>
                          <Avatar avatar={r.avatar} size={place === 1 ? 82 : 64} className="border-[3px] border-white" />
                        </div>
                        <span className={clsx('absolute -bottom-2 grid size-7 place-items-center rounded-full bg-gradient-to-br text-xs font-extrabold text-white ring-[3px] ring-[#4C46D8]', m.ring)}>{fa(place)}</span>
                      </motion.div>
                      <p dir="auto" className={clsx('mt-4 max-w-full truncate px-1 text-center font-extrabold', place === 1 ? 'text-[15px]' : 'text-[13px]', isMe ? 'text-[#FFD66B]' : 'text-white')}>
                        {name(r)}
                        {isMe && ' (تو)'}
                      </p>
                      <span dir="rtl" className={clsx('mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold', m.chip)}>
                        <IDiamond size={12} /> {faNum(r.xp)}
                      </span>
                      <motion.div
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ delay: d, type: 'spring', stiffness: 160, damping: 20 }}
                        style={{ originY: 1 }}
                        className={clsx('relative mt-2.5 w-full overflow-hidden rounded-t-[22px] border border-b-0 border-white/25 bg-gradient-to-b', m.base, m.h)}
                      >
                        <div className="absolute inset-x-3 top-2 h-1 rounded-full bg-white/30" />
                        <span className="absolute inset-x-0 top-4 text-center text-3xl font-extrabold text-white/35">{fa(place)}</span>
                      </motion.div>
                    </button>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>

      {/* the rest of the table */}
      {rows && rows.length > 0 && (
        <motion.section key={tab} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, type: 'spring', stiffness: 260, damping: 28 }} className="relative z-10 mx-4 -mt-5 rounded-[28px] bg-white p-2 shadow-[0_12px_32px_rgba(40,36,120,0.12)]" data-lb-list>
          {rest.length === 0 ? (
            <p className={clsx('px-4 py-6 text-center text-sm', MUTED)}>فعلاً فقط همین سه نفر امتیاز دارند. تو چهارمی باش! 💪</p>
          ) : (
            rest.map((r, i) => {
              const rank = i + 4;
              const isMe = r.id === me.id;
              return (
                <div
                  key={r.id}
                  ref={isMe ? myRow : undefined}
                  // long lists: rows off screen are not laid out until scrolled to (smooth scrolling with hundreds of players)
                  style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 64px', animationDelay: i < 12 ? `${0.3 + i * 0.035}s` : undefined }}
                  className={clsx(i < 12 && 'lb-rise', i > 0 && !isMe && rest[i - 1]?.id !== me.id && 'border-t border-[#F0EFF6]', isMe && 'my-0.5 rounded-[20px] bg-[#ECEBFF] ring-1 ring-[#4C46D8]/20')}
                  data-lb-row={rank}
                  data-lb-me={isMe || undefined}
                >
                  <button onClick={() => open(r)} disabled={isMe} className="flex w-full items-center gap-3 px-2.5 py-2.5 text-right">
                    <span className={clsx('grid h-8 min-w-8 shrink-0 place-items-center rounded-xl px-1 text-sm font-extrabold', isMe ? 'bg-[#4C46D8] text-white' : 'bg-[#F3F2FB] text-[#6B6A85]')}>{fa(rank)}</span>
                    <Avatar avatar={r.avatar} size={42} />
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="block truncate text-[15px] font-extrabold">
                        {name(r)}
                        {isMe && <span className="text-[#4C46D8]"> (تو)</span>}
                      </span>
                      <span className={clsx('mt-0.5 flex items-center gap-1.5 text-xs', MUTED)}>
                        <span className="de rounded-md bg-[#F3F2FB] px-1.5 font-bold text-[#3F39C4]">{r.level}</span>
                        <span>{fa(r.games)} بازی</span>
                        {r.streak > 1 && <span className="font-bold text-[#EA580C]">🔥 {fa(r.streak)}</span>}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FFF3D6] px-2.5 py-1 text-[13px] font-extrabold text-[#7A4F00]">
                      <IDiamond size={13} /> {faNum(r.xp)}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </motion.section>
      )}
      {rows && rows.length >= 100 && <p className={clsx('mt-3 text-center text-xs', MUTED)}>۱۰۰ نفر اول نمایش داده می‌شوند</p>}
      <div className="h-24" />

      {/* my place, pinned above the nav while my own row is not on screen */}
      <AnimatePresence>
        {showBar && mine && (
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="fixed inset-x-0 z-30 mx-auto max-w-md px-4"
            style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
            data-lb-mebar
          >
            <div className="flex items-center gap-3 rounded-[22px] px-3 py-2.5 text-white shadow-[0_14px_30px_rgba(40,36,140,0.4)]" style={{ background: `linear-gradient(135deg, #5B55E6, ${BAND})` }}>
              <span className="grid h-9 min-w-9 place-items-center rounded-xl bg-white/20 px-1 text-sm font-extrabold">{mine.rank ? fa(mine.rank) : '–'}</span>
              <Avatar avatar={me.avatar} size={38} className="border-2 border-white/70" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold">رتبه‌ی تو{mine.rank ? `: ${fa(mine.rank)} از ${fa(Math.max(mine.players, mine.rank))}` : ''}</span>
                <span className="block truncate text-xs text-white/75">
                  {!mine.rank ? 'این هفته هنوز بازی نکرده‌ای؛ یک بازی کن تا وارد جدول شوی' : gap && gap > 0 ? `${faNum(gap)} XP تا رتبه‌ی بالاتر` : mine.rank === 1 ? 'صدرنشینی! همین‌طور ادامه بده 🏆' : 'بازی کن تا بالاتر بروی'}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-extrabold text-[#3F39C4]">
                <IDiamond size={12} /> {faNum(mine.xp)}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <PlayerSheet player={picked} onClose={() => setPicked(null)} />
    </Screen>
  );
}
