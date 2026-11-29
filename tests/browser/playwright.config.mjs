import { defineConfig } from '@playwright/test';

if (!process.env.RX_TEST_URL) {
  throw new Error('Run Playwright through bash tests/run-stack.sh browser.');
}

export default defineConfig({
  testDir: '.',
  workers: 1,
  forbidOnly: true,
  updateSnapshots: 'none',
  use: {
    baseURL: process.env.RX_TEST_URL,
    browserName: 'chromium',
    locale: 'uk-UA',
    timezoneId: 'Europe/Kyiv',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  expect: {toHaveScreenshot: {animations: 'disabled', maxDiffPixelRatio: 0.001}},
});
