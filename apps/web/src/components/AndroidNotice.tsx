'use client';
import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
/** Soft notice on computers: the app is made for phones (Android and iPhone). */
export function AndroidNotice() {
  const show = useSyncExternalStore(subscribe, () => !/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent), () => false);
  if (!show) return null;
  return (
    <p className="mt-3 rounded-2xl bg-white/15 px-4 py-2 text-center text-xs text-white/85">
      Frage برای گوشی موبایل طراحی شده است؛ برای بهترین تجربه آن را با گوشی باز کنید.
    </p>
  );
}
