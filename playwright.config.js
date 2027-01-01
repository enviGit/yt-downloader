import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.spec.js',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    viewport: { width: 820, height: 780 },
    trace: 'retain-on-failure',
    launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
  },
});
