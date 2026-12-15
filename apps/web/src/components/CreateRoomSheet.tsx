'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { LEVELS, MODE_INFO, TYPE_LABEL, type GameMode, type Level, type QuestionType } from '@/lib/types';
import { FriendPicker, sendInvites } from './FriendPicker';
import { ICheck, IGlobe, ILock } from './Icons';
import { useAuth, useToast } from './providers';
import { Segmented, Sheet, Spinner, Stepper } from './ui';

const ALL_TYPES: QuestionType[] = ['VOCAB', 'GRAMMAR', 'ARTICLE', 'DE_FA', 'FA_DE'];

export function CreateRoomSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { me } = useAuth();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<Level>('A1');
  const [mode, setMode] = useState<GameMode>('CLASSIC');
  const [types, setTypes] = useState<QuestionType[]>(ALL_TYPES);
  const [count, setCount] = useState(10);
  const [minutes, setMinutes] = useState(5);
  const [perQ, setPerQ] = useState(15);
  const [isPrivate, setPrivate] = useState(true);
  const [maxPlayers, setMax] = useState(5);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<string[]>([]);
  const router = useRouter();
  const toast = useToast();

  const [prevOpen, setPrevOpen] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && me) {
      setLevel(me.preferredLevel ?? 'A1');
      if (!name) setName(`اتاق ${me.displayName ?? ''}`.trim());
    }
  }

  const toggleType = (t: QuestionType) => setTypes((s) => (s.includes(t) ? (s.length > 1 ? s.filter((x) => x !== t) : s) : [...s, t]));

  async function create() {
    setBusy(true);
    try {
      const room = await api<{ id: string }>('/rooms', {
        body: { name: name.trim(), level, mode, types, questionCount: count, durationSec: minutes * 60, perQuestionSec: perQ, isPrivate, maxPlayers },
      });
      if (invite.length) {
        const n = await sendInvites(room.id, invite).catch(() => 0);
        if (n) toast(`دعوت برای ${fa(n)} دوست فرستاده شد 📨`, 'success');
        setInvite([]);
      }
      onClose();
      router.push(`/room/${room.id}`);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const blitz = mode === 'ARTICLE_BLITZ';
  const nameOk = name.trim().length >= 2;
  const perQuestionHint = mode === 'SPEED_RACE' ? `کل بازی حدود ${fa(Math.ceil((count * perQ) / 60))} دقیقه` : `حدود ${fa(Math.floor((minutes * 60) / count))} ثانیه برای هر سؤال`;
  const summary = [
    level,
    MODE_INFO[mode].label,
    `${fa(count)} سؤال`,
    mode === 'SPEED_RACE' ? `${fa(perQ)} ثانیه هر سؤال` : `${fa(minutes)} دقیقه`,
    isPrivate ? 'خصوصی' : 'عمومی',
  ];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="ساخت اتاق جدید"
      footer={
        <div className="space-y-2.5" data-create-footer>
          <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1" aria-label="خلاصه‌ی اتاق">
            {summary.map((t, i) => (
              <span key={i} className={clsx('shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600', i === 0 && 'de')}>{t}</span>
            ))}
          </div>
          <button className="btn-primary w-full text-lg" disabled={busy || !nameOk} onClick={create} data-create-room>
            {busy ? <Spinner /> : invite.length ? `ساخت اتاق و دعوت ${fa(invite.length)} دوست` : 'ساخت اتاق'}
          </button>
        </div>
      }
    >
      <div className="space-y-6 pt-1">
        <Field label="اسم اتاق" hint={nameOk ? `${fa(name.trim().length)} از ${fa(40)}` : 'حداقل ۲ حرف'}>
          <input dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3 outline-none focus:border-brand-400 focus:bg-white" />
        </Field>

        <Field label="سطح زبان" hint={<>سؤال‌ها از سطح <span className="de">{level}</span> می‌آیند</>}>
          <Segmented layoutId="cr-level" value={level} onChange={setLevel} options={LEVELS.map((l) => ({ value: l, label: <span className="de">{l}</span> }))} />
        </Field>

        <Field label="حالت بازی">
          <div className="grid gap-2" role="radiogroup" aria-label="حالت بازی">
            {(Object.keys(MODE_INFO) as GameMode[]).map((m) => (
              <motion.button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                whileTap={{ scale: 0.98 }}
                onClick={() => setMode(m)}
                className={clsx('flex items-center gap-3 rounded-2xl border-2 p-3 text-right transition-colors', mode === m ? 'border-accent-500 bg-accent-400/10' : 'border-slate-200 bg-white')}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-2xl">{MODE_INFO[m].icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-extrabold text-slate-800">{MODE_INFO[m].label}</span>
                  <span className="block text-xs leading-5 text-slate-500">{MODE_INFO[m].desc}</span>
                </span>
                <span className={clsx('grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors', mode === m ? 'border-accent-500 bg-accent-500' : 'border-slate-300')}>
                  {mode === m && <span className="size-2 rounded-full bg-white" />}
                </span>
              </motion.button>
            ))}
          </div>
        </Field>

        <Field label="نوع سؤال‌ها" hint={blitz ? undefined : `${fa(types.length)} از ${fa(ALL_TYPES.length)} انتخاب شده`}>
          {blitz ? (
            <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">در بلیتس آرتیکل فقط سؤال‌های <span className="de font-bold">der / die / das</span> می‌آید.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {ALL_TYPES.map((t) => {
                  const on = types.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleType(t)}
                      className={clsx('flex items-center gap-1 rounded-full border-2 px-3 py-1.5 text-sm font-bold transition-colors', on ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-200 text-slate-500')}
                    >
                      {on && <ICheck size={14} strokeWidth={3} />}
                      {TYPE_LABEL[t]}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-400">حداقل یک نوع باید انتخاب بماند.</p>
            </>
          )}
        </Field>

        <Field label="تنظیمات بازی">
          <div className="divide-y divide-slate-200/70 rounded-2xl bg-slate-50 px-4">
            <Row label="تعداد سؤال">
              <Stepper value={count} onChange={setCount} min={5} max={30} />
            </Row>
            {mode === 'SPEED_RACE' ? (
              <Row label="زمان هر سؤال" hint={perQuestionHint}>
                <Stepper value={perQ} onChange={setPerQ} min={8} max={40} step={1} format={(v) => `${fa(v)} ث`} />
              </Row>
            ) : (
              <Row label="زمان کل" hint={perQuestionHint}>
                <Stepper value={minutes} onChange={setMinutes} min={1} max={15} format={(v) => `${fa(v)} دقیقه`} />
              </Row>
            )}
            <Row label="حداکثر بازیکن" hint={`تو و ${fa(maxPlayers - 1)} نفر دیگر`}>
              <Stepper value={maxPlayers} onChange={setMax} min={2} max={5} />
            </Row>
          </div>
        </Field>

        <Field label="چه کسانی وارد شوند؟">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="دسترسی اتاق">
            {[
              { v: true, icon: <ILock size={20} />, title: 'خصوصی', desc: 'فقط با کد ۴ رقمی', on: 'border-accent-500 bg-accent-400/10', tile: 'bg-accent-400/15 text-accent-600' },
              { v: false, icon: <IGlobe size={20} />, title: 'عمومی', desc: 'همه از لیست اتاق‌ها', on: 'border-emerald-500 bg-emerald-50', tile: 'bg-emerald-100 text-emerald-600' },
            ].map((o) => (
              <button
                key={o.title}
                type="button"
                role="radio"
                aria-checked={isPrivate === o.v}
                onClick={() => setPrivate(o.v)}
                className={clsx('flex flex-col items-start gap-2 rounded-2xl border-2 p-3 text-right transition-colors', isPrivate === o.v ? o.on : 'border-slate-200 bg-white')}
              >
                <span className={clsx('grid size-9 place-items-center rounded-xl', o.tile)}>{o.icon}</span>
                <span>
                  <span className="block font-extrabold text-slate-800">{o.title}</span>
                  <span className="block text-xs text-slate-500">{o.desc}</span>
                </span>
              </button>
            ))}
          </div>
        </Field>

        <Field label={invite.length ? `دعوت از دوستان (${fa(invite.length)})` : 'دعوت از دوستان'} hint="اختیاری">
          <FriendPicker value={invite} onChange={setInvite} max={maxPlayers - 1} />
        </Field>
      </div>
    </Sheet>
  );
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-extrabold text-slate-700">{label}</h3>
        {hint && <span className="text-xs text-slate-400">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-bold text-slate-700">{label}</span>
        {hint && <span className="block text-xs text-slate-400">{hint}</span>}
      </span>
      {children}
    </div>
  );
}
