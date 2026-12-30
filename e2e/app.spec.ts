import { test, expect } from '@playwright/test'

test('preview is camera-free, all shaders compile, and the element menu works', async ({ page, context }) => {
  const errors: string[] = [],
    tracking: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('request', (r) => {
    if (/vision\.worker|\.wasm|\.task/.test(r.url())) tracking.push(r.url())
  })
  await page.goto('./')
  await expect(page.locator('h1')).toHaveText('指間雷電')
  for (const [i, title] of ['指間雷電', '空間切割', '六角護盾', '元素球', '畫陣詠唱', '系統降臨'].entries()) {
    await page.keyboard.press(String(i + 1))
    await expect(page.locator('h1')).toHaveText(title)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }
  await page.getByRole('button', { name: '冰', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('元素球')
  await page.locator('#stage').click({ position: { x: 696, y: 272 } })
  await page.getByRole('button', { name: '設定' }).click()
  await expect(page.locator('#element')).toHaveValue('1')
  await page.keyboard.press('Escape')
  await page.locator('#enter').click()
  await expect(page.getByRole('dialog')).toContainText('MediaPipe')
  await page.keyboard.press('Escape')
  await page.evaluate(() => navigator.serviceWorker.ready)
  expect(tracking).toEqual([])
  expect(errors).toEqual([])
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('h1')).toHaveText('指間雷電')
})

test('portrait layout and hand-held controls remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('./')
  await page.locator('[data-index="5"]').click()
  await page.locator('[data-element="2"]').click()
  for (const item of ['#enter', '#cast', '#skills', '#settings', '#guide']) {
    await expect(page.locator(item)).toBeInViewport({ ratio: 1 })
  }
  await page.locator('#guide').click()
  await page.locator('[data-show="3"]').click()
  await expect(page.locator('h1')).toHaveText('元素球')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(375)
})

test('camera session, real worker, local clip and cached model', async ({ page, context }) => {
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  await page.goto('./')
  const start = async () => {
    await page.locator('#enter').click()
    await page.locator('#consent').click()
    await expect(page.locator('#mode')).toHaveText('相機模式')
    await expect(page.locator('#status')).toHaveText(process.env.AETHERHAND_Y4M ? '六角護盾' : /放進鏡頭/)
  }
  await start()
  await page.locator('#rec').click()
  await expect(page.locator('#timer')).toContainText('00:01')
  await page.locator('#rec').click()
  const preview = page.locator('video')
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0)
  await expect(page.getByRole('link', { name: '儲存影片' })).toHaveAttribute('download', /\.(mp4|webm)$/)
  await page.locator('#dismiss').click()
  await page.locator('#exit').click()
  await expect
    .poll(() =>
      page.evaluate(
        async () => !!(await caches.match(new URL('./models/hand_landmarker.task', document.baseURI))),
      ),
    )
    .toBe(true)
  await context.setOffline(true)
  await page.reload()
  await start()
  await page.locator('#exit').click()
  expect(failures).toEqual([])
})
