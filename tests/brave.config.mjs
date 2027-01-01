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
const baseURL = 'http://127.0.0.1:5198'
const light = process.env.SPAN_TEST_THEME === 'light'
export default defineConfig({
  testMatch: ['gallery-*.spec.mjs', 'workspace-icons.spec.mjs'],
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 15000,
  expect: { timeout: 3000 },
  outputDir: join(tmpdir(), 'span-brave-gallery'),
  use: {
    browserName: 'chromium',
    launchOptions: { executablePath: brave },
    baseURL,
    storageState: light
      ? {
          cookies: [],
          origins: [{ origin: baseURL, localStorage: [{ name: 'span.theme.v1', value: 'light' }] }],
        }
      : undefined,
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
