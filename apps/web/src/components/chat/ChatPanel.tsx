'use client';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import type { ChatMember, ChatMessage } from '@/lib/types';
import { useChat } from '@/lib/useChat';
import { Avatar } from '../Avatar';
import { ICheck, IChecks, IClock, IRefresh, ISend, IShield, ITrash } from '../Icons';
import { useToast } from '../providers';
import { Spinner } from '../ui';

const timeFmt = new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' });
const dayKey = (iso: string) => new Date(iso).toDateString();

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'امروز';
  if (d.toDateString() === y.toDateString()) return 'دیروز';
  return dayFmt.format(d);
}

/**
 * A full chat: messages + composer. Used for room chats (in a sheet), private chats (full page)
 * and read-only by the admin (with delete).
 */
export function ChatPanel({
  conversationId,
  roomId,
  meId,
  visible = true,
  className,
  onDelete,
  emptyText = 'هنوز پیامی نیست. اولین پیام را بفرست 👋',
}: {
  conversationId?: string;
  roomId?: string;
  meId: string;
  visible?: boolean;
  className?: string;
  /** admin moderation */
  onDelete?: (m: ChatMessage) => void;
  emptyText?: string;
}) {
  const chat = useChat({ conversationId, roomId }, meId, { visible });
  const toast = useToast();
  const [text, setText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const members = new Map<string, ChatMember>((chat.detail?.members ?? []).map((m) => [m.id, m]));
  const isRoom = chat.detail?.kind === 'ROOM';
  const others = (chat.detail?.members ?? []).filter((m) => m.id !== meId);
  const lastId = chat.messages.at(-1)?.id;
  const lastMine = chat.messages.at(-1)?.senderId === meId;

  // keep the view pinned to the newest message (own messages always scroll)
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (atBottom || lastMine) el.scrollTo({ top: el.scrollHeight, behavior: chat.messages.length > 1 ? 'smooth' : 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, chat.typing.length]);

  // first paint at the bottom
  const firstLoad = useRef(true);
  useLayoutEffect(() => {
    if (!chat.detail || !firstLoad.current) return;
    firstLoad.current = false;
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [chat.detail]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  async function submit() {
    const body = text.trim();
    if (!body) return;
    setText('');
    inputRef.current?.focus();
    try {
      await chat.send(body);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  async function older() {
    const el = scroller.current;
    const prevHeight = el?.scrollHeight ?? 0;
    setLoadingOlder(true);
    await chat.loadOlder().catch(() => undefined);
    setLoadingOlder(false);
    requestAnimationFrame(() => el && (el.scrollTop = el.scrollHeight - prevHeight));
  }

  if (chat.error) return <div className={clsx('grid place-items-center p-6 text-center text-sm text-slate-500', className)}>{chat.error}</div>;
  if (!chat.detail) return <div className={clsx('grid place-items-center', className)}><Spinner className="text-brand-500" /></div>;

  const typingNames = chat.typing.map((id) => members.get(id)?.displayName ?? '').filter(Boolean);

  return (
    <div className={clsx('relative flex min-h-0 flex-col bg-slate-50 text-slate-800', className)} data-chat={chat.detail.id}>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
        }}
        className="no-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3"
      >
        {chat.hasMore && (
          <div className="flex justify-center pb-2">
            <button onClick={older} className="chip bg-white text-brand-600 shadow-soft" disabled={loadingOlder}>
              {loadingOlder ? <Spinner className="size-3.5" /> : 'پیام‌های قبلی'}
            </button>
          </div>
        )}
        {chat.messages.length === 0 && <p className="py-10 text-center text-sm text-slate-400">{emptyText}</p>}
        {chat.messages.map((m, i) => {
          const prev = chat.messages[i - 1];
          const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
          const mine = m.senderId === meId;
          const firstOfGroup = newDay || prev?.senderId !== m.senderId;
          const sender = members.get(m.senderId);
          const seen = mine && m.id > 0 && others.length > 0 && others.every((o) => o.lastReadId >= m.id);
          return (
            <Fragment key={m.clientId ?? m.id}>
              {newDay && (
                <div className="flex justify-center py-2">
                  <span className="rounded-full bg-slate-200/80 px-3 py-1 text-[11px] font-bold text-slate-500">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              <motion.div
                initial={m.pending ? { opacity: 0, y: 12, scale: 0.96 } : false}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                className={clsx('flex items-end gap-2', mine ? 'justify-start' : 'flex-row-reverse justify-start', firstOfGroup && 'pt-1.5')}
                data-msg={m.id}
              >
                {!mine && isRoom && (m.asAdmin ? <span className="grid size-7 shrink-0 place-items-center rounded-full bg-amber-400 text-white"><IShield size={15} /></span> : firstOfGroup ? <Avatar avatar={sender?.avatar ?? ''} size={28} /> : <span className="w-7 shrink-0" />)}
                <div
                  className={clsx(
                    'group relative max-w-[78%] rounded-2xl px-3 py-2 text-[15px] leading-7 shadow-sm',
                    mine ? 'rounded-br-md text-white' : m.asAdmin ? 'rounded-bl-md bg-amber-50 ring-1 ring-amber-300' : 'rounded-bl-md bg-white',
                    m.failed && 'opacity-70',
                  )}
                  style={mine ? { backgroundImage: 'linear-gradient(135deg,var(--color-accent-400),var(--color-accent-600))' } : undefined}
                >
                  {m.asAdmin ? (
                    <p className={clsx('text-xs font-extrabold', mine ? 'text-white/90' : 'text-amber-600')} data-admin-msg>مدیر Frage</p>
                  ) : (
                    !mine && isRoom && firstOfGroup && <p className="text-xs font-extrabold text-brand-600">{sender?.displayName ?? 'بازیکن'}</p>
                  )}
                  {m.deleted ? (
                    <p className={clsx('italic', mine ? 'text-white/80' : 'text-slate-400')}>این پیام حذف شد</p>
                  ) : (
                    <p className="whitespace-pre-wrap break-words" dir="auto">{m.body}</p>
                  )}
                  <span className={clsx('mt-0.5 flex items-center justify-end gap-1 text-[10px]', mine ? 'text-white/80' : 'text-slate-400')}>
                    {timeFmt.format(new Date(m.createdAt))}
                    {mine && (m.pending ? <IClock size={11} /> : m.failed ? null : seen ? <IChecks size={13} /> : <ICheck size={12} />)}
                  </span>
                  {onDelete && !m.deleted && (
                    <button onClick={() => onDelete(m)} aria-label="حذف پیام" className="absolute -top-2 -left-2 grid size-6 place-items-center rounded-full bg-rose-500 text-white shadow">
                      <ITrash size={13} />
                    </button>
                  )}
                </div>
                {m.failed && (
                  <button onClick={() => chat.resend(m).catch((e) => toast(errMsg(e), 'error'))} className="flex items-center gap-1 text-xs font-bold text-bad" aria-label="ارسال دوباره">
                    <IRefresh size={14} /> دوباره
                  </button>
                )}
              </motion.div>
            </Fragment>
          );
        })}
        <AnimatePresence>
          {typingNames.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex justify-end">
              <span className="flex items-center gap-2 rounded-2xl rounded-bl-md bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
                <span className="flex gap-0.5">
                  {[0, 1, 2].map((d) => (
                    <motion.span key={d} className="size-1.5 rounded-full bg-slate-400" animate={{ y: [0, -3, 0] }} transition={{ repeat: Infinity, duration: 0.9, delay: d * 0.15 }} />
                  ))}
                </span>
                {isRoom ? `${typingNames.join('، ')} در حال نوشتن…` : 'در حال نوشتن…'}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {!atBottom && (
          <motion.button
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })}
            className="absolute bottom-20 left-4 grid size-10 place-items-center rounded-full bg-white text-brand-600 shadow-card"
            aria-label="رفتن به آخرین پیام"
          >
            ↓
          </motion.button>
        )}
      </AnimatePresence>

      {chat.detail.canSend ? (
        <form
          className="safe-bottom flex items-end gap-2 border-t border-slate-200 bg-white px-3 py-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={inputRef}
            value={text}
            rows={1}
            maxLength={1000}
            dir="auto"
            onChange={(e) => {
              setText(e.target.value);
              chat.notifyTyping();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="پیام…"
            aria-label="متن پیام"
            className="max-h-[120px] min-h-11 flex-1 resize-none rounded-2xl bg-slate-100 px-4 py-2.5 text-[15px] leading-6 outline-none focus:ring-2 focus:ring-accent-400"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.9 }}
            disabled={!text.trim()}
            aria-label="ارسال"
            className="grid size-11 shrink-0 place-items-center rounded-full text-white shadow-glow transition-opacity disabled:opacity-40"
            style={{ backgroundImage: 'linear-gradient(135deg,var(--color-accent-400),var(--color-accent-600))' }}
          >
            <ISend size={20} className="-scale-x-100" />
          </motion.button>
        </form>
      ) : (
        <p className="border-t border-slate-200 bg-white px-4 py-3 text-center text-xs text-slate-500">
          {chat.detail.isMember ? 'برای ادامه گفتگو باید دوست هم باشید.' : 'فقط مشاهده'}
        </p>
      )}
    </div>
  );
}

export function UnreadBadge({ n, className }: { n: number; className?: string }) {
  return (
    <AnimatePresence>
      {n > 0 && (
        <motion.span
          key="b"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          exit={{ scale: 0 }}
          transition={{ type: 'spring', stiffness: 600, damping: 22 }}
          className={clsx('grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[11px] font-extrabold text-white ring-2 ring-white', className)}
        >
          {n > 99 ? '۹۹+' : fa(n)}
        </motion.span>
      )}
    </AnimatePresence>
  );
}
