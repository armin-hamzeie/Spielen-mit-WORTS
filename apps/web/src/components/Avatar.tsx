'use client';
import { createAvatar } from '@dicebear/core';
import { adventurer, avataaars, bigSmile, lorelei } from '@dicebear/collection';
import clsx from 'clsx';
import { memo, useMemo } from 'react';

const STYLES = { adventurer, avataaars, bigSmile, lorelei } as const;
export type AvatarStyle = keyof typeof STYLES;
export const AVATAR_STYLES = Object.keys(STYLES) as AvatarStyle[];

const BG = ['ffd5a8', 'c0aede', 'b6e3f4', 'd1f4d9', 'ffdfbf', 'fde68a', 'fbcfe8'];
const cache = new Map<string, string>();

export function avatarUri(avatar: string) {
  const hit = cache.get(avatar);
  if (hit) return hit;
  const [style, seed] = avatar.includes(':') ? avatar.split(':') : ['adventurer', avatar || 'x'];
  const s = STYLES[style as AvatarStyle] ?? adventurer;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const uri = createAvatar(s as any, { seed, backgroundColor: BG, radius: 50 }).toDataUri();
  cache.set(avatar, uri);
  return uri;
}

function AvatarImpl({ avatar, size = 44, ring, dim, className }: { avatar: string; size?: number; ring?: 'gold' | 'white' | 'accent'; dim?: boolean; className?: string }) {
  const src = useMemo(() => avatarUri(avatar), [avatar]);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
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
