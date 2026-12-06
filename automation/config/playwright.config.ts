import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for LLM runtime performance testing
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: '../tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1, // Run tests serially to avoid resource competition
  timeout: 300000, // 5 minutes per test
  
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], userAgent: undefined, launchOptions: { executablePath: process.env.ARENA_CHROMIUM_EXECUTABLE, args: ['--disable-dev-shm-usage'] } },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], userAgent: undefined },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], userAgent: undefined },
    },
  ],

  // Start local server before running tests
  webServer: {
    command: 'pnpm serve',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: 'http://localhost:3000/demo/',
    reuseExistingServer: false,
    timeout: 120000,
  },
});
