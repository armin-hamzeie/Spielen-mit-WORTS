import { Fragment } from 'react';

const LATIN = /((?:\u200e?-)?[A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß0-9'’\-]*(?:[ ,.!?;:„“"()_]+[A-Za-zÄÖÜäöüß0-9'’\-]+)*[.!?…]?)/g;
const PERSIAN = /([؀-ۿ‌][؀-ۿ‌\s،؛.]*[؀-ۿ‌])/g;

const latinCount = (s: string) => s.match(/[A-Za-zÄÖÜäöüß]/g)?.length ?? 0;
const persianCount = (s: string) => s.match(/[؀-ۿ]/g)?.length ?? 0;

/** German if Latin letters dominate. */
export const isGerman = (s: string) => latinCount(s) > persianCount(s);

/**
 * Renders mixed Persian/German text with correct direction: the base direction follows
 * the dominant script and every run of the other script is isolated with <bdi>.
 */
export function BidiText({ text, className }: { text: string; className?: string }) {
  const german = isGerman(text);
  const re = german ? PERSIAN : LATIN;
  const parts = text.split(re);
  return (
    <span dir={german ? 'ltr' : 'rtl'} className={className}>
      {parts.map((p, i) =>
        i % 2 ? (
          <bdi key={i} dir={german ? 'rtl' : 'ltr'} className={german ? 'font-sans' : 'de'}>
            {p}
          </bdi>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </span>
  );
}
