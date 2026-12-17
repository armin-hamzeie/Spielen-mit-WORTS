'use client';
import { AnimatePresence, motion } from 'motion/react';
import { rememberNext, takeNext } from '@/lib/next';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { closeSocket, getSocket } from '@/lib/socket';
import type { Me } from '@/lib/types';
import { SocialProvider } from './social';
import { AppDialogs } from './AppDialogs';

// ───────────── toasts ─────────────

type Toast = { id: number; text: string; tone: 'info' | 'error' | 'success' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

function ToastHost({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-2), { id, text, tone }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[100] mx-auto flex max-w-md flex-col items-center gap-2 px-4">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: -24, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className={`pointer-events-auto rounded-2xl px-4 py-3 text-sm font-semibold shadow-card ${
                t.tone === 'error' ? 'bg-rose-500 text-white' : t.tone === 'success' ? 'bg-emerald-500 text-white' : 'bg-white text-brand-800'
              }`}
            >
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

// ───────────── auth + realtime ─────────────

interface AuthState {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<Me | null>;
  setMe: (m: Me | null) => void;
  logout: () => Promise<void>;
  connected: boolean;
  /** serverNow - clientNow, to show timers in sync with the server */
  offset: number;
  now: () => number;
}

const AuthCtx = createContext<AuthState | null>(null);
export function useAuth() {
  const v = useContext(AuthCtx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}

const PUBLIC = ['/login'];

function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const offsetRef = useRef(0);
  const [offset, setOffset] = useState(0);
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();

  const refresh = useCallback(async () => {
    try {
      const m = await api<Me>('/auth/me');
      setMe(m);
      return m;
    } catch (e) {
      setMe(null);
      if (e instanceof ApiError && e.status === 403) toast(e.message, 'error');
      return null;
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // initial session check against the server
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
  }, [refresh]);

  // Route guard
  useEffect(() => {
    if (loading) return;
    if (!me && !PUBLIC.includes(pathname)) {
      rememberNext(pathname);
      router.replace('/login');
    } else if (me?.needsOnboarding && pathname !== '/onboarding') {
      rememberNext(pathname);
      router.replace('/onboarding');
    } else if (me && pathname === '/login') router.replace(takeNext());
    else if (pathname.startsWith('/admin') && me && !me.isAdmin) {
      // content editors only see the questions and words pages
      const contentPage = pathname.startsWith('/admin/questions') || pathname.startsWith('/admin/words');
      if (!me.canEditContent) router.replace('/');
      else if (!contentPage) router.replace('/admin/questions');
    }
  }, [loading, me, pathname, router]);

  // Socket lifecycle tied to the session
  useEffect(() => {
    if (!me) return;
    const s = getSocket();
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onHello = (h: { serverNow: number }) => {
      offsetRef.current = h.serverNow - Date.now();
      setOffset(offsetRef.current);
    };
    const onBlocked = (d: { until?: string }) => {
      toast(d?.until ? 'حساب شما موقتاً تعلیق شد' : 'حساب شما مسدود شد', 'error');
      setMe(null);
      router.replace('/login');
    };
    const onConnectError = (err: Error) => {
      if (err.message === 'UNAUTHENTICATED' || err.message === 'BANNED' || err.message === 'SUSPENDED') {
        setMe(null);
        router.replace('/login');
      }
    };
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('hello', onHello);
    s.on('account:banned', onBlocked);
    s.on('account:suspended', onBlocked);
    s.on('connect_error', onConnectError);
    // the main admin changed this user's role
    const onMeChanged = () => void refresh();
    s.on('me:changed', onMeChanged);
    if (!s.connected) s.connect();
    // NTP-style clock sync: keep the smallest round-trip sample
    let best = Infinity;
    const sync = () => {
      const t0 = Date.now();
      s.timeout(3000).emit('time', null, (err: Error | null, r: { serverNow: number }) => {
        if (err || !r) return;
        const rtt = Date.now() - t0;
        if (rtt <= best) {
          best = rtt;
          offsetRef.current = r.serverNow + rtt / 2 - Date.now();
          setOffset(offsetRef.current);
        }
      });
    };
    const onConnectSync = () => [0, 300, 900].forEach((d) => setTimeout(sync, d));
    s.on('connect', onConnectSync);
    if (s.connected) onConnectSync();
    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('hello', onHello);
      s.off('account:banned', onBlocked);
      s.off('account:suspended', onBlocked);
      s.off('connect_error', onConnectError);
      s.off('me:changed', onMeChanged);
      s.off('connect', onConnectSync);
    };
  }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = useCallback(() => Date.now() + offsetRef.current, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    closeSocket();
    setMe(null);
    router.replace('/login');
  }, [router]);

  const value = useMemo<AuthState>(
    () => ({ me, loading, refresh, setMe, logout, connected, offset, now }),
    [me, loading, refresh, logout, connected, offset, now],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);
  return (
    <ToastHost>
      <AuthProvider>
        <SocialProvider>
          {children}
          <AppDialogs />
        </SocialProvider>
      </AuthProvider>
    </ToastHost>
  );
}
