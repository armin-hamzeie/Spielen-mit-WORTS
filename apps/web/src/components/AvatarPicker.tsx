'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { api, errMsg } from '@/lib/api';
import { squarePhoto } from '@/lib/photo';
import { Avatar, AVATAR_STYLES } from './Avatar';
import { ICamera, IRefresh } from './Icons';
import { useToast } from './providers';
import { Spinner } from './ui';

const rand = () => Math.random().toString(36).slice(2, 9);
// one of each style, so every refresh shows the full variety
const batch = () => AVATAR_STYLES.map((s) => `${s}:${rand()}`);

export function AvatarPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [options, setOptions] = useState<string[]>([value]);
  // random seeds only on the client, so server and client HTML match
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setOptions((o) => [o[0], ...batch()].slice(0, 8)), []);
  const shown = (options.includes(value) ? options : [value, ...options]).slice(0, 5);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const data = await squarePhoto(file);
      const { avatar } = await api<{ avatar: string }>('/me/avatar-photo', { body: { data } });
      setOptions((o) => [avatar, ...o.filter((x) => x !== avatar)].slice(0, 8));
      onChange(avatar);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div>
      {/* 5 avatars + the photo tile: each drawn avatar is ~4 KB, and onboarding must stay inside the first-visit budget */}
      <div className="grid grid-cols-3 gap-3">
        <button
          type="button"
          data-avatar-upload
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="grid aspect-square place-items-center rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50 p-1.5 text-brand-600"
          aria-label="عکس از گوشی"
        >
          {uploading ? <Spinner className="text-brand-500" /> : <span className="flex flex-col items-center gap-0.5 text-[11px] font-bold"><ICamera size={24} />عکس من</span>}
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        {shown.map((a, i) => (
          <motion.button
            key={a}
            type="button"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: i * 0.03, type: 'spring', stiffness: 400, damping: 22 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => onChange(a)}
            className={clsx('relative grid place-items-center rounded-2xl p-1.5 transition-colors', value === a ? 'bg-accent-400/20' : 'bg-slate-50')}
            aria-pressed={value === a}
          >
            <Avatar avatar={a} size={60} ring={value === a ? 'accent' : undefined} />
          </motion.button>
        ))}
      </div>
      <button type="button" onClick={() => setOptions([value, ...batch()].slice(0, 8))} className="mx-auto mt-3 flex items-center gap-1.5 text-sm font-bold text-brand-600">
        <IRefresh size={16} /> آواتارهای دیگر
      </button>
    </div>
  );
}
