const FA = '۰۱۲۳۴۵۶۷۸۹';

/** Persian digits for numbers and any digits inside a string. */
export function fa(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\d/g, (d) => FA[Number(d)]);
}

/** "+۷۰" that stays "+۷۰" inside right-to-left text (isolated left-to-right run). */
export function faSigned(n: number) {
  return `\u2066${n >= 0 ? '+' : '−'}${faNum(Math.abs(n))}\u2069`;
}

export function faNum(n: number) {
  return fa(n.toLocaleString('en-US')).replace(/,/g, '٬');
}

export function duration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m ? `${fa(m)}:${fa(String(r).padStart(2, '0'))}` : `${fa(r)} ثانیه`;
}

export function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${fa(Math.floor(s / 60))}:${fa(String(s % 60).padStart(2, '0'))}`;
}

export function faDate(d: string | number | Date) {
  return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d));
}

export function ago(d: string | number | Date) {
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  if (diff < 60) return 'همین الان';
  if (diff < 3600) return `${fa(Math.floor(diff / 60))} دقیقه پیش`;
  if (diff < 86400) return `${fa(Math.floor(diff / 3600))} ساعت پیش`;
  return `${fa(Math.floor(diff / 86400))} روز پیش`;
}
