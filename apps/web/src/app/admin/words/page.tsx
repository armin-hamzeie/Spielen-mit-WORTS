'use client';
import clsx from 'clsx';
import { useCallback, useEffect, useState } from 'react';
import { AdminShell, fieldBase, inputCls, Pager, useCanManage } from '@/components/admin/AdminShell';
import { CsvImportSheet } from '@/components/admin/CsvImportSheet';
import { IEdit, IPlus, ITrash } from '@/components/Icons';
import { useToast } from '@/components/providers';
import { LevelBadge, Segmented, Sheet, Spinner, Toggle } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { LEVELS, type Level } from '@/lib/types';

type Article = 'der' | 'die' | 'das';
interface W { id: number; level: Level; german: string; article: Article | null; plural: string | null; persian: string; example: string | null; active: boolean; createdByName?: string | null }
type Draft = Omit<W, 'id'> & { id?: number };
const empty = (): Draft => ({ level: 'A1', german: '', article: null, plural: '', persian: '', example: '', active: true });
const ART_CLS: Record<Article, string> = { der: 'text-sky-600', die: 'text-rose-600', das: 'text-emerald-600' };

export default function WordsAdmin() {
  const [filters, setFilters] = useState({ q: '', level: '', page: 1 });
  const [data, setData] = useState<{ items: W[]; total: number; pageSize: number } | null>(null);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const toast = useToast();
  const canManage = useCanManage();

  const load = useCallback(() => {
    const qs = new URLSearchParams({ q: filters.q, level: filters.level, page: String(filters.page) });
    api<{ items: W[]; total: number; pageSize: number }>(`/admin/words?${qs}`).then(setData).catch((e) => toast(errMsg(e), 'error'));
  }, [filters, toast]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  async function remove(id: number) {
    if (!confirm('این لغت حذف شود؟')) return;
    await api(`/admin/words/${id}`, { method: 'DELETE' }).then(load).catch((e) => toast(errMsg(e), 'error'));
  }

  return (
    <AdminShell
      title="بانک لغت"
      actions={
        <>
          <button className="btn-ghost py-2 text-sm" onClick={() => setImportOpen(true)}>ایمپورت CSV</button>
          <button className="btn-primary py-2 text-sm" onClick={() => setEdit(empty())}><IPlus size={18} /> لغت جدید</button>
        </>
      }
    >
      <p className="mb-3 text-sm text-white/75">از هر لغت به‌طور خودکار سوال «آرتیکل»، «آلمانی به فارسی» و «فارسی به آلمانی» در همان سطح ساخته می‌شود.</p>
      <div className="flex flex-wrap gap-2 [&>*]:min-w-0">
        <input className={clsx(fieldBase, 'basis-full sm:basis-auto sm:w-72')} placeholder="جستجوی آلمانی یا فارسی" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })} />
        <select className={clsx(fieldBase, 'flex-1 sm:flex-none sm:w-32')} value={filters.level} onChange={(e) => setFilters({ ...filters, level: e.target.value, page: 1 })}>
          <option value="">همه سطح‌ها</option>
          {LEVELS.map((l) => <option key={l}>{l}</option>)}
        </select>
      </div>
      <p className="mt-3 text-sm text-white/70">{data ? `${fa(data.total)} لغت` : '…'}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {data?.items.map((w) => (
          <div key={w.id} className={clsx('card flex min-w-0 items-center gap-3 p-3', !w.active && 'opacity-60')}>
            <LevelBadge level={w.level} />
            <div className="min-w-0 flex-1">
              <p dir="ltr" className="de truncate text-right font-extrabold">
                {w.article && <span className={ART_CLS[w.article]}>{w.article} </span>}
                {w.german}
                {w.plural && <span className="text-xs font-medium text-slate-400"> · {w.plural}</span>}
              </p>
              <p className="truncate text-sm text-slate-600">{w.persian}</p>
              {w.createdByName && <p className="truncate text-xs text-slate-400">افزوده‌ی <bdi>{w.createdByName}</bdi></p>}
            </div>
            {canManage && <button aria-label="ویرایش" className="grid size-8 place-items-center rounded-lg bg-brand-50 text-brand-600" onClick={() => setEdit({ ...w, plural: w.plural ?? '', example: w.example ?? '' })}><IEdit size={16} /></button>}
            {canManage && <button aria-label="حذف" className="grid size-8 place-items-center rounded-lg bg-rose-50 text-bad" onClick={() => remove(w.id)}><ITrash size={16} /></button>}
          </div>
        ))}
      </div>
      {data && <Pager page={filters.page} total={data.total} pageSize={data.pageSize} onPage={(p) => setFilters({ ...filters, page: p })} />}
      <WordSheet value={edit} onClose={() => setEdit(null)} onSaved={load} />
      <CsvImportSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onDone={load}
        endpoint="/admin/words/import"
        title="ایمپورت لغت از CSV"
        columns="level,german,article,plural,persian,example"
        sample={'level,german,article,plural,persian,example\nA1,Tisch,der,Tische,میز,"Der Tisch ist groß."\nA1,gehen,,,رفتن,"Ich gehe nach Hause."'}
        help="article یکی از der، die، das یا خالی (برای فعل و صفت) · لغت تکراری در همان سطح نادیده گرفته می‌شود"
      />
    </AdminShell>
  );
}

