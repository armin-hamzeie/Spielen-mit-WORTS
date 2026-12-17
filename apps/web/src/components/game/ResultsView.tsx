'use client';
import confetti from 'canvas-confetti';
import { cue } from '@/lib/feedback';
import { motion } from 'motion/react';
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

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <p className={accent ? 'text-xl font-extrabold text-accent-300' : 'text-xl font-extrabold'}>{value}</p>
      <p className="mt-0.5 text-xs text-white/70">{label}</p>
    </div>
  );
}
