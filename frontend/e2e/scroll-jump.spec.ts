import { expect, test } from '@playwright/test';
import { MockApiServer } from './support/mockApi';
import { createSession, joinAsParticipant } from './support/testUtils';

// This test checks for scroll position stability after the first vote as a participant

test('participant first vote does not cause scroll jump', async ({ browser }) => {
  const api = new MockApiServer();
  const organizer = await createSession(browser, api, 'UTC');
  const participant = await createSession(browser, api, 'America/Toronto');
  const sessionsToClose = [organizer.context, participant.context];

  try {
    await organizer.page.goto('/');
    await organizer.page.getByLabel('Title').fill('Scroll jump test');
    await organizer.page.locator('button[title^="Start slot"]').first().click();
    await organizer.page.getByRole('button', { name: 'Create event' }).click();
    await organizer.page.getByRole('link', { name: 'Open event' }).click();

    const eventURL = organizer.page.url();
    await participant.page.goto(eventURL);
    await joinAsParticipant(participant.page, 'ScrollTestUser');

    // Scroll down before voting
    await participant.page.evaluate(() => window.scrollTo(0, 300));
    const scrollBefore = await participant.page.evaluate(() => window.scrollY);

    // Vote for the first slot
    const firstSlot = participant.page.locator('button[title*="available"]').first();
    await expect(firstSlot).toBeVisible();
    await firstSlot.click();
    await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

    // Check scroll position after voting
    const scrollAfter = await participant.page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(10); // Allow minor difference
  } finally {
    for (const context of sessionsToClose.reverse()) {
      await context.close().catch(() => undefined);
    }
  }
});
