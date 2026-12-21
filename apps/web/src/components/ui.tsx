'use client';
import clsx from 'clsx';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { fa } from '@/lib/fa';
import { IBack, IChat, IClose, IHome, ITrophy, IUser, IUsers } from './Icons';
import { useSocial } from './social';

/** Mobile-first frame: full screen on phones, a centred phone-width column on larger screens. */
export function Screen({ children, className, nav = false, bg = 'app-bg' }: { children: ReactNode; className?: string; nav?: boolean; bg?: string }) {
  return (
    <div className={clsx(bg, 'min-h-dvh')}>
      <div className={clsx('relative mx-auto flex min-h-dvh w-full max-w-md flex-col', nav && 'pb-24', className)}>{children}</div>
      {nav && <BottomNav />}
    </div>
  );
}

export function Header({ title, back, right }: { title: ReactNode; back?: string | true | (() => void); right?: ReactNode }) {
  const router = useRouter();
  return (
    <div className="sticky top-0 z-30 flex h-16 items-center gap-2 px-4 backdrop-blur-sm">
      {back && (
        <button aria-label="بازگشت" onClick={() => (typeof back === 'function' ? back() : back === true ? router.back() : router.push(back))} className="grid size-10 place-items-center rounded-full glass active:scale-95">
          <IBack />
        </button>
      )}
      <h1 className="flex-1 truncate text-center text-lg font-extrabold">{title}</h1>
      <div className="flex min-w-10 justify-end">{right}</div>
    </div>
  );
}

const NAV = [
  { href: '/', label: 'خانه', icon: IHome },
  { href: '/friends', label: 'دوستان', icon: IUsers },
  { href: '/chats', label: 'گفتگوها', icon: IChat },
  { href: '/leaderboard', label: 'رتبه‌بندی', icon: ITrophy },
  { href: '/profile', label: 'پروفایل', icon: IUser },
];

