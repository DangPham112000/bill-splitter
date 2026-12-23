import { useEffect, type MouseEvent } from 'react';
import { useApolloClient } from '@apollo/client/react';

/**
 * True in the app opened from the iPhone or iPad Home Screen (see the apple-* tags in index.html).
 * It has its own storage: iOS copies Safari's cookies into it once, when it is added (iOS 17.2 and
 * later), so the bs_device cookie makes it the same device as the Safari it came from.
 */
export const inHomeScreenApp = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * Click handler for a link to another site: from the Home Screen app it opens Safari instead of a
 * view inside the app. Same as Event Manager (DAN-139): `x-safari-https:` is not documented by
 * Apple and not known to work before iOS 17, so older versions keep the normal behaviour.
 */
export function openInSafari(e: MouseEvent<HTMLAnchorElement>) {
  const { href } = e.currentTarget;
  const version = /iPhone OS (\d+)_/.exec(navigator.userAgent)?.[1];
  if (!href.startsWith('https://') || !inHomeScreenApp() || !(Number(version) >= 17)) return;
  e.preventDefault();
  window.location.href = `x-safari-${href}`;
}

/**
 * The Home Screen app has no reload button and stays open for days, so screens that show what
 * others added ask for it again when the person comes back. Not for forms: they would lose what
 * was typed.
 */
export function useRefreshOnReturn() {
  const client = useApolloClient();
  useEffect(() => {
    if (!inHomeScreenApp()) return;
    const onChange = () => {
      if (document.visibilityState !== 'visible') return;
      // Offline: keep showing what is there.
      client.refetchQueries({ include: 'active' }).catch(() => {});
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [client]);
}
