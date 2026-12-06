import { describe, expect, it, vi } from 'vitest';

import { isStaleChunkError, reloadOnceForStaleChunks } from '../lib/staleChunks';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe('stale chunk recovery', () => {
  it('recognises chunk load failures from each browser', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/EventPage-abc.js'))).toBe(true);
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe(true);
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isStaleChunkError(new Error('Unable to preload CSS for /assets/main.css'))).toBe(true);
    expect(isStaleChunkError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
  });

  it('reloads once, then not again within 30 seconds', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(reloadOnceForStaleChunks({ storage, now: 1_000_000, reload })).toBe(true);
    expect(reloadOnceForStaleChunks({ storage, now: 1_010_000, reload })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadOnceForStaleChunks({ storage, now: 1_031_000, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not reload while the page is navigating away', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(reloadOnceForStaleChunks({ storage, now: 1_000_000, leavingAt: 999_000, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    // A beforeunload prompt kept the user here: a later stale chunk still reloads.
    expect(reloadOnceForStaleChunks({ storage, now: 1_010_000, leavingAt: 999_000, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('notices the page unloading on its own', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    window.dispatchEvent(new Event('pagehide'));
    expect(reloadOnceForStaleChunks({ storage, reload })).toBe(false);
    window.dispatchEvent(new Event('pageshow'));
    expect(reloadOnceForStaleChunks({ storage, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload when storage is unavailable, so it cannot loop', () => {
    const reload = vi.fn();
    const storage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => undefined
    };
    expect(reloadOnceForStaleChunks({ storage, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
