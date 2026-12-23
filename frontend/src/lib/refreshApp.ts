import { apolloClient } from './apolloClient';

const CHECK_TIMEOUT_MS = 10_000;
const BUILD_FILES = 'script[type="module"][src], link[rel="stylesheet"][href]';

const buildFiles = (doc: Document) =>
  [...doc.querySelectorAll(BUILD_FILES)].map(
    (el) => el.getAttribute('src') ?? el.getAttribute('href'),
  );

/**
 * True when the server has a newer build than the one running: its page asks for a script or
 * stylesheet (their names carry a content hash) that this page did not load. Throws when the
 * server cannot be reached.
 */
async function hasNewVersion() {
  const response = await fetch('/', {
    cache: 'no-store',
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Refresh failed: HTTP ${response.status}`);
  const latest = new DOMParser().parseFromString(await response.text(), 'text/html');
  const running = new Set(buildFiles(document));
  return buildFiles(latest).some((file) => !running.has(file));
}

/**
 * Brings the app up to date: loads the new version if one was deployed, otherwise asks again for
 * the data on screen, which keeps the current view. Rejects when the server cannot be
 * reached, before touching the data, so an offline refresh leaves the screen as it was.
 */
export async function refreshApp() {
  if (await hasNewVersion()) {
    window.location.reload();
    // Keep the indicator up until the new page takes over.
    await new Promise(() => {});
  }
  // A query that fails here shows its own error on the page.
  await apolloClient.refetchQueries({ include: 'active' }).catch(() => {});
}
