import { defineConfig } from '@playwright/test';

/**
 * Separate from playwright.config.ts so `npm run test:e2e` stays the behaviour
 * suite. This one only captures docs/screenshots and asserts layout widths.
 */
export default defineConfig({
  testDir: './scripts',
  timeout: 120_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: 'http://localhost:5174',
    headless: true,
  },
  webServer: {
    command: 'node e2e/start-server.mjs',
    url: 'http://localhost:5174',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
