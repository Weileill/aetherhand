import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ viewport: { width: 1280, height: 800 } })

async function trace(page: Page, points: [number, number][]) {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 6 })
  await page.mouse.up()
}
const item = (page: Page, id: string) => page.locator('[data-tool="' + id + '"]')
async function choose(page: Page, id: string) {
  await page.keyboard.press('ArrowUp')
  await item(page, id).click()
}
async function download(page: Page, id: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()])
  return readFile(await file.path())
}
async function grab(page: Page, x: number, y: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect(page.locator('#reticle')).toBeVisible()
  await page.mouse.move(x + 52, y - 23, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('#reticle')).toBeHidden()
  await expect(page.locator('#reset')).toBeVisible()
}

test('a missing rear camera never silently activates the selfie camera', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (c) => {
      const constraints = c?.video as MediaTrackConstraints
      const setting = (constraints.facingMode as ConstrainDOMStringParameters)?.exact
      document.body.dataset.requests = (document.body.dataset.requests ?? '') + setting
      throw new DOMException('unavailable', 'OverconstrainedError')
    }
  })
  await page.goto('./')
  await expect(page.locator('#float')).toBeHidden()
  await page.locator('#start').click()
  await expect(page.locator('#fallback')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-requests', 'environment')
  await page.locator('#try-demo').click()
  await expect(page.locator('#lens')).toHaveText('照片試玩')
})

test('a swipe opens the tool menu, a held prank can be thrown and cleared without a camera', async ({
  page,
}) => {
  const tracking: string[] = []
  page.on('request', (req) => {
    if (/\/models\/|\.worker-|ort-wasm|\/wasm\//.test(req.url())) tracking.push(req.url())
  })
  await page.goto('./')
  await page.locator('#demo').click()
  await expect(page.locator('#float')).toBeHidden()
  await trace(page, [
    [400, 761],
    [410, 504],
  ])
  await expect(page.locator('#tools button')).toHaveCount(7)
  await item(page, 'throw').click()
  await item(page, 'swirl').click()
  await expect(page.locator('#current')).toHaveText('便便')
  await grab(page, 400, 530)
  await page.locator('#reset').click()
  await expect(page.locator('#reset')).toBeHidden()
  expect(tracking).toEqual([])
})

test('scoop water in portrait, release it, and clear the scene', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('SHADER_ERROR')) errors.push(m.text())
  })
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'throw')
  await item(page, 'water').click()
  await expect(page.locator('#current')).toHaveText('潑水')
  await grab(page, 168, 527)
  await expect(page.locator('#float')).toBeHidden()
  await page.locator('#reset').click()
  await expect(page.locator('#reset')).toBeHidden()
  expect(errors).toEqual([])
})

test('a closed drawing becomes an equipped solid and a valid GLB', async ({ page }) => {
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'make')
  await page.getByRole('button', { name: '藍色' }).click()
  await trace(page, [
    [470, 500],
    [695, 212],
    [820, 511],
    [470, 500],
  ])
  await expect(page.locator('#current')).toHaveText('自塑物')
  const glb = await download(page, '#export')
  expect(glb.toString('ascii', 0, 4)).toBe('glTF')
  expect(glb.readUInt32LE(4)).toBe(2)
  expect(glb.readUInt32LE(8)).toBe(glb.byteLength)
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  const geometry = json.meshes[0].primitives[0]
  const bounds = json.accessors[geometry.attributes.POSITION]
  expect(bounds.max[2] - bounds.min[2]).toBeGreaterThan(0.1)
  const rgb = json.materials[geometry.material].pbrMetallicRoughness.baseColorFactor
  expect(rgb[2]).toBeGreaterThan(rgb[0])
  await grab(page, 640, 422)
  await choose(page, 'throw')
  await expect(item(page, 'custom')).toBeVisible()
})

test('capture keeps ink and calibration converts a second distance', async ({ page }) => {
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'draw')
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
  ).toEqual([20, 188, 236, 255])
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
})

