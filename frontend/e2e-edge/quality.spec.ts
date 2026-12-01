import { expect, test, type Page } from '@playwright/test';

import {
  closeAll,
  expectNoErrors,
  grid,
  joinAsVoter,
  newUser,
  openCreate,
  slotButtons,
  submitCreate,
  waitForSaved,
} from './support';

// Quality bar: the things a first-time visitor needs are visible and usable on every device,
// links preview well when shared, and the results organizers act on are exactly right.

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page must not scroll sideways').toBeLessThanOrEqual(1);
}

/** Primary controls must be big enough to hit with a thumb (Apple HIG 44pt, WCAG 2.5.8 24px min). */
async function expectTapTarget(page: Page, locator: ReturnType<Page['locator']>, minHeight = 40) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, 'element has a box').not.toBeNull();
  expect(box!.height, 'tap target height').toBeGreaterThanOrEqual(minHeight);
}

function metaContent(html: string, attr: 'name' | 'property', key: string): string | null {
  const re = new RegExp(`<meta[^>]*${attr}="${key.replace(':', '\\:')}"[^>]*content="([^"]*)"`, 'i');
  const alt = new RegExp(`<meta[^>]*content="([^"]*)"[^>]*${attr}="${key.replace(':', '\\:')}"`, 'i');
  return html.replace(/\s+/g, ' ').match(re)?.[1] ?? html.replace(/\s+/g, ' ').match(alt)?.[1] ?? null;
}

test.describe('meta tags and link previews (as crawlers see them, without JavaScript)', () => {
  test('home page has complete, indexable metadata', async ({ request }) => {
    const html = await (await request.get('/')).text();
    expect(html).toMatch(/<html[^>]*lang="en"/);
    expect(html).toMatch(/<title>[^<]{10,70}<\/title>/);
    const description = metaContent(html, 'name', 'description');
    expect(description?.length ?? 0).toBeGreaterThanOrEqual(50);
    expect(description?.length ?? 999).toBeLessThanOrEqual(170);
    expect(metaContent(html, 'name', 'robots')).toBe('index,follow');
    expect(html).toMatch(/<link rel="canonical" href="https:\/\/whenwemeet\.io\/"/);
    for (const key of ['og:title', 'og:description', 'og:url', 'og:image', 'og:type']) {
      expect(metaContent(html, 'property', key), key).toBeTruthy();
    }
    expect(metaContent(html, 'name', 'twitter:card')).toBe('summary_large_image');
    const viewport = metaContent(html, 'name', 'viewport') || '';
    expect(viewport).toContain('width=device-width');
    expect(viewport, 'pinch-zoom must stay available (WCAG 1.4.4)').not.toContain('user-scalable=no');
    expect(html).toMatch(/<link rel="manifest"/);
  });

  test('a shared event link previews with the event title and stays out of search', async ({ request }) => {
    const created = await request.post('/api/events', {
      data: {
        title: 'Book club <December>',
        event_type: 'one_time',
        any_time: true,
        one_time_dates: ['2030-01-10'],
        daily_start_time: '18:00',
        daily_end_time: '20:00',
        event_timezone: 'UTC',
      },
    });
    const { slug } = (await created.json()) as { slug: string };
    for (const path of [`/e/${slug}`, `/s/${slug}`]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['x-robots-tag'], path).toContain('noindex');
      const html = await response.text();
      expect(html, `${path} escapes the title`).toMatch(/<title>Book club &lt;December&gt;/);
      expect(metaContent(html, 'property', 'og:title'), path).toContain('Book club');
      expect(metaContent(html, 'name', 'robots'), path).toBe('noindex,nofollow,noarchive');
      expect(metaContent(html, 'property', 'og:image'), path).toMatch(/^https?:\/\//);
      expect(html, `${path} still boots the app`).toMatch(/<div id="root">/);
    }
    const missing = await request.get('/e/no-such-event');
    expect(missing.status()).toBe(200);
    expect(metaContent(await missing.text(), 'property', 'og:title')).toContain('Find a time');
  });
});

