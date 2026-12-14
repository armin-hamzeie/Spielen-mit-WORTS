'use client';
import clsx from 'clsx';
import { memo } from 'react';
import { avatarUri } from '@/lib/avatar';

export { AVATAR_STYLES, avatarUri, type AvatarStyle } from '@/lib/avatar';

function AvatarImpl({ avatar, size = 44, ring, dim, className }: { avatar: string; size?: number; ring?: 'gold' | 'white' | 'accent'; dim?: boolean; className?: string }) {
  const src = avatarUri(avatar);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      loading="lazy"
      decoding="async"
      className={clsx(
        'shrink-0 rounded-full bg-white object-cover transition-[filter,opacity] duration-300',
        ring === 'gold' && 'ring-4 ring-accent-400',
        ring === 'white' && 'ring-[3px] ring-white',
        ring === 'accent' && 'ring-[3px] ring-accent-400',
        dim && 'opacity-50 grayscale',
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}

export const Avatar = memo(AvatarImpl);
