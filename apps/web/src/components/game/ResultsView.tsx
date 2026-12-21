'use client';
import confetti from 'canvas-confetti';
import { cue } from '@/lib/feedback';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { duration, fa, faSigned } from '@/lib/fa';
import type { PlayerResult, Review, RoomState } from '@/lib/types';
import { IGem } from '../Icons';
import { Podium } from '../Podium';
import { ReviewView } from '../ReviewView';
import { Segmented, Spinner } from '../ui';

export type ResultsTab = 'results' | 'review';

export function ResultsView({
  room,
  results,
  meId,
  tab,
  onTab,
  onRematch,
  rematchBusy,
  onLeave,
  note,
}: {
  room: RoomState;
  results: PlayerResult[];
  meId: string;
  tab: ResultsTab;
  onTab: (t: ResultsTab) => void;
  onRematch?: () => void;
  rematchBusy?: boolean;
  /** multiplayer: leave the room (the host closes it) */
  onLeave?: () => void;
  /** shown instead of «یک دست دیگر» when the room is gone */
  note?: string | null;
}) {
  const setTab = onTab;
  // the review belongs to the round these results are from (the room may already be on the next one)
  const [gameId] = useState(room.gameId ?? room.id);
  const [review, setReview] = useState<{ review: Review | null; aiAvailable: boolean } | null>(null);
  const router = useRouter();
  const mine = results.find((r) => r.user.id === meId);
  const speed = room.settings.mode === 'SPEED_RACE';

  useEffect(() => {
    if (!mine) return;
    const win = mine.rank === 1 && (results.length > 1 || mine.percent >= 70);
    if (!win) return;
    const t = setTimeout(() => {
      cue('win');
      const colors = ['#ffb547', '#ff8a1f', '#ffffff', '#7f84ea'];
      confetti({ particleCount: 90, spread: 75, origin: { y: 0.35 }, colors, disableForReducedMotion: true });
      setTimeout(() => confetti({ particleCount: 50, angle: 60, spread: 60, origin: { x: 0, y: 0.6 }, colors, disableForReducedMotion: true }), 250);
      setTimeout(() => confetti({ particleCount: 50, angle: 120, spread: 60, origin: { x: 1, y: 0.6 }, colors, disableForReducedMotion: true }), 400);
    }, 1100);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tab === 'review' && !review) api<{ review: Review | null; aiAvailable: boolean }>(`/history/${gameId}`).then(setReview).catch(() => setReview({ review: null, aiAvailable: false }));
  }, [tab, review, gameId]);

  const entries = results.map((r) => ({
    id: r.user.id,
    name: r.user.id === meId ? `${r.user.displayName} (تو)` : r.user.displayName,
    avatar: r.user.avatar,
    rank: r.rank,
    highlight: r.user.id === meId,
    value: (
      <>
        <IGem size={13} /> {speed ? fa(r.points) : `${fa(r.percent)}٪`}
      </>
    ),
    sub: `${fa(r.correct)} از ${fa(r.total)} درست · ${duration(r.timeMs)}${r.left ? ' · خارج شد' : ''}`,
  }));

  return (
    <div className="flex flex-1 flex-col pb-6">
      <div className="px-5">
        <div className="rounded-2xl bg-white p-1 shadow-soft">
          <Segmented
            layoutId="res-tab"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'results', label: 'نتایج' },
              { value: 'review', label: 'بررسی هوشمند' },
            ]}
          />
        </div>
      </div>

      {tab === 'results' ? (
        <>
          <div className="mt-10">
            <Podium entries={entries} />
          </div>
          {mine && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2 }} className="mx-4 mt-5 grid grid-cols-3 gap-2 rounded-3xl glass p-4 text-center">
              <Stat label="درست" value={`${fa(mine.correct)}/${fa(mine.total)}`} />
              <Stat label="زمان" value={duration(mine.timeMs)} />
              <Stat label="امتیاز تجربه" value={faSigned(mine.xpGained)} accent />
            </motion.div>
          )}
          {mine && mine.total > mine.correct && <MistakesNudge wrong={mine.total - mine.correct} practice={room.kind === 'PRACTICE'} />}
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4 }} className="mt-auto grid gap-2.5 px-5 pt-6">
            {note ? (
              <p className="rounded-2xl bg-white/15 px-4 py-3 text-center text-sm font-bold" data-room-closed-note>{note}</p>
            ) : (
              room.kind === 'MULTI' &&
              onRematch && (
                <button onClick={onRematch} disabled={rematchBusy} className="btn-primary w-full py-4 text-lg" data-rematch>
                  {rematchBusy ? <Spinner /> : 'یک دست دیگر! 🔁'}
                </button>
              )
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <button onClick={() => setTab('review')} className="btn-white" data-open-review>
                بررسی اشتباه‌ها
              </button>
              {onLeave && !note ? (
                <button onClick={onLeave} className="btn-ghost" data-leave-room>
                  خروج از اتاق
                </button>
              ) : (
                <button onClick={() => router.push('/')} className="btn-ghost">
                  بازگشت به خانه
                </button>
              )}
            </div>
          </motion.div>
        </>
      ) : (
        <div className="mt-5 px-4">
          {!review ? (
            <div className="space-y-3">
              <div className="skeleton h-40" />
              <div className="skeleton h-28" />
            </div>
          ) : review.review ? (
            <ReviewView review={review.review} roomId={room.id} aiAvailable={review.aiAvailable} />
          ) : (
            <p className="py-10 text-center text-white/80">بررسی برای این بازی در دسترس نیست.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** After a round with mistakes: they are in the notebook (profile › دفتر اشتباه‌ها); go learn them. */
function MistakesNudge({ wrong, practice }: { wrong: number; practice: boolean }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: 1.6, type: 'spring', stiffness: 300, damping: 26 }} className="mx-4 mt-3">
      <Link href="/mistakes" className="flex items-center gap-3 rounded-3xl bg-white p-3.5 text-slate-800 shadow-soft active:scale-[0.99]" data-mistakes-nudge>
        <motion.span
          animate={{ rotate: [0, -8, 8, -4, 0] }}
          transition={{ delay: 2.2, duration: 0.7 }}
          className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-accent-400 to-accent-500 text-xl shadow-md shadow-accent-500/30"
        >
          📒
        </motion.span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-brand-800">
            {practice ? `${fa(wrong)} سؤال هنوز جا نیفتاده` : `${fa(wrong)} اشتباه به دفترت اضافه شد`}
          </span>
          <span className="mt-0.5 block text-xs leading-5 text-slate-500">در پروفایل › «دفتر اشتباه‌ها» مرورشان کن تا یادشان بگیری</span>
        </span>
        <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-extrabold text-brand-700">مرور</span>
      </Link>
    </motion.div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <p className={accent ? 'text-xl font-extrabold text-accent-300' : 'text-xl font-extrabold'}>{value}</p>
      <p className="mt-0.5 text-xs text-white/70">{label}</p>
    </div>
  );
}
