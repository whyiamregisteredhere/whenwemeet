import { expect, test } from '@playwright/test';

test.describe('SEO pages navigation smoke @feature-10', () => {
  test('loads alternatives and guides pages with metadata', async ({ page }) => {
    await page.goto('/alternatives/when2meet');
    await expect(page.getByRole('heading', { name: 'When2meet Alternative: whenwemeet.io' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Read timezone scheduling guide' })).toBeVisible();

    const alternativesCanonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(alternativesCanonical).toBe('https://whenwemeet.io/alternatives/when2meet');

    await page.goto('/alternatives/doodle');
    await expect(page.getByRole('heading', { name: 'Doodle Alternative: whenwemeet.io' })).toBeVisible();

    await page.goto('/guides/timezone');
    await expect(page.getByRole('heading', { name: 'Timezone Scheduling Guide' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Availability poll playbook' })).toBeVisible();

    await page.goto('/guides/availability-poll');
    await expect(page.getByRole('heading', { name: 'Availability Poll Guide' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Timezone best practices' })).toBeVisible();

    const guidesCanonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(guidesCanonical).toBe('https://whenwemeet.io/guides/availability-poll');
  });
});

