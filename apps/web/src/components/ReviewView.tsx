'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { duration, fa } from '@/lib/fa';
import type { Review, ReviewItem } from '@/lib/types';
import { BidiText, isGerman } from './BidiText';
import { IClock, ICheck, ISpark, IX } from './Icons';
import { Spinner } from './ui';


/** Minimal markdown (### headings, - lists, **bold**) for the AI explanation. */
function MiniMd({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-sm leading-7">
      {text.split('\n').map((line, i) => {
        const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((part, j) => (j % 2 ? <b key={j}>{part}</b> : part));
        if (line.startsWith('### ') || line.startsWith('## ')) return <p key={i} className="pt-2 font-extrabold text-brand-700">{bold(line.replace(/^#+ /, ''))}</p>;
        if (/^[-*] /.test(line)) return <p key={i} className="pr-4 before:ml-2 before:text-accent-500 before:content-['•']">{bold(line.slice(2))}</p>;
        if (!line.trim()) return null;
        return <p key={i}>{bold(line)}</p>;
      })}
    </div>
  );
}

export function ReviewView({ review, roomId, aiAvailable }: { review: Review; roomId: string; aiAvailable: boolean }) {
  const [filter, setFilter] = useState<'wrong' | 'slow' | 'all'>(review.wrong.length ? 'wrong' : 'all');
  const [ai, setAi] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState('');
  const items = filter === 'wrong' ? review.wrong : filter === 'slow' ? review.slow : review.items;

  async function askAi() {
    setAiBusy(true);
    setAiErr('');
    try {
      setAi((await api<{ text: string }>(`/history/${roomId}/ai`, { method: 'POST' })).text);
    } catch (e) {
      setAiErr(errMsg(e));
    } finally {
      setAiBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* insights */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
        <div className="flex items-center gap-2 text-brand-700">
          <ISpark size={20} />
          <p className="font-extrabold">بررسی هوشمند</p>
        </div>
        <ul className="mt-3 space-y-2">
          {review.insights.map((t, i) => (
            <motion.li key={i} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.08 }} className="flex gap-2 text-sm leading-7 text-slate-700">
              <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent-500" />
              <BidiText text={fa(t)} />
            </motion.li>
          ))}
        </ul>
        {review.byType.length > 1 && (
          <div className="mt-4 space-y-2.5">
            {review.byType.map((t, i) => (
              <div key={t.type}>
                <div className="flex justify-between text-xs font-bold text-slate-500">
                  <span>{t.label}</span>
                  <span>
                    {fa(t.correct)}/{fa(t.total)}
                  </span>
                </div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${t.percent}%` }}
                    transition={{ delay: 0.2 + i * 0.1, type: 'spring', stiffness: 80, damping: 18 }}
                    className={clsx('h-full rounded-full', t.percent >= 80 ? 'bg-emerald-500' : t.percent >= 50 ? 'bg-accent-500' : 'bg-bad')}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        {aiAvailable && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            {ai ? (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-2xl bg-brand-50 p-4 text-slate-700">
                <MiniMd text={ai} />
              </motion.div>
            ) : (
              <button onClick={askAi} disabled={aiBusy} className="btn w-full bg-gradient-to-l from-brand-500 to-brand-700 text-white">
                {aiBusy ? <><Spinner /> معلم هوشمند در حال نوشتن…</> : <><ISpark size={18} /> توضیح معلم هوشمند (AI)</>}
              </button>
            )}
            {aiErr && <p className="mt-2 text-center text-sm text-bad">{aiErr}</p>}
          </div>
        )}
      </motion.div>

      {/* filter */}
      <div className="flex gap-2">
        {(
          [
            ['wrong', `اشتباه‌ها (${fa(review.wrong.length)})`],
            ['slow', `مکث‌های طولانی (${fa(review.slow.length)})`],
            ['all', 'همه'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} className={clsx('rounded-full px-3.5 py-1.5 text-sm font-bold transition-colors', filter === k ? 'bg-white text-brand-700' : 'glass text-white/85')}>
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        <AnimatePresence mode="popLayout">
          {items.length === 0 ? (
            <motion.p key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-8 text-center text-white/80">
              {filter === 'wrong' ? 'هیچ اشتباهی نداشتی 🎉' : 'موردی نیست'}
            </motion.p>
          ) : (
            items.map((it, i) => <ReviewCard key={it.key} item={it} i={i} />)
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function ReviewCard({ item, i }: { item: ReviewItem; i: number }) {
  const g = isGerman(item.prompt);
  return (
    <motion.div layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.04 } }} exit={{ opacity: 0, scale: 0.96 }} className="card p-4">
      <div className="flex items-center gap-2 text-xs">
        <span className="chip bg-brand-50 text-brand-600">سوال {fa(item.order)}</span>
        <span className="chip bg-slate-100 text-slate-600">{item.typeLabel}</span>
        {item.slow && (
          <span className="chip bg-amber-100 text-amber-700">
            <IClock size={12} /> مکث طولانی
          </span>
        )}
        <span className="mr-auto text-slate-400">{item.chosenIndex === null ? 'بی‌پاسخ' : duration(item.timeMs)}</span>
      </div>
      {item.image && (
        // eslint-disable-next-line @next/next/no-img-element -- small picture of a picture question
        <img src={item.image} alt="" className="mx-auto mt-3 size-20 object-contain" loading="lazy" />
      )}
      <p dir={g ? 'ltr' : 'rtl'} className={clsx('mt-3 text-lg font-extrabold text-slate-800', g && 'de text-left')}>
        <BidiText text={item.prompt} />
      </p>
      <div className="mt-3 space-y-1.5">
        {item.options.map((o, idx) => {
          const correct = idx === item.correctIndex;
          const mine = idx === item.chosenIndex;
          if (!correct && !mine) return null;
          return (
            <div key={idx} className={clsx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold', correct ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700')}>
              {correct ? <ICheck size={16} /> : <IX size={16} />}
              <span dir={isGerman(o) ? 'ltr' : 'rtl'} className={clsx('flex-1', isGerman(o) && 'de text-left')}>
                <BidiText text={o} />
              </span>
              <span className="text-xs opacity-70">{correct ? (mine ? 'جواب تو (درست)' : 'جواب درست') : 'جواب تو'}</span>
            </div>
          );
        })}
      </div>
      {(item.explanation || item.hint) && (
        <div className="mt-3 space-y-1 rounded-xl bg-brand-50 p-3 text-sm leading-6 text-slate-700">
          {item.explanation && item.explanation.split('\n').map((l, k) => <p key={k}><BidiText text={l} /></p>)}
          {item.hint && <p className="font-semibold text-brand-700">💡 <BidiText text={item.hint} /></p>}
        </div>
      )}
    </motion.div>
  );
}
