'use client';
import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
/** Soft notice: the app is built and tested for Android phones only. */
export function AndroidNotice() {
  const show = useSyncExternalStore(subscribe, () => !/android/i.test(navigator.userAgent), () => false);
  if (!show) return null;
  return (
    <p className="mt-3 rounded-2xl bg-white/15 px-4 py-2 text-center text-xs text-white/85">
      این اپ برای گوشی‌های اندرویدی طراحی شده است؛ برای بهترین تجربه با کروم اندروید باز کنید.
    </p>
  );
}
