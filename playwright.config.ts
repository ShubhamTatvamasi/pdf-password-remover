import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: 'http://127.0.0.1:51827',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node tests/helpers/static-server.mjs',
    url: 'http://127.0.0.1:51827/pdf-password-remover/',
    reuseExistingServer: !process.env.CI,
  },
});
