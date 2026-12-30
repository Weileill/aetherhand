import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ viewport: { width: 1280, height: 800 } })

async function trace(page: Page, points: [number, number][]) {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 6 })
  await page.mouse.up()
}

async function choose(page: Page, tool: string) {
  await page.locator('#menu').click()
  await page.locator('[data-tool="' + tool + '"]').click()
}

async function download(page: Page, id: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()])
  return readFile(await file.path())
}

test('the desk works without camera access and a blank upward swipe opens six tools', async ({ page }) => {
  const trackingRequests: string[] = []
  page.on('request', (req) => {
    if (/hand_landmarker|vision\.worker|\/wasm\//.test(req.url())) trackingRequests.push(req.url())
  })
  await page.goto('./')
  await expect(page.locator('#current')).toHaveText('3D 投擲')
  await trace(page, [
    [640, 533],
    [695, 400],
    [820, 265],
  ])
  await expect(page.locator('#count')).toHaveText('1')
  await trace(page, [
    [115, 525],
    [115, 271],
  ])
  await expect(page.locator('#float')).toBeVisible()
  await expect(page.locator('[data-tool]')).toHaveCount(6)
  await page.keyboard.press('Escape')
  await page.locator('#reset').click()
  await expect(page.locator('#count')).toHaveText('0')
  expect(trackingRequests).toEqual([])
})

test('a closed drawing becomes a downloadable solid and scores a basket', async ({ page }) => {
  await page.goto('./')
  await choose(page, 'make')
  await page.getByRole('button', { name: '藍色' }).click()
  await trace(page, [
    [470, 500],
    [695, 212],
    [820, 511],
    [470, 500],
  ])
  await expect(page.locator('#export')).toBeVisible()
  const model = await download(page, '#export')
  expect(model.toString('ascii', 0, 4)).toBe('glTF')
  expect(model.readUInt32LE(4)).toBe(2)
  expect(model.readUInt32LE(8)).toBe(model.byteLength)
  const json = JSON.parse(model.toString('utf8', 20, 20 + model.readUInt32LE(12)))
  const geometry = json.meshes[0].primitives[0]
  const bounds = json.accessors[geometry.attributes.POSITION]
  expect(bounds.max[2] - bounds.min[2]).toBeGreaterThan(0.1)
  const rgb = json.materials[geometry.material].pbrMetallicRoughness.baseColorFactor
  expect(rgb[2]).toBeGreaterThan(rgb[0])
  await trace(page, [
    [640, 322],
    [820, 265],
  ])
  await expect(page.locator('#count')).toHaveText('1')
  await page.locator('#reset').click()
  await expect(page.locator('#export')).toBeHidden()
})

test('ink appears in a PNG capture, undo removes it and calibration converts a second distance', async ({
  page,
}) => {
  await page.goto('./')
  await page.keyboard.press('ArrowUp')
  await page.locator('[data-tool="draw"]').click()
  await trace(page, [
    [220, 270],
    [720, 270],
  ])
  await page.locator('#snapshot').click()
  const img = page.locator('#body img')
  await expect(img).toBeVisible()
  expect(
    await img.evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      const c = document.createElement('canvas').getContext('2d')!
      c.drawImage(img, -415, -270)
      return Array.from(c.getImageData(0, 0, 1, 1).data)
    }),
  ).toEqual([242, 113, 54, 255])
  const png = await download(page, '#save')
  expect(png.toString('ascii', 1, 4)).toBe('PNG')
  await page.locator('#close').click()
  await page.keyboard.press('Control+z')
  await expect(page.locator('#undo')).toBeDisabled()
  await choose(page, 'ruler')
  await trace(page, [
    [200, 250],
    [400, 250],
  ])
  await expect(page.locator('#ink')).toHaveAttribute('aria-label', '距離 200 px')
  await page.locator('#calibrate').click()
  await page.locator('#length').fill('10')
  await page.locator('#scale button').click()
  await trace(page, [
    [200, 340],
    [600, 340],
  ])
  await expect(page.locator('#ink')).toHaveAttribute('aria-label', '距離 20.0 cm')
  await page.locator('#pixel').click()
  await expect(page.locator('#ink')).toHaveAttribute('aria-label', '距離 400 px')
})

test('real tracking worker and camera countdown work and assets survive an offline reload', async ({
  page,
  context,
}) => {
  // This scenario starts two independent tracking workers and performs a full offline reload.
  test.setTimeout(120000)
  await page.goto('./')
  await page.locator('#camera').click()
  await page.locator('#agree').click()
  if (process.env.AETHERHAND_Y4M) {
    // Use an optional moving, upward-pointing hand as the video source.
    await expect(page.locator('#float')).toBeVisible({ timeout: 30000 })
    await page.locator('[data-tool="photo"]').click()
  } else {
    await expect(page.locator('#live')).toHaveText('請將手放入鏡頭', { timeout: 30000 })
    await choose(page, 'ruler')
    await page.locator('#freeze').click()
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true')
    const capture = async () => {
      await page.locator('#snapshot').click()
      const img = await download(page, '#save')
      await page.locator('#close').click()
      return img
    }
    const still = await capture()
    expect((await capture()).equals(still)).toBe(true)
    await page.locator('#freeze').click()
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false')
    expect((await capture()).equals(still)).toBe(false)
    await choose(page, 'photo')
  }
  await expect(page.locator('#title')).toHaveText('相機照片')
  await expect(page.locator('#body img')).toBeVisible()
  const png = await download(page, '#save')
  expect(png.readUInt32BE(16)).toBeGreaterThan(300)
  expect(png.readUInt32BE(20)).toBeGreaterThan(200)
  await expect
    .poll(() =>
      page.evaluate(
        async () => !!(await caches.match(new URL('./models/hand_landmarker.task', document.baseURI))),
      ),
    )
    .toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#live')).toBeHidden()
  await page.locator('#camera').click()
  await page.locator('#agree').click()
  if (process.env.AETHERHAND_Y4M) await expect(page.locator('#float')).toBeVisible()
  else await expect(page.locator('#live')).toHaveText('請將手放入鏡頭')
})

test('portrait touch controls stay on screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 })
  await page.goto('./')
  await choose(page, 'draw')
  for (const selector of ['#menu', '#reset', '#snapshot', '#palette', '#camera', '#undo']) {
    await expect(page.locator(selector)).toBeInViewport({ ratio: 1 })
  }
  await trace(page, [
    [55, 262],
    [260, 361],
  ])
  await page.locator('#reset').click()
  await expect(page.locator('#undo')).toBeDisabled()
})