function WordSheet({ value, onClose, onSaved }: { value: Draft | null; onClose: () => void; onSaved: () => void }) {
  const [w, setW] = useState(value);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setW(value);
  }
  if (!w) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const valid = w.german.trim() && w.persian.trim();

  async function save() {
    if (!w) return;
    setBusy(true);
    try {
      const body = { level: w.level, german: w.german.trim(), article: w.article, plural: w.plural?.trim() || null, persian: w.persian.trim(), example: w.example?.trim() || null, active: w.active };
      await api(w.id ? `/admin/words/${w.id}` : '/admin/words', { method: w.id ? 'PATCH' : 'POST', body });
      toast('ذخیره شد', 'success');
      onSaved();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={w.id ? 'ویرایش لغت' : 'لغت جدید'}>
      <div className="space-y-4">
        <Segmented layoutId="w-level" value={w.level} onChange={(level) => setW({ ...w, level })} options={LEVELS.map((l) => ({ value: l, label: <span className="de">{l}</span> }))} />
        <Segmented
          layoutId="w-art"
          value={w.article ?? 'none'}
          onChange={(a) => setW({ ...w, article: a === 'none' ? null : (a as Article) })}
          options={[
            { value: 'none', label: 'بدون آرتیکل' },
            { value: 'der', label: <span className="de">der</span> },
            { value: 'die', label: <span className="de">die</span> },
            { value: 'das', label: <span className="de">das</span> },
          ]}
        />
        <input className={clsx(inputCls, 'de')} dir="ltr" placeholder="Wort (z. B. Tisch)" value={w.german} onChange={(e) => setW({ ...w, german: e.target.value })} />
        {w.article && <input className={clsx(inputCls, 'de')} dir="ltr" placeholder="Plural (z. B. Tische)" value={w.plural ?? ''} onChange={(e) => setW({ ...w, plural: e.target.value })} />}
        <input className={inputCls} placeholder="معنی فارسی" value={w.persian} onChange={(e) => setW({ ...w, persian: e.target.value })} />
        <textarea className={clsx(inputCls, 'de min-h-16')} dir="ltr" placeholder="Beispielsatz (optional)" value={w.example ?? ''} onChange={(e) => setW({ ...w, example: e.target.value })} />
        <div className="flex items-center justify-between">
          <span className="font-bold">فعال</span>
          <Toggle checked={w.active} onChange={(active) => setW({ ...w, active })} />
        </div>
        <button className="btn-primary w-full" disabled={!valid || busy} onClick={save}>{busy ? <Spinner /> : 'ذخیره'}</button>
      </div>
    </Sheet>
  );
}
