import type { Browser, BrowserContext, BrowserContextOptions, Page, TestInfo } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

type ResolutionCase = {
  label: string;
  width: number;
  height: number;
};

type ResolutionResult = ResolutionCase & {
  overflowPx: number;
  createVisible: boolean;
  slotReachable: boolean;
  slotToggleWorked: boolean;
  slotWidthPx: number;
  slotHeightPx: number;
  gridWidthPx: number;
  tipVisible: boolean;
  usable: boolean;
};

const PORTRAIT_CASES: ResolutionCase[] = [
  { label: 'iPhone SE', width: 320, height: 568 },
  { label: 'small Android', width: 360, height: 640 },
  { label: 'iPhone 8', width: 375, height: 667 },
  { label: 'iPhone 12/13/14', width: 390, height: 844 },
  { label: 'Pixel large', width: 412, height: 915 },
  { label: 'iPhone Pro Max', width: 430, height: 932 },
  { label: 'small tablet portrait', width: 540, height: 720 },
  { label: 'large tablet portrait', width: 600, height: 960 },
  { label: 'iPad portrait narrow CSS', width: 768, height: 1024 }
];

async function createSession(
  browser: Browser,
  api: MockApiServer,
  options: BrowserContextOptions
): Promise<Session> {
  const context = await browser.newContext(options);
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

async function measureCase(page: Page, spec: ResolutionCase): Promise<ResolutionResult> {
  await page.goto('/');
  await page.getByLabel('Title').fill(`Resolution probe ${spec.label}`);

  const switchToSpecificTimes = page.getByRole('button', { name: 'Pick specific times instead' });
  if (await switchToSpecificTimes.isVisible().catch(() => false)) {
    await switchToSpecificTimes.click();
  }

  const createButton = page.getByRole('button', { name: 'Create event' });
  const firstSlot = page.locator('button[title^="Start slot"]').first();
  const tip = page.getByText('Tip: rotate your phone to landscape for a wider scheduling grid.');
  const gridPanel = page.getByTestId('proposed-slots-grid-panel');

  // The specific-times grid renders after the mode switch; give it a moment before measuring.
  await firstSlot.waitFor({ state: 'attached', timeout: 5000 }).catch(() => undefined);
  const createVisible = await createButton.isVisible().catch(() => false);
  const tipVisible = await tip.isVisible().catch(() => false);
  const slotCount = await firstSlot.count();

  let slotReachable = false;
  let slotToggleWorked = false;
  let slotWidthPx = 0;
  let slotHeightPx = 0;
  let gridWidthPx = 0;

  if (slotCount > 0) {
    await gridPanel.scrollIntoViewIfNeeded().catch(() => undefined);
    await firstSlot.scrollIntoViewIfNeeded().catch(() => undefined);
    slotReachable = await firstSlot.isVisible().catch(() => false);
  }

  if (slotReachable) {
    const slotBox = await firstSlot.boundingBox();
    const gridBox = await gridPanel.boundingBox();
    slotWidthPx = Math.round(slotBox?.width ?? 0);
    slotHeightPx = Math.round(slotBox?.height ?? 0);
    gridWidthPx = Math.round(gridBox?.width ?? 0);
    const before = await firstSlot.getAttribute('data-selected');
    await firstSlot.click();
    const after = await firstSlot.getAttribute('data-selected');
    slotToggleWorked = before !== after;
  }

  const overflowPx = await page.evaluate(() =>
    Math.max(
      0,
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      (document.body?.scrollWidth ?? 0) - document.documentElement.clientWidth
    )
  );

  const usable = overflowPx <= 1 && createVisible && slotReachable && slotToggleWorked && slotWidthPx >= 44 && slotHeightPx >= 44;

  return {
    ...spec,
    overflowPx,
    createVisible,
    slotReachable,
    slotToggleWorked,
    slotWidthPx,
    slotHeightPx,
    gridWidthPx,
    tipVisible,
    usable
  };
}

function buildMarkdownReport(results: ResolutionResult[]): string {
  const lines = [
    '| Device | Viewport | Overflow px | Grid px | Slot px | Create visible | Slot reachable | Slot toggles | Landscape tip | Usable |',
    '| --- | --- | ---: | ---: | --- | --- | --- | --- | --- | --- |'
  ];
  for (const result of results) {
    lines.push(
      `| ${result.label} | ${result.width}x${result.height} | ${result.overflowPx} | ${result.gridWidthPx} | ${result.slotWidthPx}x${result.slotHeightPx} | ${result.createVisible ? 'yes' : 'no'} | ${result.slotReachable ? 'yes' : 'no'} | ${result.slotToggleWorked ? 'yes' : 'no'} | ${result.tipVisible ? 'yes' : 'no'} | ${result.usable ? 'yes' : 'no'} |`
    );
  }
  return lines.join('\n');
}

test.describe('Mobile resolution threshold sweep', () => {
  test('measures portrait grid usability across common mobile and tablet widths', async ({ browser }, testInfo: TestInfo) => {
    const api = new MockApiServer();
    const results: ResolutionResult[] = [];
    for (const spec of PORTRAIT_CASES) {
      const session = await createSession(browser, api, {
        locale: 'en-US',
        timezoneId: 'UTC',
        viewport: { width: spec.width, height: spec.height },
        isMobile: true,
        hasTouch: true
      });
      try {
        results.push(await measureCase(session.page, spec));
      } finally {
        await session.context.close().catch(() => undefined);
      }
    }

    const usable = results.filter((result) => result.usable);
    const minimumUsable = usable.reduce<ResolutionResult | null>(
      (best, current) => (!best || current.width < best.width ? current : best),
      null
    );

    await testInfo.attach('mobile-resolution-threshold.json', {
      contentType: 'application/json',
      body: Buffer.from(JSON.stringify({
        minimumUsable,
        results
      }, null, 2))
    });

    await testInfo.attach('mobile-resolution-threshold.md', {
      contentType: 'text/markdown',
      body: Buffer.from(buildMarkdownReport(results))
    });

    const reachable = results.filter((result) => result.overflowPx <= 1 && result.createVisible && result.slotReachable && result.slotToggleWorked);
    const minimumReachable = reachable.reduce<ResolutionResult | null>(
      (best, current) => (!best || current.width < best.width ? current : best),
      null
    );

    console.info('\n' + buildMarkdownReport(results));
    console.info(`\nminimum reachable portrait width: ${minimumReachable?.width ?? 'n/a'}px (${minimumReachable?.label ?? 'none'})`);
    console.info(`minimum touch-target-compliant portrait width: ${minimumUsable?.width ?? 'n/a'}px (${minimumUsable?.label ?? 'none'})`);

    expect(minimumReachable, 'At least one portrait width should keep the specific-times grid reachable and interactive').not.toBeNull();
    expect(results.every((result) => result.overflowPx <= 1), 'No tested portrait width should introduce horizontal overflow').toBe(true);
  });
});
