// Remembers where a signed-out visitor wanted to go (e.g. an invite link) so login can return there.
const KEY = 'worts_next';
const SAFE = /^\/(join|room)\/[\w-]+$/;

export function rememberNext(path: string) {
  if (SAFE.test(path)) sessionStorage.setItem(KEY, path);
}
export function takeNext(fallback = '/') {
  const p = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return p && SAFE.test(p) ? p : fallback;
}
