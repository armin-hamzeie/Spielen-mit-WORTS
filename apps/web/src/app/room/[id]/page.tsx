'use client';
import { AnimatePresence, motion } from 'motion/react';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { QuestionCounter, QuestionView } from '@/components/game/QuestionView';
import { ResultsView, type ResultsTab } from '@/components/game/ResultsView';
import { Countdown, ProgressDots, RingTimer, RivalsStrip, TimerPill, useServerNow } from '@/components/game/parts';
import { WaitingLobby } from '@/components/game/WaitingLobby';
import { RoomChatButton } from '@/components/chat/RoomChat';
import { ICheck, IClose } from '@/components/Icons';
import { useAuth, useToast } from '@/components/providers';
import { Empty, Header, Screen, Sheet, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { emitAck } from '@/lib/socket';
import type { AnswerFeedback, RoomState } from '@/lib/types';
import { useRoom } from '@/lib/useRoom';

export default function RoomPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const g = useRoom(id);
  const [starting, setStarting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [rematchBusy, setRematchBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [tab, setTabState] = useState<ResultsTab>('results');
  /** the room went back to the waiting room while this player was still reading the results/review */
  const [lingering, setLingering] = useState(false);
  const now = useServerNow(200);

  const leave = useCallback(async () => {
    await emitAck('room:leave', { roomId: id }).catch(() => undefined);
    router.replace('/');
  }, [id, router]);

  // the review is a step "inside" the results: the phone's back button returns to the results
  const setTab = useCallback((t: ResultsTab) => {
    if (t === 'review') history.pushState({ frageReview: true }, '');
    else if (history.state?.frageReview) return history.back();
    setTabState(t);
  }, []);
  useEffect(() => {
    const onPop = () => setTabState('results');
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  // Someone pressed «یک دست دیگر»: everybody is back in the waiting room, except a player who is
  // in the middle of the review keeps reading it (with a banner to go to the waiting room).
  const status = g.room?.status ?? null;
  const [prevStatus, setPrevStatus] = useState(status);
  if (status !== prevStatus) {
    setPrevStatus(status);
    if (prevStatus === 'FINISHED' && status === 'WAITING') setLingering(tab === 'review' && !rematchBusy);
    if (status === 'PLAYING') setLingering(false);
  }
  const isHost = g.room?.hostId === me?.id;
  const askLeave = () => (isHost && g.room?.kind === 'MULTI' ? setConfirmClose(true) : leave());

  async function start() {
    setStarting(true);
    try {
      await emitAck('room:start', { roomId: id });
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setStarting(false);
    }
  }

  async function rematch() {
    setRematchBusy(true);
    try {
      await emitAck('room:rematch', { roomId: id });
      setLingering(false);
      if (history.state?.frageReview) history.back();
      setTabState('results');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setRematchBusy(false);
    }
  }

  function backToLobby() {
    setLingering(false);
    if (history.state?.frageReview) history.back();
    setTabState('results');
  }

  async function kick(userId: string) {
    try {
      await api(`/admin/rooms/${id}/kick`, { body: { userId } });
      toast('بازیکن اخراج شد', 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  if (!me) return <Screen><div className="m-auto"><Spinner /></div></Screen>;

  if (g.error)
    return (
      <Screen>
        <Header title="اتاق" back="/" />
        <Empty icon="🚪" title={g.error} action={<button className="btn-white" onClick={() => router.replace('/')}>بازگشت به خانه</button>} />
      </Screen>
    );

  const room = g.room;
  if (!room)
    return (
      <Screen>
        <div className="m-auto flex flex-col items-center gap-3 text-white/80">
          <Spinner className="size-8" />
          در حال اتصال به اتاق…
        </div>
      </Screen>
    );

  const speed = room.settings.mode === 'SPEED_RACE';
  const inCountdown = room.status === 'PLAYING' && room.startAt && now < room.startAt;

  // ───── finished ─────
  const multi = room.kind === 'MULTI';
  const closeSheet = (
    <Sheet open={confirmClose} onClose={() => setConfirmClose(false)} title="از اتاق خارج می‌شوی؟">
      <p className="text-center text-sm leading-7 text-slate-500">تو سازنده این اتاق هستی. با خروج تو اتاق بسته می‌شود و بقیه بازیکن‌ها هم از اتاق بیرون می‌روند.</p>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button className="btn bg-rose-500 text-white" onClick={leave} data-confirm-close>خروج و بستن اتاق</button>
        <button className="btn bg-slate-100 text-slate-700" onClick={() => setConfirmClose(false)}>ماندن</button>
      </div>
    </Sheet>
  );

  if (g.results && (room.status === 'FINISHED' || g.closed || (room.status === 'WAITING' && lingering))) {
    return (
      <Screen>
        <Header
          title={tab === 'review' ? 'بررسی هوشمند' : room.kind === 'DAILY' ? 'نتیجه چالش روزانه' : 'جدول نتایج'}
          back={tab === 'review' ? () => setTab('results') : '/'}
          right={multi && !g.closed ? <RoomChatButton roomId={room.id} meId={me.id} title={room.name} /> : undefined}
        />
        <ResultsView
          room={room}
          results={g.results}
          meId={me.id}
          tab={tab}
          onTab={setTab}
          onRematch={multi && room.players.some((p) => p.id === me.id) ? rematch : undefined}
          rematchBusy={rematchBusy}
          onLeave={multi ? askLeave : undefined}
          note={g.closed}
        />
        <RematchBanner show={room.status === 'WAITING' && lingering} by={g.rematch?.by.id === me.id ? null : g.rematch?.by.displayName ?? null} onGo={backToLobby} />
        {closeSheet}
      </Screen>
    );
  }

  // ───── waiting room ─────
  if (room.status === 'WAITING') {
    return (
      <Screen>
        <Header
          title={room.name}
          back
          right={
            <div className="flex items-center gap-2">
              {room.kind === 'MULTI' && <RoomChatButton roomId={room.id} meId={me.id} title={room.name} />}
              <button onClick={askLeave} className="rounded-full glass px-3 py-1.5 text-sm font-bold" data-room-exit>خروج</button>
            </div>
          }
        />
        <AnimatePresence>
          {g.rematch && g.rematch.by.id !== me.id && (
            <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="mx-5 mb-3 rounded-2xl bg-emerald-500/90 px-4 py-2 text-center text-sm font-bold" data-rematch-note>
              🔁 {g.rematch.by.displayName} یک دست دیگر خواست؛ {room.hostId === me.id ? 'هر وقت آماده بودید شروع کن' : 'منتظر شروع میزبان'}
            </motion.p>
          )}
        </AnimatePresence>
        <WaitingLobby room={room} meId={me.id} code={g.code} isAdmin={me.isAdmin} onStart={start} starting={starting} onKick={me.isAdmin ? kick : undefined} />
        {closeSheet}
      </Screen>
    );
  }

  // ───── admin spectating ─────
  if (g.spectator) {
    return (
      <Screen>
        <Header title={`نظارت: ${room.name}`} back="/admin" right={room.kind === 'MULTI' ? <RoomChatButton roomId={room.id} meId={me.id} title={room.name} /> : undefined} />
        <div className="space-y-2.5 px-5">
          {room.endsAt && <div className="flex justify-center"><TimerPill endsAt={room.endsAt} total={room.settings.durationSec * 1000} /></div>}
          {room.players.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-slate-800 shadow-soft">
              <Avatar avatar={p.avatar} size={42} dim={!p.connected || p.left} />
              <div className="flex-1">
                <p className="font-bold">{p.displayName}</p>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                  <motion.div className="h-full rounded-full bg-accent-500" animate={{ width: `${(p.answered / room.settings.questionCount) * 100}%` }} />
                </div>
              </div>
              <span className="text-xs text-slate-500">{fa(p.answered)}/{fa(room.settings.questionCount)}</span>
              {!p.left && <button onClick={() => kick(p.id)} className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-bad">اخراج</button>}
            </div>
          ))}
        </div>
      </Screen>
    );
  }

  // ───── playing ─────
  const total = room.settings.questionCount;
  const answeredCount = room.players.find((p) => p.id === me.id)?.answered ?? 0;
  const q = g.question;

  return (
    <Screen>
      <div className="flex items-center gap-3 px-5 pt-4">
        <button aria-label="خروج از بازی" onClick={() => setConfirmLeave(true)} className="grid size-10 place-items-center rounded-full glass">
          <IClose size={20} />
        </button>
        {room.kind === 'MULTI' && <RoomChatButton roomId={room.id} meId={me.id} title={room.name} />}
        <div className="flex-1 text-center">{q ? <QuestionCounter index={q.index} total={total} /> : <p className="font-extrabold">{room.name}</p>}</div>
        {speed && room.qStartAt && room.qEndsAt ? <RingTimer startAt={room.qStartAt} endsAt={room.qEndsAt} /> : room.endsAt ? <TimerPill endsAt={room.endsAt} total={room.settings.durationSec * 1000} /> : null}
      </div>
      <div className="mt-3">
        <ProgressDots total={total} current={q ? q.index : answeredCount} />
      </div>
      {room.players.length > 1 && <RivalsStrip players={room.players} total={total} meId={me.id} />}

      <AnimatePresence mode="wait">
        {g.finished && !speed ? (
          <WaitOthers key="wait" room={room} meId={me.id} score={g.score} />
        ) : q ? (
          <motion.div key="q" className="flex flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <QuestionView
              question={q}
              locked={!!inCountdown}
              revealIndex={speed && g.reveal?.index === q.index ? g.reveal.correctIndex : null}
              onAnswer={async (choice) => {
                try {
                  return await g.answer(q.index, choice);
                } catch (e) {
                  toast(errMsg(e), 'error');
                  return null;
                }
              }}
              onDone={(fb: AnswerFeedback) => {
                if (!speed) g.advance(fb);
              }}
            />
            {speed && g.reveal?.index === q.index && <SpeedReveal room={room} reveal={g.reveal} meId={me.id} />}
          </motion.div>
        ) : (
          <div key="loading" className="m-auto">
            <Spinner />
          </div>
        )}
      </AnimatePresence>

      {inCountdown && room.startAt && <Countdown startAt={room.startAt} />}

      <Sheet open={confirmLeave} onClose={() => setConfirmLeave(false)} title="از بازی خارج می‌شوی؟">
        <p className="text-center text-sm leading-7 text-slate-500">سوال‌های باقی‌مانده غلط حساب می‌شوند. تا وقتی زمان تمام نشده می‌توانی از صفحه اصلی برگردی.</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn bg-rose-500 text-white" onClick={leave}>خروج</button>
          <button className="btn bg-slate-100 text-slate-700" onClick={() => setConfirmLeave(false)}>ادامه بازی</button>
        </div>
      </Sheet>
    </Screen>
  );
}

function WaitOthers({ room, meId, score }: { room: RoomState; meId: string; score: number }) {
  const others = room.players.filter((p) => p.id !== meId);
  return (
    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex flex-1 flex-col items-center px-6 pt-8 text-center">
      <motion.div initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }} className="grid size-24 place-items-center rounded-full bg-emerald-500 shadow-[0_10px_30px_-6px_rgb(34_197_94/0.6)]">
        <ICheck size={48} strokeWidth={3} />
      </motion.div>
      <h2 className="mt-5 text-2xl font-extrabold">تمامش کردی!</h2>
      <p className="mt-2 text-white/80">
        {fa(score)} جواب درست از {fa(room.settings.questionCount)}. نتیجه وقتی همه تمام کنند یا زمان تمام شود، برای همه همزمان نمایش داده می‌شود.
      </p>
      {others.length > 0 && (
        <div className="mt-8 w-full space-y-2.5">
          {others.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-2xl glass p-3">
              <Avatar avatar={p.avatar} size={40} dim={!p.connected || p.left} />
              <div className="flex-1 text-right">
                <p className="text-sm font-bold">{p.displayName}</p>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/20">
                  <motion.div className={p.finished ? 'h-full rounded-full bg-emerald-400' : 'h-full rounded-full bg-accent-400'} animate={{ width: `${(p.answered / room.settings.questionCount) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
                </div>
              </div>
              <span className="text-xs font-bold text-white/80">{p.left ? 'خارج شد' : p.finished ? 'تمام ✓' : `${fa(p.answered)}/${fa(room.settings.questionCount)}`}</span>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

function SpeedReveal({ room, reveal, meId }: { room: RoomState; reveal: NonNullable<ReturnType<typeof useRoom>['reveal']>; meId: string }) {
  const first = room.players.find((p) => p.id === reveal.firstCorrectUserId);
  const sorted = [...room.players].sort((a, b) => (reveal.totals[b.id] ?? 0) - (reveal.totals[a.id] ?? 0));
  return (
    <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md rounded-t-[2rem] bg-white px-5 pt-4 pb-6 text-slate-800 shadow-card">
      <p className="text-center text-sm font-bold text-slate-500">{first ? <>⚡ اولین جواب درست: <b className="text-accent-600">{first.id === meId ? 'تو!' : first.displayName}</b></> : 'هیچ‌کس درست نزد!'}</p>
      <div className="mt-3 flex justify-center gap-4">
        {sorted.map((p, i) => (
          <motion.div key={p.id} layout className="flex flex-col items-center">
            <Avatar avatar={p.avatar} size={40} ring={i === 0 ? 'gold' : undefined} />
            <span className="mt-1 text-xs font-extrabold text-brand-700">{fa(reveal.totals[p.id] ?? 0)}</span>
          </motion.div>
        ))}
      </div>
    </motion.div>
  );
}

function RematchBanner({ show, by, onGo }: { show: boolean; by: string | null; onGo: () => void }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div initial={{ y: 120 }} animate={{ y: 0 }} exit={{ y: 120 }} transition={{ type: 'spring', stiffness: 300, damping: 28 }} className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-4 safe-bottom" data-rematch-banner>
          <div className="flex items-center gap-3 rounded-3xl bg-white p-4 text-slate-800 shadow-card">
            <span className="text-3xl">🔁</span>
            <p className="flex-1 text-sm font-bold">{by ? `${by} یک دست دیگر خواست!` : 'دست بعدی آماده است!'}</p>
            <button onClick={onGo} className="btn-primary px-4 py-2.5 text-sm">برو به اتاق</button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
