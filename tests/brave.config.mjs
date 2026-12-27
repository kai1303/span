import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const brave =
  process.env.BRAVE_PATH ??
  (process.platform === 'darwin'
    ? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
    : process.platform === 'win32'
      ? 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
      : '/usr/bin/brave-browser')
export default defineConfig({
  testMatch: 'gallery-*.spec.mjs',
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 15000,
  expect: { timeout: 3000 },
  outputDir: join(tmpdir(), 'span-brave-gallery'),
  use: {
    browserName: 'chromium',
    launchOptions: { executablePath: brave },
    baseURL: 'http://127.0.0.1:5198',
    viewport: { width: 1380, height: 900 },
    locale: 'en-US',
    screenshot: 'only-on-failure',
    actionTimeout: 3500,
  },
  webServer: {
    command: 'npm run preview -- --port 5198 --outDir node_modules/.cache/span-brave',
    url: 'http://127.0.0.1:5198/components.html',
    reuseExistingServer: false,
  },
})
