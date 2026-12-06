// After a deploy, a tab opened earlier still points at the old build's chunk names. Those files are
// gone, so lazy pages fail to load. One reload picks up the new build; the timestamp guard stops a
// reload loop if the failure is something else (offline, a real 404).

const RELOAD_KEY = 'whenwemeet:stale-chunk-reload-at';
const RELOAD_GUARD_MS = 30_000;
// Leaving the page cancels chunk downloads still in flight, and Safari reports that as the same
// "Importing a module script failed" error. Reloading then would undo the navigation the user
// just started, so ignore chunk errors for a moment after the page starts to unload. A moment,
// not for good: a beforeunload prompt can keep the user on the page.
const LEAVING_GRACE_MS = 5_000;
let leavingAt = 0;

if (typeof window !== 'undefined') {
  const markLeaving = () => {
    leavingAt = Date.now();
  };
  window.addEventListener('beforeunload', markLeaving);
  window.addEventListener('pagehide', markLeaving);
  // Back/forward cache: the same page is shown again.
  window.addEventListener('pageshow', () => {
    leavingAt = 0;
  });
}

const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chromium
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Unable to preload CSS/i, // Vite preload helper
  /is not a valid JavaScript MIME type/i // missing chunk served as the HTML fallback
];

export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

type ReloadDeps = {
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: number;
  reload?: () => void;
  /** When the page last started to unload (ms), 0 if it has not. */
  leavingAt?: number;
};

/** Reloads the page unless it already did so in the last 30 seconds. Returns whether it reloaded. */
export function reloadOnceForStaleChunks(deps: ReloadDeps = {}): boolean {
  const now = deps.now ?? Date.now();
  const reload = deps.reload ?? (() => window.location.reload());
  const left = deps.leavingAt ?? leavingAt;
  if (left && now - left < LEAVING_GRACE_MS) return false;
  try {
    const storage = deps.storage ?? window.sessionStorage;
    const last = Number(storage.getItem(RELOAD_KEY) || 0);
    if (now - last < RELOAD_GUARD_MS) return false;
    storage.setItem(RELOAD_KEY, String(now));
  } catch {
    // Without storage there is no loop guard, so leave the error screen to the user.
    return false;
  }
  reload();
  return true;
}
