'use client';
import clsx from 'clsx';
import { cue } from '@/lib/feedback';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { fa } from '@/lib/fa';
import { TYPE_LABEL, type AnswerFeedback, type PublicQuestion } from '@/lib/types';
import { ICheck, IX } from '../Icons';
import { BidiText, isGerman } from '../BidiText';

const LETTERS = ['الف', 'ب', 'ج', 'د'];
const ARTICLE_STYLE: Record<string, string> = {
  der: 'from-sky-400 to-blue-600',
  die: 'from-rose-400 to-red-600',
  das: 'from-emerald-400 to-green-600',
};

/** Prompts that are mostly Latin script are German: show them LTR in the German font. */

interface Props {
  question: PublicQuestion;
  onAnswer: (choice: number) => Promise<AnswerFeedback | null>;
  /** called after the feedback animation, to move on */
  onDone: (fb: AnswerFeedback) => void;
  /** speed race: correct answer revealed by the server for everybody */
  revealIndex?: number | null;
  locked?: boolean;
}

export function QuestionView({ question, onAnswer, onDone, revealIndex, locked }: Props) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [fb, setFb] = useState<AnswerFeedback | null>(null);
  const [sending, setSending] = useState(false);
  const doneRef = useRef(false);
  const isArticle = question.type === 'ARTICLE';
  /** der/die/das buttons: article questions and picture questions that ask for the article */
  const articleButtons = isArticle || question.options.join('|') === 'der|die|das';
  const german = isGerman(question.prompt);

  const qKey = `${question.index}:${question.prompt}`;
  const [prevKey, setPrevKey] = useState(qKey);
  if (qKey !== prevKey) {
    setPrevKey(qKey);
    setChosen(null);
    setFb(null);
    setSending(false);
  }
  useEffect(() => {
    doneRef.current = false;
  }, [qKey]);

  async function pick(i: number) {
    if (chosen !== null || locked || sending) return;
    setChosen(i);
    setSending(true);
    const res = await onAnswer(i).catch(() => null);
    setSending(false);
    if (!res) {
      setChosen(null);
      return;
    }
    if (res.stale) return;
    setFb(res);
    cue(res.correct ? 'correct' : 'wrong');
    // keep the feedback on screen a moment, a little longer when wrong so the right answer sinks in
    setTimeout(() => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDone(res);
    }, res.correct ? 750 : 1300);
  }

  const correctIndex = fb?.correctIndex ?? revealIndex ?? null;

  const state = (i: number) => {
    if (correctIndex !== null && i === correctIndex) return 'correct';
    if (fb && chosen === i && !fb.correct) return 'wrong';
    if (chosen === i) return 'chosen';
    if (chosen !== null || correctIndex !== null) return 'faded';
    return 'idle';
  };

  return (
    <div className="flex flex-1 flex-col">
      {/* question card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={question.index}
          initial={{ opacity: 0, y: 30, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -24, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          className={clsx('relative mx-5 mt-3 flex min-h-[30dvh] flex-col items-center justify-center rounded-[2rem] glass px-6 text-center shadow-card', question.image ? 'py-5' : 'py-8')}
        >
          <span className="absolute top-4 right-4 chip bg-white/25 text-white">{TYPE_LABEL[question.type]}</span>
          {isArticle && <p className="mb-3 text-sm text-white/80">آرتیکل درست را انتخاب کن</p>}
          {question.image && (
            <motion.div
              initial={{ scale: 0.6, opacity: 0, rotate: -6 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.05 }}
              className="mb-4 grid size-[min(40vw,19dvh)] place-items-center rounded-[1.75rem] bg-white p-3 shadow-[0_12px_30px_-10px_rgb(0_0_0/0.35)]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- tiny static svg / uploaded image, no optimizer needed */}
              <img src={question.image} alt="تصویر سؤال" className="size-full object-contain" draggable={false} data-question-image />
            </motion.div>
          )}
          <p
            dir={german ? 'ltr' : 'rtl'}
            className={clsx('font-extrabold leading-relaxed text-balance', german && 'de', question.prompt.length > 90 ? 'text-lg' : question.prompt.length > 40 ? 'text-xl' : question.image ? 'text-2xl' : isArticle ? 'text-4xl' : 'text-3xl')}
          >
            {isArticle && chosen !== null && correctIndex !== null ? (
              <motion.span initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="text-accent-300">
                {question.options[correctIndex]}{' '}
              </motion.span>
            ) : null}
            <BidiText text={question.prompt} />
          </p>
          <AnimatePresence>
            {fb && !fb.correct && fb.explanation && (
              <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="mt-4 rounded-2xl bg-white/15 px-3 py-2 text-sm leading-6 text-white/95">
                <BidiText text={fb.explanation} />
              </motion.p>
            )}
          </AnimatePresence>
        </motion.div>
      </AnimatePresence>

      {/* answers: thumb zone, full width so long answers wrap nicely */}
      <div className="mt-auto px-5 pt-5 pb-6">
        {articleButtons ? (
          <div className="grid grid-cols-3 gap-3" dir="ltr">
            {question.options.map((o, i) => {
              const s = state(i);
              return (
                <motion.button
                  data-answer
                  key={`${question.index}-${i}`}
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: s === 'faded' ? 0.45 : 1, y: 0, scale: s === 'correct' ? 1.06 : 1 }}
                  transition={{ delay: 0.05 * i, type: 'spring', stiffness: 400, damping: 24 }}
                  whileTap={{ scale: 0.93 }}
                  onClick={() => pick(i)}
                  disabled={chosen !== null || locked}
                  className={clsx(
                    'de relative h-24 rounded-3xl bg-gradient-to-b text-3xl font-bold shadow-card',
                    ARTICLE_STYLE[o] ?? 'from-brand-400 to-brand-600',
                    s === 'wrong' && 'animate-shake ring-4 ring-bad',
                    s === 'correct' && 'ring-4 ring-white',
                  )}
                >
                  {o}
                  {s === 'correct' && <Badge ok />}
                  {s === 'wrong' && <Badge />}
                </motion.button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            {question.options.map((o, i) => {
              const s = state(i);
              const g = isGerman(o);
              return (
                <motion.button
                  data-answer
                  key={`${question.index}-${i}`}
                  initial={{ opacity: 0, x: 30 }}
                  animate={{ opacity: s === 'faded' ? 0.5 : 1, x: 0 }}
                  transition={{ delay: 0.05 * i, type: 'spring', stiffness: 380, damping: 28 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => pick(i)}
                  disabled={chosen !== null || locked}
                  className={clsx(
                    'relative flex min-h-[3.75rem] w-full items-center gap-3 rounded-2xl px-4 py-3 text-right shadow-soft transition-colors duration-200',
                    s === 'correct' ? 'bg-gradient-to-l from-emerald-400 to-emerald-600 text-white' : s === 'wrong' ? 'animate-shake bg-gradient-to-l from-rose-400 to-rose-600 text-white' : s === 'chosen' ? 'bg-brand-100 text-brand-800 ring-2 ring-accent-400' : 'bg-white text-slate-800',
                  )}
                >
                  <span
                    className={clsx(
                      'grid size-9 shrink-0 place-items-center rounded-xl text-xs font-extrabold',
                      s === 'correct' || s === 'wrong' ? 'bg-white/25 text-white' : 'bg-brand-50 text-brand-600',
                    )}
                  >
                    {s === 'correct' ? <ICheck size={18} /> : s === 'wrong' ? <IX size={18} /> : LETTERS[i]}
                  </span>
                  <span dir={g ? 'ltr' : 'rtl'} className={clsx('flex-1 text-[15px] leading-7 font-semibold', g && 'de text-left')}>
                    <BidiText text={o} />
                  </span>
                  {s === 'chosen' && sending && <span className="size-4 animate-spin rounded-full border-2 border-brand-400 border-t-transparent" />}
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function Badge({ ok }: { ok?: boolean }) {
  return (
    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 15 }} className={clsx('absolute -top-2 -left-2 grid size-8 place-items-center rounded-full text-white shadow', ok ? 'bg-emerald-500' : 'bg-bad')}>
      {ok ? <ICheck size={18} /> : <IX size={18} />}
    </motion.span>
  );
}

export function QuestionCounter({ index, total }: { index: number; total: number }) {
  return (
    <p className="text-lg font-extrabold">
      سوال <span className="text-2xl">{fa(index + 1)}</span>
      <span className="text-white/60">/{fa(total)}</span>
    </p>
  );
}
