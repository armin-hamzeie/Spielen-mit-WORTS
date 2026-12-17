'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getSocket } from '@/lib/socket';
import { api, errMsg } from '@/lib/api';
import { Avatar } from '../Avatar';
import { ICheck, IChat, IUserPlus } from '../Icons';
import { useToast } from '../providers';
import { Sheet, Spinner } from '../ui';

type Relation = 'FRIENDS' | 'SENT' | 'RECEIVED' | 'NONE';
export interface SheetPlayer {
  id: string;
  displayName: string;
  avatar: string;
}

/** Tap on another player in a room: send a friend request (or answer theirs, or open the chat). */
export function PlayerSheet({ player, onClose }: { player: SheetPlayer | null; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [rel, setRel] = useState<Relation | null>(null);
  const [busy, setBusy] = useState(false);
  const [shownFor, setShownFor] = useState<string | null>(null);

  if ((player?.id ?? null) !== shownFor) {
    setShownFor(player?.id ?? null);
    setRel(null);
  }

  useEffect(() => {
    if (!player) return;
    let live = true;
    api<Record<string, Relation>>('/friends/relations', { body: { userIds: [player.id] } })
      .then((r) => live && setRel(r[player.id] ?? 'NONE'))
      .catch(() => live && setRel('NONE'));
    // the other player answers while this sheet is open
    const s = getSocket();
    const onAdded = (e: { user: { id: string } }) => e.user.id === player.id && setRel('FRIENDS');
    const onDeclined = (e: { userId: string }) => e.userId === player.id && setRel('NONE');
    const onRequest = (e: { from: { id: string } }) => e.from.id === player.id && setRel('RECEIVED');
    s.on('friend:added', onAdded);
    s.on('friend:declined', onDeclined);
    s.on('friend:request', onRequest);
    return () => {
      live = false;
      s.off('friend:added', onAdded);
      s.off('friend:declined', onDeclined);
      s.off('friend:request', onRequest);
    };
  }, [player]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const request = () =>
    run(async () => {
      const r = await api<{ status: Relation }>('/friends/requests', { body: { userId: player!.id } });
      setRel(r.status);
      toast(r.status === 'FRIENDS' ? `${player!.displayName} حالا دوست شماست 🤝` : 'درخواست دوستی فرستاده شد ✉️', 'success');
    });
  const answer = (accept: boolean) =>
    run(async () => {
      await api(`/friends/requests/${player!.id}/${accept ? 'accept' : 'decline'}`, { method: 'POST' });
      setRel(accept ? 'FRIENDS' : 'NONE');
      if (accept) toast(`${player!.displayName} به دوستانت اضافه شد 🤝`, 'success');
    });
  const chat = () =>
    run(async () => {
      const { conversationId } = await api<{ conversationId: string }>(`/friends/${player!.id}/chat`, { method: 'POST' });
      router.push(`/chats/${conversationId}`);
    });

  return (
    <Sheet open={!!player} onClose={onClose} title="بازیکن">
      {player && (
        <div className="flex flex-col items-center pb-2 text-center" data-player-sheet={player.id}>
          <Avatar avatar={player.avatar} size={84} ring="accent" />
          <p className="mt-3 text-xl font-extrabold text-slate-800">{player.displayName}</p>
          <div className="mt-5 w-full">
            {rel === null ? (
              <div className="flex justify-center py-3">
                <Spinner className="text-brand-500" />
              </div>
            ) : rel === 'FRIENDS' ? (
              <div className="grid gap-2.5">
                <p className="flex items-center justify-center gap-1.5 text-sm font-bold text-emerald-600">
                  <ICheck size={18} /> در لیست دوستان تو است
                </p>
                <button className="btn-primary w-full" onClick={chat} disabled={busy}>
                  <IChat size={18} /> گفتگو
                </button>
              </div>
            ) : rel === 'SENT' ? (
              <p className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-500" data-friend-state="sent">درخواست دوستی فرستاده شد؛ منتظر جواب {player.displayName} هستیم</p>
            ) : rel === 'RECEIVED' ? (
              <div className="grid gap-2.5">
                <p className="text-sm text-slate-500">{player.displayName} برایت درخواست دوستی فرستاده است</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button className="btn-primary" onClick={() => answer(true)} disabled={busy}>قبول</button>
                  <button className="btn bg-slate-100 text-slate-600" onClick={() => answer(false)} disabled={busy}>رد</button>
                </div>
              </div>
            ) : (
              <button className="btn-primary w-full" onClick={request} disabled={busy} data-friend-request>
                {busy ? <Spinner /> : <><IUserPlus size={18} /> درخواست دوستی</>}
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
