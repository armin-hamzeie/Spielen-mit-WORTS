import clsx from 'clsx';

export function Logo({ className, small }: { className?: string; small?: boolean }) {
  return (
    <div className={clsx('flex flex-col items-center', className)} dir="ltr">
      <div className={clsx('relative grid place-items-center rounded-[1.6rem] bg-white shadow-card', small ? 'size-14' : 'size-24')}>
        <span className={clsx('de font-extrabold text-brand-600', small ? 'text-2xl' : 'text-5xl')}>W</span>
        <span className={clsx('absolute rounded-full shadow-glow', small ? '-top-1 -right-1 size-4' : '-top-2 -right-2 size-7')} style={{ backgroundImage: 'linear-gradient(135deg,#ffb547,#f58a12)' }} />
      </div>
      {!small && (
        <div className="mt-4 text-center">
          <p className="de text-sm font-medium tracking-[0.3em] text-white/70">SPIELEN MIT</p>
          <p className="de text-4xl font-bold tracking-wide">
            WORTS<span className="text-accent-400">.</span>
          </p>
        </div>
      )}
    </div>
  );
}
