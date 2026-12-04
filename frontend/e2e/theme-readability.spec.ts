import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

function parseColor(color: string): [number, number, number, number] {
  const normalized = color.trim();
  if (normalized.startsWith('#')) {
    const hex = normalized.slice(1);
    const sized = hex.length === 3
      ? hex.split('').map((value) => value + value).join('')
      : hex;
    const r = Number.parseInt(sized.slice(0, 2), 16);
    const g = Number.parseInt(sized.slice(2, 4), 16);
    const b = Number.parseInt(sized.slice(4, 6), 16);
    return [r, g, b, 1];
  }
  const match = normalized.match(/rgba?\(([^)]+)\)/i);
  if (!match) {
    throw new Error(`Unsupported color format: ${color}`);
  }
  const parts = match[1].split(',').map((part) => part.trim());
  const [r, g, b] = parts.slice(0, 3).map((value) => Number.parseFloat(value));
  const a = parts[3] ? Number.parseFloat(parts[3]) : 1;
  return [r, g, b, a];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground: [number, number, number], background: [number, number, number]): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

async function createSession(browser: Browser, api: MockApiServer): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC'
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // ignore localStorage setup in tests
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

async function createEvent(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title (optional)').fill(title);
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  return page.evaluate((slug) => `${window.location.origin}/e/${slug}`, payload.slug);
}

async function setTheme(page: Page, mode: 'Light' | 'Dark'): Promise<void> {
  await page.evaluate((nextMode) => {
    window.localStorage.setItem('whenwemeet_theme', nextMode.toLowerCase());
    document.documentElement.classList.toggle('dark', nextMode.toLowerCase() === 'dark');
    document.documentElement.dataset.theme = nextMode.toLowerCase();
    document.documentElement.dataset.themePreference = nextMode.toLowerCase();
    document.documentElement.style.colorScheme = nextMode.toLowerCase();
  }, mode);
  await expect
    .poll(async () => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe(mode.toLowerCase());
}

async function expectReadable(locator: Locator, minimumContrast = 4.5): Promise<void> {
  await expect(locator).toBeVisible();
  const result = await locator.evaluate(
    (element, threshold) => {
      const textColor = window.getComputedStyle(element).color;
      let backgroundElement: HTMLElement | null = element;
      let backgroundColor = 'rgba(0, 0, 0, 0)';
      while (backgroundElement) {
        backgroundColor = window.getComputedStyle(backgroundElement).backgroundColor;
        if (!/rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/.test(backgroundColor) && backgroundColor !== 'transparent') {
          break;
        }
        backgroundElement = backgroundElement.parentElement;
      }
      return {
        textColor,
        backgroundColor,
        threshold
      };
    },
    minimumContrast
  );

  const foreground = parseColor(result.textColor);
  const background = parseColor(result.backgroundColor);
  const ratio = contrastRatio(
    [foreground[0], foreground[1], foreground[2]],
    [background[0], background[1], background[2]]
  );
  expect(ratio, `contrast ${ratio.toFixed(2)} should be >= ${minimumContrast}`).toBeGreaterThanOrEqual(minimumContrast);
}

test.describe('Theme readability', () => {
  test('public landing content keeps text and CTA readable in light and dark themes', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api);

    try {
      await session.page.goto('/why-whenwemeet');

      for (const mode of ['Light', 'Dark'] as const) {
        await setTheme(session.page, mode);
        await expectReadable(session.page.getByRole('heading', { name: 'The fastest way to find a group time' }));
        await expectReadable(session.page.getByRole('link', { name: 'Create event' }).first());
        await expectReadable(session.page.getByRole('heading', { name: 'A clear answer, not just a grid' }));
        await expectReadable(session.page.getByText('2 free').first(), 3.5);
        await expectReadable(session.page.getByText('4 free').first(), 4.5);
        await expectReadable(session.page.getByText('1 free').first(), 3.5);
      }
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('event final-answer and share surfaces stay readable in light and dark themes', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api);

    try {
      const eventUrl = await createEvent(session.page, 'Theme readability event');
      await session.page.goto(eventUrl);
      await session.page.getByRole('button', { name: 'Close voting' }).click();
      const checkbox = session.page.locator('input[type="checkbox"]').first();
      await expect(checkbox).toBeVisible();
      await checkbox.check();
      await session.page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).click();
      await expect(session.page.getByTestId('final-answer-card')).toBeVisible();

      for (const mode of ['Light', 'Dark'] as const) {
        await setTheme(session.page, mode);
        await expectReadable(session.page.getByTestId('final-answer-card'));
        await expectReadable(session.page.getByTestId('final-answer-card').locator('p').first());
        await expectReadable(session.page.getByTestId('organizer-share-panel'));
        await expectReadable(session.page.getByTestId('organizer-share-panel').getByRole('button').first());
      }
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
