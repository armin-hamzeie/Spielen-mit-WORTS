'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { IGem } from '@/components/Icons';
import { Podium } from '@/components/Podium';
import { useAuth } from '@/components/providers';
import { ReviewView } from '@/components/ReviewView';
import { Empty, Header, LevelBadge, Screen, Segmented } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { duration, fa, faDate } from '@/lib/fa';
import { MODE_INFO, TYPE_LABEL, type PlayerResult, type Review, type RoomSettings } from '@/lib/types';

interface Detail {
  room: { id: string; name: string; level: string; kind: string; isPrivate: boolean; settings: RoomSettings; startedAt: string; endedAt: string; host: { displayName: string } | null };
  results: (PlayerResult & { kicked: boolean })[];
  review: Review | null;
  aiAvailable: boolean;
}

export default function HistoryDetail() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'review' | 'results'>('review');
  useEffect(() => {
    if (me) api<Detail>(`/history/${id}`).then(setD).catch((e) => setErr(errMsg(e)));
  }, [me, id]);

  if (err) return <Screen><Header title="جزئیات بازی" back="/history" /><Empty icon="🔍" title={err} /></Screen>;
  if (!d) return <Screen><Header title="جزئیات بازی" back="/history" /><div className="space-y-3 px-5"><div className="skeleton h-28" /><div className="skeleton h-60" /></div></Screen>;
  const s = d.room.settings;
  const speed = s.mode === 'SPEED_RACE';

  return (
    <Screen>
      <Header title={d.room.name} back="/history" />
      <div className="mx-5 rounded-3xl glass p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <LevelBadge level={d.room.level} className="bg-white/90" />
          <span>{MODE_INFO[s.mode]?.icon} {MODE_INFO[s.mode]?.label}</span>
          <span className="text-white/70">· {d.room.isPrivate ? 'خصوصی' : 'عمومی'}</span>
        </div>
        <p className="mt-2 text-white/80">{faDate(d.room.endedAt)}</p>
        <p className="mt-1 text-white/70">
          {fa(s.questionCount)} سوال · {s.types?.length ? s.types.map((t) => TYPE_LABEL[t]).join('، ') : 'آرتیکل'}
          {d.room.host && ` · سازنده: ${d.room.host.displayName}`}
        </p>
      </div>
      <div className="mt-4 px-5">
        <div className="rounded-2xl bg-white p-1 shadow-soft">
          <Segmented layoutId="hd-tab" value={tab} onChange={setTab} options={[{ value: 'review', label: 'بررسی هوشمند' }, { value: 'results', label: 'نتایج همه' }]} />
        </div>
      </div>
      <div className="mt-5 pb-8">
        {tab === 'review' ? (
          <div className="px-4">{d.review ? <ReviewView review={d.review} roomId={d.room.id} aiAvailable={d.aiAvailable} /> : <p className="text-center text-white/80">شما بازیکن این بازی نبودید.</p>}</div>
        ) : (
          <div className="mt-8">
            <Podium
              entries={d.results.map((r) => ({
                id: r.user.id,
                name: r.user.displayName,
                avatar: r.user.avatar,
                rank: r.rank,
                highlight: r.user.id === me?.id,
                value: (<><IGem size={13} /> {speed ? fa(r.points) : `${fa(r.percent)}٪`}</>),
                sub: `${fa(r.correct)} از ${fa(r.total)} · ${duration(r.timeMs)}`,
              }))}
            />
          </div>
        )}
      </div>
    </Screen>
  );
}