export function BottomNav() {
  const path = usePathname();
  const { unread } = useSocial();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-4 safe-bottom">
      <div className="flex items-center justify-around gap-1 rounded-[1.75rem] bg-white px-2 py-2 shadow-card">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? path === '/' : path.startsWith(href);
          return (
            <Link key={href} href={href} prefetch={false} className="relative flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px] font-bold" aria-current={active ? 'page' : undefined}>
              {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-2xl bg-brand-50" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <Icon size={22} className={clsx('relative transition-colors', active ? 'text-brand-600' : 'text-slate-400')} />
              {href === '/chats' && unread > 0 && (
                <motion.span
                  key={unread}
                  initial={{ scale: 0.4 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 600, damping: 18 }}
                  className="absolute top-0.5 left-1/2 ml-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white ring-2 ring-white"
                  data-unread={unread}
                >
                  {unread > 99 ? '۹۹+' : fa(unread)}
                </motion.span>
              )}
              <span className={clsx('relative transition-colors', active ? 'text-brand-700' : 'text-slate-400')}>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Bottom sheet. The header (handle + title) drags the sheet down to close; the body scrolls on its own
 * (dragging the whole panel used to swallow vertical touches, so long sheets could not be scrolled).
 * `footer` stays pinned under the scrolling body, e.g. for the main action.
 */
export function Sheet({ open, onClose, children, title, footer }: { open: boolean; onClose: () => void; children: ReactNode; title?: string; footer?: ReactNode }) {
  const drag = useDragControls();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    // keep the page behind the sheet still
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div className="absolute inset-0 bg-brand-900/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal
            aria-label={title}
            data-sheet
            className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[min(92dvh,calc(100dvh-1.5rem))] max-w-md flex-col overflow-hidden rounded-t-[2rem] bg-white text-slate-800 shadow-card"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            drag="y"
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, i) => (i.offset.y > 120 || i.velocity.y > 600) && onClose()}
          >
            <div className="flex-none cursor-grab touch-none pt-3 pb-2 select-none active:cursor-grabbing" onPointerDown={(e) => drag.start(e)} data-sheet-handle>
              <div className="mx-auto h-1.5 w-12 rounded-full bg-slate-200" />
              {title && <h2 className="mt-3 px-5 text-center text-lg font-extrabold text-brand-800">{title}</h2>}
            </div>
            <div className={clsx('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5', footer ? 'pb-4' : 'pb-5 safe-bottom')} data-sheet-body>
              {children}
            </div>
            {footer && <div className="flex-none border-t border-slate-100 bg-white px-5 pt-3 safe-bottom" data-sheet-footer>{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/**
 * Compact dialog in the middle of the screen (scale + fade spring). It stays centred in the part of the
 * screen the keyboard leaves visible, so a code field never hides behind the keyboard.
 */
export function Dialog({ open, onClose, children, title, icon, className }: { open: boolean; onClose: () => void; children: ReactNode; title?: string; icon?: ReactNode; className?: string }) {
  const [vh, setVh] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const vv = window.visualViewport;
    const fit = () => setVh(vv ? vv.height : null);
    const raf = requestAnimationFrame(fit);
    vv?.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      vv?.removeEventListener('resize', fit);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-x-0 top-0 z-50 grid h-dvh place-items-center p-5" style={vh ? { height: vh } : undefined}>
          <motion.div className="absolute inset-0 bg-brand-900/55 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal
            aria-label={title}
            data-dialog
            className={clsx('relative w-full max-w-[22rem] rounded-[1.75rem] bg-white px-5 pt-6 pb-5 text-slate-800 shadow-[0_24px_60px_-12px_rgba(20,30,90,0.45)]', className)}
            initial={{ opacity: 0, scale: 0.86, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 10 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
          >
            <button onClick={onClose} aria-label="بستن" className="absolute top-3 left-3 grid size-8 place-items-center rounded-full bg-slate-100 text-slate-500 active:scale-95" data-dialog-close>
              <IClose size={16} />
            </button>
            {icon && (
              <motion.div initial={{ scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 16, delay: 0.05 }} className="mx-auto -mt-1 mb-2 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-2xl text-white shadow-lg shadow-brand-600/30">
                {icon}
              </motion.div>
            )}
            {title && <h2 className="text-center text-lg font-extrabold text-brand-800">{title}</h2>}
            <div className="mt-2" data-dialog-body>
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function Segmented<T extends string>({ value, onChange, options, layoutId }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; layoutId: string }) {
  return (
    <div className="flex rounded-2xl bg-slate-100 p-1">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} className="relative flex-1 rounded-xl py-2 text-sm font-bold">
          {value === o.value && (
            <motion.span layoutId={layoutId} className="absolute inset-0 rounded-xl shadow-glow" style={{ backgroundImage: 'linear-gradient(135deg,var(--color-accent-400),var(--color-accent-600))' }} transition={{ type: 'spring', stiffness: 500, damping: 36 }} />
          )}
          <span className={clsx('relative transition-colors', value === o.value ? 'text-white' : 'text-slate-500')}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Stepper({ value, onChange, min, max, step = 1, format = (v: number) => fa(v) }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; format?: (v: number) => string }) {
  return (
    <div className="flex items-center gap-3">
      <button type="button" aria-label="کمتر" onClick={() => onChange(Math.max(min, value - step))} className="grid size-10 place-items-center rounded-xl bg-slate-100 text-xl font-bold text-brand-700 active:scale-95 disabled:opacity-40" disabled={value <= min}>−</button>
      <motion.span key={value} initial={{ scale: 0.8, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} className="min-w-16 text-center text-lg font-extrabold text-brand-800">{format(value)}</motion.span>
      <button type="button" aria-label="بیشتر" onClick={() => onChange(Math.min(max, value + step))} className="grid size-10 place-items-center rounded-xl bg-slate-100 text-xl font-bold text-brand-700 active:scale-95 disabled:opacity-40" disabled={value >= max}>+</button>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled, tone = 'accent' }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean; tone?: 'accent' | 'brand' }) {
  if (tone === 'brand')
    return (
      <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={clsx('flex h-8 w-[52px] shrink-0 rounded-full p-[3px] transition-colors duration-200 disabled:opacity-60', checked ? 'justify-end bg-[#4C46D8]' : 'justify-start bg-[#D4D3E3]')}>
        <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 34 }} className="size-[26px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)]" />
      </button>
    );
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={clsx('relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-60', checked ? 'bg-accent-500' : 'bg-slate-300')}>
      <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 34 }} className={clsx('absolute top-1 size-6 rounded-full bg-white shadow', checked ? 'left-1' : 'right-1')} />
    </button>
  );
}

export function LevelBadge({ level, className }: { level: string; className?: string }) {
  const colors: Record<string, string> = {
    A1: 'bg-emerald-100 text-emerald-700',
    A2: 'bg-teal-100 text-teal-700',
    B1: 'bg-sky-100 text-sky-700',
    B2: 'bg-indigo-100 text-indigo-700',
  };
  return <span className={clsx('chip de', colors[level] ?? 'bg-slate-100 text-slate-700', className)}>{level}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={clsx('inline-block size-5 animate-spin rounded-full border-[3px] border-current border-t-transparent', className)} />;
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <div className="mb-2 grid size-20 animate-float place-items-center rounded-full glass text-4xl">{icon}</div>
      <p className="text-lg font-extrabold">{title}</p>
      {text && <p className="text-sm text-white/75">{text}</p>}
      {action && <div className="mt-3">{action}</div>}
    </motion.div>
  );
}
