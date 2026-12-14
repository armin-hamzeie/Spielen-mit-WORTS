/** Avatar ids look like "adventurer:k3j9x2a" (generated) or "photo:<32 hex>" (uploaded picture). */
export const AVATAR_STYLES = ['adventurer', 'avataaars', 'bigSmile', 'lorelei'] as const;
export type AvatarStyle = (typeof AVATAR_STYLES)[number];

export function avatarUri(avatar: string) {
  const [style, seed] = avatar.includes(':') ? avatar.split(':', 2) : ['adventurer', avatar || 'x'];
  if (style === 'photo') return `/api/avatars/${seed}`;
  const s = (AVATAR_STYLES as readonly string[]).includes(style) ? style : 'adventurer';
  // Drawn on the server (app/avatar/...), so the avatar library never ships to the phone.
  return `/avatar/${s}/${encodeURIComponent(seed || 'x')}`;
}
