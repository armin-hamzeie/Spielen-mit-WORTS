'use client';
import { useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { useToast } from '../providers';
import { Sheet, Spinner } from '../ui';

/** Admin: delete a room; its players are released (they get a notice and can join or create another room). */
export function DeleteRoomSheet({ room, onClose, onDone }: { room: { id: string; name: string; players: { id: string }[] } | null; onClose: () => void; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function run() {
    if (!room) return;
    setBusy(true);
    try {
      await api(`/admin/rooms/${room.id}/close`, { method: 'POST' });
      toast('اتاق حذف شد و بازیکن‌ها آزاد شدند', 'success');
      onDone?.();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={!!room} onClose={onClose} title="حذف اتاق">
      {room && (
        <>
          <p className="text-center text-sm leading-7 text-slate-500">
            اتاق «{room.name}» حذف شود؟ {room.players.length ? `${fa(room.players.length)} بازیکن از اتاق بیرون می‌روند و پیام «اتاق توسط مدیر حذف شد» را می‌بینند.` : ''}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button className="btn bg-rose-500 text-white" onClick={run} disabled={busy} data-confirm-delete-room>{busy ? <Spinner /> : 'حذف اتاق'}</button>
            <button className="btn bg-slate-100 text-slate-700" onClick={onClose}>انصراف</button>
          </div>
        </>
      )}
    </Sheet>
  );
}
