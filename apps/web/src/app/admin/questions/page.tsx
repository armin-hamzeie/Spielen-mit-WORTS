'use client';
import clsx from 'clsx';
import { useCallback, useEffect, useState } from 'react';
import { AdminShell, fieldBase, inputCls, Pager, useCanManage } from '@/components/admin/AdminShell';
import { CsvImportSheet } from '@/components/admin/CsvImportSheet';
import { BidiText } from '@/components/BidiText';
import { IEdit, IPlus, ITrash } from '@/components/Icons';
import { useToast } from '@/components/providers';
import { LevelBadge, Segmented, Sheet, Spinner, Toggle } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { LEVELS, TYPE_LABEL, type Level, type QuestionType } from '@/lib/types';
import { fitPhoto } from '@/lib/photo';

interface Q { id: number; type: QuestionType; level: Level; prompt: string; options: string[]; correctIndex: number; explanation: string | null; active: boolean; image?: string | null; createdByName?: string | null }
const TYPES = Object.keys(TYPE_LABEL) as QuestionType[];
const empty = (): Omit<Q, 'id'> => ({ type: 'GRAMMAR', level: 'A1', prompt: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', active: true });

export default function QuestionsAdmin() {
  const [filters, setFilters] = useState({ q: '', level: '', type: '', page: 1 });
  const [data, setData] = useState<{ items: Q[]; total: number; pageSize: number } | null>(null);
  const [edit, setEdit] = useState<(Omit<Q, 'id'> & { id?: number }) | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const toast = useToast();
  const canManage = useCanManage();

  const load = useCallback(() => {
    const qs = new URLSearchParams({ q: filters.q, level: filters.level, type: filters.type, page: String(filters.page) });
    api<{ items: Q[]; total: number; pageSize: number }>(`/admin/questions?${qs}`).then(setData).catch((e) => toast(errMsg(e), 'error'));
  }, [filters, toast]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  async function remove(id: number) {
    if (!confirm('این سوال حذف شود؟')) return;
    await api(`/admin/questions/${id}`, { method: 'DELETE' }).then(load).catch((e) => toast(errMsg(e), 'error'));
  }

  return (
    <AdminShell
      title="سوال‌ها"
      actions={
        <>
          <button className="btn-ghost py-2 text-sm" onClick={() => setImportOpen(true)}>ایمپورت CSV</button>
          <button className="btn-primary py-2 text-sm" onClick={() => setEdit(empty())}><IPlus size={18} /> سوال جدید</button>
        </>
      }
    >
      <p className="mb-3 text-sm text-white/75">سوال‌های آرتیکل و معنا به‌طور خودکار از «بانک لغت» هم ساخته می‌شوند؛ اینجا برای گرامر و سوال‌های دلخواه است.</p>
      <div className="flex flex-wrap gap-2 [&>*]:min-w-0">
        <input className={clsx(fieldBase, 'basis-full sm:basis-auto sm:w-72')} placeholder="جستجو در متن سوال" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })} />
        <select className={clsx(fieldBase, 'flex-1 sm:flex-none sm:w-32')} value={filters.level} onChange={(e) => setFilters({ ...filters, level: e.target.value, page: 1 })}>
          <option value="">همه سطح‌ها</option>
          {LEVELS.map((l) => <option key={l}>{l}</option>)}
        </select>
        <select className={clsx(fieldBase, 'flex-1 sm:flex-none sm:w-44')} value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value, page: 1 })}>
          <option value="">همه انواع</option>
          {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
      </div>
      <p className="mt-3 text-sm text-white/70">{data ? `${fa(data.total)} سوال` : '…'}</p>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        {data?.items.map((q) => (
          <div key={q.id} className={clsx('card p-4', !q.active && 'opacity-60')}>
            <div className="flex items-center gap-2 text-xs">
              <LevelBadge level={q.level} />
              <span className="chip bg-slate-100 text-slate-600">{TYPE_LABEL[q.type]}</span>
              {!q.active && <span className="chip bg-slate-200 text-slate-600">غیرفعال</span>}
              {q.createdByName && <span className="text-slate-400">افزوده‌ی <bdi>{q.createdByName}</bdi></span>}
              {canManage && <span className="mr-auto flex gap-1">
                <button aria-label="ویرایش" className="grid size-8 place-items-center rounded-lg bg-brand-50 text-brand-600" onClick={() => setEdit({ ...q, explanation: q.explanation ?? '', options: [...q.options, '', '', ''].slice(0, 4) })}><IEdit size={16} /></button>
                <button aria-label="حذف" className="grid size-8 place-items-center rounded-lg bg-rose-50 text-bad" onClick={() => remove(q.id)}><ITrash size={16} /></button>
              </span>}
            </div>
            {q.image && (
              // eslint-disable-next-line @next/next/no-img-element -- small uploaded picture
              <img src={q.image} alt="" className="mt-2 size-20 rounded-xl bg-slate-50 object-contain" />
            )}
            <p className="mt-2 font-extrabold"><BidiText text={q.prompt} /></p>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-sm">
              {q.options.map((o, i) => (
                <span key={i} className={clsx('rounded-lg px-2 py-1', i === q.correctIndex ? 'bg-emerald-50 font-bold text-emerald-700' : 'bg-slate-50 text-slate-600')}><BidiText text={o} /></span>
              ))}
            </div>
          </div>
        ))}
      </div>
      {data && <Pager page={filters.page} total={data.total} pageSize={data.pageSize} onPage={(p) => setFilters({ ...filters, page: p })} />}
      <QuestionSheet value={edit} onClose={() => setEdit(null)} onSaved={load} />
      <CsvImportSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onDone={load}
        endpoint="/admin/questions/import"
        title="ایمپورت سوال از CSV"
        columns="type,level,prompt,option1,option2,option3,option4,correct,explanation"
        sample={'type,level,prompt,option1,option2,option3,option4,correct,explanation\nGRAMMAR,A1,"Ich ___ aus dem Iran.",komme,kommst,kommt,kommen,1,"ich + ‎-e"'}
        help="type یکی از VOCAB، GRAMMAR، ARTICLE، DE_FA، FA_DE · level یکی از A1 تا B2 · correct شماره گزینه درست (۱ تا ۴)"
      />
    </AdminShell>
  );
}

