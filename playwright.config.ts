import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  timeout: 45_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173/Travel-Agent/', trace: 'on-first-retry' },
  projects: [
    { name: 'laptop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 14'] } },
  ],
  // Served under a sub-path, the way GitHub Pages does it.
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort --base /Travel-Agent/',
    url: 'http://localhost:4173/Travel-Agent/',
    reuseExistingServer: !process.env.CI,
  },
});
