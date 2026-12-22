import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests', testMatch: '*.spec.js', timeout: 40000, workers: 2, reporter: 'list',
  use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4173', serviceWorkers: 'block', launchOptions: process.env.CHROME ? { executablePath: process.env.CHROME } : {} },
  webServer: { command: 'node tests/serve.mjs', url: 'http://localhost:4173/', reuseExistingServer: true },
});
