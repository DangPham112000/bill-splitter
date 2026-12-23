export type TextPart = { text: string; href?: undefined } | { text: string; href: string };

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"“”]+/gi;

const count = (text: string, char: string) => text.split(char).length - 1;

/** Drops punctuation that ends the sentence, not the address: "(see https://a.b/c)." */
function trimEnd(url: string): string {
  let end = url;
  for (;;) {
    const last = end.at(-1) ?? '';
    const unopened =
      (last === ')' && count(end, ')') > count(end, '(')) ||
      (last === ']' && count(end, ']') > count(end, '['));
    if (!unopened && !/[.,;:!?'*…’]/.test(last)) return end;
    end = end.slice(0, -1);
  }
}

/** Splits what a person typed into plain text and web links (http and https only). */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let done = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimEnd(match[0]);
    const href = /^www\./i.test(url) ? `https://${url}` : url;
    if (!URL.canParse(href)) continue;
    if (match.index > done) parts.push({ text: text.slice(done, match.index) });
    parts.push({ text: url, href });
    done = match.index + url.length;
  }
  if (done < text.length) parts.push({ text: text.slice(done) });
  return parts;
}

/** The address without "https://www." and a trailing slash, to fit more of it on a phone. */
export const linkLabel = (url: string) =>
  url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');

/** A note without its links, for a row that shows them separately as pills. */
export const textWithoutLinks = (text: string | null) =>
  splitLinks(text ?? '')
    .map((part) => (part.href ? '' : part.text))
    .join('')
    .trim();
