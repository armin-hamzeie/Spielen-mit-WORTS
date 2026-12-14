import clsx from 'clsx';

/** App icon ("پیشران"): an italic white F whose bars stream back as orange rocket trails. */
export function AppIcon({ size = 56, className }: { size?: number; className?: string }) {
  const f = 'M-90 -150h200v62h-135v58h105v58h-105v122h-65z';
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} className={clsx('shrink-0 drop-shadow-lg', className)} aria-hidden>
      <defs>
        <linearGradient id="ai-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6f7cf0" /><stop offset="1" stopColor="#3f3fb8" /></linearGradient>
        <linearGradient id="ai-trail" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stopColor="#ffb547" /><stop offset="1" stopColor="#ffb547" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill="url(#ai-bg)" />
      <g transform="translate(272 256) skewX(-14)">
        <rect x="-250" y="-150" width="190" height="62" rx="31" fill="url(#ai-trail)" />
        <rect x="-230" y="-30" width="170" height="58" rx="29" fill="url(#ai-trail)" />
        <rect x="-210" y="94" width="150" height="56" rx="28" fill="url(#ai-trail)" opacity=".75" />
        <path d={f} fill="#fff" />
      </g>
    </svg>
  );
}

/** Wordmark: italic FRAGE with two orange speed trails streaming from the F. */
export function Wordmark({ size = 'md', className }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const text = { sm: 'text-xl', md: 'text-3xl', lg: 'text-5xl' }[size];
  const trail = { sm: ['w-6 h-[3px] top-[0.3em]', 'w-4 h-[3px] top-[0.55em]'], md: ['w-10 h-1 top-[0.3em]', 'w-7 h-1 top-[0.55em]'], lg: ['w-16 h-2 top-[0.28em]', 'w-11 h-2 top-[0.55em]'] }[size];
  return (
    <div dir="ltr" className={clsx('de relative inline-flex font-extrabold italic leading-none text-white', text, className)} aria-label="Frage">
      <span className={clsx('absolute right-full mr-1 rounded-full bg-gradient-to-r from-transparent to-accent-400', trail[0])} />
      <span className={clsx('absolute right-full mr-1 rounded-full bg-gradient-to-r from-transparent to-accent-400/70', trail[1])} />
      FRAGE
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={clsx('flex flex-col items-center gap-5 [@media(max-height:720px)]:gap-3', className)}>
      <AppIcon size={104} className="[@media(max-height:720px)]:size-20" />
      <Wordmark size="lg" className="[@media(max-height:720px)]:text-4xl" />
    </div>
  );
}
