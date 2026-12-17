'use client';
import clsx from 'clsx';
import { AppIcon } from '@/components/Logo';
import { motion } from 'motion/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useAuth } from '../providers';
import { Spinner } from '../ui';

const TABS = [
  { href: '/admin', label: 'داشبورد زنده', editor: false },
  { href: '/admin/users', label: 'کاربران', editor: false },
  { href: '/admin/questions', label: 'سوال‌ها', editor: true },
  { href: '/admin/words', label: 'بانک لغت', editor: true },
  { href: '/admin/chats', label: 'چت‌ها', editor: false },
  { href: '/admin/announcements', label: 'اطلاعیه‌ها', editor: false },
];

/** Main admin may edit and delete; a content editor may only add. */
export function useCanManage() {
  return !!useAuth().me?.isAdmin;
}

/** Admin pages use the full width on desktop while staying usable on a phone. */
export function AdminShell({ children, title, actions }: { children: ReactNode; title: string; actions?: ReactNode }) {
  const path = usePathname();
  const { me } = useAuth();
  const allowed = me?.isAdmin || (me?.canEditContent && (path.startsWith('/admin/questions') || path.startsWith('/admin/words')));
  if (!me || !allowed)
    return (
      <div className="app-bg grid min-h-dvh place-items-center">
        <Spinner />
      </div>
    );
  return (
    <div className="app-bg min-h-dvh">
      <div className="mx-auto max-w-6xl px-4 pb-16">
        <header className="flex items-center gap-3 py-4">
          <Link href="/" className="rounded-full glass px-3 py-1.5 text-sm font-bold">→ اپ</Link>
          <h1 className="flex items-center gap-2 text-xl font-extrabold"><AppIcon size={30} /> {me.isAdmin ? 'پنل مدیریت' : 'پنل محتوا'}</h1>
        </header>
        <nav className="no-scrollbar flex gap-1 overflow-x-auto rounded-2xl bg-white/10 p-1">
          {TABS.filter((t) => me.isAdmin || t.editor).map((t) => {
            const active = t.href === '/admin' ? path === '/admin' : path.startsWith(t.href);
            return (
              <Link key={t.href} href={t.href} className="relative shrink-0 rounded-xl px-4 py-2 text-sm font-bold">
                {active && <motion.span layoutId="admin-tab" className="absolute inset-0 rounded-xl bg-white" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                <span className={clsx('relative', active ? 'text-brand-700' : 'text-white/85')}>{t.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <h2 className="text-2xl font-extrabold">{title}</h2>
          <div className="mr-auto flex flex-wrap gap-2">{actions}</div>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-center gap-2">
      <button className="btn-ghost px-3 py-1.5 text-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>قبلی</button>
      <span className="text-sm">{page} / {pages}</span>
      <button className="btn-ghost px-3 py-1.5 text-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>بعدی</button>
    </div>
  );
}

export const fieldBase = 'rounded-xl border-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-800 outline-none focus:border-brand-400 focus:bg-white';
export const inputCls = 'w-full rounded-xl border-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-800 outline-none focus:border-brand-400 focus:bg-white';
