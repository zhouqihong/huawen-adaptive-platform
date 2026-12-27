import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run start',
    url: 'http://127.0.0.1:4173/api/health',
    cwd: process.cwd(),
    env: {
      PORT: '4173',
      NODE_ENV: 'test',
      DB_PATH: './data/e2e.db',
      SEED_DEMO: 'true',
    },
    reuseExistingServer: false,
    timeout: 120000,
  },
});
