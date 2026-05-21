import { expect, test } from '@playwright/test';

test('create page keeps support contact message visible', async ({ page }) => {
  await page.goto('/');

  const deferredFooter = page.getByTestId('create-secondary-aids');
  await deferredFooter.scrollIntoViewIfNeeded();
  await expect(deferredFooter).toHaveAttribute('data-deferred-mounted', 'true');

  const supportEmail = page.getByRole('link', { name: 'Contact' });
  await supportEmail.scrollIntoViewIfNeeded();
  await expect(supportEmail).toBeVisible();
  await expect(supportEmail).toHaveAttribute('href', 'mailto:whenwemeet.suppport@gmail.com');

  const feedbackLink = page.getByRole('link', { name: 'Feedback' });
  await feedbackLink.scrollIntoViewIfNeeded();
  await expect(feedbackLink).toBeVisible();
  await expect(feedbackLink).toHaveAttribute('href', /mailto:whenwemeet\.suppport@gmail\.com\?subject=/);
});
