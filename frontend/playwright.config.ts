import { defineConfig, devices } from '@playwright/test';

const port = Number.parseInt(process.env.PW_PORT || '42173', 10);
const apiPort = Number.parseInt(process.env.PW_API_PORT || '8080', 10);
const baseURL = `http://127.0.0.1:${port}`;
const useDeviceMatrix = process.env.PW_DEVICE_MATRIX === '1';
const useRealBackend = process.env.PW_REAL_BACKEND === '1';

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
  retries: process.env.CI ? 2 : 0,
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
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  projects,
  webServer: [
    ...(useRealBackend
      ? [
          {
            command: `cd ../backend-go && go run ./cmd/server`,
            url: `http://127.0.0.1:${apiPort}/livez`,
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
            env: {
              PORT: String(apiPort),
              CORS_ORIGINS: baseURL,
              REPO_TYPE: 'file',
            },
          },
        ]
      : []),
    {
      command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port}`,
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
