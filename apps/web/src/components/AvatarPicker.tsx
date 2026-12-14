'use client';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Avatar, AVATAR_STYLES } from './Avatar';
import { IRefresh } from './Icons';

const rand = () => Math.random().toString(36).slice(2, 9);
const batch = () => AVATAR_STYLES.flatMap((s) => [`${s}:${rand()}`, `${s}:${rand()}`]);

export function AvatarPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [options, setOptions] = useState<string[]>([value]);
  // random seeds only on the client, so server and client HTML match
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setOptions((o) => [o[0], ...batch()].slice(0, 8)), []);
  const shown = options.includes(value) ? options : [value, ...options.slice(0, 7)];
  return (
    <div>
      <div className="grid grid-cols-4 gap-3">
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
