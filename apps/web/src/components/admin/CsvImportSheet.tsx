'use client';
import { useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { fa } from '@/lib/fa';
import { useToast } from '../providers';
import { Sheet, Spinner } from '../ui';
import { inputCls } from './AdminShell';

export function CsvImportSheet({ open, onClose, onDone, endpoint, title, columns, sample, help }: { open: boolean; onClose: () => void; onDone: () => void; endpoint: string; title: string; columns: string; sample: string; help: string }) {
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ imported: number; skipped?: number; errors: { line: number; message: string }[] } | null>(null);
  const toast = useToast();

  async function onFile(f: File | undefined) {
    if (f) setCsv(await f.text());
  }
  async function submit() {
    setBusy(true);
    setResult(null);
    try {
      const r = await api<{ imported: number; skipped?: number; errors: { line: number; message: string }[] }>(endpoint, { body: { csv } });
      setResult(r);
      if (r.imported) {
        toast(`${fa(r.imported)} مورد اضافه شد`, 'success');
        onDone();
      }
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">ستون‌ها به این ترتیب (ردیف اول عنوان، اختیاری):</p>
        <code className="de block rounded-xl bg-slate-100 p-2 text-xs" dir="ltr">{columns}</code>
        <p className="text-xs leading-6 text-slate-500">{help}</p>
        <label className="btn w-full cursor-pointer border-2 border-dashed border-brand-200 bg-brand-50 text-brand-700">
          انتخاب فایل CSV (از Excel با «CSV UTF-8» ذخیره کنید)
          <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <textarea className={`${inputCls} de min-h-36 text-xs`} dir="ltr" placeholder={sample} value={csv} onChange={(e) => setCsv(e.target.value)} />
        <button className="btn-primary w-full" disabled={!csv.trim() || busy} onClick={submit}>{busy ? <Spinner /> : 'ایمپورت'}</button>
        {result && (
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="font-bold text-emerald-700">{fa(result.imported)} مورد اضافه شد{result.skipped ? ` · ${fa(result.skipped)} تکراری رد شد` : ''}</p>
            {result.errors.length > 0 && (
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-rose-700">
                {result.errors.map((e) => (
                  <li key={e.line}>ردیف {fa(e.line)}: {e.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
