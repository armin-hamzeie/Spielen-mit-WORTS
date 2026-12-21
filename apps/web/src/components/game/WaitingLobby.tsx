'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { fa } from '@/lib/fa';
import { MODE_INFO, TYPE_LABEL, type RoomState } from '@/lib/types';
import { Avatar } from '../Avatar';
import { InviteFriendsSheet } from '../FriendPicker';
import { ICopy, ICrown, IEdit, IGlobe, ILock, IShare, IUserPlus } from '../Icons';
import { CreateRoomSheet } from '../CreateRoomSheet';
import { PlayerSheet, type SheetPlayer } from './PlayerSheet';
import { useAuth, useToast } from '../providers';
import { LevelBadge, Spinner } from '../ui';
import { buzz } from '@/lib/feedback';

export function WaitingLobby({ room, meId, code, isAdmin, onStart, starting, onKick }: { room: RoomState; meId: string; code: string | null; isAdmin: boolean; onStart: () => void; starting: boolean; onKick?: (userId: string) => void }) {
  const toast = useToast();
  const isHost = room.hostId === meId;
  const slots = Array.from({ length: room.settings.maxPlayers });
  const [copied, setCopied] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [picked, setPicked] = useState<SheetPlayer | null>(null);
  const isPlayer = room.players.some((p) => p.id === meId);
  const free = room.settings.maxPlayers - room.players.length;
  const origin = typeof location !== 'undefined' ? location.origin : '';
  const link = room.isPrivate && code ? `${origin}/join/${code}` : `${origin}/room/${room.id}`;
  const shareText = `بیا با هم آلمانی بازی کنیم! 🎯\nاتاق «${room.name}» در Frage${room.isPrivate && code ? `\nکد ورود: ${code}` : ''}\n${link}`;

  async function copy() {
    if (!code) return;
    await navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopied(true);
    buzz(15);
    setTimeout(() => setCopied(false), 1500);
  }
  async function share() {
    if (navigator.share) await navigator.share({ title: 'Frage', text: shareText }).catch(() => undefined);
    else {
      await navigator.clipboard?.writeText(shareText).catch(() => undefined);
      toast('متن دعوت کپی شد', 'success');
    }
  }

  return (
    <div className="flex flex-1 flex-col px-5 pb-6">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="text-center">
        <div className="flex items-center justify-center gap-2 text-sm text-white/80">
          <LevelBadge level={room.level} className="bg-white/90" />
          <span>{MODE_INFO[room.settings.mode].icon} {MODE_INFO[room.settings.mode].label}</span>
          {room.isPrivate ? <ILock size={14} /> : <IGlobe size={14} />}
        </div>
        <p className="mt-2 text-sm text-white/70">
          {fa(room.settings.questionCount)} سوال ·{' '}
          {room.settings.mode === 'SPEED_RACE' ? `${fa(room.settings.perQuestionSec ?? 15)} ثانیه برای هر سوال` : `${fa(Math.round(room.settings.durationSec / 60))} دقیقه`}
          {room.settings.mode === 'CLASSIC' || room.settings.mode === 'SPEED_RACE'
            ? ` · ${room.settings.types.length >= Object.keys(TYPE_LABEL).length ? 'همه نوع سؤال‌ها' : room.settings.types.map((t) => TYPE_LABEL[t]).join('، ')}`
            : room.settings.mode === 'MIX'
              ? ' · همه نوع، تصادفی'
              : ''}
        </p>
        {room.closesAt && (
          <div>
            <CloseCountdown at={room.closesAt} isHost={isHost} />
          </div>
        )}
        {(isHost || isAdmin) && (
          <motion.button whileTap={{ scale: 0.96 }} onClick={() => setEditOpen(true)} className="mt-3 inline-flex items-center gap-1.5 rounded-full glass px-4 py-1.5 text-sm font-bold" data-edit-room>
            <IEdit size={16} /> ویرایش تنظیمات اتاق
          </motion.button>
        )}
      </motion.div>

      {room.isPrivate && code && (isHost || isAdmin) && (
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1 }} className="card mt-5 p-5 text-center">
          <p className="text-sm font-bold text-slate-500">کد اتاق را برای دوستانت بفرست</p>
          <button onClick={copy} className="mx-auto mt-3 flex items-center gap-3" dir="ltr" aria-label="کپی کد">
            {code.split('').map((d, i) => (
              <motion.span key={i} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.15 + i * 0.07, type: 'spring', stiffness: 400, damping: 20 }} className="grid h-16 w-13 place-items-center rounded-2xl bg-brand-50 text-4xl font-extrabold text-brand-700">
                {fa(d)}
              </motion.span>
            ))}
          </button>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button onClick={copy} className="btn bg-brand-50 py-2.5 text-sm text-brand-700">
              <ICopy size={18} /> {copied ? 'کپی شد ✓' : 'کپی کد'}
            </button>
            <button onClick={share} className="btn-primary py-2.5 text-sm">
              <IShare size={18} /> ارسال لینک
            </button>
          </div>
        </motion.div>
      )}

      {isPlayer && free > 0 && (
        <div className="mt-5 flex justify-center gap-2">
          <motion.button whileTap={{ scale: 0.96 }} onClick={() => setInviteOpen(true)} className="btn-white py-2.5 text-sm" data-invite-friends>
            <IUserPlus size={18} /> دعوت از لیست دوستان
          </motion.button>
          {!room.isPrivate && (
            <button onClick={share} className="btn-ghost py-2.5 text-sm" aria-label="ارسال لینک دعوت">
              <IShare size={18} /> لینک
            </button>
          )}
        </div>
      )}
      {(isHost || isAdmin) && <CreateRoomSheet open={editOpen} onClose={() => setEditOpen(false)} edit={room} />}
      <PlayerSheet player={picked} onClose={() => setPicked(null)} />
      <InviteFriendsSheet open={inviteOpen} onClose={() => setInviteOpen(false)} roomId={room.id} exclude={room.players.map((p) => p.id)} max={free} />

      <div className="mt-6 flex items-center justify-between">
        <h3 className="font-extrabold">بازیکن‌ها</h3>
        <span className="text-sm text-white/70">
          {fa(room.players.length)} از {fa(room.settings.maxPlayers)}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2.5">
        {slots.map((_, i) => {
          const p = room.players[i];
          return (
            <AnimatePresence key={i} mode="popLayout">
              {p ? (
                <motion.div
                  key={p.id}
                  layout
                  initial={{ opacity: 0, x: 40, scale: 0.9 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -40 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 26 }}
                  className="flex items-center gap-3 rounded-2xl bg-white p-3 text-slate-800 shadow-soft"
                >
                  <button
                    type="button"
                    disabled={p.id === meId}
                    onClick={() => setPicked(p)}
                    aria-label={`${p.displayName}: درخواست دوستی`}
                    className="relative shrink-0 rounded-full active:scale-95 disabled:active:scale-100"
                    data-player-avatar={p.id}
                  >
                    <Avatar avatar={p.avatar} size={44} dim={!p.connected} />
                    {p.id !== meId && (
                      <span className="absolute -bottom-1 -left-1 grid size-5 place-items-center rounded-full bg-accent-500 text-white ring-2 ring-white">
                        <IUserPlus size={11} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                  <div className="flex-1">
                    <p className="font-bold">
                      {p.displayName} {p.id === meId && <span className="text-xs text-slate-400">(تو)</span>}
                    </p>
                    <p className={clsx('text-xs', p.connected ? 'text-emerald-600' : 'text-slate-400')}>{p.connected ? 'آنلاین' : 'قطع اتصال'}</p>
                  </div>
                  {p.id === room.hostId && (
                    <span className="flex items-center gap-1 rounded-full bg-accent-400/15 px-2 py-1 text-xs font-bold text-accent-600">
                      <ICrown size={16} /> میزبان
                    </span>
                  )}
                  {isAdmin && onKick && p.id !== meId && (
                    <button onClick={() => onKick(p.id)} className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-bad">اخراج</button>
                  )}
                </motion.div>
              ) : (
                <motion.div key={`empty-${i}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex h-[68px] items-center gap-3 rounded-2xl border-2 border-dashed border-white/25 px-3 text-white/50">
                  <span className="grid size-11 place-items-center rounded-full bg-white/10">
                    <span className="size-2 animate-pulse rounded-full bg-white/50" />
                  </span>
                  جای خالی…
                </motion.div>
              )}
            </AnimatePresence>
          );
        })}
      </div>

      <div className="mt-auto pt-6">
        {isHost || isAdmin ? (
          <button onClick={onStart} disabled={starting} className="btn-primary w-full py-4 text-lg">
            {starting ? <Spinner /> : room.players.length === 1 ? 'شروع (تنهایی تمرین کن)' : `شروع بازی با ${fa(room.players.length)} نفر`}
          </button>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-2xl glass py-4 font-bold">
            <span className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <motion.span key={i} className="size-2 rounded-full bg-white" animate={{ y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }} />
              ))}
            </span>
            منتظر شروع توسط میزبان
          </div>
        )}
      </div>
    </div>
  );
}

/** A waiting room closes by itself if nobody starts the game in time: show how long is left. */
function CloseCountdown({ at, isHost }: { at: number; isHost: boolean }) {
  const { now } = useAuth();
  const [left, setLeft] = useState(() => Math.max(0, at - now()));
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, at - now())), 1000);
    return () => clearInterval(t);
  }, [at, now]);
  const sec = Math.ceil(left / 1000);
  const urgent = sec <= 60;
  return (
    <p
      data-close-countdown
      className={clsx('mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition-colors', urgent ? 'bg-accent-500/90 text-white' : 'bg-white/10 text-white/75')}
    >
      ⏳ {isHost ? 'تا' : 'اگر بازی تا'} <span dir="ltr">{fa(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`)}</span> {isHost ? 'دیگر شروع کن، وگرنه اتاق بسته می‌شود' : 'شروع نشود، اتاق بسته می‌شود'}
    </p>
  );
}