test.describe('first-visit essentials are visible and usable', () => {
  test('create page: one clear path to create, nothing off-screen', async ({ browser }, testInfo) => {
    const organizer = await newUser(browser, testInfo, 'Europe/Paris');
    try {
      const { page } = organizer;
      await openCreate(page);
      await expect(page.locator('h1').first()).toBeVisible();
      await expect(page.getByLabel(/Title/).first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'One-time' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Recurring' })).toBeVisible();
      const create = page.getByRole('button', { name: 'Create event' });
      await expectTapTarget(page, create);
      if (testInfo.project.use.isMobile && !/ipad/.test(testInfo.project.name)) {
        // Phones get a sticky create bar. (Tablet and desktop currently need a scroll: see docs/UI_TEST_STRATEGY.md.)
        await expect(create, 'primary action reachable without scrolling').toBeInViewport();
      }
      await expect(page.getByRole('button', { name: 'Create event' })).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
      expectNoErrors(organizer);
    } finally {
      await closeAll([organizer]);
    }
  });

  test('event page for a new voter: name, grid and slots are usable', async ({ browser }, testInfo) => {
    const organizer = await newUser(browser, testInfo, 'UTC');
    const voter = await newUser(browser, testInfo, 'America/New_York');
    try {
      await openCreate(organizer.page);
      await organizer.page.getByLabel(/Title/).first().fill('Team dinner');
      const created = await submitCreate(organizer.page);

      await voter.page.goto(created.url);
      await expect(voter.page.getByRole('heading', { name: 'Team dinner' })).toBeVisible();
      await expect(voter.page).toHaveTitle(/Team dinner/);
      await expect(voter.page.getByPlaceholder('Your name')).toBeVisible();
      await expect(grid(voter.page)).toBeVisible();
      await expectTapTarget(voter.page, slotButtons(voter.page).first(), testInfo.project.name === 'desktop-chrome' ? 24 : 40);
      await expectNoHorizontalOverflow(voter.page);
      // Voters must never see organizer-only management.
      await expect(voter.page.getByRole('button', { name: 'Close voting' })).toHaveCount(0);
      expectNoErrors(organizer, voter);
    } finally {
      await closeAll([organizer, voter]);
    }
  });
});

test('results are exact: counts per slot match the votes cast', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'UTC');
  const voters = await Promise.all(['UTC', 'UTC', 'UTC'].map((tz) => newUser(browser, testInfo, tz)));
  try {
    const response = await organizer.page.request.post('/api/events', {
      data: {
        title: 'Exact results',
        event_type: 'one_time',
        any_time: true,
        allow_if_needed: true,
        one_time_dates: ['2030-03-05'],
        daily_start_time: '10:00',
        daily_end_time: '12:00',
        event_timezone: 'UTC',
        slot_duration_minutes: 30,
      },
    });
    const { slug } = (await response.json()) as { slug: string };
    const url = `/e/${slug}`;

    // Ann: 10:00 + 10:30 can make. Ben: 10:30 can make. Cy: 10:30 if needed (two taps).
    const plan: Array<[string, Array<[number, number]>]> = [
      ['Ann', [[0, 1], [1, 1]]],
      ['Ben', [[1, 1]]],
      ['Cy', [[1, 2]]],
    ];
    for (const [i, [name, taps]] of plan.entries()) {
      const { page } = voters[i];
      await joinAsVoter(page, url, name);
      // The layout decides the input model (iPad landscape gets the desktop paint layout), not the device.
      const desktopPaint = await page.getByText('Paint vote type').first().isVisible().catch(() => false);
      for (const [index, times] of taps) {
        const slot = slotButtons(page).nth(index);
        await slot.scrollIntoViewIfNeeded();
        if (desktopPaint) {
          // Desktop paints the chosen vote type; phones and tablets cycle on repeated taps.
          await page.getByRole('button', { name: times === 2 ? 'If needed' : 'Can make', exact: true }).click();
          await slot.click();
        } else {
          for (let t = 0; t < times; t += 1) await slot.click();
        }
      }
      await waitForSaved(page);
    }

    const view = await (await organizer.page.request.get(`/api/events/${slug}`)).json();
    const bySlot = Object.fromEntries(
      (view.heatmap as Array<{ slot_start_utc: string; available_count: number; if_needed_count: number }>).map((h) => [
        h.slot_start_utc,
        [h.available_count, h.if_needed_count],
      ])
    );
    expect(bySlot['2030-03-05T10:00:00.000Z']).toEqual([1, 0]);
    expect(bySlot['2030-03-05T10:30:00.000Z']).toEqual([2, 1]);
    expect(bySlot['2030-03-05T11:00:00.000Z']).toEqual([0, 0]);
    expect((view.participants as unknown[]).length).toBe(3);

    // What every viewer sees on the busiest slot.
    const viewer = voters[0].page;
    await viewer.reload();
    const best = grid(viewer).locator('button[data-slot-start-utc="2030-03-05T10:30:00.000Z"]');
    await expect(best).toBeVisible();
    await expect(best).toContainText('2');
    expectNoErrors(organizer, ...voters);
  } finally {
    await closeAll([organizer, ...voters]);
  }
});
