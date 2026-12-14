'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BidiText, isGerman } from '@/components/BidiText';
import { useAuth, useToast } from '@/components/providers';
import { Empty, Header, Screen, Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { ago, fa } from '@/lib/fa';
import { TYPE_LABEL, type QuestionType } from '@/lib/types';

interface M { key: string; type: QuestionType; prompt: string; answer: string; explanation: string | null; wrongCount: number; correctStreak: number; mastered: boolean; lastWrongAt: string }

export default function Mistakes() {
  const { me } = useAuth();
  const [items, setItems] = useState<M[] | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();
  useEffect(() => {
    if (me) api<M[]>('/mistakes').then(setItems).catch(() => setItems([]));
  }, [me]);
  const open = items?.filter((m) => !m.mastered) ?? [];

  async function practice() {
    setBusy(true);
    try {
      const { roomId } = await api<{ roomId: string }>('/practice', { method: 'POST' });
      router.push(`/room/${roomId}`);
    } catch (e) {
      toast(errMsg(e), 'error');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title="دفتر اشتباه‌ها" back="/profile" />
      <div className="px-5 pb-28">
        <p className="text-sm leading-7 text-white/80">هر سوالی که اشتباه جواب بدهی اینجا می‌آید. اگر در تمرین دو بار پشت سر هم درست جواب بدهی، «یاد گرفته شده» حساب می‌شود.</p>
        <div className="mt-4 space-y-3">
          {!items ? (
            [0, 1, 2].map((i) => <div key={i} className="skeleton h-20" />)
          ) : items.length === 0 ? (
            <Empty icon="✨" title="دفترت خالی است" text="هنوز اشتباهی ثبت نشده. بازی کن!" />
          ) : (
            items.map((m, i) => (
              <motion.div key={m.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 10) * 0.03 } }} className={clsx('card p-4', m.mastered && 'opacity-60')}>
                <div className="flex items-center gap-2 text-xs">
                  <span className="chip bg-slate-100 text-slate-600">{TYPE_LABEL[m.type]}</span>
                  {m.mastered ? <span className="chip bg-emerald-100 text-emerald-700">یاد گرفتی ✓</span> : <span className="chip bg-rose-50 text-rose-600">{fa(m.wrongCount)} بار اشتباه</span>}
                  <span className="mr-auto text-slate-400">{ago(m.lastWrongAt)}</span>
                </div>
                <p dir={isGerman(m.prompt) ? 'ltr' : 'rtl'} className={clsx('mt-2 font-extrabold text-slate-800', isGerman(m.prompt) && 'de text-left')}><BidiText text={m.prompt} /></p>
                <p className="mt-1 text-sm font-semibold text-emerald-600">✓ <BidiText text={m.answer} /></p>
              </motion.div>
            ))
          )}
        </div>
      </div>
      {open.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md px-5 safe-bottom">
          <button onClick={practice} disabled={busy} className="btn-primary w-full py-4 text-lg">
            {busy ? <Spinner /> : `تمرین ${fa(Math.min(10, open.length))} اشتباه`}
          </button>
        </div>
      )}
    </Screen>
  );
}
