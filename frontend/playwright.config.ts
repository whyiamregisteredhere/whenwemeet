import { defineConfig, devices } from '@playwright/test';

const port = Number.parseInt(process.env.PW_PORT || '42173', 10);
const baseURL = `http://127.0.0.1:${port}`;
const useDeviceMatrix = process.env.PW_DEVICE_MATRIX === '1';

const projects = useDeviceMatrix
  ? [
      {
        name: 'chromium',
        use: {
          ...devices['Desktop Chrome']
        }
      },
      {
        name: 'firefox',
        use: {
          ...devices['Desktop Firefox']
        }
      },
      {
        name: 'webkit',
        use: {
          ...devices['Desktop Safari']
        }
      },
      {
        name: 'mobile-chrome',
        use: {
          ...devices['Pixel 7']
        }
      },
      {
        name: 'tablet-safari',
        use: {
          ...devices['iPad Pro 11 landscape']
        }
      },
      {
        name: 'mobile-safari',
        use: {
          ...devices['iPhone 14']
        }
      }
    ]
  : [
      {
        name: 'chromium',
        use: {
          ...devices['Desktop Chrome']
        }
      }
    ];

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: useDeviceMatrix ? 1 : undefined,
  // No retries: a flaky test fails CI so its cause gets fixed instead of hidden.
  retries: 0,
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-{projectName}{ext}',
  reporter: process.env.CI ? [['dot'], ['html', { outputFolder: 'playwright-report', open: 'never' }]] : [['list']],
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      maxDiffPixelRatio: 0.01
    }
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  projects,
  webServer: [
    {
      command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port}`,
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
