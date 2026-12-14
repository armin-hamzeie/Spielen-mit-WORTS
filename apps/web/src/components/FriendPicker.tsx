'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import type { Friend } from '@/lib/types';
import { Avatar } from './Avatar';
import { ICheck, IUserPlus } from './Icons';
import { useToast } from './providers';
import { Sheet, Spinner } from './ui';

/** Multi-select of friends (online first). */
export function FriendPicker({ value, onChange, max, exclude = [] }: { value: string[]; onChange: (ids: string[]) => void; max: number; exclude?: string[] }) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  useEffect(() => {
    api<Friend[]>('/friends')
      .then(setFriends)
      .catch(() => setFriends([]));
  }, []);
  if (!friends) return <div className="skeleton h-20 bg-slate-100" />;
  const list = friends.filter((f) => !exclude.includes(f.id));
  if (!list.length)
    return (
      <Link href="/friends" className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-slate-200 p-3 text-sm text-slate-500">
        <IUserPlus size={20} className="text-brand-500" /> هنوز دوستی نداری؛ از صفحه «دوستان» با کد ۶ رقمی اضافه کن.
      </Link>
    );
  return (
    <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" data-friend-picker>
      {list.map((f) => {
        const on = value.includes(f.id);
        const full = !on && value.length >= max;
        return (
          <motion.button
            key={f.id}
            type="button"
            whileTap={{ scale: 0.94 }}
            disabled={full}
            onClick={() => onChange(on ? value.filter((x) => x !== f.id) : [...value, f.id])}
            className={clsx('relative flex w-[72px] shrink-0 flex-col items-center gap-1 rounded-2xl border-2 p-2 transition-colors', on ? 'border-accent-500 bg-accent-400/10' : 'border-slate-200 bg-white', full && 'opacity-40')}
            aria-pressed={on}
            data-pick={f.id}
          >
            <span className="relative">
              <Avatar avatar={f.avatar} size={40} />
              <span className={clsx('absolute -bottom-0.5 -left-0.5 size-3 rounded-full ring-2 ring-white', f.online ? 'bg-emerald-500' : 'bg-slate-300')} />
            </span>
            <span className="w-full truncate text-center text-[11px] font-bold text-slate-700">{f.displayName}</span>
            {on && (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-accent-500 text-white">
                <ICheck size={12} strokeWidth={3} />
              </motion.span>
            )}
          </motion.button>
        );
      })}
    </div>
  );
}

export async function sendInvites(roomId: string, userIds: string[]) {
  if (!userIds.length) return 0;
  const r = await api<{ invited: string[] }>(`/rooms/${roomId}/invite`, { body: { userIds } });
  return r.invited.length;
}

/** Sheet used from the waiting room to invite more friends. */
export function InviteFriendsSheet({ open, onClose, roomId, exclude, max }: { open: boolean; onClose: () => void; roomId: string; exclude: string[]; max: number }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) setPicked([]);
  }
  async function send() {
    setBusy(true);
    try {
      const n = await sendInvites(roomId, picked);
      toast(n ? `دعوت برای ${fa(n)} دوست فرستاده شد 📨` : 'دعوتی فرستاده نشد', n ? 'success' : 'info');
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="دعوت از دوستان">
      <p className="mb-3 text-center text-sm leading-7 text-slate-500">دوستانی که آنلاین نیستند اعلان می‌گیرند و بدون کد وارد اتاق می‌شوند.</p>
      <FriendPicker value={picked} onChange={setPicked} max={max} exclude={exclude} />
      <button className="btn-primary mt-5 w-full" disabled={busy || !picked.length} onClick={send}>
        {busy ? <Spinner /> : picked.length ? `ارسال دعوت (${fa(picked.length)})` : 'دوستانت را انتخاب کن'}
      </button>
    </Sheet>
  );
}
