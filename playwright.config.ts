import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  // GitHub's machines have no graphics card, so every frame is drawn in software.
  timeout: process.env.CI ? 120_000 : 30_000,
  expect: { timeout: process.env.CI ? 20_000 : 5_000 },
  use: {
    baseURL: 'http://localhost:5198',
    // Uses the installed Chrome, so nothing extra is downloaded.
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: process.env.CI ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : [] },
  },
  webServer: { command: 'npx vite build --mode test --outDir node_modules/.browser-test --emptyOutDir && npx vite preview --outDir node_modules/.browser-test --port 5198 --strictPort', url: 'http://localhost:5198', reuseExistingServer: false },
})
