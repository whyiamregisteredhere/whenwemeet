import { defineConfig, devices } from '@playwright/test';

// Real-stack E2E: the production Cloudflare Pages Functions + a fresh local D1,
// served by tools/e2e_edge_server.sh. No mocked API. See docs/UI_TEST_STRATEGY.md.
const port = Number.parseInt(process.env.PW_EDGE_PORT || '8798', 10);
const baseURL = `http://127.0.0.1:${port}`;

const CORE_DEVICES = [
  { name: 'iphone-safari', use: { ...devices['iPhone 14'] } },
  { name: 'android-chrome', use: { ...devices['Pixel 7'] } },
  { name: 'ipad-safari', use: { ...devices['iPad Pro 11'] } },
  { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
];

const FULL_MATRIX = [
  ...CORE_DEVICES,
  // Phones: smallest in use, small Android, large iPhone, landscape
  { name: 'iphone-se-320', use: { ...devices['iPhone SE'] } },
  { name: 'android-small-360', use: { ...devices['Galaxy S8'] } },
  { name: 'iphone-pro-max-430', use: { ...devices['iPhone 14 Pro Max'] } },
  { name: 'iphone-landscape', use: { ...devices['iPhone 14 landscape'] } },
  // Tablets: iPad mini portrait, iPad landscape, Android tablet
  { name: 'ipad-mini-768', use: { ...devices['iPad Mini'] } },
  { name: 'ipad-landscape', use: { ...devices['iPad Pro 11 landscape'] } },
  { name: 'android-tablet', use: { ...devices['Galaxy Tab S4'] } },
  // Desktop engines and resolutions
  { name: 'desktop-firefox', use: { ...devices['Desktop Firefox'] } },
  { name: 'desktop-safari', use: { ...devices['Desktop Safari'] } },
  { name: 'laptop-1366', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } },
  { name: 'full-hd-1920', use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } } },
  { name: 'qhd-2560', use: { ...devices['Desktop Chrome'], viewport: { width: 2560, height: 1440 } } },
];

export default defineConfig({
  testDir: './e2e-edge',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  // No retries: a flaky test fails CI so its cause gets fixed instead of hidden.
  retries: 0,
  reporter: process.env.CI ? [['dot'], ['html', { outputFolder: 'playwright-report-edge', open: 'never' }]] : [['list']],
  use: {
    baseURL,
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // Default: four representative devices. PW_EDGE_MATRIX=full adds every engine and screen class.
  projects: process.env.PW_EDGE_MATRIX === 'full' ? FULL_MATRIX : CORE_DEVICES,
  webServer: {
    command: `../tools/e2e_edge_server.sh --port ${port}`,
    url: `${baseURL}/api/templates`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