function QuestionSheet({ value, onClose, onSaved }: { value: (Omit<Q, 'id'> & { id?: number }) | null; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState(value);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setQ(value);
  }
  if (!q) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const options = q.options.map((o) => o.trim()).filter(Boolean);
  const valid = q.prompt.trim() && options.length >= 2 && q.correctIndex < options.length && q.options[q.correctIndex]?.trim() && (q.type !== 'PICTURE' || !!q.image);

  async function pickImage(file: File | undefined) {
    if (!file || !q) return;
    setBusy(true);
    try {
      const data = await fitPhoto(file);
      const { image } = await api<{ image: string }>('/admin/question-images', { body: { data } });
      setQ({ ...q, image });
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!q) return;
    setBusy(true);
    try {
      // keep the correct answer's position after empty options are removed
      const filled = q.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
      const correctIndex = filled.findIndex((x) => x.i === q.correctIndex);
      const body = { type: q.type, level: q.level, prompt: q.prompt.trim(), options: filled.map((x) => x.o), correctIndex, explanation: q.explanation?.trim() || null, active: q.active, image: q.type === 'PICTURE' ? q.image : null };
      await api(q.id ? `/admin/questions/${q.id}` : '/admin/questions', { method: q.id ? 'PATCH' : 'POST', body });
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
    <Sheet open onClose={onClose} title={q.id ? 'ویرایش سوال' : 'سوال جدید'}>
      <div className="space-y-4">
        <Segmented layoutId="q-level" value={q.level} onChange={(level) => setQ({ ...q, level })} options={LEVELS.map((l) => ({ value: l, label: <span className="de">{l}</span> }))} />
        <select className={inputCls} value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value as QuestionType })}>
          {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        {q.type === 'PICTURE' && (
          <label className="flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 p-3" data-question-image-input>
            {q.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- preview of the uploaded picture
              <img src={q.image} alt="" className="size-20 rounded-xl bg-slate-50 object-contain" />
            ) : (
              <span className="grid size-20 place-items-center rounded-xl bg-slate-100 text-3xl">🖼️</span>
            )}
            <span className="text-sm text-slate-600">
              <span className="block font-bold text-slate-800">{q.image ? 'عوض کردن عکس' : 'انتخاب عکس سؤال'}</span>
              عکس واضح؛ زیرش سؤالی بنویس که از روی عکس جواب داده شود (مثلاً «Was ist das?»)
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => pickImage(e.target.files?.[0])} />
          </label>
        )}
        <textarea className={clsx(inputCls, 'min-h-20')} dir="auto" placeholder={q.type === 'PICTURE' ? 'سؤال زیر عکس (مثلاً: Was ist das? یا این تصویر چیست؟)' : 'متن سوال (مثلاً: Ich ___ aus dem Iran.)'} value={q.prompt} onChange={(e) => setQ({ ...q, prompt: e.target.value })} />
        <div className="space-y-2">
          <p className="text-sm font-bold text-slate-600">گزینه‌ها (دایره = جواب درست)</p>
          {q.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <button type="button" aria-label="جواب درست" onClick={() => setQ({ ...q, correctIndex: i })} className={clsx('grid size-8 shrink-0 place-items-center rounded-full border-2', q.correctIndex === i ? 'border-emerald-500 bg-emerald-500' : 'border-slate-300')}>
                {q.correctIndex === i && <span className="size-2.5 rounded-full bg-white" />}
              </button>
              <input className={inputCls} dir="auto" placeholder={`گزینه ${fa(i + 1)}${i >= 2 ? ' (اختیاری)' : ''}`} value={o} onChange={(e) => setQ({ ...q, options: q.options.map((x, j) => (j === i ? e.target.value : x)) })} />
            </div>
          ))}
        </div>
        <textarea className={clsx(inputCls, 'min-h-20')} dir="auto" placeholder="توضیح برای بررسی هوشمند (اختیاری ولی خیلی مفید)" value={q.explanation ?? ''} onChange={(e) => setQ({ ...q, explanation: e.target.value })} />
        <div className="flex items-center justify-between">
          <span className="font-bold">فعال</span>
          <Toggle checked={q.active} onChange={(active) => setQ({ ...q, active })} />
        </div>
        <button className="btn-primary w-full" disabled={!valid || busy} onClick={save}>{busy ? <Spinner /> : 'ذخیره'}</button>
      </div>
    </Sheet>
  );
}
