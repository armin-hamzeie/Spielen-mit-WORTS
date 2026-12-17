'use client';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuth } from './providers';
import { Spinner } from './ui';

interface Announcement {
  id: number;
  kind: 'RELEASE' | 'ADMIN' | string;
  title: string;
  body: string;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
declare global {
  interface Window {
    __frageBip?: InstallPromptEvent | null;
  }
}

const BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? '';
const INSTALL_SEEN = 'frage-install-v1';

/** Drops every cached file and the service worker's old copy, then loads the newest version. */
async function updateApp() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update().catch(() => undefined);
    if (typeof caches !== 'undefined') await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  } finally {
    location.reload();
  }
}

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * One dialog at a time, after login:
 *  1. announcements not seen yet (release notes and the admin's), with an update button when this copy of the app is old;
 *  2. a "new version" dialog when the app is out of date and there is nothing to announce;
 *  3. once per device: install the app on the home screen.
 */
export function AppDialogs() {
  const { me } = useAuth();
  const [queue, setQueue] = useState<Announcement[]>([]);
  const [outdated, setOutdated] = useState(false);
  const [install, setInstall] = useState(false);
  const [bip, setBip] = useState<InstallPromptEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [howTo, setHowTo] = useState(false);

  const loadAnnouncements = useCallback(() => {
    api<Announcement[]>('/announcements')
      .then(setQueue)
      .catch(() => undefined);
  }, []);

  const checkVersion = useCallback(() => {
    if (!BUILD) return;
    fetch('/version', { cache: 'no-store' })
      .then((r) => r.json())
      .then((v: { build: string }) => setOutdated(!!v.build && v.build !== BUILD))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!me || me.needsOnboarding) return;
    loadAnnouncements();
    checkVersion();
    const s = getSocket();
    s.on('announcement:new', loadAnnouncements);
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkVersion();
    };
    document.addEventListener('visibilitychange', onVisible);
    const t = setInterval(checkVersion, 10 * 60_000);
    // install prompt: once per device, never inside the installed app
    const timer = setTimeout(() => {
      if (!standalone() && !localStorage.getItem(INSTALL_SEEN)) setInstall(true);
    }, 1200);
    return () => {
      s.off('announcement:new', loadAnnouncements);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(t);
      clearTimeout(timer);
    };
  }, [me, loadAnnouncements, checkVersion]);

  // Chrome's install prompt (caught early by the inline script in the layout)
  useEffect(() => {
    const pick = () => setBip(window.__frageBip ?? null);
    pick();
    addEventListener('frage-bip', pick);
    const installed = () => {
      localStorage.setItem(INSTALL_SEEN, '1');
      setInstall(false);
    };
    addEventListener('appinstalled', installed);
    return () => {
      removeEventListener('frage-bip', pick);
      removeEventListener('appinstalled', installed);
    };
  }, []);

  const current = queue[0];

  async function seen() {
    if (!current) return;
    setQueue((q) => q.slice(1));
    await api(`/announcements/${current.id}/read`, { method: 'POST' }).catch(() => undefined);
  }

  async function doUpdate() {
    setBusy(true);
    if (current) await api(`/announcements/${current.id}/read`, { method: 'POST' }).catch(() => undefined);
    await updateApp();
  }

  async function doInstall() {
    if (!bip) return setHowTo(true);
    await bip.prompt().catch(() => undefined);
    const choice = await bip.userChoice.catch(() => null);
    window.__frageBip = null;
    setBip(null);
    if (choice?.outcome === 'accepted') closeInstall();
  }

  function closeInstall() {
    localStorage.setItem(INSTALL_SEEN, '1');
    setInstall(false);
    setHowTo(false);
  }

  if (!me || me.needsOnboarding) return null;
  const kind = current ? 'announcement' : outdated ? 'update' : install ? 'install' : null;
  const ios = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

  return (
    <AnimatePresence>
      {kind && (
        <motion.div key="backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[90] grid place-items-center bg-brand-900/60 p-5 backdrop-blur-sm" data-app-dialog={kind}>
          <motion.div
            key={kind + (current?.id ?? '')}
            initial={{ opacity: 0, y: 40, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="relative w-full max-w-sm overflow-hidden rounded-[2rem] bg-white text-slate-800 shadow-card"
          >
            <div className="relative px-6 pt-7 pb-5 text-center text-white" style={{ backgroundImage: 'linear-gradient(135deg,#5a5fd6 0%,#3d3fb0 100%)' }}>
              <div className="pointer-events-none absolute -top-10 -left-10 size-36 rounded-full bg-white/10" />
              <div className="pointer-events-none absolute -right-8 -bottom-12 size-28 rounded-full bg-accent-400/30" />
              <motion.div initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 14, delay: 0.1 }} className="relative mx-auto grid size-16 place-items-center rounded-2xl bg-white/20 text-4xl">
                {kind === 'install' ? '📲' : kind === 'update' ? '🚀' : current?.kind === 'RELEASE' ? '✨' : '📢'}
              </motion.div>
              <h2 className="relative mt-3 text-xl font-extrabold">
                {kind === 'install' ? 'Frage را روی گوشی نصب کن' : kind === 'update' ? 'نسخه تازه Frage آماده است' : current!.title}
              </h2>
            </div>

            <div className="px-6 pt-5 pb-6">
              {kind === 'announcement' && (
                <ul className="space-y-2.5 text-[15px] leading-7" data-announcement={current!.id}>
                  {current!.body.split('\n').filter(Boolean).map((line, i) => (
                    <motion.li key={i} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.06 }} dir="auto">
                      {line}
                    </motion.li>
                  ))}
                </ul>
              )}
              {kind === 'update' && <p className="text-center text-[15px] leading-7 text-slate-600">برای دیدن آخرین تغییرات، نسخه جدید را دریافت کن. فقط چند ثانیه طول می‌کشد.</p>}
              {kind === 'install' &&
                (howTo ? (
                  <ol className="list-inside list-decimal space-y-2 text-sm leading-7 text-slate-600" data-install-howto>
                    {ios ? (
                      <>
                        <li>در Safari دکمه «اشتراک‌گذاری» (مربع با فلش رو به بالا) را بزن.</li>
                        <li>گزینه «Add to Home Screen» را انتخاب کن.</li>
                        <li>«Add» را بزن؛ آیکون Frage روی صفحه گوشی می‌آید.</li>
                      </>
                    ) : (
                      <>
                        <li>در Chrome منوی ⋮ بالای صفحه را باز کن.</li>
                        <li>«نصب برنامه» یا «افزودن به صفحه اصلی» را بزن.</li>
                        <li>«نصب» را تأیید کن؛ آیکون Frage روی صفحه گوشی می‌آید.</li>
                      </>
                    )}
                  </ol>
                ) : (
                  <ul className="space-y-2 text-[15px] leading-7 text-slate-600">
                    <li>⚡ باز شدن سریع، تمام‌صفحه و بدون نوار مرورگر</li>
                    <li>🔔 دعوت‌ها و پیام‌ها را حتی وقتی اپ بسته است می‌گیری</li>
                    <li>📦 حجم خیلی کم؛ بدون نیاز به استور</li>
                  </ul>
                ))}

              <div className="mt-6 grid gap-2.5">
                {kind === 'announcement' && (
                  <>
                    {outdated && (
                      <button className="btn-primary w-full" onClick={doUpdate} disabled={busy} data-app-update>
                        {busy ? <Spinner /> : 'دریافت تغییرات'}
                      </button>
                    )}
                    <button className={outdated ? 'btn bg-slate-100 text-slate-600' : 'btn-primary w-full'} onClick={seen} data-announcement-ok>
                      متوجه شدم
                    </button>
                  </>
                )}
                {kind === 'update' && (
                  <>
                    <button className="btn-primary w-full" onClick={doUpdate} disabled={busy} data-app-update>
                      {busy ? <Spinner /> : 'دریافت نسخه جدید'}
                    </button>
                    <button className="btn bg-slate-100 text-slate-600" onClick={() => setOutdated(false)}>بعداً</button>
                  </>
                )}
                {kind === 'install' && (
                  <>
                    {!howTo && (
                      <button className="btn-primary w-full" onClick={doInstall} data-install-app>
                        نصب روی صفحه گوشی
                      </button>
                    )}
                    <button className="btn bg-slate-100 text-slate-600" onClick={closeInstall} data-install-later>
                      {howTo ? 'متوجه شدم' : 'بعداً'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
