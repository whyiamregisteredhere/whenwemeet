// Runs the site as a Telegram Mini App (docs/TELEGRAM_BOT.md). Outside Telegram every export is
// a no-op and telegram-web-app.js is never loaded.
//
// Telegram opens the app with tgWebAppData in the URL hash. We read it once at boot, before the
// router touches the URL, and keep it for the session.

type TelegramWebApp = {
  initData: string;
  initDataUnsafe: { user?: { first_name?: string; last_name?: string }; start_param?: string };
  colorScheme: 'light' | 'dark';
  ready: () => void;
  expand: () => void;
  close: () => void;
  openTelegramLink: (url: string) => void;
  onEvent?: (event: 'themeChanged', handler: () => void) => void;
  offEvent?: (event: 'themeChanged', handler: () => void) => void;
  HapticFeedback?: { notificationOccurred: (type: 'success' | 'error' | 'warning') => void };
  CloudStorage?: {
    getKeys: (cb: (err: unknown, keys?: string[]) => void) => void;
    getItems: (keys: string[], cb: (err: unknown, values?: Record<string, string>) => void) => void;
    setItem: (key: string, value: string, cb?: (err: unknown) => void) => void;
    removeItem: (key: string, cb?: (err: unknown) => void) => void;
  };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const SDK_URL = 'https://telegram.org/js/telegram-web-app.js';
const SESSION_KEY = 'whenwemeet:telegram';
const THEME_KEY = 'whenwemeet_theme';

type TelegramSession = { initData: string; setupId: string };

let session: TelegramSession | null = null;

function readSession(): TelegramSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as TelegramSession) : null;
  } catch {
    return null;
  }
}

/** True when the page was opened as a Telegram Mini App (now or earlier in this tab). */
export function isTelegram(): boolean {
  return Boolean(session || readSession());
}

function webApp(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

export function telegramInitData(): string {
  return (session || readSession())?.initData || '';
}

/** The /whenwemeet card this form was opened from, if any. */
export function telegramSetupId(): string {
  return (session || readSession())?.setupId || '';
}

export function telegramFirstName(): string {
  return webApp()?.initDataUnsafe.user?.first_name?.trim() || '';
}

function loadScript(src: string): Promise<void> {
  if (window.Telegram?.WebApp) return Promise.resolve();
  return new Promise((resolve, reject) => {
    // index.html starts loading the SDK in parallel with the app when Telegram opens the page.
    const started = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (started) {
      window.setTimeout(() => reject(new Error('telegram sdk timed out')), 8000);
      started.addEventListener('load', () => resolve());
      started.addEventListener('error', () => reject(new Error('telegram sdk failed to load')));
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('telegram sdk failed to load'));
    document.head.appendChild(script);
  });
}

// Organizer and voter credentials live in localStorage, which a Telegram webview may lose and
// which differs per device. Telegram CloudStorage follows the user's account, so mirror them.
const CLOUD_PREFIXES: Array<[local: string, cloud: string]> = [
  ['whenwemeet:org:', 'o_'],
  ['whenwemeet:participant:', 'p_']
];
const SLUG_RE = /^[A-Za-z0-9_-]{1,100}$/;
// sessionStore keeps its own lists under these names next to the per-event credentials.
const INDEX_KEYS = new Set(['events', 'hidden']);

function cloudKey(localKey: string): string | null {
  for (const [local, cloud] of CLOUD_PREFIXES) {
    const slug = localKey.startsWith(local) ? localKey.slice(local.length) : '';
    if (slug && SLUG_RE.test(slug) && !INDEX_KEYS.has(slug)) return `${cloud}${slug}`;
  }
  return null;
}

/** Called by sessionStore when a credential is saved (value) or cleared (null). */
export function mirrorCredential(localKey: string, value: string | null): void {
  const storage = webApp()?.CloudStorage;
  const key = cloudKey(localKey);
  if (!storage || !key || !isTelegram()) return;
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // CloudStorage is a convenience; localStorage still has the value.
  }
}

function hydrateCredentials(app: TelegramWebApp): Promise<void> {
  const storage = app.CloudStorage;
  if (!storage) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    const timer = window.setTimeout(done, 600); // never block the app on CloudStorage
    try {
      storage.getKeys((err, keys) => {
        const wanted = (keys || []).filter((key) => CLOUD_PREFIXES.some(([, cloud]) => key.startsWith(cloud)));
        if (err || wanted.length === 0) return done();
        storage.getItems(wanted, (itemsErr, values) => {
          if (!itemsErr && values) {
            for (const [key, value] of Object.entries(values)) {
              const prefix = CLOUD_PREFIXES.find(([, cloud]) => key.startsWith(cloud));
              if (!prefix || !value || INDEX_KEYS.has(key.slice(prefix[1].length))) continue;
              const localKey = `${prefix[0]}${key.slice(prefix[1].length)}`;
              try {
                if (!localStorage.getItem(localKey)) localStorage.setItem(localKey, value);
              } catch {
                // ignore storage errors
              }
            }
          }
          window.clearTimeout(timer);
          done();
        });
      });
    } catch {
      done();
    }
  });
}

/**
 * Call once before rendering. Inside Telegram: loads the SDK, follows Telegram's light/dark
 * scheme, restores credentials and routes the start link (s_<setup> → create form,
 * e_<slug> → event page, n_<slug> → plan the next one).
 */
export async function bootTelegram(): Promise<void> {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const launched = hash.has('tgWebAppData') || new URLSearchParams(window.location.search).has('tg');
  if (!launched && !readSession()) return;

  try {
    await loadScript(SDK_URL);
  } catch {
    return; // Not reachable: carry on as the plain website.
  }
  const app = webApp();
  if (!app?.initData) return;

  const startParam = app.initDataUnsafe.start_param || hash.get('tgWebAppStartParam') || '';
  session = {
    initData: app.initData,
    setupId: startParam.startsWith('s_') ? startParam.slice(2) : readSession()?.setupId || ''
  };
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    localStorage.setItem(THEME_KEY, app.colorScheme === 'dark' ? 'dark' : 'light');
  } catch {
    // ignore storage errors
  }
  document.documentElement.dataset.telegram = 'true';
  app.ready();
  app.expand();
  await hydrateCredentials(app);

  if (startParam.startsWith('e_') && SLUG_RE.test(startParam.slice(2))) {
    window.history.replaceState(null, '', `/e/${startParam.slice(2)}`);
  } else if (startParam.startsWith('n_') && SLUG_RE.test(startParam.slice(2))) {
    window.history.replaceState(null, '', `/tg/next/${startParam.slice(2)}`);
  } else if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname);
  }
}

/** Follows the user switching Telegram between light and dark while the app is open. */
export function onTelegramThemeChange(callback: (theme: 'light' | 'dark') => void): () => void {
  const app = webApp();
  if (!app?.onEvent || !isTelegram()) return () => {};
  const handler = () => callback(app.colorScheme === 'dark' ? 'dark' : 'light');
  app.onEvent('themeChanged', handler);
  return () => app.offEvent?.('themeChanged', handler);
}

export function telegramHaptic(type: 'success' | 'error'): void {
  try {
    webApp()?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // ignore
  }
}

export function closeTelegram(): void {
  webApp()?.close();
}

/** Telegram's own "send to a chat" picker for a link. Returns false outside Telegram. */
export function shareInTelegram(url: string, text: string): boolean {
  const app = webApp();
  if (!app || !isTelegram()) return false;
  app.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
  return true;
}
