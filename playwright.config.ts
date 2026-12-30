import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'

const fakeHand = process.env.AETHERHAND_Y4M
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: process.env.AETHERHAND_BASE || 'http://127.0.0.1:5184/',
    browserName: 'chromium',
    channel: process.env.AETHERHAND_BROWSER || undefined,
    viewport: { width: 1080, height: 720 },
    launchOptions: {
      args: [
        '--enable-unsafe-swiftshader',
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        ...(fakeHand ? ['--use-file-for-fake-video-capture=' + resolve(fakeHand)] : []),
      ],
    },
  },
  webServer: process.env.AETHERHAND_BASE
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --port 5184 --strictPort',
        port: 5184,
        reuseExistingServer: !process.env.CI,
      },
})
