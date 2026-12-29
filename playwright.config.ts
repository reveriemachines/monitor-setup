import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://localhost:5198',
    // Uses the installed Chrome, so nothing extra is downloaded.
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: process.env.CI ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : [] },
  },
  webServer: { command: 'npx vite build --mode test --outDir node_modules/.browser-test --emptyOutDir && npx vite preview --outDir node_modules/.browser-test --port 5198 --strictPort', url: 'http://localhost:5198', reuseExistingServer: false },
})
