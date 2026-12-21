'use client';
import { motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { emitAck } from '@/lib/socket';
import { fa } from '@/lib/fa';
import { Dialog, Spinner } from './ui';
import { buzz } from '@/lib/feedback';

/** 4-digit room code entry. With `roomId`, joins that room from the list; otherwise looks the code up. */
export function JoinCodeSheet({ open, onClose, roomId, roomName }: { open: boolean; onClose: () => void; roomId?: string; roomName?: string }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setCode('');
      setError('');
    }
  }
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => ref.current?.focus(), 200);
    return () => clearTimeout(t);
  }, [open]);

  async function submit(c: string) {
    setBusy(true);
    setError('');
    try {
      let id = roomId;
      if (roomId) await emitAck('room:join', { roomId, code: c });
      else id = (await api<{ room: { id: string } }>('/rooms/by-code', { body: { code: c } })).room.id;
      buzz(15);
      onClose();
      router.push(`/room/${id}`);
    } catch (e) {
      setError(errMsg(e));
      setCode('');
      buzz([30, 40, 30]);
    } finally {
      setBusy(false);
    }
  }

  function onChange(v: string) {
    const clean = v.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/\D/g, '').slice(0, 4);
    setCode(clean);
    if (clean.length === 4) submit(clean);
  }

  return (
    <Dialog open={open} onClose={onClose} title={roomName ? `ورود به «${roomName}»` : 'ورود با کد اتاق'} icon="🔑">
      <p className="text-center text-sm text-slate-500">کد ۴ رقمی را از سازنده‌ی اتاق بگیر.</p>
      <div className="relative mx-auto mt-5 w-fit" dir="ltr" onClick={() => ref.current?.focus()}>
        <input ref={ref} aria-label="کد اتاق" inputMode="numeric" value={code} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 opacity-0" />
        <div className="flex gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <motion.div
              key={i}
              animate={code.length === i ? { y: -3 } : { y: 0 }}
              className={`grid size-16 place-items-center rounded-2xl border-2 text-3xl font-extrabold text-brand-800 transition-colors ${
                error ? 'animate-shake border-bad' : code.length === i ? 'border-accent-500' : code[i] ? 'border-brand-300 bg-brand-50' : 'border-slate-200 bg-slate-50'
              }`}
            >
              {code[i] ? fa(code[i]) : ''}
            </motion.div>
          ))}
        </div>
      </div>
      <div className="mt-4 h-6 text-center text-sm font-semibold text-bad">{busy ? <Spinner className="text-brand-500" /> : error}</div>
    </Dialog>
  );
}
