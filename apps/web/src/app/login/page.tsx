'use client';
import { AnimatePresence, motion } from 'motion/react';
import { takeNext } from '@/lib/next';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { AndroidNotice } from '@/components/AndroidNotice';
import { Logo } from '@/components/Logo';
import { useAuth, useToast } from '@/components/providers';
import { Spinner } from '@/components/ui';
import { api, ApiError, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import type { Me } from '@/lib/types';

const toLatin = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export default function LoginPage() {
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const { setMe } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const validPhone = /^(\+98|0098|98|0)?9\d{9}$/.test(toLatin(phone).replace(/[\s-]/g, ''));

  async function requestCode(e?: FormEvent) {
    e?.preventDefault();
    if (!validPhone || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ resendIn: number }>('/auth/request-code', { body: { phone: toLatin(phone) } });
      setStep('code');
      setResendIn(r.resendIn);
      setTimeout(() => codeRef.current?.focus(), 350);
    } catch (err) {
      if (err instanceof ApiError && err.data?.retryAfter) {
        setStep('code');
        setResendIn(Number(err.data.retryAfter));
      }
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(value: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const me = await api<Me>('/auth/verify', { body: { phone: toLatin(phone), code: value } });
      navigator.vibrate?.(20);
      setMe(me);
      toast('خوش آمدی! 👋', 'success');
      router.replace(me.needsOnboarding ? '/onboarding' : takeNext());
    } catch (err) {
      setError(errMsg(err));
      setCode('');
      navigator.vibrate?.([30, 40, 30]);
    } finally {
      setBusy(false);
    }
  }

  function onCode(v: string) {
    const clean = toLatin(v).replace(/\D/g, '').slice(0, 4);
    setCode(clean);
    if (clean.length === 4) verify(clean);
  }

  return (
    <div className="app-bg relative min-h-dvh overflow-hidden">
      {/* soft floating blobs */}
      <div className="pointer-events-none absolute -top-24 -left-20 size-72 animate-float rounded-full bg-white/10 blur-2xl" />
      <div className="pointer-events-none absolute top-1/3 -right-24 size-64 animate-float rounded-full bg-accent-400/20 blur-3xl [animation-delay:-3s]" />

      <div className="relative mx-auto flex min-h-dvh max-w-md flex-col px-6 pt-[12dvh] pb-8">
        <motion.div initial={{ opacity: 0, y: -20, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 20 }}>
          <Logo />
        </motion.div>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="mt-4 text-center text-white/80">
          آلمانی را با رقابت زنده یاد بگیر
        </motion.p>
        <AndroidNotice />

        <div className="mt-auto">
          <AnimatePresence mode="wait">
            {step === 'phone' ? (
              <motion.form
                key="phone"
                onSubmit={requestCode}
                initial={{ opacity: 0, x: -40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 40 }}
                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                className="card p-6"
              >
                <label htmlFor="phone" className="block text-lg font-extrabold text-brand-800">ورود یا ثبت‌نام</label>
                <p className="mt-1 text-sm text-slate-500">شماره موبایلت را وارد کن تا کد تأیید برایت پیامک شود.</p>
                <div className="mt-5 flex items-center gap-2 rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 transition-colors focus-within:border-brand-400 focus-within:bg-white" dir="ltr">
                  <span className="text-slate-400">🇮🇷</span>
                  <input
                    id="phone"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="0912 345 6789"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="de h-14 w-full bg-transparent text-lg tracking-wider text-slate-800 outline-none placeholder:text-slate-300"
                  />
                </div>
                {error && <p className="mt-3 text-sm font-semibold text-bad">{error}</p>}
                <button type="submit" disabled={!validPhone || busy} className="btn-primary mt-5 w-full text-lg">
                  {busy ? <Spinner /> : 'دریافت کد'}
                </button>
              </motion.form>
            ) : (
              <motion.div
                key="code"
                initial={{ opacity: 0, x: -40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 40 }}
                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                className="card p-6"
              >
                <p className="text-lg font-extrabold text-brand-800">کد تأیید</p>
                <p className="mt-1 text-sm text-slate-500">
                  کد ۴ رقمی ارسال‌شده به <span className="de font-semibold text-slate-700" dir="ltr">{fa(toLatin(phone))}</span> را وارد کن.
                </p>
                <div className="relative mt-5" dir="ltr" onClick={() => codeRef.current?.focus()}>
                  <input
                    ref={codeRef}
                    aria-label="کد تأیید"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => onCode(e.target.value)}
                    className="absolute inset-0 opacity-0"
                  />
                  <div className="flex justify-between gap-2">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <motion.div
                        key={i}
                        animate={code.length === i ? { scale: 1.06 } : { scale: 1 }}
                        className={`grid h-16 flex-1 place-items-center rounded-2xl border-2 text-2xl font-extrabold text-brand-800 transition-colors ${
                          code.length === i ? 'border-accent-500 bg-white' : code[i] ? 'border-brand-300 bg-brand-50' : 'border-slate-200 bg-slate-50'
                        } ${error ? 'animate-shake border-bad' : ''}`}
                      >
                        {code[i] ? fa(code[i]) : ''}
                      </motion.div>
                    ))}
                  </div>
                </div>
                {error && <p className="mt-3 text-sm font-semibold text-bad">{error}</p>}
                {busy && (
                  <div className="mt-4 flex justify-center text-brand-500">
                    <Spinner />
                  </div>
                )}
                <div className="mt-5 flex items-center justify-between text-sm">
                  <button onClick={() => (setStep('phone'), setCode(''), setError(''))} className="font-bold text-brand-600">
                    تغییر شماره
                  </button>
                  <button disabled={resendIn > 0 || busy} onClick={() => requestCode()} className="font-bold text-accent-600 disabled:text-slate-400">
                    {resendIn > 0 ? `ارسال دوباره تا ${fa(resendIn)} ثانیه` : 'ارسال دوباره کد'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <p className="mt-5 text-center text-xs text-white/60">با ورود، تا ۱۰ روز وارد می‌مانی.</p>
        </div>
      </div>
    </div>
  );
}
