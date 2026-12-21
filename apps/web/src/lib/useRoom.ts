'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth, useToast } from '@/components/providers';
import { emitAck, getSocket } from './socket';
import type { AnswerFeedback, PlayerResult, PublicQuestion, RoomState } from './types';

interface SyncResult {
  room: RoomState;
  question: PublicQuestion | null;
  progress: { idx: number; correct: number; finished: boolean } | null;
  spectator: boolean;
}

export interface Reveal {
  index: number;
  correctIndex: number;
  explanation: string | null;
  firstCorrectUserId: string | null;
  totals: Record<string, number>;
}

/** All realtime state of one room, kept in sync with the server over Socket.IO. */
export function useRoom(roomId: string) {
  const { me, now } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [question, setQuestion] = useState<PublicQuestion | null>(null);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const [spectator, setSpectator] = useState(false);
  const [results, setResults] = useState<PlayerResult[] | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** somebody brought the finished room back to the waiting room («یک دست دیگر») */
  const [rematch, setRematch] = useState<{ by: { id: string; displayName: string } } | null>(null);
  /** the room was closed while the results were on screen (host left): keep them, show a note */
  const [closed, setClosed] = useState<string | null>(null);
  const statusRef = useRef<string | null>(null);
  const pendingQuestion = useRef<{ q: PublicQuestion; at: number } | null>(null);

  const applySync = useCallback((r: SyncResult) => {
    statusRef.current = r.room.status;
    setRoom(r.room);
    setSpectator(r.spectator);
    if (r.room.code) setCode(r.room.code);
    setQuestion(r.question);
    setScore(r.progress?.correct ?? 0);
    setFinished(!!r.progress?.finished);
    if (r.room.status === 'FINISHED' && r.room.results) setResults(r.room.results);
  }, []);

  const join = useCallback(async () => {
    try {
      applySync(await emitAck<SyncResult>('room:join', { roomId }));
      setError(null);
    } catch (e) {
      const err = e as Error & { code?: string };
      // finished rooms can still be read (results) by members
      try {
        applySync(await emitAck<SyncResult>('room:sync', { roomId }));
        setError(null);
      } catch {
        setError(err.message);
      }
    }
  }, [roomId, applySync]);

  useEffect(() => {
    if (!me) return;
    const s = getSocket();
    const onState = (r: RoomState) => {
      if (r.id !== roomId) return;
      statusRef.current = r.status;
      setRoom((prev) => ({ ...r, code: r.code ?? prev?.code ?? null }));
      if (r.status === 'FINISHED' && r.results) setResults(r.results);
    };
    const onCode = (d: { roomId: string; code: string }) => d.roomId === roomId && setCode(d.code);
    const onStart = (d: { startAt: number; endsAt: number; question: PublicQuestion; qEndsAt: number | null }) => {
      setResults(null);
      setRematch(null);
      setFinished(false);
      setScore(0);
      setReveal(null);
      setQuestion(d.question);
      setRoom((r) => (r ? { ...r, status: 'PLAYING', startAt: d.startAt, endsAt: d.endsAt, qStartAt: d.startAt, qEndsAt: d.qEndsAt, currentIdx: 0 } : r));
    };
    const onProgress = (d: { userId: string; answered: number; finished: boolean }) =>
      setRoom((r) => (r ? { ...r, players: r.players.map((p) => (p.id === d.userId ? { ...p, answered: d.answered, finished: d.finished } : p)) } : r));
    const onPresence = (d: { userId: string; connected: boolean }) =>
      setRoom((r) => (r ? { ...r, players: r.players.map((p) => (p.id === d.userId ? { ...p, connected: d.connected } : p)) } : r));
    const onReveal = (d: Reveal) => setReveal(d);
    const onQuestion = (d: { question: PublicQuestion; qStartAt: number; qEndsAt: number }) => {
      // speed race: show the next question once the reveal pause is over
      pendingQuestion.current = { q: d.question, at: d.qStartAt };
      const delay = Math.max(0, d.qStartAt - now());
      setTimeout(() => {
        if (pendingQuestion.current?.q.index === d.question.index) {
          // switch the question, its timer and the progress together, after the reveal pause
          setReveal(null);
          setQuestion(d.question);
          setRoom((r) => (r ? { ...r, currentIdx: d.question.index, qStartAt: d.qStartAt, qEndsAt: d.qEndsAt } : r));
        }
      }, delay);
    };
    const onResults = (d: { roomId: string; results: PlayerResult[] }) => {
      if (d.roomId !== roomId) return;
      statusRef.current = 'FINISHED';
      setResults(d.results);
      setQuestion(null);
      setRoom((r) => (r ? { ...r, status: 'FINISHED', results: d.results } : r));
    };
    const onKicked = (d: { roomId: string }) => {
      if (d.roomId !== roomId) return;
      toast('مدیر شما را از این اتاق خارج کرد', 'error');
      router.replace('/');
    };
    const onClosed = (d: { roomId: string; reason: string }) => {
      if (d.roomId !== roomId) return;
      const msg =
        d.reason === 'ADMIN'
          ? 'این اتاق توسط مدیر حذف شد'
          : d.reason === 'HOST_LEFT'
            ? 'سازنده از اتاق خارج شد و اتاق بسته شد'
            : d.reason === 'NOT_STARTED'
              ? 'بازی ۵ دقیقه شروع نشد و اتاق بسته شد'
              : d.reason === 'IDLE'
                ? 'اتاق مدتی بی‌استفاده ماند و بسته شد'
                : 'اتاق بسته شد';
      // results stay readable after the room closes; elsewhere go home
      if (statusRef.current === 'FINISHED') {
        setClosed(msg);
        return;
      }
      toast(msg);
      router.replace('/');
    };
    // another player left mid-round or closed the app: the round goes on without them
    const onGone = (d: { roomId: string; user: { id: string; displayName: string }; reason: 'LEFT' | 'OFFLINE' }) => {
      if (d.roomId !== roomId) return;
      if (d.user.id === me.id) {
        // my connection was gone too long: in the waiting room I was released
        if (statusRef.current !== 'PLAYING' && statusRef.current !== 'COUNTDOWN') {
          toast('اتصالت مدتی قطع بود و از اتاق خارج شدی');
          router.replace('/');
        }
        return;
      }
      const inGame = statusRef.current === 'PLAYING' || statusRef.current === 'COUNTDOWN';
      toast(
        d.reason === 'LEFT'
          ? `«${d.user.displayName}» از بازی خارج شد${inGame ? '؛ بازی برای بقیه ادامه دارد' : ''}`
          : `«${d.user.displayName}» اپ را بست و از ${inGame ? 'بازی' : 'اتاق'} خارج شد${inGame ? '؛ نتایج منتظرش نمی‌ماند' : ''}`,
      );
    };
    const onRematch = (d: { roomId: string; by: { id: string; displayName: string } }) => d.roomId === roomId && setRematch({ by: d.by });

    s.on('room:state', onState);
    s.on('room:code', onCode);
    s.on('game:start', onStart);
    s.on('game:progress', onProgress);
    s.on('room:presence', onPresence);
    s.on('game:reveal', onReveal);
    s.on('game:question', onQuestion);
    s.on('game:results', onResults);
    s.on('room:kicked', onKicked);
    s.on('room:closed', onClosed);
    s.on('room:rematch', onRematch);
    s.on('room:player-gone', onGone);
    // (re)join on every connect so a dropped connection resumes exactly where it was
    s.on('connect', join);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- joining syncs with the socket server
    if (s.connected) join();
    return () => {
      s.off('room:state', onState);
      s.off('room:code', onCode);
      s.off('game:start', onStart);
      s.off('game:progress', onProgress);
      s.off('room:presence', onPresence);
      s.off('game:reveal', onReveal);
      s.off('game:question', onQuestion);
      s.off('game:results', onResults);
      s.off('room:kicked', onKicked);
      s.off('room:closed', onClosed);
      s.off('room:rematch', onRematch);
      s.off('room:player-gone', onGone);
      s.off('connect', join);
    };
  }, [me, roomId, join, now, router, toast]);

  const answer = useCallback(
    async (index: number, choice: number) => {
      const fb = await emitAck<AnswerFeedback>('game:answer', { roomId, index, choice });
      if (fb.stale) {
        if (fb.next) setQuestion(fb.next);
        return fb;
      }
      if (fb.correct) setScore((s) => s + 1);
      return fb;
    },
    [roomId],
  );

  const advance = useCallback((fb: AnswerFeedback) => {
    if (fb.finished) {
      setFinished(true);
      setQuestion(null);
    } else if (fb.next) setQuestion(fb.next);
  }, []);

  return { room, question, score, finished, spectator, results, reveal, code, error, rematch, closed, answer, advance, setQuestion, setFinished, reload: join };
}
