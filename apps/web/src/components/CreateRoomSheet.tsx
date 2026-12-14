'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { LEVELS, MODE_INFO, TYPE_LABEL, type GameMode, type Level, type QuestionType } from '@/lib/types';
import { FriendPicker, sendInvites } from './FriendPicker';
import { ILock, IGlobe } from './Icons';
import { useAuth, useToast } from './providers';
import { Segmented, Sheet, Spinner, Stepper, Toggle } from './ui';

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

  return (
    <Sheet open={open} onClose={onClose} title="ساخت اتاق جدید">
      <div className="space-y-5">
        <Field label="اسم اتاق">
          <input dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3 outline-none focus:border-brand-400 focus:bg-white" />
        </Field>

        <Field label="سطح زبان">
          <Segmented layoutId="cr-level" value={level} onChange={setLevel} options={LEVELS.map((l) => ({ value: l, label: <span className="de">{l}</span> }))} />
        </Field>

        <Field label="حالت بازی">
          <div className="grid gap-2">
            {(Object.keys(MODE_INFO) as GameMode[]).map((m) => (
              <motion.button
                key={m}
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => setMode(m)}
                className={clsx('flex items-center gap-3 rounded-2xl border-2 p-3 text-right transition-colors', mode === m ? 'border-accent-500 bg-accent-400/10' : 'border-slate-200 bg-white')}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-2xl">{MODE_INFO[m].icon}</span>
                <span className="flex-1">
                  <span className="block font-extrabold text-slate-800">{MODE_INFO[m].label}</span>
                  <span className="block text-xs leading-5 text-slate-500">{MODE_INFO[m].desc}</span>
                </span>
                <span className={clsx('grid size-6 place-items-center rounded-full border-2', mode === m ? 'border-accent-500 bg-accent-500' : 'border-slate-300')}>
                  {mode === m && <span className="size-2 rounded-full bg-white" />}
                </span>
              </motion.button>
            ))}
          </div>
        </Field>

        {mode !== 'ARTICLE_BLITZ' && (
          <Field label="نوع سوال‌ها">
            <div className="flex flex-wrap gap-2">
              {ALL_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleType(t)}
                  className={clsx('rounded-full border-2 px-3 py-1.5 text-sm font-bold transition-colors', types.includes(t) ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-200 text-slate-500')}
                >
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </Field>
        )}

        <div className="grid gap-4 rounded-2xl bg-slate-50 p-4">
          <Row label="تعداد سوال">
            <Stepper value={count} onChange={setCount} min={5} max={30} />
          </Row>
          {mode === 'SPEED_RACE' ? (
            <Row label="زمان هر سوال">
              <Stepper value={perQ} onChange={setPerQ} min={8} max={40} step={1} format={(v) => `${fa(v)} ث`} />
            </Row>
          ) : (
            <Row label="زمان کل">
              <Stepper value={minutes} onChange={setMinutes} min={1} max={15} format={(v) => `${fa(v)} دقیقه`} />
            </Row>
          )}
          <Row label="حداکثر بازیکن">
            <Stepper value={maxPlayers} onChange={setMax} min={2} max={5} />
          </Row>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border-2 border-slate-200 p-4">
          <span className={clsx('grid size-10 place-items-center rounded-xl', isPrivate ? 'bg-accent-400/15 text-accent-600' : 'bg-emerald-100 text-emerald-600')}>
            {isPrivate ? <ILock /> : <IGlobe />}
          </span>
          <span className="flex-1">
            <span className="block font-extrabold">{isPrivate ? 'اتاق خصوصی' : 'اتاق عمومی'}</span>
            <span className="block text-xs text-slate-500">{isPrivate ? 'فقط با کد ۴ رقمی می‌شود وارد شد' : 'همه می‌توانند از لیست وارد شوند'}</span>
          </span>
          <Toggle checked={isPrivate} onChange={setPrivate} label="خصوصی" />
        </div>

        <Field label={invite.length ? `دعوت از دوستان (${fa(invite.length)})` : 'دعوت از دوستان'}>
          <FriendPicker value={invite} onChange={setInvite} max={maxPlayers - 1} />
        </Field>

        <button className="btn-primary w-full text-lg" disabled={busy || name.trim().length < 2} onClick={create}>
          {busy ? <Spinner /> : 'ساخت اتاق'}
        </button>
      </div>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-sm font-bold text-slate-600">{label}</p>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm font-bold text-slate-600">{label}</span>
      {children}
    </div>
  );
}
