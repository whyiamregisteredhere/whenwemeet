import type { Browser, BrowserContext, Page } from '@playwright/test';
import { MockApiServer } from './support/mockApi';

export type Session = {
  context: BrowserContext;
  page: Page;
};

export async function createSession(browser: Browser, api: MockApiServer, timezoneId: string): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // Ignore local storage write failures in test setup.
    }
    Object.defineProperty(window, 'EventSource', {
      configurable: true,
      value: undefined
    });
  });
  await api.install(context);
  const page = await context.newPage();
  return { context, page };
}

export async function joinAsParticipant(page: Page, name: string): Promise<void> {
  await page.getByPlaceholder('Your name').fill(name);
}
