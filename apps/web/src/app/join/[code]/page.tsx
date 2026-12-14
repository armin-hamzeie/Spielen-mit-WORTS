'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useAuth, useToast } from '@/components/providers';
import { Spinner } from '@/components/ui';
import { api, errMsg } from '@/lib/api';

/** Invite link: /join/1234 opens the private room with that code (after login if needed). */
export default function JoinByLink() {
  const { code } = useParams<{ code: string }>();
  const { me } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const done = useRef(false);

  useEffect(() => {
    if (!me || me.needsOnboarding || done.current) return;
    done.current = true;
    if (!/^\d{4}$/.test(code)) {
      toast('لینک دعوت معتبر نیست', 'error');
      router.replace('/');
      return;
    }
    api<{ room: { id: string } }>('/rooms/by-code', { body: { code } })
      .then((r) => router.replace(`/room/${r.room.id}`))
      .catch((e) => {
        toast(errMsg(e), 'error');
        router.replace('/');
      });
  }, [me, code, router, toast]);

  return (
    <div className="app-bg grid min-h-dvh place-items-center text-white">
      <div className="flex flex-col items-center gap-3">
        <Spinner />
        <p>در حال ورود به اتاق…</p>
      </div>
    </div>
  );
}
