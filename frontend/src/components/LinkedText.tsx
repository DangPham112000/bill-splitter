import { openInSafari } from '../lib/homeScreenApp';
import { linkLabel, splitLinks } from '../lib/links';
import { Icon } from './ui';

/** A web link as a one-line pill, big enough to tap; a long address is cut with "…". */
function LinkPill({ href, className = '' }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={openInSafari}
      title={href}
      className={`glass inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 align-middle text-sm font-medium text-primary-soft-foreground hover:bg-card ${className}`}
    >
      <span className="min-w-0 truncate">{linkLabel(href)}</span>
      <Icon name="external" className="h-3.5 w-3.5 shrink-0" />
    </a>
  );
}

/** Text a person typed, with the web links in it tappable. */
export function LinkedText({ text }: { text: string }) {
  return splitLinks(text).map((part, i) =>
    part.href ? (
      <LinkPill key={i} href={part.href} className="my-1" />
    ) : (
      <span key={i}>{part.text}</span>
    ),
  );
}

/**
 * The links of an expense's note, under its row: the row itself is already a link or a button, and
 * a link cannot sit inside one. The row shows the rest of the note (textWithoutLinks).
 */
export function NoteLinks({ note }: { note: string | null }) {
  const hrefs = new Set(splitLinks(note ?? '').flatMap((part) => part.href ?? []));
  if (hrefs.size === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 pr-3 pb-3 pl-16">
      {[...hrefs].map((href) => (
        <LinkPill key={href} href={href} />
      ))}
    </div>
  );
}
