import { expect, test } from '@playwright/test';

test('create page keeps support contact message visible', async ({ page }) => {
  await page.goto('/');

  const supportText = page.getByText('Questions, feedback, or partnership inquiries? Contact:');
  await expect(supportText).toBeVisible();

  const supportEmail = page.getByRole('link', { name: '000yube@gmail.com' });
  await expect(supportEmail).toBeVisible();
  await expect(supportEmail).toHaveAttribute('href', 'mailto:000yube@gmail.com');
});
