import { createAvatar } from '@dicebear/core';
import { adventurer, avataaars, bigSmile, lorelei } from '@dicebear/collection';

// Avatars are drawn here, on the server, and cached by the browser for a year:
// the avatar library (~600 KB of JavaScript) stays off the phone.
const STYLES = { adventurer, avataaars, bigSmile, lorelei } as const;
const BG = ['ffd5a8', 'c0aede', 'b6e3f4', 'd1f4d9', 'ffdfbf', 'fde68a', 'fbcfe8'];
const cache = new Map<string, string>();

export async function GET(_req: Request, ctx: { params: Promise<{ style: string; seed: string }> }) {
  const { style, seed } = await ctx.params;
  const s = STYLES[style as keyof typeof STYLES] ?? adventurer;
  const key = `${style}:${seed}`.slice(0, 80);
  let svg = cache.get(key);
  if (!svg) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    svg = createAvatar(s as any, { seed: decodeURIComponent(seed).slice(0, 64), backgroundColor: BG, radius: 50 }).toString();
    if (cache.size > 5000) cache.clear();
    cache.set(key, svg);
  }
  return new Response(svg, {
    headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' },
  });
}
