import clsx from 'clsx';

/** App icon: two K's facing off with an orange lightning bolt between them. */
export function AppIcon({ size = 56, className }: { size?: number; className?: string }) {
  const k = 'M-78 -120h52v96l78-96h62l-88 104 92 136h-64l-66-102-14 16v86h-52z';
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} className={clsx('shrink-0 drop-shadow-lg', className)} aria-hidden>
      <defs>
        <linearGradient id="ai-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6f7cf0" /><stop offset="1" stopColor="#3f3fb8" /></linearGradient>
        <linearGradient id="ai-or" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffc35c" /><stop offset="1" stopColor="#f58a12" /></linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill="url(#ai-bg)" />
      <g transform="translate(150 256) skewX(-8)"><path d={k} fill="#fff" /></g>
      <g transform="translate(362 256) scale(-1 1) skewX(-8)"><path d={k} fill="#fff" /></g>
      <path d="M282 92 206 268h52l-30 152 96-196h-54l38-132z" fill="url(#ai-or)" stroke="#3f3fb8" strokeWidth="12" strokeLinejoin="round" />
    </svg>
  );
}

/** Wordmark: KONKURREN + orange italic Z, with a race-progress bar underneath. */
export function Wordmark({ size = 'md', className }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const text = { sm: 'text-lg', md: 'text-2xl', lg: 'text-4xl' }[size];
  const bar = { sm: 'mt-0.5 h-[3px]', md: 'mt-1 h-1', lg: 'mt-2 h-1.5' }[size];
  return (
    <div dir="ltr" className={clsx('de inline-flex flex-col font-extrabold leading-none tracking-wide text-white', className)} aria-label="Konkurrenz">
      <span className={text}>
        KONKURREN<span className="italic text-accent-400">Z</span>
      </span>
      <span className={clsx('block w-[86%] overflow-hidden rounded-full bg-white/30', bar)}>
        <span className="block h-full w-2/3 rounded-full bg-gradient-to-r from-accent-300 to-accent-500" />
      </span>
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={clsx('flex flex-col items-center gap-5', className)}>
      <AppIcon size={104} />
      <Wordmark size="lg" />
    </div>
  );
}
