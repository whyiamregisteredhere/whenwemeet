import { defineConfig, devices } from '@playwright/test';

// Real-stack E2E: the production Cloudflare Pages Functions + a fresh local D1,
// served by tools/e2e_edge_server.sh. No mocked API. See docs/UI_TEST_STRATEGY.md.
const port = Number.parseInt(process.env.PW_EDGE_PORT || '8798', 10);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e-edge',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['dot'], ['html', { outputFolder: 'playwright-report-edge', open: 'never' }]] : [['list']],
  use: {
    baseURL,
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'iphone-safari', use: { ...devices['iPhone 14'] } },
    { name: 'android-chrome', use: { ...devices['Pixel 7'] } },
    { name: 'ipad-safari', use: { ...devices['iPad Pro 11'] } },
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `../tools/e2e_edge_server.sh --port ${port}`,
    url: `${baseURL}/api/templates`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
