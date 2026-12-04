// Browser storage once used earlier working names ("commontime:", "when2plan_", and "ct_"
// cookies). This moves what a returning visitor already has to the whenwemeet names, so
// organizers and participants keep access to their events, theme and language.
// Runs once at startup, before anything reads storage.

const RENAMED_PREFIXES: Array<[string, string]> = [
  ['commontime:', 'whenwemeet:'],
  ['when2plan_', 'whenwemeet_'],
];
const LEGACY_COOKIE_PREFIX = 'ct_';
const COOKIE_MAX_AGE_SECONDS = 3650 * 24 * 60 * 60;

export function renamedKey(key: string): string | null {
  for (const [from, to] of RENAMED_PREFIXES) {
    if (key.startsWith(from)) {
      return to + key.slice(from.length);
    }
  }
  return null;
}

function migrateLocalStorage(storage: Storage): void {
  const legacyKeys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && renamedKey(key)) {
      legacyKeys.push(key);
    }
  }
  for (const key of legacyKeys) {
    const next = renamedKey(key)!;
    const value = storage.getItem(key);
    if (value !== null && storage.getItem(next) === null) {
      storage.setItem(next, value);
    }
    storage.removeItem(key);
  }
}

function migrateCookies(doc: Document, secure: boolean): void {
  const entries = doc.cookie ? doc.cookie.split('; ') : [];
  const names = new Set(entries.map((entry) => entry.slice(0, entry.indexOf('='))));
  const flags = `; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
  for (const entry of entries) {
    const eq = entry.indexOf('=');
    const name = entry.slice(0, eq);
    if (!name.startsWith(LEGACY_COOKIE_PREFIX)) {
      continue;
    }
    let key: string;
    try {
      key = decodeURIComponent(name.slice(LEGACY_COOKIE_PREFIX.length));
    } catch {
      continue;
    }
    const next = renamedKey(key);
    if (!next) {
      continue;
    }
    const nextName = encodeURIComponent(next);
    if (!names.has(nextName)) {
      doc.cookie = `${nextName}=${entry.slice(eq + 1)}; Max-Age=${COOKIE_MAX_AGE_SECONDS}${flags}`;
    }
    doc.cookie = `${name}=; Max-Age=0${flags}`;
  }
}

export function migrateLegacyStorage(): void {
  try {
    migrateLocalStorage(window.localStorage);
  } catch {
    // Storage can be unavailable (private mode, blocked); nothing to move then.
  }
  try {
    migrateCookies(document, location.protocol === 'https:');
  } catch {
    // Ignore cookie access errors.
  }
}
