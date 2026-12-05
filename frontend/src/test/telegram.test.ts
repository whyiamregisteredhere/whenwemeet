import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Cloud = Record<string, string>;

function fakeTelegram(startParam: string, cloud: Cloud = {}) {
  const app = {
    initData: 'query_id=q&user=%7B%22id%22%3A7%7D&auth_date=1&hash=abc',
    initDataUnsafe: { user: { first_name: 'Ann' }, start_param: startParam },
    colorScheme: 'dark' as const,
    ready: vi.fn(),
    expand: vi.fn(),
    close: vi.fn(),
    openTelegramLink: vi.fn(),
    onEvent: vi.fn(),
    offEvent: vi.fn(),
    HapticFeedback: { notificationOccurred: vi.fn() },
    CloudStorage: {
      getKeys: (cb: (err: unknown, keys?: string[]) => void) => cb(null, Object.keys(cloud)),
      getItems: (keys: string[], cb: (err: unknown, values?: Record<string, string>) => void) =>
        cb(null, Object.fromEntries(keys.map((k) => [k, cloud[k]]))),
      setItem: vi.fn((key: string, value: string) => {
        cloud[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete cloud[key];
      })
    }
  };
  // The SDK "loads" by attaching window.Telegram, like telegram-web-app.js does.
  vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
    window.Telegram = { WebApp: app };
    setTimeout(() => (node as HTMLScriptElement).onload?.(new Event('load')));
    return node;
  });
  return app;
}

async function freshModule() {
  vi.resetModules();
  return import('../lib/telegram');
}

describe('telegram mini app shell', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete window.Telegram;
    delete document.documentElement.dataset.telegram;
  });

  it('does nothing on the normal website', async () => {
    const spy = vi.spyOn(document.head, 'appendChild');
    const tg = await freshModule();
    await tg.bootTelegram();
    expect(spy).not.toHaveBeenCalled();
    expect(tg.isTelegram()).toBe(false);
    expect(tg.shareInTelegram('https://whenwemeet.io/e/x', 'hi')).toBe(false);
    expect(tg.telegramFirstName()).toBe('');
  });

  it('opens the event from an e_ start link and follows Telegram dark mode', async () => {
    window.history.replaceState(null, '', '/#tgWebAppData=abc&tgWebAppStartParam=e_slug123');
    const app = fakeTelegram('e_slug123');
    const tg = await freshModule();
    await tg.bootTelegram();
    expect(window.location.pathname).toBe('/e/slug123');
    expect(window.location.hash).toBe('');
    expect(tg.isTelegram()).toBe(true);
    expect(tg.telegramInitData()).toBe(app.initData);
    expect(tg.telegramFirstName()).toBe('Ann');
    expect(localStorage.getItem('whenwemeet_theme')).toBe('dark');
    expect(app.ready).toHaveBeenCalled();
  });

  it('opens Plan the next one from an n_ start link', async () => {
    window.history.replaceState(null, '', '/#tgWebAppData=abc');
    fakeTelegram('n_slug123');
    const tg = await freshModule();
    await tg.bootTelegram();
    expect(window.location.pathname).toBe('/tg/next/slug123');
  });

  it('keeps the setup id of an s_ start link for the create form', async () => {
    window.history.replaceState(null, '', '/#tgWebAppData=abc');
    fakeTelegram('s_setup42');
    const tg = await freshModule();
    await tg.bootTelegram();
    expect(tg.telegramSetupId()).toBe('setup42');
    expect(window.location.pathname).toBe('/');
  });

  it('restores credentials from Telegram CloudStorage and mirrors new ones', async () => {
    window.history.replaceState(null, '', '/#tgWebAppData=abc');
    const cloud: Cloud = { o_slugA: 'org-token-a', p_slugB: '{"participantId":"p1","editToken":"t1"}', other: 'x' };
    fakeTelegram('', cloud);
    const tg = await freshModule();
    await tg.bootTelegram();
    expect(localStorage.getItem('whenwemeet:org:slugA')).toBe('org-token-a');
    expect(localStorage.getItem('whenwemeet:participant:slugB')).toContain('p1');

    tg.mirrorCredential('whenwemeet:org:slugC', 'org-token-c');
    tg.mirrorCredential('whenwemeet:org:events', 'not a credential');
    tg.mirrorCredential('whenwemeet:participant:hidden', '[]');
    expect(cloud.o_slugC).toBe('org-token-c');
    expect(Object.keys(cloud)).not.toContain('o_events');
    expect(Object.keys(cloud)).not.toContain('p_hidden');
    tg.mirrorCredential('whenwemeet:org:slugA', null);
    expect(cloud.o_slugA).toBeUndefined();
  });

  it('shares through Telegram’s chat picker', async () => {
    window.history.replaceState(null, '', '/#tgWebAppData=abc');
    const app = fakeTelegram('');
    const tg = await freshModule();
    await tg.bootTelegram();
    expect(tg.shareInTelegram('https://whenwemeet.io/e/x', 'Vote')).toBe(true);
    expect(app.openTelegramLink).toHaveBeenCalledWith('https://t.me/share/url?url=https%3A%2F%2Fwhenwemeet.io%2Fe%2Fx&text=Vote');
  });

  it('follows Telegram switching between light and dark', async () => {
    window.history.replaceState(null, '', '/#tgWebAppData=abc');
    const app = fakeTelegram('');
    const tg = await freshModule();
    await tg.bootTelegram();
    const seen: string[] = [];
    const stop = tg.onTelegramThemeChange((theme) => seen.push(theme));
    const handler = app.onEvent.mock.calls[0][1] as () => void;
    app.colorScheme = 'light' as never;
    handler();
    expect(seen).toEqual(['light']);
    stop();
    expect(app.offEvent).toHaveBeenCalledWith('themeChanged', handler);
  });

  it('waits for the SDK that index.html already started loading', async () => {
    window.history.replaceState(null, '', '/#tgWebAppData=abc');
    const early = document.createElement('script');
    early.src = 'https://telegram.org/js/telegram-web-app.js';
    document.head.append(early);
    const appended = vi.spyOn(document.head, 'appendChild');
    const tg = await freshModule();
    const booting = tg.bootTelegram();
    window.Telegram = { WebApp: { initData: 'x', initDataUnsafe: {}, colorScheme: 'light', ready: vi.fn(), expand: vi.fn() } as never };
    early.dispatchEvent(new Event('load'));
    await booting;
    expect(appended).not.toHaveBeenCalled();
    expect(tg.isTelegram()).toBe(true);
    early.remove();
  });
});