// Chromium's test camera has no facingMode. Verify the requested constraint,
// then remove just that field so the rest of the real capture pipeline runs.
async function fakeRear(page: Page) {
  await page.addInitScript(() => {
    const media = navigator.mediaDevices
    const get = media.getUserMedia.bind(media)
    media.getUserMedia = async (c) => {
      const video = c?.video as MediaTrackConstraints
      if (c?.audio !== false || (video.facingMode as ConstrainDOMStringParameters).exact !== 'environment')
        throw Error('unexpected lens')
      delete video.facingMode
      return get(c)
    }
  })
}
test('rear camera, real tracking worker, shutter, frozen reference and offline reopening', async ({
  page,
  context,
}) => {
  test.setTimeout(120000)
  await fakeRear(page)
  await page.goto('./')
  await page.locator('#start').click()
  await expect(page.locator('#lens')).toHaveText('後鏡頭')
  const ready = async () => {
    if (process.env.AETHERHAND_Y4M) {
      if (process.env.AETHERHAND_PINCH) {
        await expect(page.locator('#reticle')).toBeVisible({ timeout: 30000 })
        await expect(page.locator('#reset')).toBeVisible()
      } else await expect(page.locator('#float')).toBeVisible({ timeout: 30000 })
    } else await expect(page.locator('#live')).toHaveText('等待手勢', { timeout: 30000 })
  }
  await ready()
  if (!process.env.AETHERHAND_Y4M) {
    await expect(page.locator('#float')).toBeHidden()
    await choose(page, 'ruler')
    await page.locator('#freeze').click()
    const capture = async () => {
      await page.locator('#snapshot').click()
      const img = await download(page, '#save')
      await page.locator('#close').click()
      return img
    }
    const still = await capture()
    expect((await capture()).equals(still)).toBe(true)
    await page.locator('#freeze').click()
    expect((await capture()).equals(still)).toBe(false)
  }
  if (await page.locator('#float').isHidden()) await page.keyboard.press('ArrowUp')
  await item(page, 'photo').click()
  await expect(page.locator('#title')).toHaveText('相機照片')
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
  await expect(page.locator('#entry')).toBeVisible()
  await page.locator('#start').click()
  await ready()
})

test('both auxiliary models run on the camera image, independent of hand tracking', async ({ page }) => {
  test.setTimeout(110000)
  await page.addInitScript(() => {
    const BackgroundWorker = window.Worker
    window.Worker = class extends BackgroundWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.addEventListener('message', ({ data }) => {
          if (data.distance?.some((v: number) => v > 0)) document.body.dataset.depth = 'ok'
          if (Array.isArray(data.boxes)) document.body.dataset.objects = 'ok'
        })
      }
    }
    // A stationary landscape exercises real depth inference without camera
    // permissions or any test footage of the user.
    navigator.mediaDevices.getUserMedia = async () => {
      const img = new Image()
      img.src = new URL('./jiufen.jpg', document.baseURI).href
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 720
      canvas.height = 480
      const context = canvas.getContext('2d')!
      const stream = canvas.captureStream(12)
      const timer = window.setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        context.drawImage(img, 0, 0, canvas.width, canvas.height)
      }, 75)
      return stream
    }
  })
  await page.goto('./')
  await page.locator('#start').click()
  await expect(page.locator('body')).toHaveAttribute('data-depth', 'ok', { timeout: 85000 })
  await expect(page.locator('body')).toHaveAttribute('data-objects', 'ok')
  await page.mouse.move(375, 562)
  await page.mouse.down()
  await expect(page.locator('#reticle')).toHaveAttribute('data-surface', /depth|object/)
  await page.mouse.up()
  await expect(page.locator('#reset')).toBeVisible()
  await page.locator('#stop').click()
  await expect(page.locator('#entry')).toBeVisible()
})

test('a local clip records the composite, plays back and downloads', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 720 })
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'clip')
  await expect(page.locator('#record')).toBeVisible()
  await page.mouse.move(171, 442)
  await page.mouse.down()
  await expect(page.locator('#reticle')).toBeVisible()
  await page.mouse.move(211, 388, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('#reticle')).toBeHidden()
  await page.locator('#record').click()
  const video = page.locator('#replay')
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight]))
    .toEqual([480, 720])
  const data = await download(page, '#save')
  expect(data.byteLength).toBeGreaterThan(5000)
})

test('phone controls stay visible and the tools remain usable in landscape', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 })
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'draw')
  await trace(page, [
    [55, 262],
    [260, 361],
  ])
  for (const selector of ['#stop', '#reset', '#snapshot', '#palette', '#lift', '#undo']) {
    await expect(page.locator(selector)).toBeInViewport({ ratio: 1 })
  }
  await page.locator('#reset').click()
  await expect(page.locator('#undo')).toBeDisabled()
  await page.setViewportSize({ width: 660, height: 320 })
  await trace(page, [
    [311, 287],
    [311, 112],
  ])
  for (const b of await page.locator('#tools button').all()) await expect(b).toBeInViewport({ ratio: 1 })
})
