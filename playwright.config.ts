import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: {
    baseURL: 'http://127.0.0.1:5191',
    channel: process.env.CHROME_CHANNEL || undefined,
    viewport: { width: 1366, height: 980 },
  },
  webServer: { command: 'npm run preview -- --host 127.0.0.1 --port 5191 --strictPort', port: 5191 },
})
